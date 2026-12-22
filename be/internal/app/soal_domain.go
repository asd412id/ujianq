package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		roles := []string{"OPERATOR", "PENILAI"}
		mux.HandleFunc("GET /api/v1/soals/{katid}", a.auth(a.role(roles, soalListHandler(a))))
		mux.HandleFunc("POST /api/v1/soals/{katid}", a.auth(a.role(roles, soalSaveHandler(a))))
		mux.HandleFunc("GET /api/v1/soals/{katid}/{id}", a.auth(a.role(roles, soalOneHandler(a))))
		mux.HandleFunc("PUT /api/v1/soals/{katid}/{id}", a.auth(a.role(roles, soalSaveHandler(a))))
		mux.HandleFunc("DELETE /api/v1/soals/{katid}/{id}", a.auth(a.role(roles, soalDeleteHandler(a))))
	})
}

func soalKategoriOwned(ctx context.Context, a *App, katID, sekolahID string) (bool, error) {
	if !uuidPattern.MatchString(katID) || !uuidPattern.MatchString(sekolahID) {
		return false, nil
	}
	var owned bool
	err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM soal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, katID, sekolahID).Scan(&owned)
	return owned, err
}

func soalListHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		katID := r.PathValue("katid")
		u := currentUser(r)
		owned, ownedErr := soalKategoriOwned(r.Context(), a, katID, currentSekolahID(r))
		if ownedErr != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		if !owned {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		where := `q."soalKategoryId"=$1::uuid`
		args := []any{katID}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (q.name ILIKE $%d OR COALESCE(q."desc", '') ILIKE $%d)`, p, p)
		}
		if u != nil && u.Role != "OPERATOR" && u.Role != "SUPERADMIN" {
			args = append(args, u.ID)
			where += fmt.Sprintf(` AND q."userId"=$%d::uuid`, len(args))
		}
		var total int64
		countSQL := `SELECT count(*) FROM soals q WHERE ` + where
		if err := a.DB.QueryRow(r.Context(), countSQL, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		base := len(args)
		rows, err := a.DB.Query(r.Context(), `SELECT q.id::text,q.name,q."desc",COALESCE(q."mapelId"::text,''),COALESCE(q."userId"::text,''),
			(SELECT count(*) FROM soal_items si WHERE si."soalId"=q.id),m.name
			FROM soals q LEFT JOIN mapels m ON m.id=q."mapelId" WHERE `+where+` ORDER BY q.name ASC LIMIT $`+strconv.Itoa(base+1)+` OFFSET $`+strconv.Itoa(base+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			var id, name string
			var desc *string
			var mapelName *string
			var mapelIDStr, userIDStr string
			var count int64
			if err := rows.Scan(&id, &name, &desc, &mapelIDStr, &userIDStr, &count, &mapelName); err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			var mapelIDPtr, userIDPtr *string
			if mapelIDStr != "" {
				mapelIDPtr = &mapelIDStr
			}
			if userIDStr != "" {
				userIDPtr = &userIDStr
			}
			v := map[string]any{"id": id, "name": name, "desc": desc, "mapelId": mapelIDPtr, "userId": userIDPtr, "soal_count": count}
			if mapelName != nil {
				v["mapel"] = map[string]any{"name": *mapelName}
			}
			out = append(out, v)
		}
		writeJSON(w, 200, getPagingData(total, out, page, size))
	}
}

func soalOneHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var id, name string
		var desc *string
		var mapelIDStr, userIDStr string
		idParam, katID := r.PathValue("id"), r.PathValue("katid")
		sekolahID := currentSekolahID(r)
		err := a.DB.QueryRow(r.Context(), `SELECT q.id::text,q.name,q."desc",COALESCE(q."mapelId"::text,''),COALESCE(q."userId"::text,'')
			FROM soals q JOIN soal_kategories k ON k.id=q."soalKategoryId"
			WHERE q.id=$1::uuid AND q."soalKategoryId"=$2::uuid AND k."sekolahId"=$3::uuid`, idParam, katID, sekolahID).Scan(&id, &name, &desc, &mapelIDStr, &userIDStr)
		if err != nil {
			if err == pgx.ErrNoRows {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,type,num,text,bobot,options,corrects,relations,labels,assets,shuffle,answer
			FROM soal_items WHERE "soalId"=$1::uuid ORDER BY num ASC`, idParam)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		items := []map[string]any{}
		for rows.Next() {
			var itemID, typ, text string
			var num int
			var bobot float64
			var shuffle bool
			var options, corrects, relations, labels, assets, answer *string
			if err := rows.Scan(&itemID, &typ, &num, &text, &bobot, &options, &corrects, &relations, &labels, &assets, &shuffle, &answer); err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			item := map[string]any{"id": itemID, "type": typ, "num": num, "text": text, "bobot": bobot, "options": soalJSONValue(options), "corrects": soalJSONValue(corrects), "relations": soalJSONValue(relations), "labels": soalJSONValue(labels), "assets": soalJSONValue(assets), "shuffle": shuffle, "answer": answer}
			items = append(items, item)
		}
		var mapelID, userID *string
		if mapelIDStr != "" {
			mapelID = &mapelIDStr
		}
		if userIDStr != "" {
			userID = &userIDStr
		}
		writeJSON(w, 200, map[string]any{"id": id, "name": name, "desc": desc, "mapelId": mapelID, "userId": userID, "soal_items": items})
	}
}

