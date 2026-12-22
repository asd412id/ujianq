package app

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

type User struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Email     string   `json:"email,omitempty"`
	Role      string   `json:"role"`
	SekolahID *string  `json:"sekolahId,omitempty"`
	IsPeserta bool     `json:"isPeserta,omitempty"`
	Ruang     string   `json:"ruang,omitempty"`
	JK        string   `json:"jk,omitempty"`
	Username  string   `json:"username,omitempty"`
	Sekolah   *Sekolah `json:"sekolah,omitempty"`
}
type Sekolah struct {
	ID   string          `json:"id"`
	Name string          `json:"name"`
	Opt  json.RawMessage `json:"opt,omitempty"`
}

type authContextKey string

const authUserKey authContextKey = "currentUser"
const authTokenKey authContextKey = "authToken"
const authSekolahKey authContextKey = "currentSekolah"

func currentUser(r *http.Request) *User { u, _ := r.Context().Value(authUserKey).(*User); return u }
func authToken(r *http.Request) string  { v, _ := r.Context().Value(authTokenKey).(string); return v }
func currentSekolah(r *http.Request) *Sekolah {
	s, _ := r.Context().Value(authSekolahKey).(*Sekolah)
	return s
}
func currentSekolahID(r *http.Request) string {
	if s := currentSekolah(r); s != nil {
		return s.ID
	}
	if u := currentUser(r); u != nil && u.SekolahID != nil {
		return *u.SekolahID
	}
	return ""
}
func isOperatorLike(u *User) bool {
	return u != nil && (u.Role == "OPERATOR" || u.Role == "SUPERADMIN")
}

func cookieReader(r *http.Request) string {
	c, e := r.Cookie("_token")
	if e != nil {
		return ""
	}
	return c.Value
}
func extractToken(r *http.Request) string {
	v := strings.TrimSpace(r.Header.Get("Authorization"))
	if v == "" {
		v = cookieReader(r)
	}
	if strings.HasPrefix(strings.ToLower(v), "bearer ") {
		v = strings.TrimSpace(v[7:])
	}
	return v
}
func (a *App) getLoginTimeoutMinutes() int {
	m := int(a.Cfg.LoginTimeout / time.Minute)
	if m <= 0 {
		return 1440
	}
	return m
}
func forwardedHTTPS(r *http.Request) bool {
	if r != nil && strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		return true
	}
	return r != nil && r.TLS != nil
}
func cookieSameSite(s string) http.SameSite {
	switch strings.ToLower(s) {
	case "strict":
		return http.SameSiteStrictMode
	case "none":
		return http.SameSiteNoneMode
	default:
		return http.SameSiteLaxMode
	}
}
func (a *App) setAuthCookie(w http.ResponseWriter, r *http.Request, token string, maxAge time.Duration) {
	secure := a.Cfg.CookieSecure || ((a.Cfg.AppEnv == "production") && forwardedHTTPS(r))
	http.SetCookie(w, &http.Cookie{Name: "_token", Value: token, MaxAge: int(maxAge / time.Second), Expires: time.Now().Add(maxAge), HttpOnly: true, Secure: secure, SameSite: cookieSameSite(a.Cfg.CookieSameSite), Path: "/"})
}
func (a *App) clearAuthCookie(w http.ResponseWriter, r *http.Request) {
	secure := a.Cfg.CookieSecure || ((a.Cfg.AppEnv == "production") && forwardedHTTPS(r))
	http.SetCookie(w, &http.Cookie{Name: "_token", Value: "", MaxAge: -1, Expires: time.Unix(1, 0), HttpOnly: true, Secure: secure, SameSite: cookieSameSite(a.Cfg.CookieSameSite), Path: "/"})
}

var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

var examEventsPathPattern = regexp.MustCompile(`^/api/v1/jadwals/[^/]+/[^/]+/events$`)

