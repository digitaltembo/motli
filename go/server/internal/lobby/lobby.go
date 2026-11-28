// Package lobby lets players find each other by a short code (and, if the host likes, a
// password) instead of swapping long invite and reply codes by hand.
//
// A lobby is only a meeting place: games are still played peer to peer, over the WebRTC
// connections the host opens to each player. The host keeps a websocket open to its lobby,
// and each player who joins opens one too; the server passes the connection details (the
// same motli: invite and reply codes the terminals and browsers swap by hand) between them.
// Once everyone's connected, the host can close the lobby, and the server is out of it.
//
// The host's socket, at /api/lobbies/new:
//
//	→ {"type":"create","password":"…","info":{…},"seats":3}  password, info and seats optional
//	← {"type":"created","code":"K7QXM","ice":{…}}
//	← {"type":"peer","peer":1}                                a player joined
//	→ {"type":"signal","peer":1,"data":"motli:…"}             the invite code for them
//	← {"type":"signal","peer":1,"data":"motli:…"}             their reply
//	← {"type":"gone","peer":1}                                they left the lobby
//	→ {"type":"update","info":{…},"seats":2}                  either optional
//	→ {"type":"kick","peer":1}
//
// A player's socket, at /api/lobbies/{code}/join:
//
//	→ {"type":"join","password":"…"}
//	← {"type":"joined","peer":1,"info":{…},"ice":{…}}
//	← {"type":"error","reason":"password","message":"…"}      and the socket closes
//	← {"type":"signal","data":"motli:…"}                      the host's invite
//	→ {"type":"signal","data":"motli:…"}                      the reply
//	← {"type":"closed"}                                       the host closed the lobby
//
// info is anything the host likes players to see before joining (e.g. the game and its
// settings), and GET /api/lobbies/{code} shows it, with whether a password is needed.
package lobby

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/digitaltembo/motli/go/server/internal/ice"
	"github.com/digitaltembo/motli/go/server/internal/ids"
	"github.com/digitaltembo/motli/go/server/internal/limit"
)

const (
	// maxMessage is the most a socket will read at once; invite codes are a couple of KB
	maxMessage = 32 << 10
	// maxInfo is the most a host can say about its lobby
	maxInfo = 4 << 10
	// maxPassword is the longest password, in bytes
	maxPassword = 128
	// helloTimeout is how long a socket has to say what it's for
	helloTimeout = 10 * time.Second
	// writeTimeout is how long a message has to reach a socket before it's given up on
	writeTimeout = 10 * time.Second
	// pingEvery is how often sockets are checked, so lobbies whose host vanished close
	pingEvery = 30 * time.Second
	// queued is how many messages can wait for a slow socket before it's dropped
	queued = 32
)

// Config for a Hub
type Config struct {
	// CodeLength is how many characters lobby codes have
	CodeLength int
	// MaxLobbies open at once
	MaxLobbies int
	// MaxPeers in a lobby at once, besides its host
	MaxPeers int
	// Ice gives the ICE servers for someone connecting with a request, if any
	Ice func(r *http.Request) *ice.Servers
	// Limiter limits how often a client can open, join or look up lobbies, so codes and
	// passwords can't be guessed by trying them all
	Limiter    *limit.Limiter
	TrustProxy bool
}

// Hub holds every open lobby
type Hub struct {
	cfg     Config
	mu      sync.Mutex
	lobbies map[string]*lobby
}

type lobby struct {
	code     string
	password string // hashed, or empty for none
	info     json.RawMessage
	seats    int
	host     *socket
	peers    map[int]*socket
	next     int
}

// message is every message, both ways; each type uses some of the fields
type message struct {
	Type     string          `json:"type"`
	Code     string          `json:"code,omitempty"`
	Password string          `json:"password,omitempty"`
	Info     json.RawMessage `json:"info,omitempty"`
	Seats    *int            `json:"seats,omitempty"`
	Peer     int             `json:"peer,omitempty"`
	Data     string          `json:"data,omitempty"`
	Ice      *ice.Servers    `json:"ice,omitempty"`
	Reason   string          `json:"reason,omitempty"`
	Message  string          `json:"message,omitempty"`
}

// Reasons a player can't join
const (
	reasonNotFound = "notFound"
	reasonPassword = "password"
	reasonFull     = "full"
	reasonBusy     = "busy"
	reasonInvalid  = "invalid"
)

var errNotFound = errors.New("there's no lobby with that code: check it, or ask the host for a new one")

func failure(reason, text string) message {
	return message{Type: "error", Reason: reason, Message: text}
}

