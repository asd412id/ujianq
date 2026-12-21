package app

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

type authUserResponse struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Email     string   `json:"email,omitempty"`
	Role      string   `json:"role"`
	SekolahID *string  `json:"sekolahId,omitempty"`
	Sekolah   *Sekolah `json:"sekolah,omitempty"`
}

var authEmailPattern = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

func authRandomToken(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return hex.EncodeToString([]byte(time.Now().String()))[:n]
	}
	const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
	for i, v := range b {
		b[i] = chars[int(v)%len(chars)]
	}
	return string(b)
}

func authPublicLoginUser(a *App, r *http.Request, username, password string) (*User, string, error) {
	var u User
	var hash, sid string
	var sidPtr *string
	if authEmailPattern.MatchString(username) {
		err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,email,password,role,COALESCE("sekolahId"::text,'') FROM users WHERE email=$1`, username).Scan(&u.ID, &u.Name, &u.Email, &hash, &u.Role, &sid)
		if err == nil {
			if sid != "" {
				sidPtr = &sid
			}
			u.SekolahID = sidPtr
			if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil {
				return &u, "admin", nil
			}
		}
	}

	var pesertaID, pesertaName, pesertaUsername, pesertaPassword, pesertaToken, pesertaSekolah, pesertaRuang, pesertaJK string
	err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,username,password,COALESCE(token,''),COALESCE("sekolahId"::text,''),COALESCE(ruang,''),COALESCE(jk,'') FROM pesertas WHERE username=$1`, username).Scan(&pesertaID, &pesertaName, &pesertaUsername, &pesertaPassword, &pesertaToken, &pesertaSekolah, &pesertaRuang, &pesertaJK)
	if err == nil {
		if bcrypt.CompareHashAndPassword([]byte(pesertaPassword), []byte(password)) == nil {
			if strings.TrimSpace(pesertaToken) != "" {
				return nil, "peserta", &HTTPError{401, "Anda sudah login di tempat lain"}
			}
			var psid *string
			if pesertaSekolah != "" {
				psid = &pesertaSekolah
			}
			return &User{ID: pesertaID, Name: pesertaName, Username: pesertaUsername, Ruang: pesertaRuang, JK: pesertaJK, Role: "PESERTA", SekolahID: psid, IsPeserta: true}, "peserta", nil
		}
	}
	return nil, "", &HTTPError{404, "Data login tidak ditemukan"}
}

func authLoginHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Username) == "" || strings.TrimSpace(in.Password) == "" {
			writeError(w, 404, "Data login tidak ditemukan")
			return
		}

		window := a.Cfg.LoginRateWindow
		if window <= 0 {
			window = time.Minute
		}
		maxAttempts := a.Cfg.LoginRateMax
		if maxAttempts <= 0 {
			maxAttempts = 5
		}
		key := "login:rate:" + strings.ToLower(strings.TrimSpace(in.Username))
		attempts := 0
		if raw, ok := a.cacheGet(r.Context(), key); ok {
			_ = json.Unmarshal(raw, &attempts)
		}
		if attempts >= maxAttempts {
			writeError(w, 429, "Terlalu banyak percobaan login")
			return
		}

		u, typ, err := authPublicLoginUser(a, r, in.Username, in.Password)
		if err != nil {
			attempts++
			a.cacheSet(r.Context(), key, attempts, int(window/time.Second))
			writeErr(w, err)
			return
		}
		a.cacheDel(r.Context(), key)

		var sessionToken string
		if typ == "peserta" {
			sessionToken = authRandomToken(40)
			if _, err := a.DB.Exec(r.Context(), `UPDATE pesertas SET token=$1,"updatedAt"=now() WHERE id=$2`, sessionToken, u.ID); err != nil {
				writeError(w, 500, "Gagal login")
				return
			}
			ttl := int(a.getLoginTimeoutMinutes() * 60)
			a.cacheSet(r.Context(), "auth:peserta:token:"+u.ID, sessionToken, ttl)
		}

		claims := jwt.MapClaims{
			"_id": u.ID, "_type": typ, "_token": sessionToken,
			"exp": time.Now().Add(a.Cfg.LoginTimeout).Unix(),
		}
		tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
		signed, err := tok.SignedString([]byte(a.Cfg.JWTSecret))
		if err != nil {
			writeError(w, 500, "Gagal login")
			return
		}
		a.setAuthCookie(w, r, signed, a.Cfg.LoginTimeout)
		writeJSON(w, 200, map[string]string{"message": "Login Berhasil"})
	}
}

func authRegisterHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Sekolah  string `json:"sekolah"`
			Name     string `json:"name"`
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.Email) == "" || strings.TrimSpace(in.Sekolah) == "" || strings.TrimSpace(in.Password) == "" {
			writeError(w, 406, "Data tidak lengkap")
			return
		}
		if !authEmailPattern.MatchString(in.Email) {
			writeError(w, 406, "Email tidak valid")
			return
		}
		var exists int
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE email=$1`, in.Email).Scan(&exists); err == nil && exists > 0 {
			writeError(w, 406, `Email "`+in.Email+`" sudah terdaftar sebelumnya`)
			return
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), 10)
		if err != nil {
			writeError(w, 500, "Gagal menyimpan data")
			return
		}
		tx, err := a.DB.Begin(r.Context())
		if err != nil {
			writeError(w, 500, "Gagal menyimpan data")
			return
		}
		var sid string
		if err := tx.QueryRow(r.Context(), `INSERT INTO sekolahs(id,name,"createdAt","updatedAt") VALUES(gen_random_uuid(),$1,now(),now()) RETURNING id::text`, in.Sekolah).Scan(&sid); err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO users(id,name,email,password,role,"sekolahId","createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,'OPERATOR',$4,now(),now())`, in.Name, in.Email, string(hash), sid)
		}
		if err != nil {
			_ = tx.Rollback(r.Context())
			writeError(w, 500, "Gagal menyimpan data")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			writeError(w, 500, "Gagal menyimpan data")
			return
		}
		writeJSON(w, 201, map[string]string{"message": "Data berhasil disimpan"})
	}
}

func authCheckHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, currentUser(r))
	}
}

func authAccountHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil {
			writeError(w, 401, "Unauthorized")
			return
		}
		var in struct {
			Name            string `json:"name"`
			Email           string `json:"email"`
			Password        string `json:"password"`
			ConfirmPassword string `json:"confirm_password"`
			CurrentPassword string `json:"current_password"`
		}
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.Email) == "" {
			writeError(w, 406, "Data tidak lengkap")
			return
		}
		if !authEmailPattern.MatchString(in.Email) {
			writeError(w, 406, "Format email tidak valid")
			return
		}
		if in.Password != "" {
			if in.CurrentPassword == "" {
				writeError(w, 406, "Password saat ini wajib diisi untuk mengubah data akun")
				return
			}
			var hash string
			if err := a.DB.QueryRow(r.Context(), `SELECT password FROM users WHERE id=$1`, u.ID).Scan(&hash); err != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(in.CurrentPassword)) != nil {
				writeError(w, 403, "Password saat ini tidak valid")
				return
			}
			if in.Password != in.ConfirmPassword {
				writeError(w, 406, "Perulangan password tidak sesuai")
				return
			}
		}
		var count int
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM users WHERE email=$1 AND id<>$2`, in.Email, u.ID).Scan(&count); err == nil && count > 0 {
			writeError(w, 406, `Email "`+in.Email+`" sudah terdaftar sebelumnya`)
			return
		}
		var err error
		if in.Password != "" {
			hash, _ := bcrypt.GenerateFromPassword([]byte(in.Password), 10)
			_, err = a.DB.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,password=$3,"updatedAt"=now() WHERE id=$4`, in.Name, in.Email, string(hash), u.ID)
		} else {
			_, err = a.DB.Exec(r.Context(), `UPDATE users SET name=$1,email=$2,"updatedAt"=now() WHERE id=$3`, in.Name, in.Email, u.ID)
		}
		if err != nil {
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		a.cacheDel(r.Context(), "auth:admin:"+u.ID)
		var sid, sekolahName string
		var opt []byte
		if u.SekolahID != nil {
			_ = a.DB.QueryRow(r.Context(), `SELECT id::text,name,opt FROM sekolahs WHERE id=$1`, *u.SekolahID).Scan(&sid, &sekolahName, &opt)
		}
		data := authUserResponse{ID: u.ID, Name: in.Name, Email: in.Email, Role: u.Role, SekolahID: u.SekolahID}
		if sid != "" {
			data.Sekolah = &Sekolah{ID: sid, Name: sekolahName, Opt: opt}
		}
		writeJSON(w, 201, map[string]any{"message": "Data berhasil disimpan", "data": data})
	}
}

func authUsersHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil {
			writeError(w, 401, "Unauthorized")
			return
		}
		var rows []authUserResponse
		var query string
		var args []any
		if u.Role == "SUPERADMIN" {
			query = `SELECT u.id::text,u.name,u.email,u.role,COALESCE(u."sekolahId"::text,''),COALESCE(s.name,''),s.opt FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" WHERE u.role<>$1 ORDER BY u.name ASC`
			args = []any{"SUPERADMIN"}
		} else {
			query = `SELECT u.id::text,u.name,u.email,u.role,COALESCE(u."sekolahId"::text,''),COALESCE(s.name,''),s.opt FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" WHERE u.role<>$1 AND u."sekolahId"=$2 ORDER BY u.name ASC`
			args = []any{"SUPERADMIN", u.SekolahID}
		}
		rs, err := a.DB.Query(r.Context(), query, args...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rs.Close()
		rows = make([]authUserResponse, 0)
		for rs.Next() {
			var x authUserResponse
			var sid, sname string
			var opt []byte
			if err := rs.Scan(&x.ID, &x.Name, &x.Email, &x.Role, &sid, &sname, &opt); err != nil {
				continue
			}
			if sid != "" {
				x.SekolahID = &sid
				x.Sekolah = &Sekolah{ID: sid, Name: sname, Opt: opt}
			}
			rows = append(rows, x)
		}
		writeJSON(w, 200, rows)
	}
}

func authLogoutHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u != nil && u.IsPeserta {
			_, _ = a.DB.Exec(r.Context(), `UPDATE pesertas SET token=NULL,"updatedAt"=now() WHERE id=$1`, u.ID)
			a.cacheDel(r.Context(), "auth:peserta:"+u.ID)
			a.cacheDel(r.Context(), "auth:peserta:token:"+u.ID)
		} else if u != nil {
			a.cacheDel(r.Context(), "auth:admin:"+u.ID)
			token := authToken(r)
			if token != "" {
				claims := jwt.MapClaims{}
				if parsed, err := jwt.ParseWithClaims(token, &claims, func(t *jwt.Token) (any, error) { return []byte(a.Cfg.JWTSecret), nil }); err == nil && parsed.Valid {
					if exp, ok := claims["exp"].(float64); ok {
						ttl := int(exp - float64(time.Now().Unix()))
						if ttl > 0 {
							a.cacheSet(r.Context(), "jwt:blocklist:"+token, 1, ttl)
						}
					}
				}
			}
		}
		a.clearAuthCookie(w, r)
		writeJSON(w, 200, map[string]any{"data": nil, "token": nil})
	}
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("POST /api/v1/login", authLoginHandler(a))
		mux.HandleFunc("GET /api/v1/check", a.auth(authCheckHandler(a)))
		mux.HandleFunc("PUT /api/v1/account", a.auth(authAccountHandler(a)))
		mux.HandleFunc("GET /api/v1/users", a.auth(a.role([]string{"OPERATOR", "SUPERADMIN"}, authUsersHandler(a))))
		if a.Cfg.AllowPublicRegister {
			mux.HandleFunc("POST /api/v1/register", authRegisterHandler(a))
		} else {
			mux.HandleFunc("POST /api/v1/register", a.auth(a.role([]string{"SUPERADMIN"}, authRegisterHandler(a))))
		}
		mux.HandleFunc("POST /api/v1/logout", a.auth(authLogoutHandler(a)))
	})
}