func soalJSONValue(v *string) any {
	if v == nil {
		return nil
	}
	var out any
	if json.Unmarshal([]byte(*v), &out) != nil {
		return nil
	}
	return out
}

type soalSaveInput struct {
	Name    string  `json:"name"`
	Desc    *string `json:"desc"`
	MapelID *string `json:"mapelId"`
	UserID  *string `json:"userId"`
}

func soalSaveHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in soalSaveInput
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		if strings.TrimSpace(in.Name) == "" || in.MapelID == nil || strings.TrimSpace(*in.MapelID) == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		katID := r.PathValue("katid")
		sekolahID := currentSekolahID(r)
		u := currentUser(r)
		ctx := r.Context()
		owned, ownedErr := soalKategoriOwned(ctx, a, katID, sekolahID)
		if ownedErr != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		if !owned {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		mapelID := strings.TrimSpace(*in.MapelID)
		var mapelOwned bool
		if !uuidPattern.MatchString(mapelID) {
			writeError(w, 406, "Mata pelajaran yang dipilih tidak valid")
			return
		}
		if err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM mapels WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, mapelID, sekolahID).Scan(&mapelOwned); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		if !mapelOwned {
			writeError(w, 406, "Mata pelajaran yang dipilih tidak valid")
			return
		}
		var resolved *string
		if isOperatorLike(u) {
			if in.UserID != nil && strings.TrimSpace(*in.UserID) != "" {
				var school string
				if err := a.DB.QueryRow(ctx, `SELECT "sekolahId"::text FROM users WHERE id=$1::uuid`, *in.UserID).Scan(&school); err != nil || school == "" || school != sekolahID {
					writeError(w, 406, "User yang dipilih tidak valid")
					return
				}
				resolved = in.UserID
			}
		} else if u != nil {
			resolved = &u.ID
		}
		if id := r.PathValue("id"); id != "" {
			tag, err := a.DB.Exec(ctx, `UPDATE soals SET name=$1,"desc"=$2,"mapelId"=$3::uuid,"userId"=$4::uuid,"updatedAt"=now()
				WHERE id=$5::uuid AND "soalKategoryId"=$6::uuid`, in.Name, in.Desc, mapelID, resolved, id, katID)
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			if tag.RowsAffected() == 0 {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
		} else {
			if _, err := a.DB.Exec(ctx, `INSERT INTO soals(id,name,"desc","mapelId","soalKategoryId","userId","createdAt","updatedAt")
				VALUES(gen_random_uuid(),$1,$2,$3::uuid,$4::uuid,$5::uuid,now(),now())`, in.Name, in.Desc, mapelID, katID, resolved); err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func soalDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, katID, sekolahID := r.PathValue("id"), r.PathValue("katid"), currentSekolahID(r)
		owned, ownedErr := soalKategoriOwned(r.Context(), a, katID, sekolahID)
		if ownedErr != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		if !owned {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		tag, err := a.DB.Exec(r.Context(), `DELETE FROM soals WHERE id=$1::uuid AND "soalKategoryId"=$2::uuid`, id, katID)
		if err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		if tag.RowsAffected() == 0 {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		if a.Cfg.AppAssetsPath != "" {
			assetsBase, _ := filepath.Abs(filepath.Join(a.Cfg.AppAssetsPath, "assets"))
			target, _ := filepath.Abs(filepath.Join(assetsBase, id))
			if a.Storage.IsWithin(assetsBase, target) {
				removed := dirSize(target)
				if err := os.RemoveAll(target); err == nil && removed > 0 {
					_ = a.Storage.ApplySekolahDelta(r.Context(), sekolahID, -removed)
				}
			}
		}
		writeError(w, 202, "Data berhasil dihapus")
	}
}
