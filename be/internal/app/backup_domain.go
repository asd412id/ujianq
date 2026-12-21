package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/sekolah/backup", a.auth(a.role([]string{"OPERATOR"}, func(w http.ResponseWriter, r *http.Request) { backupDomainBackup(a, w, r) })))
		mux.HandleFunc("POST /api/v1/sekolah/restore", a.auth(a.role([]string{"OPERATOR"}, func(w http.ResponseWriter, r *http.Request) { backupDomainRestore(a, w, r, "", false) })))
		mux.HandleFunc("GET /api/v1/sekolah/restore/{jobId}", a.auth(a.role([]string{"OPERATOR"}, func(w http.ResponseWriter, r *http.Request) { backupDomainStatus(a, w, r, false) })))
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs/{id}/backup", a.auth(a.role([]string{"SUPERADMIN"}, func(w http.ResponseWriter, r *http.Request) { backupDomainBackup(a, w, r) })))
		mux.HandleFunc("POST /api/v1/superadmin/sekolahs/{id}/restore", a.auth(a.role([]string{"SUPERADMIN"}, func(w http.ResponseWriter, r *http.Request) { backupDomainRestore(a, w, r, r.PathValue("id"), true) })))
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs/{id}/restore/{jobId}", a.auth(a.role([]string{"SUPERADMIN"}, func(w http.ResponseWriter, r *http.Request) { backupDomainStatus(a, w, r, true) })))
	})
}

func backupDomainBackup(a *App, w http.ResponseWriter, r *http.Request) {
	param := r.PathValue("id")
	sekolahID := currentSekolahID(r)
	if param != "" {
		sekolahID = param
	}
	include := backupParseInclude(r.URL.Query().Get("include"))
	payload, err := backupBuildPayload(r.Context(), a, sekolahID, include)
	if err != nil {
		writeErr(w, err)
		return
	}
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"backup-%s-%d.zip\"", sekolahID, time.Now().UnixMilli()))
	w.Header().Set("Content-Type", "application/zip")
	filename, err := backupCreateZip(r.Context(), a, payload, include, w)
	if err != nil {
		sendStatus(w, 500, "Gagal membuat backup")
		return
	}
	_ = filename
}

func backupDomainReadMeta(data []byte) (map[string]any, error) {
	v, err := backupReadDBMeta(strings.NewReader(string(data)))
	if err != nil {
		return nil, err
	}
	if v == nil {
		return nil, nil
	}
	meta, _ := v["meta"].(map[string]any)
	if meta == nil {
		return nil, nil
	}
	return meta, nil
}

func backupDomainRestore(a *App, w http.ResponseWriter, r *http.Request, paramOverride string, super bool) {
	filename, data, err := a.readUpload(r, "backup")
	if err != nil {
		if he, ok := err.(*HTTPError); ok && he.Status == 406 {
			writeError(w, 406, "File backup tidak ditemukan")
			return
		}
		writeErr(w, err)
		return
	}
	_ = filename
	meta, err := backupDomainReadMeta(data)
	if err != nil {
		meta = nil
	}
	from, _ := meta["sekolahId"].(string)
	var body struct {
		Mode                   string `json:"mode"`
		Include                string `json:"include"`
		AllowDifferentSchoolId any    `json:"allowDifferentSchoolId"`
	}
	if r.MultipartForm != nil {
		body.Mode = r.FormValue("mode")
		body.Include = r.FormValue("include")
		body.AllowDifferentSchoolId = r.FormValue("allowDifferentSchoolId")
	}
	// Override lintas sekolah hanya untuk SUPERADMIN; operator selalu terikat sekolahnya.
	allow := backupParseBool(body.AllowDifferentSchoolId) && super
	to := paramOverride
	if to == "" {
		to = currentSekolahID(r)
	}
	if from != "" && from != to && !allow {
		writeJSON(w, 406, map[string]any{"message": "Backup tidak sesuai sekolah", "fromSekolahId": from, "toSekolahId": to})
		return
	}
	tmpDir, err := backupWorkerRestoreTmpDir(a)
	if err != nil {
		writeError(w, 500, "Gagal mengirim restore ke antrian")
		return
	}
	baseName := fmt.Sprintf("restore-%d-%s.zip", time.Now().UnixNano(), backupWorkerRandomID()[:8])
	tmpFile := filepath.Join(tmpDir, baseName)
	if err := os.WriteFile(tmpFile, data, 0644); err != nil {
		writeError(w, 500, "Gagal mengirim restore ke antrian")
		return
	}
	job := &backupJob{ID: backupWorkerRandomID(), Name: "restore", State: "waiting", Progress: 0, SekolahID: to, ParamID: paramOverride, Mode: body.Mode, Include: body.Include, AllowDifferentSchool: allow, Super: super, BackupFilePath: tmpFile, BackupFileName: filename, CreatedAt: time.Now().UTC()}
	backupWorkerQueueJob(a, job)
	writeJSON(w, 202, map[string]any{"message": "Restore sedang diproses", "jobId": job.ID})
}

func backupDomainStatus(a *App, w http.ResponseWriter, r *http.Request, super bool) {
	id := r.PathValue("jobId")
	job := backupWorkerGetJob(id)
	if job == nil {
		sendStatus(w, 404, "Job tidak ditemukan")
		return
	}
	if !super && currentSekolahID(r) != job.SekolahID {
		sendStatus(w, 404, "Job tidak ditemukan")
		return
	}
	if super {
		target := r.PathValue("id")
		if job.ParamID != target && job.SekolahID != target {
			sendStatus(w, 404, "Job tidak ditemukan")
			return
		}
	}
	out := map[string]any{"jobId": job.ID, "state": job.State, "progress": job.Progress}
	if job.State == "completed" {
		out["result"] = job.Result
	} else if job.State == "failed" {
		out["error"] = job.Error
	}
	writeJSON(w, 200, out)
}

func backupDomainDecodeJSONBody(r *http.Request, dst any) error {
	dec := json.NewDecoder(io.LimitReader(r.Body, 10*1024*1024))
	return dec.Decode(dst)
}
