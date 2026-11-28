package lobby

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/digitaltembo/motli/go/server/internal/ice"
	"github.com/digitaltembo/motli/go/server/internal/limit"
)

type client struct {
	t  *testing.T
	ws *websocket.Conn
}

func setup(t *testing.T, cfg Config) (*Hub, string) {
	t.Helper()
	if cfg.Limiter == nil {
		cfg.Limiter = limit.PerMinute(6000, 1000)
	}
	hub := New(cfg)
	mux := http.NewServeMux()
	hub.Register(mux)
	s := httptest.NewServer(mux)
	t.Cleanup(s.Close)
	return hub, "ws" + strings.TrimPrefix(s.URL, "http")
}

func dial(t *testing.T, url string, hello message) *client {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ws.CloseNow() })
	c := &client{t, ws}
	c.send(hello)
	return c
}

func (c *client) send(m message) {
	c.t.Helper()
	data, _ := json.Marshal(m)
	if err := c.ws.Write(context.Background(), websocket.MessageText, data); err != nil {
		c.t.Fatal(err)
	}
}

func (c *client) next() message {
	c.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, data, err := c.ws.Read(ctx)
	if err != nil {
		c.t.Fatalf("reading: %v", err)
	}
	var m message
	json.Unmarshal(data, &m)
	return m
}

func (c *client) expect(typ string) message {
	c.t.Helper()
	m := c.next()
	if m.Type != typ {
		c.t.Fatalf("got %+v; want a %s", m, typ)
	}
	return m
}

// closed waits for the server to close the socket
func (c *client) closed() {
	c.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, _, err := c.ws.Read(ctx); err == nil {
		c.t.Fatal("expected the socket to close")
	}
}

func intp(n int) *int { return &n }

func TestSignalling(t *testing.T) {
	_, url := setup(t, Config{Ice: func(*http.Request) *ice.Servers {
		return &ice.Servers{Stun: []string{"stun:example:3478"}}
	}})
	host := dial(t, url+"/api/lobbies/new", message{Type: "create", Password: "pw", Info: json.RawMessage(`{"game":"gridwords"}`)})
	created := host.expect("created")
	if len(created.Code) != 5 || created.Ice == nil {
		t.Fatalf("created: %+v", created)
	}

	// no password, then the wrong one
	for _, pw := range []string{"", "nope"} {
		p := dial(t, url+"/api/lobbies/"+created.Code+"/join", message{Type: "join", Password: pw})
		if m := p.expect("error"); m.Reason != reasonPassword {
			t.Fatalf("with password %q: %+v", pw, m)
		}
		p.closed()
	}

	// codes can be typed in lower case, with a dash
	code := strings.ToLower(created.Code[:2] + "-" + created.Code[2:])
	player := dial(t, url+"/api/lobbies/"+code+"/join", message{Type: "join", Password: "pw"})
	joined := player.expect("joined")
	if joined.Peer != 1 || string(joined.Info) != `{"game":"gridwords"}` || joined.Ice == nil {
		t.Fatalf("joined: %+v", joined)
	}
	if m := host.expect("peer"); m.Peer != 1 {
		t.Fatalf("peer: %+v", m)
	}

	host.send(message{Type: "signal", Peer: 1, Data: "motli:invite"})
	if m := player.expect("signal"); m.Data != "motli:invite" || m.Peer != 0 {
		t.Fatalf("invite: %+v", m)
	}
	player.send(message{Type: "signal", Data: "motli:reply"})
	if m := host.expect("signal"); m.Data != "motli:reply" || m.Peer != 1 {
		t.Fatalf("reply: %+v", m)
	}

	// a second player, who leaves
	other := dial(t, url+"/api/lobbies/"+created.Code+"/join", message{Type: "join", Password: "pw"})
	other.expect("joined")
	host.expect("peer")
	other.ws.Close(websocket.StatusNormalClosure, "")
	if m := host.expect("gone"); m.Peer != 2 {
		t.Fatalf("gone: %+v", m)
	}

	// the host leaving closes the lobby
	host.ws.Close(websocket.StatusNormalClosure, "")
	player.expect("closed")
	player.closed()
	late := dial(t, url+"/api/lobbies/"+created.Code+"/join", message{Type: "join", Password: "pw"})
	if m := late.expect("error"); m.Reason != reasonNotFound {
		t.Fatalf("after closing: %+v", m)
	}
}

func TestSeatsAndKicking(t *testing.T) {
	hub, url := setup(t, Config{})
	host := dial(t, url+"/api/lobbies/new", message{Type: "create", Seats: intp(1)})
	code := host.expect("created").Code

	first := dial(t, url+"/api/lobbies/"+code+"/join", message{Type: "join"})
	first.expect("joined")
	host.expect("peer")
	second := dial(t, url+"/api/lobbies/"+code+"/join", message{Type: "join"})
	if m := second.expect("error"); m.Reason != reasonFull {
		t.Fatalf("over the seats: %+v", m)
	}

	host.send(message{Type: "update", Seats: intp(2)})
	third := dial(t, url+"/api/lobbies/"+code+"/join", message{Type: "join"})
	third.expect("joined")
	host.expect("peer")

	host.send(message{Type: "kick", Peer: 1})
	if m := first.expect("closed"); m.Reason != "kicked" {
		t.Fatalf("kicked: %+v", m)
	}
	first.closed()
	// a player who's gone can't be signalled
	host.send(message{Type: "signal", Peer: 1, Data: "x"})
	if m := host.expect("error"); m.Peer != 1 {
		t.Fatalf("signalling a kicked player: %+v", m)
	}
	if hub.Count() != 1 {
		t.Fatalf("%d lobbies open", hub.Count())
	}
}

func TestBadHello(t *testing.T) {
	_, url := setup(t, Config{})
	host := dial(t, url+"/api/lobbies/new", message{Type: "join"})
	host.expect("error")
	host.closed()
	big := dial(t, url+"/api/lobbies/new", message{Type: "create", Seats: intp(100)})
	if m := big.expect("error"); m.Reason != reasonInvalid {
		t.Fatalf("too many seats: %+v", m)
	}
}

func TestInfoAndLimits(t *testing.T) {
	_, url := setup(t, Config{Limiter: limit.PerMinute(1, 3)})
	host := dial(t, url+"/api/lobbies/new", message{Type: "create", Password: "pw", Info: json.RawMessage(`{"a":1}`)})
	code := host.expect("created").Code
	httpURL := "http" + strings.TrimPrefix(url, "ws")

	res, err := http.Get(httpURL + "/api/lobbies/" + code)
	if err != nil {
		t.Fatal(err)
	}
	var info map[string]any
	json.NewDecoder(res.Body).Decode(&info)
	res.Body.Close()
	if res.StatusCode != http.StatusOK || info["password"] != true || info["code"] != code {
		t.Fatalf("info: %d %v", res.StatusCode, info)
	}
	if res, _ := http.Get(httpURL + "/api/lobbies/ZZZZZ"); res.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown lobby: %d", res.StatusCode)
	}
	// three requests so far (creating counts), out of a burst of three
	if res, _ := http.Get(httpURL + "/api/lobbies/" + code); res.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("past the limit: %d", res.StatusCode)
	}
}
