package ice

import (
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/digitaltembo/motli/go/server/internal/limit"
	"github.com/pion/turn/v4"
)

// freePort finds a port free for both UDP and TCP
func freePort(t *testing.T) string {
	t.Helper()
	for range 20 {
		l, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		addr := l.Addr().String()
		l.Close()
		if u, err := net.ListenPacket("udp4", addr); err == nil {
			u.Close()
			return addr
		}
	}
	t.Fatal("no free port")
	return ""
}

func start(t *testing.T) (*Server, Credentials) {
	t.Helper()
	addr := freePort(t)
	secret := "test secret"
	s, err := Start(Config{
		Listen:   addr,
		PublicIP: net.ParseIP("127.0.0.1"),
		Realm:    "motli",
		Secret:   secret,
		MinPort:  50000,
		MaxPort:  50100,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s, Credentials{Secret: secret, Port: s.Port(), TTL: time.Hour}
}

func client(t *testing.T, server string, username, password string) *turn.Client {
	t.Helper()
	conn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	c, err := turn.NewClient(&turn.ClientConfig{
		STUNServerAddr: server,
		TURNServerAddr: server,
		Conn:           conn,
		Username:       username,
		Password:       password,
		Realm:          "motli",
		RTO:            200 * time.Millisecond,
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := c.Listen(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Close)
	return c
}

func TestStunAndTurn(t *testing.T) {
	s, creds := start(t)
	servers := creds.For("127.0.0.1")
	if servers.Stun[0] != "stun:"+s.cfg.Listen || servers.Turn == nil || servers.Turn.URLs != "turn:"+s.cfg.Listen {
		t.Fatalf("servers: %+v", servers)
	}

	c := client(t, s.cfg.Listen, servers.Turn.Username, servers.Turn.Credential)
	mapped, err := c.SendBindingRequest()
	if err != nil {
		t.Fatalf("STUN: %v", err)
	}
	if !strings.HasPrefix(mapped.String(), "127.0.0.1:") {
		t.Fatalf("mapped address %v", mapped)
	}

	relay, err := c.Allocate()
	if err != nil {
		t.Fatalf("TURN allocation: %v", err)
	}
	defer relay.Close()
	if !strings.HasPrefix(relay.LocalAddr().String(), "127.0.0.1:50") {
		t.Fatalf("relay address %v", relay.LocalAddr())
	}

	bad := client(t, s.cfg.Listen, servers.Turn.Username, "wrong")
	if _, err := bad.Allocate(); err == nil {
		t.Fatal("allocated with the wrong password")
	}
	expired, password, _ := turn.GenerateLongTermTURNRESTCredentials(creds.Secret, "x", -time.Minute)
	if _, err := client(t, s.cfg.Listen, expired, password).Allocate(); err == nil {
		t.Fatal("allocated with expired credentials")
	}
}

func TestPermission(t *testing.T) {
	public := net.ParseIP("203.0.113.7")
	permit := permission(Config{PublicIP: public})
	for ip, want := range map[string]bool{
		"8.8.8.8":     true,
		"203.0.113.7": true, // the relay itself
		"127.0.0.1":   false,
		"10.1.2.3":    false,
		"192.168.0.4": false,
		"169.254.0.1": false,
		"::1":         false,
		"0.0.0.0":     false,
	} {
		if got := permit(nil, net.ParseIP(ip)); got != want {
			t.Errorf("%s: got %v, want %v", ip, got, want)
		}
	}
	if !permission(Config{PublicIP: public, AllowPrivatePeers: true})(nil, net.ParseIP("10.1.2.3")) {
		t.Error("private peers not allowed when they should be")
	}
}

func TestHandler(t *testing.T) {
	creds := Credentials{Port: 3478}
	h := creds.Handler(limit.PerMinute(1, 1), false)
	req := httptest.NewRequest("GET", "http://play.example:8080/api/ice", nil)
	res := httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusOK || !strings.Contains(res.Body.String(), `"stun:play.example:3478"`) || strings.Contains(res.Body.String(), "turn") {
		t.Fatalf("got %d %s", res.Code, res.Body)
	}
	res = httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusTooManyRequests {
		t.Fatalf("past the limit: %d", res.Code)
	}
}
