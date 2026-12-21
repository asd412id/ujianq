package app

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestAssetFileHandlerServesOnlyImages(t *testing.T) {
	root := t.TempDir()
	png := testPNGBytes(t)
	mustWrite := func(rel string, data []byte) {
		t.Helper()
		p := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, data, 0644); err != nil {
			t.Fatal(err)
		}
	}
	mustWrite("soal-1/gambar.png", png)
	mustWrite("soal-1/rahasia.svg", []byte("<svg></svg>"))
	mustWrite("soal-1/data.xlsx", []byte("x"))
	mustWrite("kop/logo.png", png)
	mustWrite("bocor.png", png)

	h := assetFileHandler(root)
	do := func(method, target string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, target, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	rec := do(http.MethodGet, "/assets/soal-1/gambar.png")
	if rec.Code != http.StatusOK {
		t.Fatalf("gambar valid harus 200, dapat %d", rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); got != "image/png" {
		t.Fatalf("Content-Type salah: %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != assetCacheControl {
		t.Fatalf("Cache-Control salah: %q", got)
	}
	if !bytes.Equal(rec.Body.Bytes(), png) {
		t.Fatalf("isi berkas tidak sama")
	}

	if rec := do(http.MethodGet, "/assets/kop/logo.png"); rec.Code != http.StatusOK {
		t.Fatalf("logo kop harus 200, dapat %d", rec.Code)
	}

	rec = do(http.MethodHead, "/assets/soal-1/gambar.png")
	if rec.Code != http.StatusOK || rec.Body.Len() != 0 {
		t.Fatalf("HEAD harus 200 tanpa body: code=%d body=%d", rec.Code, rec.Body.Len())
	}

	for _, target := range []string{
		"/assets/soal-1/",
		"/assets/soal-1",
		"/assets/",
		"/assets/bocor.png",
		"/assets/soal-1/rahasia.svg",
		"/assets/soal-1/data.xlsx",
		"/assets/soal-1/tidak-ada.png",
		"/assets/../bocor.png",
		"/assets/soal-1/../bocor.png",
	} {
		if rec := do(http.MethodGet, target); rec.Code != http.StatusNotFound {
			t.Fatalf("GET %s harus 404, dapat %d", target, rec.Code)
		}
	}

	rec = do(http.MethodPost, "/assets/soal-1/gambar.png")
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST harus 405, dapat %d", rec.Code)
	}
	if got := rec.Header().Get("Allow"); got != "GET, HEAD" {
		t.Fatalf("Allow salah: %q", got)
	}
	if _, err := io.Copy(io.Discard, rec.Body); err != nil {
		t.Fatalf("body error: %v", err)
	}
}

func TestGCAssetFilesKeepsRefsAndRecentFiles(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	write := func(rel string, data []byte, age time.Duration) string {
		t.Helper()
		p := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, data, 0644); err != nil {
			t.Fatal(err)
		}
		ts := now.Add(-age)
		if err := os.Chtimes(p, ts, ts); err != nil {
			t.Fatal(err)
		}
		return p
	}
	keep := write("soal-1/terpakai.png", []byte("keep"), 5*time.Hour)
	orphan := write("soal-1/sampah.png", []byte("garbage"), 2*time.Hour)
	fresh := write("soal-1/baru.png", []byte("fresh"), time.Second)
	all := write("soal-2/semua.png", []byte("all-garbage"), 3*time.Hour)
	kopKeep := write("kop/logo.png", []byte("logo"), 5*time.Hour)
	kopOrphan := write("kop/lama.png", []byte("old-logo"), 3*time.Hour)
	sub := write("soal-1/sub/keep.txt", []byte("x"), 5*time.Hour)

	refs := map[string]bool{
		"/assets/soal-1/terpakai.png": true,
		"/assets/kop/logo.png":        true,
	}
	res, removed := gcAssetFiles(root, refs, time.Hour, now)

	if res.ScannedFiles != 6 {
		t.Fatalf("ScannedFiles salah: %d", res.ScannedFiles)
	}
	if res.RemovedFiles != 3 {
		t.Fatalf("RemovedFiles salah: %d", res.RemovedFiles)
	}
	if res.SkippedRecent != 1 {
		t.Fatalf("SkippedRecent salah: %d", res.SkippedRecent)
	}
	if res.RemovedDirs != 1 {
		t.Fatalf("RemovedDirs salah: %d", res.RemovedDirs)
	}
	if removed["soal-1"] != int64(len("garbage")) {
		t.Fatalf("delta soal-1 salah: %d", removed["soal-1"])
	}
	if removed["soal-2"] != int64(len("all-garbage")) {
		t.Fatalf("delta soal-2 salah: %d", removed["soal-2"])
	}
	if removed["kop"] != int64(len("old-logo")) {
		t.Fatalf("delta kop salah: %d", removed["kop"])
	}
	if res.RemovedBytes != int64(len("garbage")+len("all-garbage")+len("old-logo")) {
		t.Fatalf("RemovedBytes salah: %d", res.RemovedBytes)
	}
	for _, p := range []string{keep, fresh, kopKeep, sub} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("berkas seharusnya dipertahankan: %s (%v)", p, err)
		}
	}
	for _, p := range []string{orphan, all, kopOrphan, filepath.Join(root, "soal-2")} {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Fatalf("seharusnya sudah dihapus: %s (err=%v)", p, err)
		}
	}
}

func TestAssetFilenamesFromColumn(t *testing.T) {
	raw := `[{"filename":"/assets/s1/a.png"},{"filename":"../etc/passwd"},{"filename":"/assets/s1/b.svg"},{"filename":"/assets/kop/logo.jpg"}]`
	got := assetFilenamesFromColumn(&raw)
	want := []string{"/assets/s1/a.png", "/assets/kop/logo.jpg"}
	if len(got) != len(want) {
		t.Fatalf("jumlah referensi salah: %v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("referensi ke-%d salah: %q", i, got[i])
		}
	}
	if v := assetFilenamesFromColumn(nil); len(v) != 0 {
		t.Fatalf("nil seharusnya kosong: %v", v)
	}
	bad := `bukan json`
	if v := assetFilenamesFromColumn(&bad); len(v) != 0 {
		t.Fatalf("json rusak seharusnya kosong: %v", v)
	}
}
