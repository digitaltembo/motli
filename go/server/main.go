/*
Server is motli's web server: it serves the web app, runs a STUN and TURN server for players
connecting peer to peer, opens lobbies so players can join a game with a short code instead
of swapping long invite codes, and saves games (their definitions) and set games (puzzles
written for a game) to share by id.

Usage:

	server [flags]

Every flag can also be set in the environment, as MOTLI_ and the flag's name in upper case
with _ for -, e.g. MOTLI_TURN_SECRET for --turn-secret.

The flags are:

	--addr <host:port>
		Where to serve HTTP (default :8080)
	--web <dir>
		The built web app to serve (default ../../ts/web/dist); empty to serve none
	--data <dir>
		Where shared games and set games are saved, in games/ and sets/ (default ./data)
	--max-shares <n>
		The most shared games to keep, and the most set games (default 100000 each)
	--turn <host:port>
		Where to listen for STUN and TURN, over UDP and TCP (default :3478); empty for neither
	--turn-host <host>
		The host name players reach STUN and TURN at (default: whatever host the web
		app was loaded from)
	--public-ip <ip>
		The public address relayed traffic goes through (default: this machine's address
		on its network, which only works on a LAN or with a public address of its own)
	--turn-secret <secret>
		The secret TURN credentials are made from (default: random each start). Set it to
		share a TURN server between several instances, or to use coturn instead
	--relay-ports <min-max>
		The UDP ports relayed traffic uses (default 49152-65535)
	--allow-private-peers
		Let TURN relay to private and loopback addresses (for testing on one machine)
	--trust-proxy
		Take client addresses from X-Forwarded-For, when behind a proxy that sets it
*/
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/digitaltembo/motli/go/server/internal/ice"
	"github.com/digitaltembo/motli/go/server/internal/ids"
	"github.com/digitaltembo/motli/go/server/internal/limit"
	"github.com/digitaltembo/motli/go/server/internal/lobby"
	"github.com/digitaltembo/motli/go/server/internal/shares"
	"github.com/digitaltembo/motli/go/server/internal/web"
)

type config struct {
	addr, web, data            string
	maxShares                  int
	turn, turnHost, publicIP   string
	turnSecret, relayPorts     string
	allowPrivatePeers, trusted bool
}

// env is the environment variable a flag can be set by
func env(name string) string {
	return "MOTLI_" + strings.ToUpper(strings.ReplaceAll(name, "-", "_"))
}

func stringFlag(p *string, name, def, usage string) {
	if v, ok := os.LookupEnv(env(name)); ok {
		def = v
	}
	flag.StringVar(p, name, def, usage)
}

func boolFlag(p *bool, name, usage string) {
	v, _ := strconv.ParseBool(os.Getenv(env(name)))
	flag.BoolVar(p, name, v, usage)
}

func parseFlags() config {
	var c config
	stringFlag(&c.addr, "addr", ":8080", "where to serve HTTP")
	stringFlag(&c.web, "web", "../../ts/web/dist", "the built web app to serve; empty for none")
	stringFlag(&c.data, "data", "./data", "where shares are saved")
	maxShares := "100000"
	stringFlag(&maxShares, "max-shares", maxShares, "the most shares to keep")
	stringFlag(&c.turn, "turn", ":3478", "where to listen for STUN and TURN; empty for neither")
	stringFlag(&c.turnHost, "turn-host", "", "the host players reach STUN and TURN at (default: the web app's)")
	stringFlag(&c.publicIP, "public-ip", "", "the public address relayed traffic goes through")
	stringFlag(&c.turnSecret, "turn-secret", "", "the secret TURN credentials are made from (default: random)")
	stringFlag(&c.relayPorts, "relay-ports", "49152-65535", "the UDP ports relayed traffic uses")
	boolFlag(&c.allowPrivatePeers, "allow-private-peers", "let TURN relay to private and loopback addresses")
	boolFlag(&c.trusted, "trust-proxy", "take client addresses from X-Forwarded-For")
	flag.Parse()
	n, err := strconv.Atoi(maxShares)
	if err != nil || n < 0 {
		log.Fatalf("--max-shares should be a whole number, not %q", maxShares)
	}
	c.maxShares = n
	return c
}

func portRange(s string) (uint16, uint16, error) {
	lo, hi, ok := strings.Cut(s, "-")
	a, errA := strconv.ParseUint(lo, 10, 16)
	b, errB := strconv.ParseUint(hi, 10, 16)
	if !ok || errA != nil || errB != nil || a == 0 || a > b {
		return 0, 0, fmt.Errorf("--relay-ports should be a range like 49152-65535, not %q", s)
	}
	return uint16(a), uint16(b), nil
}

