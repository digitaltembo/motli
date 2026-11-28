// Package ice runs a STUN and TURN server, and hands out short-lived TURN credentials to
// players about to connect.
//
// STUN lets each player learn their public address, which is all most connections need.
// TURN relays traffic for players whose networks won't let them reach each other directly.
// Relaying costs the server bandwidth, so it takes credentials, made from a secret shared
// with the HTTP side (the "TURN REST API" scheme coturn uses too): a username of
// "<expiry>:<random>", and a password that's its HMAC under the secret. Nothing is stored;
// the TURN side checks a credential by making it again.
package ice

import (
	"encoding/json"
	"fmt"
	"log"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/digitaltembo/motli/go/server/internal/ids"
	"github.com/digitaltembo/motli/go/server/internal/limit"
	"github.com/pion/logging"
	"github.com/pion/turn/v4"
)

// Config for the STUN and TURN server
type Config struct {
	// Listen is the address to listen on, for both UDP and TCP, e.g. ":3478"
	Listen string
	// PublicIP is the address players reach this server at, given them for relayed traffic
	PublicIP net.IP
	// Realm names this server in TURN authentication
	Realm string
	// Secret that TURN credentials are made from
	Secret string
	// MinPort and MaxPort bound the UDP ports relayed traffic uses
	MinPort, MaxPort uint16
	// AllowPrivatePeers lets players relay to private and loopback addresses. Off, the relay
	// can't be used to reach machines on the server's own network
	AllowPrivatePeers bool
}

// Server is a running STUN and TURN server
type Server struct {
	cfg  Config
	turn *turn.Server
}

// Start listens for STUN and TURN, over UDP and TCP
func Start(cfg Config) (*Server, error) {
	if cfg.PublicIP == nil {
		return nil, fmt.Errorf("a public IP is needed to relay traffic")
	}
	udp, err := net.ListenPacket("udp4", cfg.Listen)
	if err != nil {
		return nil, fmt.Errorf("listening for STUN/TURN over UDP: %w", err)
	}
	tcp, err := net.Listen("tcp4", cfg.Listen)
	if err != nil {
		udp.Close()
		return nil, fmt.Errorf("listening for STUN/TURN over TCP: %w", err)
	}
	loggers := logging.NewDefaultLoggerFactory()
	loggers.DefaultLogLevel = logging.LogLevelWarn
	relay := func() turn.RelayAddressGenerator {
		return &turn.RelayAddressGeneratorPortRange{
			RelayAddress: cfg.PublicIP,
			Address:      "0.0.0.0",
			MinPort:      cfg.MinPort,
			MaxPort:      cfg.MaxPort,
		}
	}
	permit := permission(cfg)
	server, err := turn.NewServer(turn.ServerConfig{
		Realm:         cfg.Realm,
		AuthHandler:   turn.LongTermTURNRESTAuthHandler(cfg.Secret, loggers.NewLogger("turn")),
		LoggerFactory: loggers,
		PacketConnConfigs: []turn.PacketConnConfig{{
			PacketConn:            udp,
			RelayAddressGenerator: relay(),
			PermissionHandler:     permit,
		}},
		ListenerConfigs: []turn.ListenerConfig{{
			Listener:              tcp,
			RelayAddressGenerator: relay(),
			PermissionHandler:     permit,
		}},
	})
	if err != nil {
		udp.Close()
		tcp.Close()
		return nil, err
	}
	return &Server{cfg: cfg, turn: server}, nil
}

// Close stops the server, ending every relay
func (s *Server) Close() error {
	return s.turn.Close()
}

// Port the server is listening on
func (s *Server) Port() int {
	_, port, _ := net.SplitHostPort(s.cfg.Listen)
	n, _ := strconv.Atoi(port)
	return n
}

// permission decides which peers a player may relay to: anyone on the internet, and this
// server's own relay address (where the other player's relay is, when both need one), but not
// private, loopback or link-local addresses unless allowed
func permission(cfg Config) turn.PermissionHandler {
	return func(_ net.Addr, peer net.IP) bool {
		if cfg.AllowPrivatePeers || peer.Equal(cfg.PublicIP) {
			return true
		}
		return !(peer.IsPrivate() || peer.IsLoopback() || peer.IsLinkLocalUnicast() ||
			peer.IsLinkLocalMulticast() || peer.IsUnspecified() || peer.IsMulticast())
	}
}

// Turn is a TURN server and credentials for it, as a browser's RTCIceServer
type Turn struct {
	URLs       string `json:"urls"`
	Username   string `json:"username"`
	Credential string `json:"credential"`
}

// Servers to connect with, as the web app's IceOpts: STUN URLs, and a TURN server
type Servers struct {
	Stun []string `json:"stun"`
	Turn *Turn    `json:"turn,omitempty"`
	// Expires is when the TURN credentials stop working
	Expires *time.Time `json:"expires,omitempty"`
}

// Credentials hands out ICE servers for players to connect with, from the secret the TURN
// server checks them against
type Credentials struct {
	// Secret shared with the TURN server; empty for STUN only
	Secret string
	// Host players reach the server at. Empty uses the host each request was made to
	Host string
	// Port of the STUN/TURN server
	Port int
	// TTL is how long credentials last: longer than any game, since a relay refreshing its
	// allocation needs them still to be good
	TTL time.Duration
}

// For a host the server is reached at, servers to connect with
func (c Credentials) For(host string) Servers {
	if c.Host != "" {
		host = c.Host
	}
	addr := net.JoinHostPort(host, strconv.Itoa(c.Port))
	servers := Servers{Stun: []string{"stun:" + addr}}
	if c.Secret == "" {
		return servers
	}
	username, password, err := turn.GenerateLongTermTURNRESTCredentials(c.Secret, ids.Code(8), c.TTL)
	if err != nil {
		log.Printf("making TURN credentials: %v", err)
		return servers
	}
	expires := time.Now().Add(c.TTL).UTC().Truncate(time.Second)
	servers.Turn = &Turn{URLs: "turn:" + addr, Username: username, Credential: password}
	servers.Expires = &expires
	return servers
}

// RequestHost is the host part of the address a request was made to
func RequestHost(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		return r.Host
	}
	return host
}

// Handler serves ICE servers as JSON, a limited number of times per client
func (c Credentials) Handler(limiter *limit.Limiter, trustProxy bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !limiter.Allow(limit.ClientIP(r, trustProxy)) {
			http.Error(w, `{"error":"too many requests"}`, http.StatusTooManyRequests)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(c.For(RequestHost(r)))
	})
}

// OutboundIP is this machine's address on the network it reaches the internet through: a
// stand-in for its public address when running at home or on a LAN. No packets are sent
func OutboundIP() (net.IP, error) {
	conn, err := net.Dial("udp4", "192.0.2.1:9")
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	return conn.LocalAddr().(*net.UDPAddr).IP, nil
}
