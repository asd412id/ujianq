package app

import (
	"io"
	"net/http"
	"path"
	"regexp"
	"strings"
)

const assetCacheControl = "public, max-age=2592000"

var assetServedTypes = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
}

// assetPublicNameRe membatasi berkas yang boleh dilayani lewat /assets/:
// satu segmen direktori (id soal atau "kop") dan satu nama berkas gambar.
// Daftar direktori dan berkas non-gambar dijawab 404.
var assetPublicNameRe = regexp.MustCompile(`^[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)$`)

// assetFileHandler melayani aset unggahan tanpa membuka directory listing.
// Hanya GET/HEAD untuk berkas gambar dengan nama yang lolos assetPublicNameRe.
func assetFileHandler(root string) http.Handler {
	dir := http.Dir(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeError(w, http.StatusMethodNotAllowed, "Metode tidak diizinkan")
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/assets/")
		if !assetPublicNameRe.MatchString(name) {
			writeError(w, http.StatusNotFound, "Data tidak ditemukan")
			return
		}
		contentType := assetServedTypes[strings.ToLower(path.Ext(name))]
		if contentType == "" {
			writeError(w, http.StatusNotFound, "Data tidak ditemukan")
			return
		}
		f, err := dir.Open(name)
		if err != nil {
			writeError(w, http.StatusNotFound, "Data tidak ditemukan")
			return
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil || !st.Mode().IsRegular() {
			writeError(w, http.StatusNotFound, "Data tidak ditemukan")
			return
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", assetCacheControl)
		rs, ok := f.(io.ReadSeeker)
		if !ok {
			writeError(w, http.StatusInternalServerError, "Berkas tidak dapat dibaca")
			return
		}
		http.ServeContent(w, r, name, st.ModTime(), rs)
	})
}
