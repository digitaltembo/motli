// Package shares saves things players share by a short id rather than as files. The server
// keeps two separate collections of them, each in a store of its own, under a path of its own:
//
//   - games (/api/games): game definitions, as their YAML, for others to open in their editor
//     and play as one of their own games
//   - sets (/api/sets): set games, puzzles written for a game (with its definition and
//     settings), played one after another, as the shared puzzles file core writes
//
// Each collection has the same routes, e.g. for games:
//
//	POST   /api/games              {"content":"…","title":"…"} → 201 {"id":"Q4MZ8TKX","token":"…",…}
//	GET    /api/games/{id}         → {"id","title","content","created","updated"}
//	GET    /api/games/{id}/raw     → just the content
//	PUT    /api/games/{id}         {"content":"…","title":"…"} with "Authorization: Bearer <token>"
//	DELETE /api/games/{id}         with "Authorization: Bearer <token>"
//
// The token comes back only when something is shared: it's what lets the sharer change it or
// take it down later, and only its hash is kept. Nothing can be listed, so a set game's
// puzzles are only seen by those given its id.
package shares

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/digitaltembo/motli/go/server/internal/ids"
	"github.com/digitaltembo/motli/go/server/internal/limit"
)

const (
	// IDLength is how many characters ids have
	IDLength = 8
	// maxContent is the most one share can hold
	maxContent = 256 << 10
	// maxTitle is the longest title, in bytes
	maxTitle = 200
)

// Share is one thing shared
type Share struct {
	ID      string    `json:"id"`
	Title   string    `json:"title"`
	Content string    `json:"content"`
	Created time.Time `json:"created"`
	Updated time.Time `json:"updated"`
	// TokenHash is the hash of the token that can change it, never shown
	TokenHash string `json:"tokenHash,omitempty"`
}

// public is a share without its token hash
func (s Share) public() Share {
	s.TokenHash = ""
	return s
}

// Checker makes sure content is what a store holds, giving a name for it (to title it by,
// if its sharer didn't)
type Checker func(content string) (name string, err error)

// Store keeps shares of one kind as JSON files in a directory, one to a file
type Store struct {
	dir   string
	max   int
	check Checker
	mu    sync.Mutex
	count int
}

var (
	// ErrNotFound is for an id nothing's shared under
	ErrNotFound = errors.New("nothing's shared with that id")
	// ErrForbidden is for changing a share without its token
	ErrForbidden = errors.New("that's not the token for this share")
	// ErrFull is for when the store holds as many shares as it can
	ErrFull = errors.New("no more can be shared for now")
)

// Open a store in a directory, made if need be, holding at most max shares that check
// accepts
func Open(dir string, max int, check Checker) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	files, err := filepath.Glob(filepath.Join(dir, "*.json"))
	if err != nil {
		return nil, err
	}
	return &Store{dir: dir, max: max, check: check, count: len(files)}, nil
}

func (s *Store) path(id string) string {
	return filepath.Join(s.dir, id+".json")
}

// Get a share by id
func (s *Store) Get(id string) (Share, error) {
	if !ids.Valid(id, IDLength) {
		return Share{}, ErrNotFound
	}
	data, err := os.ReadFile(s.path(id))
	if errors.Is(err, os.ErrNotExist) {
		return Share{}, ErrNotFound
	}
	if err != nil {
		return Share{}, err
	}
	var share Share
	err = json.Unmarshal(data, &share)
	return share, err
}

// write a share's file whole, so a crash never leaves half of one
func (s *Store) write(share Share) error {
	data, err := json.Marshal(share)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(s.dir, ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), s.path(share.ID))
}

// Create a share, giving it and the token for changing it later
func (s *Store) Create(title, content string) (Share, string, error) {
	title, err := s.tidy(title, content)
	if err != nil {
		return Share{}, "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.count >= s.max {
		return Share{}, "", ErrFull
	}
	now := time.Now().UTC()
	token := ids.Token()
	share := Share{Title: title, Content: content, Created: now, Updated: now, TokenHash: ids.Hash(token)}
	for {
		share.ID = ids.Code(IDLength)
		if _, err := os.Stat(s.path(share.ID)); errors.Is(err, os.ErrNotExist) {
			break
		}
	}
	if err := s.write(share); err != nil {
		return Share{}, "", err
	}
	s.count++
	return share, token, nil
}

// Update a share's content and title, with its token
func (s *Store) Update(id, token, title, content string) (Share, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	share, err := s.Get(id)
	if err != nil {
		return Share{}, err
	}
	if !ids.Matches(token, share.TokenHash) {
		return Share{}, ErrForbidden
	}
	if share.Title, err = s.tidy(title, content); err != nil {
		return Share{}, err
	}
	share.Content = content
	share.Updated = time.Now().UTC()
	return share, s.write(share)
}

