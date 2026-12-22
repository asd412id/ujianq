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
		mux.HandleFunc("GET /api/v1/penilais", a.auth(a.role([]string{"OPERATOR"}, penilaiListHandler(a))))
		mux.HandleFunc("POST /api/v1/penilais", a.auth(a.role([]string{"OPERATOR"}, penilaiStoreHandler(a))))
		mux.HandleFunc("GET /api/v1/penilais/{id}", a.auth(a.role([]string{"OPERATOR"}, penilaiGetHandler(a))))
		mux.HandleFunc("PUT /api/v1/penilais/{id}", a.auth(a.role([]string{"OPERATOR"}, penilaiStoreHandler(a))))
		mux.HandleFunc("DELETE /api/v1/penilais/{id}", a.auth(a.role([]string{"OPERATOR"}, penilaiDeleteHandler(a))))
	})
}

func penilaiListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		sid := currentSekolahID(r)
		where := `WHERE u.role='PENILAI' AND u."sekolahId"=$1`
		args := []any{sid}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (u.name ILIKE $%d OR u.email ILIKE $%d)`, p, p)
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(DISTINCT u.id) FROM users u `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT u.id::text,u.name,u.email FROM users u `+where+` ORDER BY u.name ASC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		type penilaiRow struct{ ID, Name, Email string }
		list := make([]penilaiRow, 0)
		for rows.Next() {
			var x penilaiRow
			if err := rows.Scan(&x.ID, &x.Name, &x.Email); err != nil {
				rows.Close()
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			list = append(list, x)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		rows.Close()

		mapelsByUser := map[string][]map[string]any{}
		if len(list) > 0 {
			ids := make([]string, 0, len(list))
			for _, x := range list {
				ids = append(ids, x.ID)
			}
			mr, err := a.DB.Query(r.Context(), `SELECT um."userId"::text,m.id::text,m.name FROM user_mapel um JOIN mapels m ON m.id=um."mapelId" WHERE um."userId"=ANY($1::uuid[]) ORDER BY m.name ASC`, ids)
			if err == nil {
				for mr.Next() {
					var uid, mid, mname string
					if mr.Scan(&uid, &mid, &mname) == nil {
						mapelsByUser[uid] = append(mapelsByUser[uid], map[string]any{"id": mid, "text": mname})
					}
				}
				mr.Close()
			}
		}

		datas := make([]map[string]any, 0, len(list))
		for _, x := range list {
			mapels := mapelsByUser[x.ID]
			if mapels == nil {
				mapels = make([]map[string]any, 0)
			}
			datas = append(datas, map[string]any{"id": x.ID, "name": x.Name, "email": x.Email, "mapels": mapels})
		}
		writeJSON(w, 200, getPagingData(total, datas, page, size))
	}
}

func penilaiGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id, name, email string
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,email FROM users WHERE id=$1 AND role='PENILAI' AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r)).Scan(&id, &name, &email)
		if err != nil {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		mr, err := a.DB.Query(r.Context(), `SELECT m.id::text,m.name FROM user_mapel um JOIN mapels m ON m.id=um."mapelId" WHERE um."userId"=$1 ORDER BY m.name ASC`, id)
		mapels := make([]map[string]any, 0)
		if err == nil {
			defer mr.Close()
			for mr.Next() {
				var mid, mname string
				if mr.Scan(&mid, &mname) == nil {
					mapels = append(mapels, map[string]any{"id": mid, "text": mname})
				}
			}
		}
		writeJSON(w, 200, map[string]any{"id": id, "name": name, "email": email, "mapels": mapels})
	}
}

func penilaiStoreHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name     *string `json:"name"`
			Email    *string `json:"email"`
			Password *string `json:"password"`
			Confirm  *string `json:"confirm_password"`
			Mapels   []struct {
				ID string `json:"id"`
			} `json:"mapels"`
		}
		if err := a.readJSON(r, &body); err != nil {
			writeErr(w, err)
			return
		}
		name, email, password, confirm := "", "", "", ""
		if body.Name != nil {
			name = strings.TrimSpace(*body.Name)
		}
		if body.Email != nil {
			email = strings.TrimSpace(*body.Email)
		}
		if body.Password != nil {
			password = *body.Password
		}
		if body.Confirm != nil {
			confirm = *body.Confirm
		}
		var other string
		err := a.DB.QueryRow(r.Context(), `SELECT id::text FROM users WHERE email=$1 AND ($2='' OR id<>NULLIF($2,'')::uuid)`, email, r.PathValue("id")).Scan(&other)
		if err == nil {
			writeError(w, 406, `Email "`+email+`" sudah digunakan`)
			return
		}
		if password != "" && password != confirm {
			writeError(w, 406, "Perulangan password tidak benar")
			return
		}
		ids := make([]string, 0, len(body.Mapels))
		for _, m := range body.Mapels {
			if m.ID != "" {
				ids = append(ids, m.ID)
			}
		}
		if r.PathValue("id") == "" {
			if name == "" || email == "" || password == "" || len(ids) == 0 {
				writeError(w, 406, "Data yang dikirim tidak lengkap")
				return
			}
		} else if name == "" || email == "" || len(ids) == 0 {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}

		tx, err := a.DB.Begin(r.Context())
		if err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		defer tx.Rollback(r.Context())
		var id string
		if rid := r.PathValue("id"); rid != "" {
			var exists bool
			if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND role='PENILAI' AND "sekolahId"=$2)`, rid, currentSekolahID(r)).Scan(&exists); err != nil || !exists {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			if password != "" {
				hash, _ := bcrypt.GenerateFromPassword([]byte(password), 10)
				_, err = tx.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,password=$3,"updatedAt"=now() WHERE id=$4 AND "sekolahId"=$5`, name, email, string(hash), rid, currentSekolahID(r))
			} else {
				_, err = tx.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,"updatedAt"=now() WHERE id=$3 AND "sekolahId"=$4`, name, email, rid, currentSekolahID(r))
			}
			id = rid
		} else {
			hash, _ := bcrypt.GenerateFromPassword([]byte(password), 10)
			err = tx.QueryRow(r.Context(), `INSERT INTO users(id,name,email,password,role,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,'PENILAI',$4,now(),now()) RETURNING id::text`, name, email, string(hash), currentSekolahID(r)).Scan(&id)
		}
		if err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		if _, err := tx.Exec(r.Context(), `DELETE FROM user_mapel WHERE "userId"=$1`, id); err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		for _, mid := range ids {
			if _, err := tx.Exec(r.Context(), `INSERT INTO user_mapel("userId","mapelId") SELECT $1,$2 WHERE EXISTS (SELECT 1 FROM mapels m WHERE m.id=$2 AND m."sekolahId"=$3)`, id, mid, currentSekolahID(r)); err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		if err := tx.Commit(r.Context()); err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		a.cacheDel(r.Context(), "auth:admin:"+id)
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func penilaiDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ct, err := a.DB.Exec(r.Context(), `DELETE FROM users WHERE id=$1 AND role='PENILAI' AND "sekolahId"=$2`, r.PathValue("id"), currentSekolahID(r))
		if err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		if ct.RowsAffected() == 0 {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		a.cacheDel(r.Context(), "auth:admin:"+r.PathValue("id"))
		writeError(w, 202, "Data berhasil dihapus")
	}
}