// New makes a hub with no lobbies
func New(cfg Config) *Hub {
	if cfg.CodeLength == 0 {
		cfg.CodeLength = 5
	}
	if cfg.MaxLobbies == 0 {
		cfg.MaxLobbies = 10000
	}
	if cfg.MaxPeers == 0 {
		cfg.MaxPeers = 15
	}
	if cfg.Limiter == nil {
		cfg.Limiter = limit.PerMinute(30, 15)
	}
	return &Hub{cfg: cfg, lobbies: map[string]*lobby{}}
}

// Register adds the hub's routes to a mux
func (h *Hub) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/lobbies/new", h.serveHost)
	mux.HandleFunc("GET /api/lobbies/{code}/join", h.serveJoin)
	mux.HandleFunc("GET /api/lobbies/{code}", h.serveInfo)
}

// Count of open lobbies
func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.lobbies)
}

func (h *Hub) allowed(w http.ResponseWriter, r *http.Request) bool {
	if h.cfg.Limiter.Allow(limit.ClientIP(r, h.cfg.TrustProxy)) {
		return true
	}
	writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many requests: wait a minute and try again"})
	return false
}

func (h *Hub) ice(r *http.Request) *ice.Servers {
	if h.cfg.Ice == nil {
		return nil
	}
	return h.cfg.Ice(r)
}

// serveInfo shows a lobby before joining it: what the host says of it, and whether it
// needs a password
func (h *Hub) serveInfo(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	code := ids.Normalize(r.PathValue("code"))
	h.mu.Lock()
	l := h.lobbies[code]
	var body map[string]any
	if l != nil {
		body = map[string]any{
			"code":     l.code,
			"info":     l.info,
			"password": l.password != "",
			"seats":    l.seats,
			"peers":    len(l.peers),
		}
	}
	h.mu.Unlock()
	if body == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": errNotFound.Error()})
		return
	}
	writeJSON(w, http.StatusOK, body)
}

// serveHost opens a lobby for as long as its host's socket stays open
func (h *Hub) serveHost(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	s, hello, ok := accept(w, r, "create")
	if !ok {
		return
	}
	defer s.close()
	if fail := h.checkCreate(hello); fail != nil {
		s.send(*fail)
		return
	}
	l, err := h.open(hello, s)
	if err != nil {
		s.send(failure(reasonBusy, err.Error()))
		return
	}
	defer h.shut(l)
	s.send(message{Type: "created", Code: l.code, Ice: h.ice(r)})
	s.read(r.Context(), func(m message) { h.fromHost(l, m) })
}

func (h *Hub) checkCreate(m message) *message {
	switch {
	case len(m.Info) > maxInfo:
		return ptr(failure(reasonInvalid, "the lobby's info is too long"))
	case len(m.Password) > maxPassword:
		return ptr(failure(reasonInvalid, "the password is too long"))
	case m.Seats != nil && (*m.Seats < 0 || *m.Seats > h.cfg.MaxPeers):
		return ptr(failure(reasonInvalid, "a lobby can't have that many seats"))
	}
	return nil
}

// open makes a lobby with a code no other open lobby has
func (h *Hub) open(m message, host *socket) (*lobby, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.lobbies) >= h.cfg.MaxLobbies {
		return nil, errors.New("there are too many lobbies open: try again later")
	}
	l := &lobby{host: host, info: m.Info, peers: map[int]*socket{}}
	if m.Password != "" {
		l.password = ids.Hash(m.Password)
	}
	if m.Seats != nil {
		l.seats = *m.Seats
	}
	for {
		l.code = ids.Code(h.cfg.CodeLength)
		if _, taken := h.lobbies[l.code]; !taken {
			break
		}
	}
	h.lobbies[l.code] = l
	return l, nil
}

// shut closes a lobby once its host has gone, sending everyone in it away
func (h *Hub) shut(l *lobby) {
	h.mu.Lock()
	delete(h.lobbies, l.code)
	peers := l.peers
	l.peers = map[int]*socket{}
	h.mu.Unlock()
	for _, p := range peers {
		p.send(message{Type: "closed"})
		p.close()
	}
}

func (h *Hub) fromHost(l *lobby, m message) {
	h.mu.Lock()
	defer h.mu.Unlock()
	switch m.Type {
	case "signal":
		if p := l.peers[m.Peer]; p != nil {
			p.send(message{Type: "signal", Data: m.Data})
		} else {
			l.host.send(message{Type: "error", Peer: m.Peer, Message: "that player has left"})
		}
	case "update":
		if fail := h.checkCreate(message{Info: m.Info, Seats: m.Seats}); fail != nil {
			l.host.send(*fail)
			return
		}
		if m.Info != nil {
			l.info = m.Info
		}
		if m.Seats != nil {
			l.seats = *m.Seats
		}
	case "kick":
		if p := l.peers[m.Peer]; p != nil {
			delete(l.peers, m.Peer)
			p.send(message{Type: "closed", Reason: "kicked"})
			p.close()
		}
	default:
		l.host.send(failure(reasonInvalid, "unknown message type "+m.Type))
	}
}