// Delete a share, with its token
func (s *Store) Delete(id, token string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	share, err := s.Get(id)
	if err != nil {
		return err
	}
	if !ids.Matches(token, share.TokenHash) {
		return ErrForbidden
	}
	if err := os.Remove(s.path(id)); err != nil {
		return err
	}
	s.count--
	return nil
}

// invalid is content that isn't what it should be: the sharer's mistake, not the server's
type invalid struct{ error }

// tidy checks content is what the store holds, giving its title: the one given, or else
// the name the checker gives it
func (s *Store) tidy(title, content string) (string, error) {
	if len(content) > maxContent {
		return "", invalid{fmt.Errorf("that's too much to share: at most %d KB", maxContent>>10)}
	}
	name, err := s.check(content)
	if err != nil {
		return "", invalid{err}
	}
	title = strings.TrimSpace(title)
	if title == "" {
		title = name
	}
	if len(title) > maxTitle {
		return "", invalid{errors.New("that title is too long")}
	}
	return title, nil
}

// Handler serves a store over HTTP, under /api/<Path>
type Handler struct {
	Store *Store
	// Path the store is served under, e.g. games
	Path string
	// RawType is the content type the raw content is served as
	RawType string
	// Limiter limits how often a client can make, change or take down shares
	Limiter    *limit.Limiter
	TrustProxy bool
}

// Register adds the store's routes to a mux
func (h Handler) Register(mux *http.ServeMux) {
	base := "/api/" + h.Path
	mux.HandleFunc("POST "+base, h.create)
	mux.HandleFunc("GET "+base+"/{id}", h.get)
	mux.HandleFunc("GET "+base+"/{id}/raw", h.raw)
	mux.HandleFunc("PUT "+base+"/{id}", h.update)
	mux.HandleFunc("DELETE "+base+"/{id}", h.delete)
}

type body struct {
	Title   string `json:"title"`
	Content string `json:"content"`
}

func (h Handler) readBody(w http.ResponseWriter, r *http.Request) (body, bool) {
	var b body
	r.Body = http.MaxBytesReader(w, r.Body, maxContent+4<<10)
	if err := json.NewDecoder(r.Body).Decode(&b); err != nil {
		fail(w, http.StatusBadRequest, errors.New("expected JSON with a title and content"))
		return b, false
	}
	return b, true
}

func (h Handler) allowed(w http.ResponseWriter, r *http.Request) bool {
	if h.Limiter == nil || h.Limiter.Allow(limit.ClientIP(r, h.TrustProxy)) {
		return true
	}
	fail(w, http.StatusTooManyRequests, errors.New("too many requests: wait a minute and try again"))
	return false
}

func (h Handler) create(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	b, ok := h.readBody(w, r)
	if !ok {
		return
	}
	share, token, err := h.Store.Create(b.Title, b.Content)
	if err != nil {
		failWith(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		Share
		Token string `json:"token"`
	}{share.public(), token})
}

func (h Handler) get(w http.ResponseWriter, r *http.Request) {
	share, err := h.Store.Get(ids.Normalize(r.PathValue("id")))
	if err != nil {
		failWith(w, err)
		return
	}
	writeJSON(w, http.StatusOK, share.public())
}

func (h Handler) raw(w http.ResponseWriter, r *http.Request) {
	share, err := h.Store.Get(ids.Normalize(r.PathValue("id")))
	if err != nil {
		failWith(w, err)
		return
	}
	kind := h.RawType
	if kind == "" {
		kind = "text/plain; charset=utf-8"
	}
	w.Header().Set("Content-Type", kind)
	w.Write([]byte(share.Content))
}

func bearer(r *http.Request) string {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	return strings.TrimSpace(token)
}

func (h Handler) update(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	b, ok := h.readBody(w, r)
	if !ok {
		return
	}
	share, err := h.Store.Update(ids.Normalize(r.PathValue("id")), bearer(r), b.Title, b.Content)
	if err != nil {
		failWith(w, err)
		return
	}
	writeJSON(w, http.StatusOK, share.public())
}

func (h Handler) delete(w http.ResponseWriter, r *http.Request) {
	if !h.allowed(w, r) {
		return
	}
	if err := h.Store.Delete(ids.Normalize(r.PathValue("id")), bearer(r)); err != nil {
		failWith(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func failWith(w http.ResponseWriter, err error) {
	var bad invalid
	switch {
	case errors.As(err, &bad):
		fail(w, http.StatusUnprocessableEntity, err)
	case errors.Is(err, ErrNotFound):
		fail(w, http.StatusNotFound, err)
	case errors.Is(err, ErrForbidden):
		fail(w, http.StatusForbidden, err)
	case errors.Is(err, ErrFull):
		fail(w, http.StatusInsufficientStorage, err)
	default:
		fail(w, http.StatusInternalServerError, errors.New("something went wrong saving that"))
	}
}

func fail(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}
