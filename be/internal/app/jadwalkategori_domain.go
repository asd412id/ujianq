package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type jadwalkatRecord struct {
	ID             string           `json:"id"`
	Name           string           `json:"name"`
	Desc           *string          `json:"desc"`
	CreatedAt      *string          `json:"createdAt,omitempty"`
	UpdatedAt      *string          `json:"updatedAt,omitempty"`
	SekolahID      *string          `json:"sekolahId,omitempty"`
	Jadwals        []map[string]any `json:"jadwals,omitempty"`
	SoalKategories []map[string]any `json:"soal_kategories,omitempty"`
}

type jadwalkatStoreRequest struct {
	Name           *string `json:"name"`
	Desc           *string `json:"desc"`
	SoalKategories []struct {
		ID string `json:"id"`
	} `json:"soal_kategories"`
}

func jadwalkatText(v *string) any {
	if v == nil {
		return nil
	}
	return *v
}

func jadwalkatPageSize(r *http.Request) (int, int) {
	page, size := parsePagination(r)
	limit, offset := getPagination(page, size)
	return limit, offset
}

func (a *App) jadwalkatList(ctx context.Context, sekolahID, search string, page, limit, offset int) (map[string]any, error) {
	search = strings.TrimSpace(search)
	where := `WHERE jk."sekolahId"=$1::uuid`
	args := []any{sekolahID}
	if search != "" {
		args = append(args, "%"+search+"%")
		p := len(args)
		where += fmt.Sprintf(` AND (jk.name ILIKE $%d OR COALESCE(jk."desc", '') ILIKE $%d)`, p, p)
	}
	var total int64
	if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM jadwal_kategories jk `+where, args...).Scan(&total); err != nil {
		return nil, err
	}

	qargs := append(append([]any{}, args...), limit, offset)
	rows, err := a.DB.Query(ctx, `SELECT jk.id::text,jk.name,jk."desc",jk."createdAt",jk."updatedAt",COALESCE(jk."sekolahId"::text,'') FROM jadwal_kategories jk `+where+` ORDER BY jk."createdAt" DESC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	datas := []map[string]any{}
	for rows.Next() {
		var id, name string
		var desc, sekolah *string
		var created, updated time.Time
		if err := rows.Scan(&id, &name, &desc, &created, &updated, &sekolah); err != nil {
			continue
		}

		jadwalRows, err := a.DB.Query(ctx, `SELECT id::text FROM jadwals WHERE "jadwalKategoryId"=$1::uuid`, id)
		jadwals := []map[string]any{}
		if err == nil {
			defer jadwalRows.Close()
			for jadwalRows.Next() {
				var jadwalID string
				if jadwalRows.Scan(&jadwalID) == nil {
					jadwals = append(jadwals, map[string]any{"id": jadwalID})
				}
			}
		}

		skRows, err := a.DB.Query(ctx, `SELECT sk.id::text,CASE WHEN sk."desc" IS NULL OR sk."desc"='' THEN sk.name ELSE sk.name || ' (' || sk."desc" || ')' END FROM jadwalkategori_soalkategori jks JOIN soal_kategories sk ON sk.id=jks."soalKategoryId" WHERE jks."jadwalKategoryId"=$1::uuid`, id)
		soalKategories := []map[string]any{}
		if err == nil {
			defer skRows.Close()
			for skRows.Next() {
				var skID, skName string
				if skRows.Scan(&skID, &skName) == nil {
					soalKategories = append(soalKategories, map[string]any{"id": skID, "name": skName})
				}
			}
		}

		item := map[string]any{"id": id, "name": name, "desc": jadwalkatText(desc), "jadwals": jadwals, "soal_kategories": soalKategories}
		if !created.IsZero() {
			item["createdAt"] = created
		}
		if !updated.IsZero() {
			item["updatedAt"] = updated
		}
		if sekolah != nil {
			item["sekolahId"] = *sekolah
		}
		datas = append(datas, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	totalPages := int((total + int64(limit) - 1) / int64(limit))
	return map[string]any{"totalItems": total, "datas": datas, "totalPages": totalPages, "currentPage": page}, nil
}

func (a *App) jadwalkatFind(ctx context.Context, id, sekolahID string) (map[string]any, error) {
	var name, sekolah string
	var created, updated time.Time
	var descPtr, sekolahPtr *string
	err := a.DB.QueryRow(ctx, `SELECT jk.name,jk."desc",COALESCE(jk."sekolahId"::text,''),jk."createdAt",jk."updatedAt" FROM jadwal_kategories jk WHERE jk.id=$1::uuid AND jk."sekolahId"=$2::uuid`, id, sekolahID).Scan(&name, &descPtr, &sekolah, &created, &updated)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	sekolahPtr = &sekolah

	soalRows, err := a.DB.Query(ctx, `SELECT sk.id::text,CASE WHEN sk."desc" IS NULL OR sk."desc"='' THEN sk.name ELSE sk.name || ' (' || sk."desc" || ')' END FROM jadwalkategori_soalkategori jks JOIN soal_kategories sk ON sk.id=jks."soalKategoryId" WHERE jks."jadwalKategoryId"=$1::uuid`, id)
	if err != nil {
		return nil, err
	}
	defer soalRows.Close()
	soalKategories := []map[string]any{}
	for soalRows.Next() {
		var skID, skName string
		if soalRows.Scan(&skID, &skName) == nil {
			soalKategories = append(soalKategories, map[string]any{"id": skID, "name": skName})
		}
	}

	return map[string]any{"id": id, "name": name, "desc": jadwalkatText(descPtr), "soal_kategories": soalKategories, "createdAt": created, "updatedAt": updated, "sekolahId": jadwalkatText(sekolahPtr)}, nil
}

func jadwalkatRequestIDs(req jadwalkatStoreRequest) []string {
	ids := []string{}
	seen := map[string]bool{}
	for _, item := range req.SoalKategories {
		if item.ID != "" && !seen[item.ID] {
			seen[item.ID] = true
			ids = append(ids, item.ID)
		}
	}
	return ids
}

func (a *App) jadwalkatSave(ctx context.Context, id, sekolahID string, req jadwalkatStoreRequest) (int, string, error) {
	if req.Name == nil || strings.TrimSpace(*req.Name) == "" {
		return 406, "Data yang dikirim tidak lengkap", nil
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return 500, "", err
	}
	defer tx.Rollback(ctx)

	if id != "" {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM jadwal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, id, sekolahID).Scan(&exists); err != nil {
			return 500, "", err
		}
		if !exists {
			return 404, "Data tidak ditemukan", nil
		}
		if _, err := tx.Exec(ctx, `UPDATE jadwal_kategories SET name=$1,"desc"=$2,"updatedAt"=now() WHERE id=$3::uuid AND "sekolahId"=$4::uuid`, *req.Name, req.Desc, id, sekolahID); err != nil {
			return 500, "", err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM jadwalkategori_soalkategori WHERE "jadwalKategoryId"=$1::uuid`, id); err != nil {
			return 500, "", err
		}
		for _, soalID := range jadwalkatRequestIDs(req) {
			var valid bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM soal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, soalID, sekolahID).Scan(&valid); err != nil {
				return 500, "", err
			}
			if !valid {
				continue
			}
			if _, err := tx.Exec(ctx, `INSERT INTO jadwalkategori_soalkategori("soalKategoryId","jadwalKategoryId") VALUES($1::uuid,$2::uuid)`, soalID, id); err != nil {
				return 500, "", err
			}
		}
	} else {
		var newID string
		if err := tx.QueryRow(ctx, `INSERT INTO jadwal_kategories(id,name,"desc","createdAt","updatedAt","sekolahId") VALUES(gen_random_uuid(),$1,$2,now(),now(),$3::uuid) RETURNING id::text`, *req.Name, req.Desc, sekolahID).Scan(&newID); err != nil {
			return 500, "", err
		}
		for _, soalID := range jadwalkatRequestIDs(req) {
			var valid bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM soal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, soalID, sekolahID).Scan(&valid); err != nil {
				return 500, "", err
			}
			if !valid {
				continue
			}
			if _, err := tx.Exec(ctx, `INSERT INTO jadwalkategori_soalkategori("soalKategoryId","jadwalKategoryId") VALUES($1::uuid,$2::uuid)`, soalID, newID); err != nil {
				return 500, "", err
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 500, "", err
	}
	return 201, "Data berhasil disimpan", nil
}

func (a *App) jadwalkatRemove(ctx context.Context, id, sekolahID string) (int, string, error) {
	tag, err := a.DB.Exec(ctx, `DELETE FROM jadwal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid`, id, sekolahID)
	if err != nil {
		return 500, "", err
	}
	if tag.RowsAffected() == 0 {
		return 404, "Data tidak ditemukan", nil
	}
	return 202, "Data berhasil dihapus", nil
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/jadwal-kategories", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			page, size := parsePagination(r)
			limit, offset := getPagination(page, size)
			search := r.URL.Query().Get("search")
			data, err := a.jadwalkatList(r.Context(), *u.SekolahID, search, page, limit, offset)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			writeJSON(w, 200, data)
		})))

		mux.HandleFunc("POST /api/v1/jadwal-kategories", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, func(w http.ResponseWriter, r *http.Request) {
			var req jadwalkatStoreRequest
			if err := a.readJSON(r, &req); err != nil {
				writeErr(w, err)
				return
			}
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			status, message, err := a.jadwalkatSave(r.Context(), "", *u.SekolahID, req)
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			writeError(w, status, message)
		})))

		mux.HandleFunc("GET /api/v1/jadwal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			data, err := a.jadwalkatFind(r.Context(), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			if data == nil {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			writeJSON(w, 200, data)
		})))

		mux.HandleFunc("PUT /api/v1/jadwal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, func(w http.ResponseWriter, r *http.Request) {
			var req jadwalkatStoreRequest
			if err := a.readJSON(r, &req); err != nil {
				writeErr(w, err)
				return
			}
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			status, message, err := a.jadwalkatSave(r.Context(), r.PathValue("id"), *u.SekolahID, req)
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			writeError(w, status, message)
		})))

		mux.HandleFunc("DELETE /api/v1/jadwal-kategories/{id}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			status, message, err := a.jadwalkatRemove(r.Context(), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Data gagal dihapus")
				return
			}
			writeError(w, status, message)
		})))
	})
}

var _ = strconv.Itoa
var _ = json.RawMessage{}
