package app

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type sekolahStorageResponse struct {
	MaxStorageBytes  int64 `json:"maxStorageBytes"`
	StorageUsedBytes int64 `json:"storageUsedBytes"`
}

func sekolahFileSize(p string) int64 {
	st, err := os.Stat(p)
	if err == nil && st.Mode().IsRegular() {
		return st.Size()
	}
	return 0
}

func sekolahDirectorySize(p string) int64 {
	var n int64
	entries, err := os.ReadDir(p)
	if err != nil {
		return 0
	}
	for _, ent := range entries {
		q := filepath.Join(p, ent.Name())
		if ent.IsDir() {
			n += sekolahDirectorySize(q)
		} else if ent.Type().IsRegular() {
			if st, err := os.Stat(q); err == nil {
				n += st.Size()
			}
		}
	}
	return n
}

func sekolahGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil || u.SekolahID == nil {
			writeError(w, 406, "Sekolah tidak terkait dengan akun Anda")
			return
		}
		var id, name, optRaw, sid string
		var maxBytes, usedBytes int64
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,COALESCE(opt,''),"maxStorageBytes","storageUsedBytes" FROM sekolahs WHERE id=$1`, *u.SekolahID).Scan(&id, &name, &optRaw, &maxBytes, &usedBytes)
		if err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		var opt any
		if optRaw != "" {
			_ = json.Unmarshal([]byte(optRaw), &opt)
		}
		sid = id
		writeJSON(w, 200, map[string]any{"id": sid, "name": name, "opt": opt, "maxStorageBytes": maxBytes, "storageUsedBytes": usedBytes})
	}
}

type sekolahUpdateInput struct {
	Name string          `json:"name"`
	Opt  json.RawMessage `json:"opt"`
}

const sekolahKopMaxBytes = 2 * 1024 * 1024

var sekolahKopExtensions = map[string]string{
	".jpg":  "jpeg",
	".jpeg": "jpeg",
	".png":  "png",
}

// readSekolahUpdate menerima JSON (API) maupun multipart/form-data (form UI
// yang juga mengirim berkas kop sekolah).
func (a *App) readSekolahUpdate(r *http.Request, dst *sekolahUpdateInput) error {
	ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
	if !strings.HasPrefix(ct, "multipart/form-data") {
		return a.readJSON(r, dst)
	}
	maxBytes := a.Cfg.UploadMaxBytes
	if maxBytes <= 0 {
		maxBytes = 10 << 20
	}
	r.Body = http.MaxBytesReader(nil, r.Body, maxBytes)
	if err := r.ParseMultipartForm(maxBytes); err != nil {
		return &HTTPError{413, "Ukuran file melebihi batas"}
	}
	dst.Name = r.FormValue("name")
	if raw := strings.TrimSpace(r.FormValue("opt")); raw != "" {
		if !json.Valid([]byte(raw)) {
			return &HTTPError{406, "Format data pengaturan tidak valid"}
		}
		dst.Opt = json.RawMessage(raw)
	}
	return nil
}

func sekolahUpdateHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil || u.SekolahID == nil {
			writeError(w, 406, "Sekolah tidak terkait dengan akun Anda")
			return
		}
		var in sekolahUpdateInput
		if err := a.readSekolahUpdate(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Name) == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		var oldName, oldOptRaw string
		if err := a.DB.QueryRow(r.Context(), `SELECT name,COALESCE(opt,'') FROM sekolahs WHERE id=$1`, *u.SekolahID).Scan(&oldName, &oldOptRaw); err != nil {
			writeError(w, 406, "Data sekolah tidak ditemukan")
			return
		}
		var oldOpt map[string]any
		if oldOptRaw != "" {
			_ = json.Unmarshal([]byte(oldOptRaw), &oldOpt)
		}
		if oldOpt == nil {
			oldOpt = map[string]any{}
		}
		var jopt map[string]any
		if len(in.Opt) > 0 && string(in.Opt) != "null" {
			if err := json.Unmarshal(in.Opt, &jopt); err != nil || jopt == nil {
				writeError(w, 406, "Format data pengaturan tidak valid")
				return
			}
		} else {
			jopt = map[string]any{"opt": nil, "address": nil}
		}
		if kop, ok := oldOpt["kop"].(string); ok {
			jopt["kop"] = kop
		} else {
			jopt["kop"] = nil
		}

		var newKopPath, newKopFull, oldKopFull string
		var newKopSize, oldKopSize int64
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type"))), "multipart/form-data") {
			file, header, err := r.FormFile("kop")
			if err == nil {
				defer file.Close()
				if header.Size > sekolahKopMaxBytes {
					writeError(w, 406, "File kop tidak boleh lebih dari 2MB")
					return
				}
				ext := strings.ToLower(filepath.Ext(header.Filename))
				wantMagic, ok := sekolahKopExtensions[ext]
				if !ok {
					writeError(w, 406, "File kop hanya boleh berekstensi jpg, jpeg, atau png")
					return
				}
				dataKop, readErr := io.ReadAll(io.LimitReader(file, sekolahKopMaxBytes+1))
				if readErr != nil {
					writeError(w, 400, "File kop tidak dapat dibaca")
					return
				}
				if len(dataKop) == 0 {
					writeError(w, 406, "File kop tidak boleh kosong")
					return
				}
				if int64(len(dataKop)) > sekolahKopMaxBytes {
					writeError(w, 406, "File kop tidak boleh lebih dari 2MB")
					return
				}
				if docExtFromMagic(dataKop) != wantMagic {
					writeError(w, 406, "Tipe berkas kop tidak sesuai dengan isinya")
					return
				}
				if strings.TrimSpace(a.Cfg.AppAssetsPath) == "" {
					writeError(w, 500, "APP_ASSETS_PATH belum dikonfigurasi")
					return
				}
				assetsBase, absErr := filepath.Abs(filepath.Join(a.Cfg.AppAssetsPath, "assets"))
				if absErr != nil {
					writeError(w, 500, "Data gagal disimpan")
					return
				}
				kopDir := filepath.Join(assetsBase, "kop")
				if oldKop, ok := oldOpt["kop"].(string); ok && strings.HasPrefix(oldKop, "/assets/kop/") {
					p := filepath.Join(a.Cfg.AppAssetsPath, filepath.FromSlash(strings.TrimPrefix(oldKop, "/")))
					if a.Storage.IsWithin(kopDir, p) {
						if st, statErr := os.Stat(p); statErr == nil && st.Mode().IsRegular() {
							oldKopFull = p
							oldKopSize = st.Size()
						}
					}
				}
				if quotaErr := soalitemQuota(a, r, int64(len(dataKop)), oldKopSize); quotaErr != nil {
					writeError(w, 406, quotaErr.Error())
					return
				}
				if mkErr := os.MkdirAll(kopDir, 0755); mkErr != nil {
					writeError(w, 500, "Data gagal disimpan")
					return
				}
				newKopPath = "/assets/kop/" + backupWorkerRandomID() + ext
				newKopFull = filepath.Join(kopDir, filepath.Base(newKopPath))
				if writeErr := os.WriteFile(newKopFull, dataKop, 0644); writeErr != nil {
					writeError(w, 500, "Data gagal disimpan")
					return
				}
				newKopSize = int64(len(dataKop))
				jopt["kop"] = newKopPath
			}
		}

		optBytes, _ := json.Marshal(jopt)
		if _, err := a.DB.Exec(r.Context(), `UPDATE sekolahs SET name=$1,opt=$2,"updatedAt"=now() WHERE id=$3`, in.Name, string(optBytes), *u.SekolahID); err != nil {
			if newKopFull != "" {
				_ = os.Remove(newKopFull)
			}
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		if newKopFull != "" {
			if oldKopFull != "" && oldKopFull != newKopFull {
				_ = os.Remove(oldKopFull)
			}
			if delta := newKopSize - oldKopSize; delta != 0 {
				_ = a.Storage.ApplySekolahDelta(r.Context(), *u.SekolahID, delta)
			}
		}
		a.cacheDel(r.Context(), "dashboard:status:"+*u.SekolahID+":"+u.ID)
		a.cacheDel(r.Context(), "superadmin:stats")
		writeError(w, 202, "Data berhasil disimpan")
	}
}

func sekolahStatusHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil || u.SekolahID == nil {
			writeJSON(w, 200, map[string]any{"mapel": 0, "penilai": 0, "peserta": 0, "soal": 0, "jadwal": 0, "maxStorageBytes": 0, "storageUsedBytes": 0})
			return
		}
		key := "dashboard:status:" + *u.SekolahID + ":" + u.ID
		if raw, ok := a.cacheGet(r.Context(), key); ok {
			var cached map[string]any
			if json.Unmarshal(raw, &cached) == nil {
				writeJSON(w, 200, cached)
				return
			}
		}
		var maxBytes, usedBytes int64
		_ = a.DB.QueryRow(r.Context(), `SELECT "maxStorageBytes","storageUsedBytes" FROM sekolahs WHERE id=$1`, *u.SekolahID).Scan(&maxBytes, &usedBytes)
		var mapel, penilai, peserta int64
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM mapels WHERE "sekolahId"=$1`, *u.SekolahID).Scan(&mapel)
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE role='PENILAI' AND "sekolahId"=$1`, *u.SekolahID).Scan(&penilai)
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM pesertas WHERE "sekolahId"=$1`, *u.SekolahID).Scan(&peserta)
		var soal int64
		var jadwal int64
		if u.Role == "OPERATOR" || u.Role == "SUPERADMIN" {
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE k."sekolahId"=$1`, *u.SekolahID).Scan(&soal)
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE k."sekolahId"=$1`, *u.SekolahID).Scan(&jadwal)
		} else {
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE k."sekolahId"=$1 AND s."userId"=$2`, *u.SekolahID, u.ID).Scan(&soal)
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" JOIN user_jadwal uj ON uj."jadwalId"=j.id WHERE k."sekolahId"=$1 AND uj."userId"=$2`, *u.SekolahID, u.ID).Scan(&jadwal)
		}
		data := map[string]any{"mapel": mapel, "penilai": penilai, "peserta": peserta, "soal": soal, "jadwal": jadwal, "maxStorageBytes": maxBytes, "storageUsedBytes": usedBytes}
		a.cacheSet(r.Context(), key, data, 30)
		writeJSON(w, 200, data)
	}
}

var _ = io.EOF
var _ = time.Second

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/sekolah", a.auth(a.role([]string{"OPERATOR"}, sekolahGetHandler(a))))
		mux.HandleFunc("GET /api/v1/sekolah/{$}", a.auth(a.role([]string{"OPERATOR"}, sekolahGetHandler(a))))
		mux.HandleFunc("GET /api/v1/sekolah/status", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, sekolahStatusHandler(a))))
		mux.HandleFunc("POST /api/v1/sekolah", a.auth(a.role([]string{"OPERATOR"}, sekolahUpdateHandler(a))))
		mux.HandleFunc("POST /api/v1/sekolah/{$}", a.auth(a.role([]string{"OPERATOR"}, sekolahUpdateHandler(a))))
	})
}
