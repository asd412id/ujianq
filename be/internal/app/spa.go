package app

import (
	"io"
	"net/http"
	"path"
	"strings"
)

// Header cache mengikuti perilaku nginx.conf untuk build frontend CRA.
const (
	spaImmutableCacheControl = "public, max-age=31536000, immutable"
	spaDefaultCacheControl   = "public, max-age=3600"
	spaNoCacheControl        = "no-cache, no-store, must-revalidate"
)

// CSP untuk halaman admin yang dilayani langsung oleh server Go.
// Sama dengan nginx-security-headers.conf, ditambah Google Fonts yang dipakai index.html.
const spaContentSecurityPolicy = "default-src 'self'; " +
	"script-src 'self' 'unsafe-eval' https://static.cloudflareinsights.com; " +
	"script-src-elem 'self' https://static.cloudflareinsights.com; " +
	"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
	"style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
	"img-src 'self' data: blob:; " +
	"font-src 'self' https://fonts.gstatic.com; " +
	"connect-src 'self' https://cloudflareinsights.com; " +
	"media-src 'self' blob:; " +
	"base-uri 'self'; object-src 'none'; frame-ancestors 'none'"

var spaContentTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".htm":         "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json; charset=utf-8",
	".map":         "application/json; charset=utf-8",
	".txt":         "text/plain; charset=utf-8",
	".xml":         "application/xml; charset=utf-8",
	".svg":         "image/svg+xml",
	".png":         "image/png",
	".jpg":         "image/jpeg",
	".jpeg":        "image/jpeg",
	".gif":         "image/gif",
	".webp":        "image/webp",
	".ico":         "image/x-icon",
	".woff":        "font/woff",
	".woff2":       "font/woff2",
	".ttf":         "font/ttf",
	".eot":         "application/vnd.ms-fontobject",
	".wasm":        "application/wasm",
	".webmanifest": "application/manifest+json",
	".xlsx":        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".pdf":         "application/pdf",
}

var spaImmutableExts = map[string]bool{
	".js": true, ".css": true, ".png": true, ".jpg": true, ".jpeg": true,
	".gif": true, ".ico": true, ".svg": true, ".woff": true, ".woff2": true,
	".ttf": true, ".eot": true,
}

// spaSafePath mengubah URL path menjadi nama berkas relatif yang aman.
// Mengembalikan false untuk path yang tidak boleh dibaca dari disk.
func spaSafePath(urlPath string) (string, bool) {
	if urlPath == "" || urlPath == "/" {
		return "", false
	}
	name := strings.TrimPrefix(urlPath, "/")
	if name == "" || strings.ContainsAny(name, "\x00\\:") {
		return "", false
	}
	for _, seg := range strings.Split(name, "/") {
		if seg == ".." {
			return "", false
		}
	}
	clean := path.Clean("/" + name)
	clean = strings.TrimPrefix(clean, "/")
	if clean == "" || clean == "." || clean == ".." || strings.HasPrefix(clean, "../") {
		return "", false
	}
	for _, seg := range strings.Split(clean, "/") {
		if seg == ".." {
			return "", false
		}
	}
	return clean, true
}

func spaCacheControl(name string) string {
	lower := strings.ToLower(name)
	switch {
	case lower == "service-worker.js" || lower == "manifest.json":
		return spaNoCacheControl
	case strings.HasSuffix(lower, ".html") || strings.HasSuffix(lower, ".htm"):
		return spaDefaultCacheControl
	case strings.HasPrefix(lower, "templates/"):
		return spaDefaultCacheControl
	case spaImmutableExts[path.Ext(lower)]:
		return spaImmutableCacheControl
	default:
		return spaDefaultCacheControl
	}
}

func spaContentType(name string) string {
	if ct, ok := spaContentTypes[strings.ToLower(path.Ext(name))]; ok {
		return ct
	}
	return "application/octet-stream"
}

// spaFileHandler melayani hasil build frontend (termasuk fallback SPA ke
// index.html) untuk path yang tidak diawali /api/. Aset unggahan (/assets/)
// dilayani handler tersendiri yang lebih spesifik di ServeMux.
func spaFileHandler(root string) http.Handler {
	dir := http.Dir(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeError(w, http.StatusMethodNotAllowed, "Metode tidak diizinkan")
			return
		}
		reqPath := r.URL.Path
		if reqPath == "/api" || strings.HasPrefix(reqPath, "/api/") {
			writeError(w, http.StatusNotFound, "Data tidak ditemukan")
			return
		}
		w.Header().Set("Content-Security-Policy", spaContentSecurityPolicy)

		if name, ok := spaSafePath(reqPath); ok {
			if serveSPAFile(w, r, dir, name) {
				return
			}
		}
		serveSPAIndex(w, r, dir)
	})
}

func serveSPAFile(w http.ResponseWriter, r *http.Request, dir http.Dir, name string) bool {
	f, err := dir.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return false
	}
	rs, ok := f.(io.ReadSeeker)
	if !ok {
		return false
	}
	w.Header().Set("Content-Type", spaContentType(name))
	w.Header().Set("Cache-Control", spaCacheControl(name))
	http.ServeContent(w, r, path.Base(name), st.ModTime(), rs)
	return true
}

func serveSPAIndex(w http.ResponseWriter, r *http.Request, dir http.Dir) {
	if !serveSPAFile(w, r, dir, "index.html") {
		writeError(w, http.StatusNotFound, "Halaman admin tidak ditemukan")
	}
}