// superadminSekolahID resolves the active sekolah for a SUPERADMIN. EventSource
// cannot send custom headers, so the SSE exam events endpoint additionally
// accepts the sekolahId query parameter (GET only).
func superadminSekolahID(r *http.Request) string {
	if raw := strings.TrimSpace(r.Header.Get("X-Sekolah-ID")); raw != "" {
		return raw
	}
	if r.Method == http.MethodGet && examEventsPathPattern.MatchString(r.URL.Path) {
		return strings.TrimSpace(r.URL.Query().Get("sekolahId"))
	}
	return ""
}

func (a *App) auth(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := extractToken(r)
		url := r.URL.Path
		if token == "" {
			if r.Method == http.MethodGet && url == "/api/v1/check" {
				writeJSON(w, 200, nil)
				return
			}
			a.clearAuthCookie(w, r)
			writeError(w, 401, "Token tidak ada")
			return
		}
		claims := jwt.MapClaims{}
		parsed, err := jwt.ParseWithClaims(token, &claims, func(t *jwt.Token) (any, error) {
			if t.Method != jwt.SigningMethodHS256 {
				return nil, jwt.ErrSignatureInvalid
			}
			return []byte(a.Cfg.JWTSecret), nil
		})
		if err != nil || parsed == nil || !parsed.Valid {
			if cookieReader(r) != "" {
				a.clearAuthCookie(w, r)
			}
			if r.Method == http.MethodGet && url == "/api/v1/check" {
				writeJSON(w, 200, nil)
				return
			}
			writeError(w, 401, "Anda tidak memiliki akses")
			return
		}
		id, _ := claims["_id"].(string)
		typ, _ := claims["_type"].(string)
		if (typ != "admin" && typ != "peserta") || !uuidPattern.MatchString(id) {
			if cookieReader(r) != "" {
				a.clearAuthCookie(w, r)
			}
			writeError(w, 401, "Anda tidak memiliki akses")
			return
		}
		if typ == "admin" {
			raw, ok := a.cacheGet(r.Context(), "jwt:blocklist:"+token)
			if ok && len(raw) > 0 {
				if cookieReader(r) != "" {
					a.clearAuthCookie(w, r)
				}
				writeError(w, 401, "Token telah logout")
				return
			}
		}
		ctx := context.WithValue(r.Context(), authTokenKey, token)
		r = r.WithContext(ctx)
		cacheKey := `auth:` + typ + `:` + id
		var u *User
		if raw, ok := a.cacheGet(r.Context(), cacheKey); ok {
			var cached *User
			if json.Unmarshal(raw, &cached) == nil && cached != nil && cached.ID == id {
				u = cached
			}
		}
		if u == nil {
			var uID, uName, uEmail, uRole, uSekolahID string
			var uSekolahPtr *string
			if typ == "admin" {
				var sID, sName string
				var sOpt []byte
				err = a.DB.QueryRow(r.Context(), `SELECT u.id::text,u.name,u.email,u.role,COALESCE(u."sekolahId"::text,''),COALESCE(s.id::text,''),COALESCE(s.name,''),s.opt
					FROM users u LEFT JOIN sekolahs s ON s.id=u."sekolahId" WHERE u.id=$1`, id).Scan(&uID, &uName, &uEmail, &uRole, &uSekolahID, &sID, &sName, &sOpt)
				if err == nil && uSekolahID != "" {
					uSekolahPtr = &uSekolahID
				}
				u = &User{ID: uID, Name: uName, Email: uEmail, Role: uRole, SekolahID: uSekolahPtr}
				if err == nil && sID != "" {
					u.Sekolah = &Sekolah{ID: sID, Name: sName, Opt: sOpt}
				}
			} else {
				var uUsername, uRuang, uJK string
				err = a.DB.QueryRow(r.Context(), `SELECT id::text,name,username,COALESCE("sekolahId"::text,''),COALESCE(ruang,''),COALESCE(jk,'') FROM pesertas WHERE id=$1`, id).Scan(&uID, &uName, &uUsername, &uSekolahID, &uRuang, &uJK)
				if err == nil && uSekolahID != "" {
					uSekolahPtr = &uSekolahID
				}
				u = &User{ID: uID, Name: uName, Username: uUsername, Ruang: uRuang, JK: uJK, Role: "PESERTA", SekolahID: uSekolahPtr, IsPeserta: true}
			}
			if err != nil {
				if cookieReader(r) != "" {
					a.clearAuthCookie(w, r)
				}
				writeError(w, 401, "Anda tidak memiliki akses")
				return
			}
			a.cacheSet(r.Context(), cacheKey, u, 60)
		}
		if typ == "peserta" {
			u.IsPeserta = true
			fresh := ""
			if raw, ok := a.cacheGet(r.Context(), "auth:peserta:token:"+id); ok && len(raw) > 0 {
				_ = json.Unmarshal(raw, &fresh)
			}
			if fresh == "" {
				if err := a.DB.QueryRow(r.Context(), `SELECT token FROM pesertas WHERE id=$1`, id).Scan(&fresh); err == nil && fresh != "" {
					a.cacheSet(r.Context(), "auth:peserta:token:"+id, fresh, 60)
				}
			}
			claimToken, _ := claims["_token"].(string)
			if claimToken != fresh {
				if cookieReader(r) != "" {
					a.clearAuthCookie(w, r)
				}
				writeError(w, 401, "Anda sudah login di tempat lain")
				return
			}
		}
		ctx = context.WithValue(r.Context(), authUserKey, u)
		if typ == "admin" && u.Role == "SUPERADMIN" {
			isSuperNamespace := strings.HasPrefix(url, "/api/v1/superadmin")
			allow := isSuperNamespace || url == "/api/v1/users" || strings.HasPrefix(url, "/api/v1/users/") || url == "/api/v1/check" || url == "/api/v1/account" || strings.HasPrefix(url, "/api/v1/account/") || url == "/api/v1/logout" || url == "/api/v1/login" || url == "/api/v1/register"
			raw := superadminSekolahID(r)
			if raw != "" && !uuidPattern.MatchString(raw) {
				writeError(w, 406, "Format sekolah ID tidak valid")
				return
			}
			if !allow && raw == "" {
				writeError(w, 406, "Pilih sekolah terlebih dahulu")
				return
			}
			if raw != "" {
				var s Sekolah
				var opt json.RawMessage
				if err := a.DB.QueryRow(r.Context(), `SELECT id::text,name,opt FROM sekolahs WHERE id=$1`, raw).Scan(&s.ID, &s.Name, &opt); err != nil {
					writeError(w, 406, "Sekolah tidak valid")
					return
				}
				s.Opt = opt
				sid := raw
				u.SekolahID = &sid
				u.Sekolah = &s
				ctx = context.WithValue(ctx, authSekolahKey, &s)
			}
		}
		r = r.WithContext(ctx)
		h(w, r)
	}
}

