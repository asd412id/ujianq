package app

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/soal-kategories", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, soalkatListHandler(a))))
		mux.HandleFunc("POST /api/v1/soal-kategories", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, soalkatStoreHandler(a))))
		mux.HandleFunc("GET /api/v1/soal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, soalkatGetHandler(a))))
		mux.HandleFunc("PUT /api/v1/soal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, soalkatStoreHandler(a))))
		mux.HandleFunc("DELETE /api/v1/soal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, soalkatDeleteHandler(a))))
	})
}

func soalkatListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		sid := currentSekolahID(r)
		where := `WHERE k."sekolahId"=$1`
		args := []any{sid}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (k.name ILIKE $%d OR COALESCE(k."desc",'') ILIKE $%d)`, p, p)
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM soal_kategories k `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT k.id::text,k.name,COALESCE(k."desc",''),k."createdAt",k."updatedAt",COALESCE(k."sekolahId"::text,''),(SELECT count(*) FROM soals s WHERE s."soalKategoryId"=k.id) FROM soal_kategories k `+where+` ORDER BY k."createdAt" DESC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name, desc, sek string
			var created, updated time.Time
			var count int64
			if rows.Scan(&id, &name, &desc, &created, &updated, &sek, &count) != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			datas = append(datas, map[string]any{"id": id, "name": name, "desc": desc, "createdAt": created, "updatedAt": updated, "sekolahId": sek, "soal_count": count})
		}
		writeJSON(w, 200, getPagingData(total, datas, page, size))
	}
}

func soalkatGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id, name, desc, sek string
		var created, updated time.Time
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,COALESCE("desc",''),"createdAt","updatedAt",COALESCE("sekolahId"::text,'') FROM soal_kategories WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r)).Scan(&id, &name, &desc, &created, &updated, &sek)
		if err != nil {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		writeJSON(w, 200, map[string]any{"id": id, "name": name, "desc": desc, "createdAt": created, "updatedAt": updated, "sekolahId": sek})
	}
}

func soalkatStoreHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name *string `json:"name"`
			Desc *string `json:"desc"`
		}
		if err := a.readJSON(r, &body); err != nil {
			writeErr(w, err)
			return
		}
		if body.Name == nil || strings.TrimSpace(*body.Name) == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		name := strings.TrimSpace(*body.Name)
		desc := ""
		if body.Desc != nil {
			desc = *body.Desc
		}
		sid := currentSekolahID(r)
		if id := r.PathValue("id"); id != "" {
			ct, err := a.DB.Exec(r.Context(), `UPDATE soal_kategories SET name=$1,"desc"=$2,"updatedAt"=now() WHERE id=$3 AND "sekolahId"=$4`, name, desc, id, sid)
			if err != nil || ct.RowsAffected() == 0 {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
		} else {
			if _, err := a.DB.Exec(r.Context(), `INSERT INTO soal_kategories(id,name,"desc","sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,now(),now())`, name, desc, sid); err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func soalkatDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		sid := currentSekolahID(r)
		rows, e := a.DB.Query(r.Context(), `SELECT s.id::text FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE s."soalKategoryId"=$1 AND k."sekolahId"=$2`, id, sid)
		dirs := make([]string, 0)
		if e == nil {
			defer rows.Close()
			base := strings.TrimSpace(a.Cfg.AppAssetsPath)
			for rows.Next() {
				var soalID string
				if rows.Scan(&soalID) == nil && base != "" {
					target := filepath.Join(base, "assets", soalID)
					assets := filepath.Join(base, "assets")
					rel, e := filepath.Rel(assets, target)
					if e == nil && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
						dirs = append(dirs, target)
					}
				}
			}
		}
		if _, err := a.DB.Exec(r.Context(), `DELETE FROM soal_kategories WHERE id=$1 AND "sekolahId"=$2`, id, sid); err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		var removed int64
		for _, dir := range dirs {
			size := dirSize(dir)
			if err := os.RemoveAll(dir); err == nil {
				removed += size
			}
		}
		if removed > 0 {
			_ = a.Storage.ApplySekolahDelta(r.Context(), sid, -removed)
		}
		writeError(w, 202, "Data berhasil dihapus")
	}
}
