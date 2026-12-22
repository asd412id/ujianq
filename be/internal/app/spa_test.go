package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeTestFile(t *testing.T, root, rel, content string) {
	t.Helper()
	full := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func newTestFEDir(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	writeTestFile(t, root, "index.html", "<!doctype html><div id=root></div>")
	writeTestFile(t, root, "static/js/main.abc123.js", "console.log('ok')")
	writeTestFile(t, root, "static/css/main.abc123.css", "body{}")
	writeTestFile(t, root, "service-worker.js", "self.addEventListener('fetch',()=>{})")
	writeTestFile(t, root, "manifest.json", `{"name":"UjianQ"}`)
	writeTestFile(t, root, "favicon.ico", "ico")
	writeTestFile(t, root, "templates/format_soal.xlsx", "xlsx")
	return root
}

func TestSPAServesIndexAtRoot(t *testing.T) {
	root := newTestFEDir(t)
	h := spaFileHandler(root)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `id=root`) {
		t.Fatalf("body = %q, want index.html", rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
		t.Fatalf("Content-Type = %q", got)
	}
	if got := rec.Header().Get("Content-Security-Policy"); got == "" {
		t.Fatal("CSP header missing")
	}
	if got := rec.Header().Get("Cache-Control"); got != spaDefaultCacheControl {
		t.Fatalf("Cache-Control = %q, want %q", got, spaDefaultCacheControl)
	}
}

func TestSPAStaticAssetCacheHeaders(t *testing.T) {
	root := newTestFEDir(t)
	h := spaFileHandler(root)

	cases := []struct {
		path        string
		contentType string
		cache       string
	}{
		{"/static/js/main.abc123.js", "text/javascript; charset=utf-8", spaImmutableCacheControl},
		{"/static/css/main.abc123.css", "text/css; charset=utf-8", spaImmutableCacheControl},
		{"/favicon.ico", "image/x-icon", spaImmutableCacheControl},
		{"/service-worker.js", "text/javascript; charset=utf-8", spaNoCacheControl},
		{"/manifest.json", "application/json; charset=utf-8", spaNoCacheControl},
		{"/templates/format_soal.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", spaDefaultCacheControl},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, c.path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: status = %d, want 200", c.path, rec.Code)
			continue
		}
		if got := rec.Header().Get("Content-Type"); got != c.contentType {
			t.Errorf("%s: Content-Type = %q, want %q", c.path, got, c.contentType)
		}
		if got := rec.Header().Get("Cache-Control"); got != c.cache {
			t.Errorf("%s: Cache-Control = %q, want %q", c.path, got, c.cache)
		}
	}
}

func TestSPAFallbackToIndex(t *testing.T) {
	root := newTestFEDir(t)
	h := spaFileHandler(root)

	for _, p := range []string{"/dashboard", "/jadwal/123/edit", "/static/js/missing.js"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status = %d, want 200", p, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), `id=root`) {
			t.Fatalf("%s: body = %q, want index.html", p, rec.Body.String())
		}
	}
}

func TestSPAUnknownAPIReturnsJSON404(t *testing.T) {
	root := newTestFEDir(t)
	h := spaFileHandler(root)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/does-not-exist", nil))

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("body not JSON: %q", rec.Body.String())
	}
	if body["message"] == "" {
		t.Fatalf("body = %v, want message", body)
	}
}

func TestSPAMethodNotAllowed(t *testing.T) {
	root := newTestFEDir(t)
	h := spaFileHandler(root)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, want 405", rec.Code)
	}
	if got := rec.Header().Get("Allow"); got != "GET, HEAD" {
		t.Fatalf("Allow = %q", got)
	}
}

func TestSPAMissingIndexReturns404(t *testing.T) {
	root := t.TempDir()
	h := spaFileHandler(root)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/dashboard", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", rec.Code)
	}
}

func TestSPARejectsUnsafePaths(t *testing.T) {
	root := t.TempDir()
	writeTestFile(t, filepath.Dir(root), "rahasia.txt", "jangan bocor")
	writeTestFile(t, root, "index.html", "index")
	h := spaFileHandler(root)

	evil := []string{
		"/../rahasia.txt",
		"/../../rahasia.txt",
		"/static/../../rahasia.txt",
		"/C:/Windows/win.ini",
		"/..%2f..%2frahasia.txt",
	}
	for _, p := range evil {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if strings.Contains(rec.Body.String(), "jangan bocor") {
			t.Fatalf("%s leaked file outside root", p)
		}
		if rec.Code != http.StatusOK && rec.Code != http.StatusNotFound {
			t.Fatalf("%s: unexpected status %d", p, rec.Code)
		}
	}
}

func TestSPASafePath(t *testing.T) {
	bad := []string{"", "/", "/..", "/../a", "/a/../../b", "/a\\b", "/a:b", "/a\x00b"}
	for _, p := range bad {
		if name, ok := spaSafePath(p); ok {
			t.Errorf("spaSafePath(%q) = %q, true; want false", p, name)
		}
	}
	good := map[string]string{
		"/index.html":            "index.html",
		"/static/js/main.abc.js": "static/js/main.abc.js",
		"/templates/a.xlsx":      "templates/a.xlsx",
		"/dashboard/":            "dashboard",
	}
	for p, want := range good {
		got, ok := spaSafePath(p)
		if !ok || got != want {
			t.Errorf("spaSafePath(%q) = %q, %v; want %q, true", p, got, ok, want)
		}
	}
}

func TestBuildHandlerServesSPAOnlyWhenConfigured(t *testing.T) {
	root := newTestFEDir(t)

	a := &App{Cfg: &Config{AppEnv: "development", AppFEPath: root}}
	h := a.BuildHandler()

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "id=root") {
		t.Fatalf("FE not served: status=%d body=%q", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/unknown", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("unknown API status = %d, want 404", rec.Code)
	}

	// Tanpa APP_FE_PATH backend tidak melayani halaman admin.
	aOff := &App{Cfg: &Config{AppEnv: "development"}}
	hOff := aOff.BuildHandler()
	rec = httptest.NewRecorder()
	hOff.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status without APP_FE_PATH = %d, want 404", rec.Code)
	}
}

func TestLoadConfigReadsAppFEPath(t *testing.T) {
	t.Setenv("APP_ENV", "development")
	t.Setenv("APP_FE_PATH", `C:\UjianQ\fe`)
	cfg, err := LoadConfig()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.AppFEPath != `C:\UjianQ\fe` {
		t.Fatalf("AppFEPath = %q", cfg.AppFEPath)
	}
}