// serveJoin seats a player in a lobby, for as long as both their sockets stay open
func (h *Hub) serveJoin(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	code := ids.Normalize(r.PathValue("code"))
	s, hello, ok := accept(w, r, "join")
	if !ok {
		return
	}
	defer s.close()
	l, id, fail := h.enter(code, hello.Password, s)
	if fail != nil {
		s.send(*fail)
		return
	}
	defer h.leave(l, id)
	s.send(message{Type: "joined", Peer: id, Info: l.info, Ice: h.ice(r)})
	s.read(r.Context(), func(m message) {
		if m.Type != "signal" {
			s.send(failure(reasonInvalid, "unknown message type "+m.Type))
			return
		}
		h.mu.Lock()
		defer h.mu.Unlock()
		if l.peers[id] == s {
			l.host.send(message{Type: "signal", Peer: id, Data: m.Data})
		}
	})
}

func (h *Hub) enter(code, password string, s *socket) (*lobby, int, *message) {
	h.mu.Lock()
	defer h.mu.Unlock()
	l := h.lobbies[code]
	switch {
	case l == nil:
		return nil, 0, ptr(failure(reasonNotFound, errNotFound.Error()))
	case l.password != "" && !ids.Matches(password, l.password):
		if password == "" {
			return nil, 0, ptr(failure(reasonPassword, "this lobby needs a password"))
		}
		return nil, 0, ptr(failure(reasonPassword, "that's not the lobby's password"))
	case len(l.peers) >= h.cfg.MaxPeers || (l.seats > 0 && len(l.peers) >= l.seats):
		return nil, 0, ptr(failure(reasonFull, "this lobby is full"))
	}
	l.next++
	s.id = l.next
	l.peers[s.id] = s
	l.host.send(message{Type: "peer", Peer: s.id})
	return l, s.id, nil
}

func (h *Hub) leave(l *lobby, id int) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := l.peers[id]; ok {
		delete(l.peers, id)
		l.host.send(message{Type: "gone", Peer: id})
	}
}

// socket is one websocket: messages to it are queued, and written in turn
type socket struct {
	id   int
	ws   *websocket.Conn
	out  chan []byte
	done chan struct{}
	once sync.Once
}

// accept upgrades a request to a websocket, and reads its first message, which should be
// of the type wanted
func accept(w http.ResponseWriter, r *http.Request, want string) (*socket, message, bool) {
	// no cookies or other credentials ride on these sockets, so pages anywhere (the Tauri
	// apps, a dev server) can use them
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return nil, message{}, false
	}
	ws.SetReadLimit(maxMessage)
	s := &socket{ws: ws, out: make(chan []byte, queued), done: make(chan struct{})}
	go s.write()
	ctx, cancel := context.WithTimeout(r.Context(), helloTimeout)
	defer cancel()
	var hello message
	_, data, err := ws.Read(ctx)
	if err == nil {
		err = json.Unmarshal(data, &hello)
	}
	if err != nil || hello.Type != want {
		s.send(failure(reasonInvalid, "expected a "+want+" message"))
		s.close()
		return nil, message{}, false
	}
	return s, hello, true
}

// send queues a message, dropping the socket if it's too far behind to keep up
func (s *socket) send(m message) {
	data, _ := json.Marshal(m)
	select {
	case <-s.done:
	case s.out <- data:
	default:
		s.close()
	}
}

// close ends the socket, once whatever's queued has been written
func (s *socket) close() {
	s.once.Do(func() { close(s.done) })
}

func (s *socket) write() {
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	write := func(data []byte) bool {
		ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
		defer cancel()
		return s.ws.Write(ctx, websocket.MessageText, data) == nil
	}
	for {
		select {
		case data := <-s.out:
			if !write(data) {
				s.ws.CloseNow()
				return
			}
		case <-ping.C:
			ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
			err := s.ws.Ping(ctx)
			cancel()
			if err != nil {
				s.ws.CloseNow()
				return
			}
		case <-s.done:
			for {
				select {
				case data := <-s.out:
					if !write(data) {
						s.ws.CloseNow()
						return
					}
				default:
					s.ws.Close(websocket.StatusNormalClosure, "")
					return
				}
			}
		}
	}
}

// read passes on each message until the socket closes
func (s *socket) read(ctx context.Context, handle func(message)) {
	for {
		_, data, err := s.ws.Read(ctx)
		if err != nil {
			return
		}
		var m message
		if json.Unmarshal(data, &m) != nil {
			s.send(failure(reasonInvalid, "messages should be JSON"))
			continue
		}
		handle(m)
	}
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

func ptr[T any](v T) *T { return &v }