func (a *App) role(roles []string, h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil {
			writeError(w, 401, "Unauthorized")
			return
		}
		if u.Role == "SUPERADMIN" {
			h(w, r)
			return
		}
		allowed := false
		for _, x := range roles {
			if x == u.Role {
				allowed = true
				break
			}
		}
		if !allowed {
			writeError(w, 403, "Anda tidak memiliki akses")
			return
		}
		if u.SekolahID == nil || *u.SekolahID == "" {
			writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
			return
		}
		h(w, r)
	}
}
func (a *App) pesertaOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil || !u.IsPeserta {
			writeError(w, 403, "Akses hanya untuk peserta ujian")
			return
		}
		h(w, r)
	}
}

func seedSuperadmin(ctx context.Context, a *App) error {
	var n int
	if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	if a.Cfg.SuperadminEmail == "" || a.Cfg.SuperadminPassword == "" {
		if a.Cfg.AppEnv != "production" {
			log.Printf("Skipping superadmin creation: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD required")
			return nil
		}
		return fmt.Errorf("SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD required")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(a.Cfg.SuperadminPassword), 10)
	if err != nil {
		return err
	}
	_, err = a.DB.Exec(ctx, `INSERT INTO users(id,name,email,password,role,"createdAt","updatedAt") VALUES(gen_random_uuid(),$1,$2,$3,'SUPERADMIN',now(),now())`, a.Cfg.SuperadminName, a.Cfg.SuperadminEmail, string(hash))
	if err == nil {
		log.Printf("Superadmin created")
	}
	return err
}
