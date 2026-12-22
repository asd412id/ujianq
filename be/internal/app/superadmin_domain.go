package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

type superadminSchoolRow struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	MaxStorageBytes  int64  `json:"maxStorageBytes"`
	StorageUsedBytes int64  `json:"storageUsedBytes"`
	OperatorCount    int64  `json:"operatorCount"`
	PenilaiCount     int64  `json:"penilaiCount"`
}

func superadminPagination(r *http.Request) (int, int) {
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 0 {
		page = 0
	}
	size, _ := strconv.Atoi(r.URL.Query().Get("size"))
	if size <= 0 {
		size = 10
	}
	limit, offset := getPagination(page, size)
	return limit, offset
}

func superadminStatsHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		const key = "superadmin:stats"
		if raw, ok := a.cacheGet(r.Context(), key); ok {
			var data map[string]any
			if json.Unmarshal(raw, &data) == nil {
				writeJSON(w, 200, data)
				return
			}
		}
		var sekolahCount, operatorCount, used, maxBytes int64
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM sekolahs`).Scan(&sekolahCount)
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE role='OPERATOR'`).Scan(&operatorCount)
		_ = a.DB.QueryRow(r.Context(), `SELECT COALESCE(sum("storageUsedBytes"),0) FROM sekolahs`).Scan(&used)
		_ = a.DB.QueryRow(r.Context(), `SELECT COALESCE(sum("maxStorageBytes"),0) FROM sekolahs`).Scan(&maxBytes)
		data := map[string]any{"sekolahCount": sekolahCount, "operatorCount": operatorCount, "totalStorageUsedBytes": used, "totalMaxStorageBytes": maxBytes}
		a.cacheSet(r.Context(), key, data, 60)
		writeJSON(w, 200, data)
	}
}

func superadminSchoolsListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 0 {
			page = 0
		}
		limit, offset := superadminPagination(r)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		where := ""
		args := []any{}
		if search != "" {
			args = append(args, "%"+search+"%")
			where = fmt.Sprintf(`WHERE s.name ILIKE $%d`, len(args))
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM sekolahs s `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT s.id::text,s.name,s."maxStorageBytes",s."storageUsedBytes",(SELECT count(*) FROM users u WHERE u."sekolahId"=s.id AND u.role='OPERATOR'),(SELECT count(*) FROM users u WHERE u."sekolahId"=s.id AND u.role='PENILAI') FROM sekolahs s `+where+` ORDER BY s.name ASC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]superadminSchoolRow, 0)
		for rows.Next() {
			var x superadminSchoolRow
			if err := rows.Scan(&x.ID, &x.Name, &x.MaxStorageBytes, &x.StorageUsedBytes, &x.OperatorCount, &x.PenilaiCount); err == nil {
				datas = append(datas, x)
			}
		}
		writeJSON(w, 200, getPagingData(total, datas, page, limit))
	}
}

func superadminSchoolsSelectHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
		if limit <= 0 {
			limit = 20
		}
		if limit > 50 {
			limit = 50
		}
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		where := ""
		args := []any{}
		if search != "" {
			args = append(args, "%"+search+"%")
			where = fmt.Sprintf(`WHERE name ILIKE $%d`, len(args))
		}
		qargs := append(append([]any{}, args...), limit)
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,name FROM sekolahs `+where+` ORDER BY name ASC LIMIT $`+strconv.Itoa(len(args)+1), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name string
			if rows.Scan(&id, &name) == nil {
				datas = append(datas, map[string]any{"id": id, "text": name})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func superadminSchoolGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		used, err := a.Storage.SyncSekolah(r.Context(), id)
		if err != nil {
			writeErr(w, err)
			return
		}
		var sid, name, optRaw string
		var maxBytes int64
		if err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,COALESCE(opt,''),"maxStorageBytes" FROM sekolahs WHERE id=$1`, id).Scan(&sid, &name, &optRaw, &maxBytes); err != nil {
			writeError(w, 404, "Data sekolah tidak ditemukan")
			return
		}
		var opt any
		if optRaw != "" {
			_ = json.Unmarshal([]byte(optRaw), &opt)
		}
		writeJSON(w, 200, map[string]any{"id": sid, "name": name, "opt": opt, "maxStorageBytes": maxBytes, "storageUsedBytes": used})
	}
}

func superadminSchoolSaveHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Name             string `json:"name"`
			MaxStorageBytes  *int64 `json:"maxStorageBytes"`
			OperatorName     string `json:"operatorName"`
			OperatorEmail    string `json:"operatorEmail"`
			OperatorPassword string `json:"operatorPassword"`
		}
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Name) == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		var maxBytes int64
		if in.MaxStorageBytes != nil && *in.MaxStorageBytes >= 0 {
			maxBytes = *in.MaxStorageBytes
		}
		id := r.PathValue("id")
		tx, err := a.DB.Begin(r.Context())
		if err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		if id != "" {
			tag, err := tx.Exec(r.Context(), `UPDATE sekolahs SET name=$1,"maxStorageBytes"=$2,"updatedAt"=now() WHERE id=$3`, in.Name, maxBytes, id)
			if err != nil || tag.RowsAffected() == 0 {
				_ = tx.Rollback(r.Context())
				writeError(w, 404, "Data sekolah tidak ditemukan")
				return
			}
		} else {
			var sid string
			if err := tx.QueryRow(r.Context(), `INSERT INTO sekolahs(id,name,"maxStorageBytes","storageUsedBytes","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,0,now(),now()) RETURNING id::text`, in.Name, maxBytes).Scan(&sid); err != nil {
				_ = tx.Rollback(r.Context())
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			if in.OperatorName != "" && in.OperatorEmail != "" && in.OperatorPassword != "" {
				hash, _ := bcrypt.GenerateFromPassword([]byte(in.OperatorPassword), 10)
				if _, err := tx.Exec(r.Context(), `INSERT INTO users(id,name,email,password,role,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,'OPERATOR',$4,now(),now())`, in.OperatorName, in.OperatorEmail, string(hash), sid); err != nil {
					_ = tx.Rollback(r.Context())
					writeError(w, 500, "Data gagal disimpan")
					return
				}
			}
		}
		if err := tx.Commit(r.Context()); err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		a.cacheDel(r.Context(), "superadmin:stats")
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func superadminSchoolDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		var exists bool
		if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM sekolahs WHERE id=$1)`, id).Scan(&exists); err != nil || !exists {
			writeError(w, 404, "Data sekolah tidak ditemukan")
			return
		}
		var optRaw string
		_ = a.DB.QueryRow(r.Context(), `SELECT opt FROM sekolahs WHERE id=$1`, id).Scan(&optRaw)
		var soals []string
		rows, _ := a.DB.Query(r.Context(), `SELECT q.id::text FROM soals q JOIN soal_kategories k ON k.id=q."soalKategoryId" WHERE k."sekolahId"=$1`, id)
		if rows != nil {
			defer rows.Close()
			for rows.Next() {
				var q string
				if rows.Scan(&q) == nil {
					soals = append(soals, q)
				}
			}
		}
		if _, err := a.DB.Exec(r.Context(), `DELETE FROM sekolahs WHERE id=$1`, id); err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		if a.Cfg.AppAssetsPath != "" {
			assets := filepath.Join(a.Cfg.AppAssetsPath, "assets")
			var opt map[string]any
			if json.Unmarshal([]byte(optRaw), &opt) == nil {
				if kop, ok := opt["kop"].(string); ok && strings.HasPrefix(kop, "/assets/kop/") {
					p := filepath.Join(a.Cfg.AppAssetsPath, filepath.FromSlash(kop[1:]))
					if a.Storage.IsWithin(filepath.Join(assets, "kop"), p) {
						_ = os.Remove(p)
					}
				}
			}
			for _, soalID := range soals {
				p := filepath.Join(assets, soalID)
				if a.Storage.IsWithin(assets, p) {
					_ = os.RemoveAll(p)
				}
			}
		}
		a.cacheDel(r.Context(), "superadmin:stats")
		writeError(w, 202, "Data berhasil dihapus")
	}
}

type superadminUserRow struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Email     string   `json:"email"`
	Role      string   `json:"role"`
	SekolahID *string  `json:"sekolahId,omitempty"`
	Sekolah   *Sekolah `json:"sekolah,omitempty"`
}

var superadminEmailPattern = authEmailPattern

func superadminUsersListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 0 {
			page = 0
		}
		limit, offset := superadminPagination(r)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		where := `WHERE u.role<>$1`
		args := []any{"SUPERADMIN"}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (u.name ILIKE $%d OR u.email ILIKE $%d OR s.name ILIKE $%d OR u.role ILIKE $%d)`, p, p, p, p)
		}
		var total int64
		_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" `+where, args...).Scan(&total)
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT u.id::text,u.name,u.email,u.role,COALESCE(u."sekolahId"::text,''),COALESCE(s.id::text,''),COALESCE(s.name,'') FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" `+where+` ORDER BY u.name ASC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]superadminUserRow, 0)
		for rows.Next() {
			var x superadminUserRow
			var sid, sname string
			if err := rows.Scan(&x.ID, &x.Name, &x.Email, &x.Role, &sid, &sid, &sname); err == nil {
				if sid != "" {
					x.SekolahID = &sid
					x.Sekolah = &Sekolah{ID: sid, Name: sname}
				}
				datas = append(datas, x)
			}
		}
		writeJSON(w, 200, getPagingData(total, datas, page, limit))
	}
}

type superadminUserInput struct {
	Name            string `json:"name"`
	Email           string `json:"email"`
	Role            string `json:"role"`
	SekolahID       string `json:"sekolahId"`
	Password        string `json:"password"`
	ConfirmPassword string `json:"confirm_password"`
}

func superadminUserSaveHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in superadminUserInput
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		id := r.PathValue("id")
		if id == "" {
			if in.Name == "" || in.Email == "" || in.Role == "" || in.Password == "" || in.ConfirmPassword == "" {
				writeError(w, 406, "Data yang dikirim tidak lengkap")
				return
			}
		} else if in.Name == "" || in.Email == "" || in.Role == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		if !superadminEmailPattern.MatchString(in.Email) {
			writeError(w, 406, "Email tidak valid")
			return
		}
		if in.Role != "OPERATOR" && in.Role != "PENILAI" {
			writeError(w, 406, "Role tidak valid")
			return
		}
		if in.Password != "" && in.Password != in.ConfirmPassword {
			writeError(w, 406, "Perulangan password tidak benar")
			return
		}
		var count int
		if id == "" {
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE email=$1`, in.Email).Scan(&count)
		} else {
			_ = a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE email=$1 AND id<>$2`, in.Email, id).Scan(&count)
		}
		if count > 0 {
			writeError(w, 406, `Email "`+in.Email+`" sudah digunakan`)
			return
		}
		var sid *string
		if strings.TrimSpace(in.SekolahID) != "" {
			var ok string
			if err := a.DB.QueryRow(r.Context(), `SELECT id::text FROM sekolahs WHERE id=$1`, in.SekolahID).Scan(&ok); err != nil {
				writeError(w, 406, "Sekolah tidak valid")
				return
			}
			sid = &ok
		}
		var userID string
		if id == "" {
			hash, _ := bcrypt.GenerateFromPassword([]byte(in.Password), 10)
			if err := a.DB.QueryRow(r.Context(), `INSERT INTO users(id,name,email,password,role,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,now(),now()) RETURNING id::text`, in.Name, in.Email, string(hash), in.Role, sid).Scan(&userID); err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		} else {
			var role string
			if err := a.DB.QueryRow(r.Context(), `SELECT role FROM users WHERE id=$1`, id).Scan(&role); err != nil {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			if role == "SUPERADMIN" {
				writeError(w, 406, "Tidak dapat mengubah user superadmin")
				return
			}
			var err error
			if in.Password != "" {
				hash, _ := bcrypt.GenerateFromPassword([]byte(in.Password), 10)
				_, err = a.DB.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,password=$3,role=$4,"sekolahId"=$5,"updatedAt"=now() WHERE id=$6`, in.Name, in.Email, string(hash), in.Role, sid, id)
			} else {
				_, err = a.DB.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,role=$3,"sekolahId"=$4,"updatedAt"=now() WHERE id=$5`, in.Name, in.Email, in.Role, sid, id)
			}
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			userID = id
			a.cacheDel(r.Context(), "auth:admin:"+id)
		}
		var x superadminUserRow
		var schoolSID, schoolName string
		_ = a.DB.QueryRow(r.Context(), `SELECT u.id::text,u.name,u.email,u.role,COALESCE(u."sekolahId"::text,''),COALESCE(s.name,'') FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" WHERE u.id=$1`, userID).Scan(&x.ID, &x.Name, &x.Email, &x.Role, &schoolSID, &schoolName)
		if schoolSID != "" {
			x.SekolahID = &schoolSID
			x.Sekolah = &Sekolah{ID: schoolSID, Name: schoolName}
		}
		writeJSON(w, 201, map[string]any{"message": "Data berhasil disimpan", "data": x})
	}
}

func superadminUserDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		var role string
		if err := a.DB.QueryRow(r.Context(), `SELECT role FROM users WHERE id=$1`, id).Scan(&role); err != nil {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		if role == "SUPERADMIN" {
			writeError(w, 406, "Tidak dapat menghapus user superadmin")
			return
		}
		if _, err := a.DB.Exec(r.Context(), `DELETE FROM users WHERE id=$1`, id); err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		a.cacheDel(r.Context(), "auth:admin:"+id)
		writeJSON(w, 200, map[string]any{"message": "Data berhasil dihapus"})
	}
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolsListHandler(a))))
		mux.HandleFunc("POST /api/v1/superadmin/sekolahs", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolSaveHandler(a))))
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs/select", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolsSelectHandler(a))))
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs/stats", a.auth(a.role([]string{"SUPERADMIN"}, superadminStatsHandler(a))))
		mux.HandleFunc("GET /api/v1/superadmin/sekolahs/{id}", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolGetHandler(a))))
		mux.HandleFunc("PUT /api/v1/superadmin/sekolahs/{id}", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolSaveHandler(a))))
		mux.HandleFunc("DELETE /api/v1/superadmin/sekolahs/{id}", a.auth(a.role([]string{"SUPERADMIN"}, superadminSchoolDeleteHandler(a))))

		mux.HandleFunc("GET /api/v1/superadmin/users", a.auth(a.role([]string{"SUPERADMIN"}, superadminUsersListHandler(a))))
		mux.HandleFunc("POST /api/v1/superadmin/users", a.auth(a.role([]string{"SUPERADMIN"}, superadminUserSaveHandler(a))))
		mux.HandleFunc("PUT /api/v1/superadmin/users/{id}", a.auth(a.role([]string{"SUPERADMIN"}, superadminUserSaveHandler(a))))
		mux.HandleFunc("DELETE /api/v1/superadmin/users/{id}", a.auth(a.role([]string{"SUPERADMIN"}, superadminUserDeleteHandler(a))))
	})
}
