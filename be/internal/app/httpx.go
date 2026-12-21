package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

type HTTPError struct {
	Status  int
	Message string
}

func (e *HTTPError) Error() string { return e.Message }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func sendStatus(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"message": message})
}
func writeError(w http.ResponseWriter, status int, message string) { sendStatus(w, status, message) }
func writeErr(w http.ResponseWriter, err error) {
	var he *HTTPError
	if errors.As(err, &he) {
		writeError(w, he.Status, he.Message)
		return
	}
	writeError(w, 500, "Terjadi kesalahan pada server")
}

func parseLimit(s string, fallback int64) int64 {
	s = strings.TrimSpace(strings.ToLower(s))
	if s == "" {
		return fallback
	}
	if strings.HasSuffix(s, "mb") {
		var n float64
		fmt.Sscanf(s, "%fmb", &n)
		if n > 0 {
			return int64(n * 1024 * 1024)
		}
	}
	if strings.HasSuffix(s, "kb") {
		var n float64
		fmt.Sscanf(s, "%fkb", &n)
		if n > 0 {
			return int64(n * 1024)
		}
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err == nil && n > 0 {
		return n
	}
	return fallback
}

func readJSON(r *http.Request, dst any, maxBytes int64) error {
	if r.Body == nil {
		return &HTTPError{400, "Data tidak lengkap"}
	}
	ct := r.Header.Get("Content-Type")
	if strings.HasPrefix(ct, "application/json") {
		b, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
		if err != nil {
			return &HTTPError{400, "Data tidak dapat dibaca"}
		}
		if int64(len(b)) > maxBytes {
			return &HTTPError{413, "Ukuran data melebihi batas"}
		}
		if err := json.Unmarshal(b, dst); err != nil {
			return &HTTPError{400, "Format data tidak valid"}
		}
		return nil
	}
	if strings.HasPrefix(ct, "application/x-www-form-urlencoded") {
		b, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
		if err != nil {
			return &HTTPError{400, "Data tidak dapat dibaca"}
		}
		if int64(len(b)) > maxBytes {
			return &HTTPError{413, "Ukuran data melebihi batas"}
		}
		vals, err := url.ParseQuery(string(b))
		if err != nil {
			return &HTTPError{400, "Format data tidak valid"}
		}
		m := map[string]any{}
		for k, v := range vals {
			if len(v) > 0 {
				m[k] = v[0]
			}
		}
		b, _ = json.Marshal(m)
		if err = json.Unmarshal(b, dst); err != nil {
			return &HTTPError{400, "Format data tidak valid"}
		}
		return nil
	}
	return &HTTPError{400, "Content-Type tidak didukung"}
}

var soalItemWritePattern = regexp.MustCompile(`^/api/v1/soal-items/[^/]+(?:/import|/[^/]+)?/?$`)

func (a *App) readJSON(r *http.Request, dst any) error {
	limit := a.Cfg.BodyLimit
	if (r.Method == "POST" || r.Method == "PUT") && soalItemWritePattern.MatchString(r.URL.Path) {
		limit = a.Cfg.ImportBodyLimit
	}
	return readJSON(r, dst, parseLimit(limit, 10*1024*1024))
}

func readUpload(r *http.Request, field string, maxBytes int64) (filename string, data []byte, err error) {
	r.Body = http.MaxBytesReader(nil, r.Body, maxBytes)
	if err := r.ParseMultipartForm(maxBytes); err != nil {
		return "", nil, &HTTPError{413, "Ukuran file melebihi batas"}
	}
	var fh *multipart.FileHeader
	_, fh, err = r.FormFile(field)
	if err != nil {
		return "", nil, &HTTPError{400, "File tidak ditemukan"}
	}
	if fh.Size > maxBytes {
		return "", nil, &HTTPError{413, "Ukuran file melebihi batas"}
	}
	f, e := fh.Open()
	if e != nil {
		return "", nil, e
	}
	defer f.Close()
	b, e := io.ReadAll(io.LimitReader(f, maxBytes+1))
	if e != nil {
		return "", nil, e
	}
	if int64(len(b)) > maxBytes {
		return "", nil, &HTTPError{413, "Ukuran file melebihi batas"}
	}
	return fh.Filename, b, nil
}
func (a *App) readUpload(r *http.Request, field string) (string, []byte, error) {
	return readUpload(r, field, a.Cfg.UploadMaxBytes)
}

func parsePagination(r *http.Request) (int, int) {
	page, err := strconv.Atoi(r.URL.Query().Get("page"))
	if err != nil || page < 0 {
		page = 0
	}
	size, err := strconv.Atoi(r.URL.Query().Get("size"))
	if err != nil || size <= 0 {
		size = 10
	}
	return page, size
}
func getPagination(page, size any) (limit, offset int) {
	var p, s int
	fmt.Sscan(fmt.Sprint(page), &p)
	fmt.Sscan(fmt.Sprint(size), &s)
	max := 100
	if v := atoiEnvLocal("MAX_PAGE_SIZE", 100); v > 0 {
		max = v
	}
	if s <= 0 {
		s = 10
	}
	if max > 0 && s > max {
		s = max
	}
	if p < 0 {
		p = 0
	}
	return s, p * s
}
func atoiEnvLocal(k string, f int) int {
	v, err := strconv.Atoi(env(k, strconv.Itoa(f)))
	if err != nil {
		return f
	}
	return v
}
func getPagingData(total int64, rows any, page, limit int) map[string]any {
	if page < 0 {
		page = 0
	}
	if limit <= 0 {
		limit = 10
	}
	tp := int((total + int64(limit) - 1) / int64(limit))
	return map[string]any{"totalItems": total, "datas": rows, "totalPages": tp, "currentPage": page}
}
