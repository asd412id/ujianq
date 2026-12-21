package app

import (
	"fmt"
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

		query := `SELECT s.id::text,
			CASE WHEN COALESCE(s.desc,'')='' THEN s.name ELSE s.name || ' (' || s.desc || ')' END AS text
			FROM soals s
			JOIN mapels m ON m.id=s."mapelId"
			WHERE m."sekolahId"=$1::uuid`
		args := []any{sekolahID}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			query += fmt.Sprintf(` AND (s.name ILIKE $%d OR COALESCE(s.desc,'') ILIKE $%d OR m.name ILIKE $%d OR COALESCE(m.desc,'') ILIKE $%d)`, p, p, p, p)
		}
		if u := currentUser(r); u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			args = append(args, u.ID)
			query += fmt.Sprintf(` AND s."userId"=$%d::uuid`, len(args))
		}
		query += ` ORDER BY s.name ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)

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

		query := `SELECT s.id::text,
			CASE WHEN COALESCE(s.desc,'')='' THEN s.name ELSE s.name || ' (' || s.desc || ')' END AS text
			FROM soals s
			JOIN mapels m ON m.id=s."mapelId"
			WHERE m."sekolahId"=$1::uuid`
		args := []any{sekolahID}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			query += fmt.Sprintf(` AND (s.name ILIKE $%d OR COALESCE(s.desc,'') ILIKE $%d OR m.name ILIKE $%d OR COALESCE(m.desc,'') ILIKE $%d)`, p, p, p, p)
		}

		var shouldFilter bool
		if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(
			SELECT 1 FROM soal_kategories sk
			JOIN jadwalkategori_soalkategori jsk ON jsk."soalKategoryId"=sk.id
			JOIN jadwal_kategories jk ON jk.id=jsk."jadwalKategoryId"
			WHERE jk.id=$1::uuid AND sk."sekolahId"=$2::uuid
		)`, jid, sekolahID).Scan(&shouldFilter); err == nil && shouldFilter {
			args = append(args, jid)
			query += fmt.Sprintf(` AND EXISTS (
				SELECT 1 FROM jadwalkategori_soalkategori jsk
				JOIN jadwal_kategories jk ON jk.id=jsk."jadwalKategoryId"
				WHERE jsk."soalKategoryId"=s."soalKategoryId" AND jk.id=$%d::uuid
			)`, len(args))
		}
		if u := currentUser(r); u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			args = append(args, u.ID)
			query += fmt.Sprintf(` AND s."userId"=$%d::uuid`, len(args))
		}
		query += ` ORDER BY s.name ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)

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
		query := `SELECT DISTINCT ruang AS id,ruang AS text
			FROM pesertas
			WHERE "sekolahId"=$1::uuid`
		args := []any{currentSekolahID(r)}
		if search != "" {
			args = append(args, "%"+search+"%")
			query += fmt.Sprintf(` AND COALESCE(ruang,'') ILIKE $%d`, len(args))
		}
		query += ` ORDER BY ruang ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)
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

func searchMapelHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		query := `SELECT id::text,name AS text
			FROM mapels
			WHERE "sekolahId"=$1::uuid`
		args := []any{currentSekolahID(r)}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			query += fmt.Sprintf(` AND (name ILIKE $%d OR COALESCE("desc",'') ILIKE $%d)`, p, p)
		}
		query += ` ORDER BY name ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)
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

func searchPenilaiHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		query := `SELECT u.id::text,u.name AS text
			FROM users u
			LEFT JOIN user_mapel um ON um."userId"=u.id
			LEFT JOIN mapels m ON m.id=um."mapelId"
			WHERE u.role='PENILAI' AND u."sekolahId"=$1::uuid`
		args := []any{currentSekolahID(r)}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			query += fmt.Sprintf(` AND (u.name ILIKE $%d OR COALESCE(u.email,'') ILIKE $%d OR COALESCE(m.name,'') ILIKE $%d OR COALESCE(m.desc,'') ILIKE $%d)`, p, p, p, p)
		}
		query += ` GROUP BY u.id,u.name ORDER BY u.name ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)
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

func searchSoalKategoriHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		search := searchSanitize(r.URL.Query().Get("search"))
		limit := searchLimit(r.URL.Query().Get("limit"))
		query := `SELECT id::text,
			CASE WHEN COALESCE("desc",'')='' THEN name ELSE name || ' (' || "desc" || ')' END AS name
			FROM soal_kategories
			WHERE "sekolahId"=$1::uuid`
		args := []any{currentSekolahID(r)}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			query += fmt.Sprintf(` AND (name ILIKE $%d OR COALESCE("desc",'') ILIKE $%d)`, p, p)
		}
		query += ` ORDER BY name ASC LIMIT $` + strconv.Itoa(len(args)+1)
		args = append(args, limit)
		rows, err := a.DB.Query(r.Context(), query, args...)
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
