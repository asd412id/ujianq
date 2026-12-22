package app

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/pesertas/ruangs", a.auth(a.role([]string{"OPERATOR"}, pesertaRuangsHandler(a))))
		mux.HandleFunc("GET /api/v1/pesertas/ruangs/{ruang}", a.auth(a.role([]string{"OPERATOR"}, pesertaByRuangHandler(a))))
		mux.HandleFunc("GET /api/v1/pesertas", a.auth(a.role([]string{"OPERATOR"}, pesertaListHandler(a))))
		mux.HandleFunc("POST /api/v1/pesertas", a.auth(a.role([]string{"OPERATOR"}, pesertaStoreHandler(a))))
		mux.HandleFunc("POST /api/v1/pesertas/import", a.auth(a.role([]string{"OPERATOR"}, pesertaImportHandler(a))))
		mux.HandleFunc("PATCH /api/v1/pesertas/reset", a.auth(a.role([]string{"OPERATOR"}, pesertaResetAllHandler(a))))
		mux.HandleFunc("GET /api/v1/pesertas/{id}", a.auth(a.role([]string{"OPERATOR"}, pesertaGetHandler(a))))
		mux.HandleFunc("PUT /api/v1/pesertas/{id}", a.auth(a.role([]string{"OPERATOR"}, pesertaStoreHandler(a))))
		mux.HandleFunc("DELETE /api/v1/pesertas/{id}", a.auth(a.role([]string{"OPERATOR"}, pesertaDeleteHandler(a))))
		mux.HandleFunc("PATCH /api/v1/pesertas/{id}/reset", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, pesertaResetHandler(a))))
	})
}

func pesertaListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		sid := currentSekolahID(r)
		where := `WHERE "sekolahId"=$1`
		args := []any{sid}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (name ILIKE $%d OR username ILIKE $%d OR COALESCE(ruang,'') ILIKE $%d)`, p, p, p)
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM pesertas `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,name,jk,username,COALESCE(ruang,''),COALESCE("sekolahId"::text,'') FROM pesertas `+where+` ORDER BY username ASC,name ASC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name, jk, username, ruang, sek string
			if rows.Scan(&id, &name, &jk, &username, &ruang, &sek) != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			datas = append(datas, map[string]any{"id": id, "name": name, "jk": jk, "username": username, "ruang": ruang, "sekolahId": sek})
		}
		writeJSON(w, 200, getPagingData(total, datas, page, size))
	}
}

func pesertaGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id, name, jk, username, ruang, sek string
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,jk,username,COALESCE(ruang,''),COALESCE("sekolahId"::text,'') FROM pesertas WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r)).Scan(&id, &name, &jk, &username, &ruang, &sek)
		if err != nil {
			writeJSON(w, 200, nil)
			return
		}
		writeJSON(w, 200, map[string]any{"id": id, "name": name, "jk": jk, "username": username, "ruang": ruang, "sekolahId": sek})
	}
}

func pesertaStoreHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name     *string `json:"name"`
			JK       *string `json:"jk"`
			Username *string `json:"username"`
			Password *string `json:"password"`
			Ruang    *string `json:"ruang"`
		}
		if err := a.readJSON(r, &body); err != nil {
			writeErr(w, err)
			return
		}
		name, username, password, ruang, jk := "", "", "", "", "L"
		if body.Name != nil {
			name = strings.TrimSpace(*body.Name)
		}
		if body.Username != nil {
			username = strings.TrimSpace(*body.Username)
		}
		if body.Password != nil {
			password = *body.Password
		}
		if body.Ruang != nil {
			ruang = strings.TrimSpace(*body.Ruang)
		}
		if body.JK != nil && *body.JK != "" {
			jk = *body.JK
		}
		var other string
		q := `SELECT id::text FROM pesertas WHERE username=$1 AND "sekolahId"=$2 AND ($3='' OR id<>NULLIF($3,'')::uuid)`
		err := a.DB.QueryRow(r.Context(), q, username, currentSekolahID(r), r.PathValue("id")).Scan(&other)
		if err == nil {
			writeError(w, 406, `Username "`+username+`" sudah digunakan`)
			return
		}
		if r.PathValue("id") == "" {
			if name == "" || username == "" || password == "" {
				writeError(w, 406, "Data yang dikirim tidak lengkap")
				return
			}
		} else if name == "" || username == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		if r.PathValue("id") == "" {
			hash, _ := bcrypt.GenerateFromPassword([]byte(password), 10)
			plain := a.Encrypt(password)
			_, err = a.DB.Exec(r.Context(), `INSERT INTO pesertas(id,name,jk,username,password,ruang,password_plain,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,now(),now())`, name, jk, username, string(hash), ruang, plain, currentSekolahID(r))
			if err != nil {
				if strings.Contains(err.Error(), "unique") {
					writeError(w, 406, `Username "`+username+`" sudah digunakan`)
					return
				}
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		} else {
			if password != "" {
				hash, _ := bcrypt.GenerateFromPassword([]byte(password), 10)
				plain := a.Encrypt(password)
				_, err = a.DB.Exec(r.Context(), `UPDATE pesertas SET name=$1,username=$2,ruang=$3,jk=$4,password=$5,password_plain=$6,token=NULL,"updatedAt"=now() WHERE id=$7 AND "sekolahId"=$8`, name, username, ruang, jk, string(hash), plain, r.PathValue("id"), currentSekolahID(r))
			} else {
				_, err = a.DB.Exec(r.Context(), `UPDATE pesertas SET name=$1,username=$2,ruang=$3,jk=$4,"updatedAt"=now() WHERE id=$5 AND "sekolahId"=$6`, name, username, ruang, jk, r.PathValue("id"), currentSekolahID(r))
			}
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func pesertaDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var rows int64
		if r.PathValue("id") == "all" {
			ruang := strings.TrimSpace(r.URL.Query().Get("ruang"))
			var err error
			if ruang != "" {
				result, e := a.DB.Exec(r.Context(), `DELETE FROM pesertas WHERE "sekolahId"=$1 AND ruang=$2`, currentSekolahID(r), ruang)
				err = e
				if e == nil {
					rows = result.RowsAffected()
				}
			} else {
				result, e := a.DB.Exec(r.Context(), `DELETE FROM pesertas WHERE "sekolahId"=$1`, currentSekolahID(r))
				err = e
				if e == nil {
					rows = result.RowsAffected()
				}
			}
			if err != nil {
				writeError(w, 500, "Data gagal dihapus")
				return
			}
		} else {
			result, e := a.DB.Exec(r.Context(), `DELETE FROM pesertas WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r))
			if e != nil {
				writeError(w, 500, "Data gagal dihapus")
				return
			}
			rows = result.RowsAffected()
		}
		if rows == 0 {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		writeError(w, 202, "Data berhasil dihapus")
	}
}

type pesertaImportRow struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	JK       string `json:"jk"`
	Password string `json:"password"`
	Ruang    string `json:"ruang"`
}

func pesertaImportHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var rows []pesertaImportRow
		if err := a.readJSON(r, &rows); err != nil {
			writeErr(w, err)
			return
		}
		valid := make([]pesertaImportRow, 0, len(rows))
		for _, v := range rows {
			v.Username = strings.TrimSpace(v.Username)
			v.Name = strings.TrimSpace(v.Name)
			v.Password = strings.TrimSpace(v.Password)
			if v.Username != "" && v.Name != "" && v.Password != "" {
				valid = append(valid, v)
			}
		}
		if len(valid) == 0 {
			if len(rows) == 0 {
				writeError(w, 200, "Tidak ada data yang diimpor")
			} else {
				writeError(w, 200, "Tidak ada data valid yang diimpor")
			}
			return
		}
		tx, err := a.DB.Begin(r.Context())
		if err != nil {
			writeError(w, 500, "Data gagal diimpor")
			return
		}
		defer tx.Rollback(r.Context())
		updated := make([]string, 0)
		for _, v := range valid {
			var id string
			err := tx.QueryRow(r.Context(), `SELECT id::text FROM pesertas WHERE username=$1 AND "sekolahId"=$2`, v.Username, currentSekolahID(r)).Scan(&id)
			jk := v.JK
			if jk == "" {
				jk = "L"
			}
			if err == nil {
				hash, _ := bcrypt.GenerateFromPassword([]byte(v.Password), 10)
				plain := a.Encrypt(v.Password)
				if _, e := tx.Exec(r.Context(), `UPDATE pesertas SET username=$1,name=$2,jk=$3,password=$4,password_plain=$5,ruang=$6,token=NULL,"updatedAt"=now() WHERE id=$7`, v.Username, v.Name, jk, string(hash), plain, v.Ruang, id); e != nil {
					writeError(w, 500, "Data gagal diimpor")
					return
				}
				updated = append(updated, id)
			} else {
				hash, _ := bcrypt.GenerateFromPassword([]byte(v.Password), 10)
				plain := a.Encrypt(v.Password)
				if _, e := tx.Exec(r.Context(), `INSERT INTO pesertas(id,name,jk,username,password,ruang,password_plain,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,now(),now())`, v.Name, jk, v.Username, string(hash), v.Ruang, plain, currentSekolahID(r)); e != nil {
					writeError(w, 500, "Data gagal diimpor")
					return
				}
			}
		}
		if err := tx.Commit(r.Context()); err != nil {
			writeError(w, 500, "Data gagal diimpor")
			return
		}
		for _, id := range updated {
			a.cacheDel(r.Context(), "auth:peserta:"+id)
			a.cacheSet(r.Context(), "auth:peserta:token:"+id, "__REVOKED__", 300)
		}
		writeError(w, 201, fmt.Sprintf("%d data berhasil diimpor", len(valid)))
	}
}

func pesertaRuangsHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, e := a.DB.Query(r.Context(), `SELECT DISTINCT ruang FROM pesertas WHERE "sekolahId"=$1 AND ruang IS NOT NULL AND ruang<>'' ORDER BY ruang ASC`, currentSekolahID(r))
		if e != nil {
			writeError(w, 500, "Gagal mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]string, 0)
		for rows.Next() {
			var s string
			if rows.Scan(&s) == nil {
				datas = append(datas, s)
			}
		}
		writeJSON(w, 200, datas)
	}
}
func pesertaByRuangHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rows, e := a.DB.Query(r.Context(), `SELECT id::text,name,jk,username,COALESCE(ruang,''),COALESCE(password_plain,''),COALESCE("sekolahId"::text,'') FROM pesertas WHERE ruang=$1 AND "sekolahId"=$2 ORDER BY username ASC,name ASC`, r.PathValue("ruang"), currentSekolahID(r))
		if e != nil {
			writeError(w, 500, "Gagal mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name, jk, username, ruang, plain, sek string
			if rows.Scan(&id, &name, &jk, &username, &ruang, &plain, &sek) == nil {
				datas = append(datas, map[string]any{"id": id, "name": name, "jk": jk, "username": username, "ruang": ruang, "password_plain": a.Decrypt(plain), "sekolahId": sek})
			}
		}
		writeJSON(w, 200, datas)
	}
}
func pesertaResetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var name string
		err := a.DB.QueryRow(r.Context(), `SELECT name FROM pesertas WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r)).Scan(&name)
		if err != nil {
			writeError(w, 404, "Data peserta tidak ditemukan")
			return
		}
		if _, err := a.DB.Exec(r.Context(), `UPDATE pesertas SET token=NULL,"updatedAt"=now() WHERE id=$1 AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r)); err != nil {
			writeError(w, 500, "Gagal mereset data")
			return
		}
		a.cacheDel(r.Context(), "auth:peserta:"+r.PathValue("id"))
		a.cacheSet(r.Context(), "auth:peserta:token:"+r.PathValue("id"), "__REVOKED__", 300)
		a.publishExamEvent(r.Context(), examEvent{Type: "peserta.reset", PesertaID: r.PathValue("id")})
		writeError(w, 202, "Data login "+name+" berhasil direset")
	}
}
func pesertaResetAllHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sid := currentSekolahID(r)
		rows, e := a.DB.Query(r.Context(), `SELECT id::text FROM pesertas WHERE "sekolahId"=$1`, sid)
		if e != nil {
			writeError(w, 500, "Gagal mereset data")
			return
		}
		ids := make([]string, 0)
		defer rows.Close()
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		a.DB.Exec(r.Context(), `UPDATE pesertas SET token=NULL,"updatedAt"=now() WHERE "sekolahId"=$1`, sid)
		for _, id := range ids {
			a.cacheDel(r.Context(), "auth:peserta:"+id)
			a.cacheSet(r.Context(), "auth:peserta:token:"+id, "__REVOKED__", 300)
		}
		a.publishExamEvent(r.Context(), examEvent{Type: "peserta.resetall"})
		writeError(w, 202, "Semua data login berhasil direset")
	}
}
