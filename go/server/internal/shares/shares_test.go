package shares

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

// the fixtures are written by ts/core's own encodeSharedGame, and the built in WordGuess
func fixture(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile("testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestCheck(t *testing.T) {
	cases := []struct {
		name    string
		check   Checker
		content string
		title   string
		err     string
	}{
		{"definition", CheckDefinition, fixture(t, "wordguess.yaml"), "WordGuess", ""},
		{"definition as JSON", CheckDefinition, `{"schema":1,"id":"x","name":"X","description":"","turn":{}}`, "X", ""},
		{"set", CheckSet, fixture(t, "wordguess.set"), "WordGuess", ""},
		{"definition missing turn", CheckDefinition, "schema: 1\nid: x\nname: X\ndescription: d\n", "", "needs a turn"},
		{"not YAML", CheckDefinition, "{{{", "", "isn't readable"},
		{"a list", CheckDefinition, "- a\n- b\n", "", "isn't readable"},
		{"a set as a definition", CheckDefinition, fixture(t, "wordguess.set"), "", "isn't readable"},
		{"set without header", CheckSet, "hello", "", "isn't a motli shared puzzles file"},
		{"damaged set", CheckSet, setHeader + "\nAAAA\n", "", "damaged"},
		{"a definition as a set", CheckSet, fixture(t, "wordguess.yaml"), "", "isn't a motli"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			title, err := c.check(c.content)
			if c.err == "" {
				if err != nil || title != c.title {
					t.Fatalf("got %q, %v; want %q", title, err, c.title)
				}
			} else if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Fatalf("got error %v; want one about %q", err, c.err)
			}
		})
	}
}

// server serves games and sets, as the server does
func server(t *testing.T, max int) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	for path, check := range map[string]Checker{"games": CheckDefinition, "sets": CheckSet} {
		store, err := Open(t.TempDir(), max, check)
		if err != nil {
			t.Fatal(err)
		}
		Handler{Store: store, Path: path}.Register(mux)
	}
	s := httptest.NewServer(mux)
	t.Cleanup(s.Close)
	return s
}

func do(t *testing.T, method, url, token string, body any) (int, map[string]any) {
	t.Helper()
	var reader io.Reader
	if body != nil {
		data, _ := json.Marshal(body)
		reader = bytes.NewReader(data)
	}
	req, _ := http.NewRequest(method, url, reader)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

func TestShareLifecycle(t *testing.T) {
	s := server(t, 10)
	set := fixture(t, "wordguess.set")

	status, made := do(t, "POST", s.URL+"/api/sets", "", body{Content: set})
	if status != http.StatusCreated {
		t.Fatalf("create: %d %v", status, made)
	}
	id, token := made["id"].(string), made["token"].(string)
	if len(id) != IDLength || token == "" || made["title"] != "WordGuess" || made["tokenHash"] != nil {
		t.Fatalf("unexpected share %v", made)
	}

	// sets and games are kept apart
	if status, _ := do(t, "GET", s.URL+"/api/games/"+id, "", nil); status != http.StatusNotFound {
		t.Fatalf("a set found among the games: %d", status)
	}

	// ids can be typed in lower case
	status, got := do(t, "GET", s.URL+"/api/sets/"+strings.ToLower(id), "", nil)
	if status != http.StatusOK || got["content"] != set || got["token"] != nil || got["tokenHash"] != nil {
		t.Fatalf("get: %d %v", status, got)
	}
	res, _ := http.Get(s.URL + "/api/sets/" + id + "/raw")
	raw, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if string(raw) != set {
		t.Fatalf("raw: %q", raw)
	}

	update := body{Content: set, Title: "Week one"}
	if status, _ := do(t, "PUT", s.URL+"/api/sets/"+id, "wrong", update); status != http.StatusForbidden {
		t.Fatalf("update with the wrong token: %d", status)
	}
	if status, _ := do(t, "PUT", s.URL+"/api/sets/"+id, token, body{Content: "nope"}); status != http.StatusUnprocessableEntity {
		t.Fatalf("update with bad content: %d", status)
	}
	status, got = do(t, "PUT", s.URL+"/api/sets/"+id, token, update)
	if status != http.StatusOK || got["title"] != "Week one" {
		t.Fatalf("update: %d %v", status, got)
	}

	if status, _ := do(t, "DELETE", s.URL+"/api/sets/"+id, "", nil); status != http.StatusForbidden {
		t.Fatalf("delete without a token: %d", status)
	}
	if status, _ := do(t, "DELETE", s.URL+"/api/sets/"+id, token, nil); status != http.StatusNoContent {
		t.Fatalf("delete: %d", status)
	}
	if status, _ := do(t, "GET", s.URL+"/api/sets/"+id, "", nil); status != http.StatusNotFound {
		t.Fatalf("get after delete: %d", status)
	}
}

func TestShareRejects(t *testing.T) {
	s := server(t, 1)
	def := fixture(t, "wordguess.yaml")
	if status, _ := do(t, "POST", s.URL+"/api/sets", "", body{Content: def}); status != http.StatusUnprocessableEntity {
		t.Fatalf("a game shared as a set: %d", status)
	}
	if status, _ := do(t, "POST", s.URL+"/api/games", "", body{Content: fixture(t, "wordguess.set")}); status != http.StatusUnprocessableEntity {
		t.Fatalf("a set shared as a game: %d", status)
	}
	if status, _ := do(t, "POST", s.URL+"/api/games", "", body{Content: strings.Repeat("a", maxContent+1)}); status != http.StatusBadRequest && status != http.StatusUnprocessableEntity {
		t.Fatalf("too long: %d", status)
	}
	status, made := do(t, "POST", s.URL+"/api/games", "", body{Content: def})
	if status != http.StatusCreated || made["title"] != "WordGuess" {
		t.Fatalf("first: %d %v", status, made)
	}
	if status, _ := do(t, "POST", s.URL+"/api/games", "", body{Content: def}); status != http.StatusInsufficientStorage {
		t.Fatalf("past the most kept: %d", status)
	}
	// each kind has its own limit
	if status, _ := do(t, "POST", s.URL+"/api/sets", "", body{Content: fixture(t, "wordguess.set")}); status != http.StatusCreated {
		t.Fatalf("a set, with the games full: %d", status)
	}
	for _, id := range []string{"../../etc", "short", "lowercase-and-long"} {
		if status, _ := do(t, "GET", s.URL+"/api/games/"+id, "", nil); status != http.StatusNotFound {
			t.Fatalf("get %q: %d", id, status)
		}
	}
}