// startTurn starts the STUN and TURN server, and gives the credentials for it
func startTurn(c config) (*ice.Server, ice.Credentials, error) {
	creds := ice.Credentials{Host: c.turnHost, TTL: 24 * time.Hour}
	if c.turn == "" {
		return nil, creds, nil
	}
	ip := net.ParseIP(c.publicIP)
	if c.publicIP == "" {
		var err error
		if ip, err = ice.OutboundIP(); err != nil {
			return nil, creds, fmt.Errorf("finding this machine's address (set --public-ip): %w", err)
		}
		log.Printf("relaying TURN traffic through %v: set --public-ip if players reach this server at another address", ip)
	} else if ip == nil {
		return nil, creds, fmt.Errorf("--public-ip should be an IP address, not %q", c.publicIP)
	}
	minPort, maxPort, err := portRange(c.relayPorts)
	if err != nil {
		return nil, creds, err
	}
	secret := c.turnSecret
	if secret == "" {
		secret = ids.Token()
	}
	server, err := ice.Start(ice.Config{
		Listen:            c.turn,
		PublicIP:          ip,
		Realm:             "motli",
		Secret:            secret,
		MinPort:           minPort,
		MaxPort:           maxPort,
		AllowPrivatePeers: c.allowPrivatePeers,
	})
	if err != nil {
		return nil, creds, err
	}
	creds.Secret = secret
	creds.Port = server.Port()
	return server, creds, nil
}

// cors lets pages served from elsewhere (the Tauri apps, the Vite dev server) use the API.
// Nothing is authorized by cookies, so there's nothing for another site to borrow
func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Access-Control-Allow-Origin", "*")
			if r.Method == http.MethodOptions {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
				w.Header().Set("Access-Control-Max-Age", "86400")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	log.SetFlags(log.LstdFlags | log.Lmsgprefix)
	log.SetPrefix("motli: ")
	c := parseFlags()

	turn, creds, err := startTurn(c)
	if err != nil {
		log.Fatal(err)
	}
	// games and set games are shared separately, each kept in a directory of its own
	games, err := shares.Open(filepath.Join(c.data, "games"), c.maxShares, shares.CheckDefinition)
	if err != nil {
		log.Fatalf("opening the shared games: %v", err)
	}
	sets, err := shares.Open(filepath.Join(c.data, "sets"), c.maxShares, shares.CheckSet)
	if err != nil {
		log.Fatalf("opening the shared set games: %v", err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("ok\n"))
	})
	// what this server offers, so clients can tell there's one at all: they work without it
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprintf(w, `{"motli":1,"lobbies":true,"games":true,"sets":true,"turn":%t}`+"\n", turn != nil)
	})
	var iceFor func(*http.Request) *ice.Servers
	if turn != nil {
		mux.Handle("GET /api/ice", creds.Handler(limit.PerMinute(20, 10), c.trusted))
		iceFor = func(r *http.Request) *ice.Servers {
			s := creds.For(ice.RequestHost(r))
			return &s
		}
	}
	lobby.New(lobby.Config{Ice: iceFor, TrustProxy: c.trusted}).Register(mux)
	shareLimit := limit.PerMinute(10, 10)
	shares.Handler{Store: games, Path: "games", RawType: "application/yaml; charset=utf-8", Limiter: shareLimit, TrustProxy: c.trusted}.Register(mux)
	shares.Handler{Store: sets, Path: "sets", Limiter: shareLimit, TrustProxy: c.trusted}.Register(mux)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
	})
	if c.web != "" {
		if _, err := os.Stat(c.web); err != nil {
			log.Printf("not serving the web app: %v (build it with npm run build --workspace ts/web)", err)
		} else {
			mux.Handle("/", web.Handler(c.web))
		}
	}

	server := &http.Server{
		Addr:              c.addr,
		Handler:           cors(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go func() {
		log.Printf("serving on %s", c.addr)
		if turn != nil {
			log.Printf("STUN and TURN on %s (UDP and TCP)", c.turn)
		}
		if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()

	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	<-stop.Done()
	log.Print("shutting down")
	// lobbies are long-lived sockets, so this doesn't wait long for them
	ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	server.Shutdown(ctx)
	if turn != nil {
		turn.Close()
	}
}
