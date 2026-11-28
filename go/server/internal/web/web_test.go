package web

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHandler(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>app"), 0o644)
	os.WriteFile(filepath.Join(dir, "assets", "main-abc123.js"), []byte("js"), 0o644)
	h := Handler(dir)

	cases := []struct {
		method, path string
		status       int
		body, cache  string
	}{
		{"GET", "/", 200, "app", "no-cache"},
		{"GET", "/lobby/K7QXM", 200, "app", "no-cache"},
		{"GET", "/assets/main-abc123.js", 200, "js", "immutable"},
		{"GET", "/assets/missing.js", 404, "", ""},
		{"GET", "/api/nothing", 404, "", ""},
		{"GET", "/../../etc/passwd", 400, "", ""},
		{"POST", "/", 405, "", ""},
	}
	for _, c := range cases {
		res := httptest.NewRecorder()
		h.ServeHTTP(res, httptest.NewRequest(c.method, c.path, nil))
		if res.Code != c.status || !strings.Contains(res.Body.String(), c.body) ||
			!strings.Contains(res.Header().Get("Cache-Control"), c.cache) {
			t.Errorf("%s %s: got %d %q (cache %q)", c.method, c.path, res.Code, res.Body, res.Header().Get("Cache-Control"))
		}
	}
}
