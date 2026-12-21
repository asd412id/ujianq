package app

import (
	"net/http"
	"strconv"
	"strings"
)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/search/soal", a.auth(a.role([]string{"OPERATOR", "ADMIN", "PENILAI"}, searchSoalHandler(a))))
		mux.HandleFunc("GET /api/v1/search/soal/{jid}", a.auth(a.role([]string{"OPERATOR", "ADMIN", "PENILAI"}, searchSoalByJadwalHandler(a))))
		mux.HandleFunc("GET /api/v1/search/ruang", a.auth(a.role([]string{"OPERATOR", "ADMIN"}, searchRuangHandler(a))))
		mux.HandleFunc("GET /api/v1/search/mapel", a.auth(a.role([]string{"OPERATOR", "ADMIN", "PENILAI"}, searchMapelHandler(a))))
		mux.HandleFunc("GET /api/v1/search/penilai", a.auth(a.role([]string{"OPERATOR", "ADMIN"}, searchPenilaiHandler(a))))
		mux.HandleFunc("GET /api/v1/search/soal-kategori", a.auth(a.role([]string{"OPERATOR", "ADMIN", "PENILAI"}, searchSoalKategoriHandler(a))))
	})
}

func searchSanitize(raw string) string {
	value := strings.TrimSpace(raw)
	if len(value) > 200 {
		value = value[:200]
	}
	return value
}

func searchLimit(raw string) int {
	limit := 20
	if parsed, err := strconv.Atoi(strings.TrimSpace(raw)); err == nil && parsed > 0 {
		limit = parsed
	}
	if limit > 50 {
		limit = 50
	}
	return limit
}

func searchSoalHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		sekolahID := currentSekolahID(r)
		pattern := "%" + search + "%"

		query := `SELECT s.id::text,
			CASE WHEN COALESCE(s.desc,'')='' THEN s.name ELSE s.name || ' (' || s.desc || ')' END AS text
			FROM soals s
			JOIN mapels m ON m.id=s."mapelId"
			WHERE m."sekolahId"=$1::uuid
			AND (s.name ILIKE $2 OR COALESCE(s.desc,'') ILIKE $2 OR m.name ILIKE $2 OR COALESCE(m.desc,'') ILIKE $2)`
		args := []any{sekolahID, pattern}
		if u := currentUser(r); u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			query += ` AND s."userId"=$3::uuid`
			args = append(args, u.ID)
			query += ` ORDER BY s.name ASC LIMIT $4`
			args = append(args, limit)
		} else {
			query += ` ORDER BY s.name ASC LIMIT $3`
			args = append(args, limit)
		}

		rows, err := a.DB.Query(r.Context(), query, args...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, text string
			if err := rows.Scan(&id, &text); err == nil {
				datas = append(datas, map[string]any{"id": id, "text": text})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func searchSoalByJadwalHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		jid := r.PathValue("jid")
		sekolahID := currentSekolahID(r)
		pattern := "%" + search + "%"

		query := `SELECT s.id::text,
			CASE WHEN COALESCE(s.desc,'')='' THEN s.name ELSE s.name || ' (' || s.desc || ')' END AS text
			FROM soals s
			JOIN mapels m ON m.id=s."mapelId"
			WHERE m."sekolahId"=$1::uuid
			AND (s.name ILIKE $2 OR COALESCE(s.desc,'') ILIKE $2 OR m.name ILIKE $2 OR COALESCE(m.desc,'') ILIKE $2)`
		args := []any{sekolahID, pattern}

		var shouldFilter bool
		if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(
			SELECT 1 FROM soal_kategories sk
			JOIN jadwalkategori_soalkategori jsk ON jsk."soalKategoryId"=sk.id
			JOIN jadwal_kategories jk ON jk.id=jsk."jadwalKategoryId"
			WHERE jk.id=$1::uuid AND sk."sekolahId"=$2::uuid
		)`, jid, sekolahID).Scan(&shouldFilter); err == nil && shouldFilter {
			query += ` AND EXISTS (
				SELECT 1 FROM jadwalkategori_soalkategori jsk
				JOIN jadwal_kategories jk ON jk.id=jsk."jadwalKategoryId"
				WHERE jsk."soalKategoryId"=s."soalKategoryId" AND jk.id=$3::uuid
			)`
			args = append(args, jid)
		}
		if u := currentUser(r); u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			if len(args) == 2 {
				query += ` AND s."userId"=$3::uuid`
				args = append(args, u.ID)
				query += ` ORDER BY s.name ASC LIMIT $4`
				args = append(args, limit)
			} else {
				query += ` AND s."userId"=$4::uuid`
				args = append(args, u.ID)
				query += ` ORDER BY s.name ASC LIMIT $5`
				args = append(args, limit)
			}
		} else {
			param := len(args) + 1
			query += ` ORDER BY s.name ASC LIMIT $` + strconv.Itoa(param)
			args = append(args, limit)
		}

		rows, err := a.DB.Query(r.Context(), query, args...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, text string
			if err := rows.Scan(&id, &text); err == nil {
				datas = append(datas, map[string]any{"id": id, "text": text})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func searchRuangHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		pattern := "%" + search + "%"
		rows, err := a.DB.Query(r.Context(), `SELECT DISTINCT ruang AS id,ruang AS text
			FROM pesertas
			WHERE "sekolahId"=$1::uuid AND COALESCE(ruang,'') ILIKE $2
			ORDER BY ruang ASC LIMIT $3`, currentSekolahID(r), pattern, limit)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, text string
			if err := rows.Scan(&id, &text); err == nil {
				datas = append(datas, map[string]any{"id": id, "text": text})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func searchMapelHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		pattern := "%" + search + "%"
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,name AS text
			FROM mapels
			WHERE "sekolahId"=$1::uuid AND (name ILIKE $2 OR COALESCE("desc",'') ILIKE $2)
			ORDER BY name ASC LIMIT $3`, currentSekolahID(r), pattern, limit)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, text string
			if err := rows.Scan(&id, &text); err == nil {
				datas = append(datas, map[string]any{"id": id, "text": text})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func searchPenilaiHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		pattern := "%" + search + "%"
		rows, err := a.DB.Query(r.Context(), `SELECT u.id::text,u.name AS text
			FROM users u
			LEFT JOIN user_mapel um ON um."userId"=u.id
			LEFT JOIN mapels m ON m.id=um."mapelId"
			WHERE u.role='PENILAI' AND u."sekolahId"=$1::uuid
			AND (u.name ILIKE $2 OR COALESCE(u.email,'') ILIKE $2 OR COALESCE(m.name,'') ILIKE $2 OR COALESCE(m.desc,'') ILIKE $2)
			GROUP BY u.id,u.name
			ORDER BY u.name ASC LIMIT $3`, currentSekolahID(r), pattern, limit)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, text string
			if err := rows.Scan(&id, &text); err == nil {
				datas = append(datas, map[string]any{"id": id, "text": text})
			}
		}
		writeJSON(w, 200, datas)
	}
}

func searchSoalKategoriHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		pattern := "%" + search + "%"
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,
			CASE WHEN COALESCE("desc",'')='' THEN name ELSE name || ' (' || "desc" || ')' END AS name
			FROM soal_kategories
			WHERE "sekolahId"=$1::uuid AND (name ILIKE $2 OR COALESCE("desc",'') ILIKE $2)
			ORDER BY name ASC LIMIT $3`, currentSekolahID(r), pattern, limit)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		datas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name string
			if err := rows.Scan(&id, &name); err == nil {
				datas = append(datas, map[string]any{"id": id, "name": name})
			}
		}
		writeJSON(w, 200, datas)
	}
}
