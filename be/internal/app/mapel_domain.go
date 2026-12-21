package app

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type mapelRecord struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Desc      *string `json:"desc,omitempty"`
	CreatedAt string  `json:"createdAt,omitempty"`
	UpdatedAt string  `json:"updatedAt,omitempty"`
	SekolahID *string `json:"sekolahId,omitempty"`
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/mapels", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, mapelListHandler(a))))
		mux.HandleFunc("POST /api/v1/mapels", a.auth(a.role([]string{"OPERATOR"}, mapelStoreHandler(a))))
		mux.HandleFunc("GET /api/v1/mapels/{id}", a.auth(a.role([]string{"OPERATOR"}, mapelGetHandler(a))))
		mux.HandleFunc("PUT /api/v1/mapels/{id}", a.auth(a.role([]string{"OPERATOR"}, mapelStoreHandler(a))))
		mux.HandleFunc("DELETE /api/v1/mapels/{id}", a.auth(a.role([]string{"OPERATOR"}, mapelDeleteHandler(a))))
	})
}

func mapelSekolahID(r *http.Request) string { return currentSekolahID(r) }

func mapelListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		sekolahID := mapelSekolahID(r)
		if sekolahID == "" {
			writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
			return
		}

		from := `FROM mapels m`
		where := `WHERE m."sekolahId"=$1`
		args := []any{sekolahID}
		if u := currentUser(r); u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			from += ` JOIN user_mapel um ON um."mapelId"=m.id`
			args = append(args, u.ID)
			where += fmt.Sprintf(` AND um."userId"=$%d`, len(args))
		}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (m.name ILIKE $%d OR COALESCE(m."desc", '') ILIKE $%d)`, p, p)
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(DISTINCT m.id) `+from+` `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}

		rowsQuery := `SELECT m.id::text,m.name,COALESCE(m."desc",''),m."createdAt",m."updatedAt",COALESCE(m."sekolahId"::text,'') ` + from + ` ` + where +
			` ORDER BY m.name ASC LIMIT $` + strconv.Itoa(len(args)+1) + ` OFFSET $` + strconv.Itoa(len(args)+2)
		rowArgs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), rowsQuery, rowArgs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name, desc, sid string
			var created, updated time.Time
			if err := rows.Scan(&id, &name, &desc, &created, &updated, &sid); err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			datas = append(datas, map[string]any{"id": id, "name": name, "desc": desc, "createdAt": created, "updatedAt": updated, "sekolahId": sid})
		}
		writeJSON(w, 200, getPagingData(total, datas, page, size))
	}
}

func mapelGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id, name, desc, sid string
		var created, updated time.Time
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,COALESCE("desc",''),"createdAt","updatedAt",COALESCE("sekolahId"::text,'') FROM mapels WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), mapelSekolahID(r)).Scan(&id, &name, &desc, &created, &updated, &sid)
		if err != nil {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		writeJSON(w, 200, map[string]any{"id": id, "name": name, "desc": desc, "createdAt": created, "updatedAt": updated, "sekolahId": sid})
	}
}

func mapelStoreHandler(a *App) http.HandlerFunc {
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
		if id := r.PathValue("id"); id != "" {
			ct, err := a.DB.Exec(r.Context(), `UPDATE mapels SET name=$1,"desc"=$2,"updatedAt"=now() WHERE id=$3 AND "sekolahId"=$4`, name, desc, id, mapelSekolahID(r))
			if err != nil || ct.RowsAffected() == 0 {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
		} else {
			if _, err := a.DB.Exec(r.Context(), `INSERT INTO mapels(id,name,"desc","sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,now(),now())`, name, desc, mapelSekolahID(r)); err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func mapelDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, err := a.DB.Exec(r.Context(), `DELETE FROM mapels WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), mapelSekolahID(r)); err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		writeError(w, 202, "Data berhasil dihapus")
	}
}
