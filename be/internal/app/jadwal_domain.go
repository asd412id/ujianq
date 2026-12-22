package app

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type jadwalStoreRequest struct {
	Name         *string `json:"name"`
	Desc         *string `json:"desc"`
	Start        *string `json:"start"`
	End          *string `json:"end"`
	Duration     any     `json:"duration"`
	SoalCount    any     `json:"soal_count"`
	Shuffle      *bool   `json:"shuffle"`
	ShowScore    *bool   `json:"show_score"`
	PartialScore *bool   `json:"partial_scoring"`
	StrictPage   *bool   `json:"strict_page"`
	Active       *bool   `json:"active"`
	Soals        []struct {
		ID string `json:"id"`
	} `json:"soals"`
	Ruangs []struct {
		Text string `json:"text"`
	} `json:"ruangs"`
	Penilais []struct {
		ID string `json:"id"`
	} `json:"penilais"`
}

func jadwalAsBool(v *bool) bool {
	if v == nil {
		return false
	}
	return *v
}

func jadwalPartialDefault(v *bool) bool {
	if v == nil {
		return true
	}
	return *v
}

func jadwalInt(v any) (int, bool) {
	switch n := v.(type) {
	case float64:
		return int(n), n == math.Trunc(n)
	case float32:
		return int(n), float32(n) == n
	case int:
		return n, true
	case int64:
		return int(n), true
	case json.Number:
		v, err := n.Int64()
		return int(v), err == nil
	case string:
		v, err := strconv.Atoi(n)
		return v, err == nil
	default:
		return 0, false
	}
}

func jadwalParseTime(s string) (time.Time, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return time.Time{}, fmt.Errorf("empty time")
	}
	t, err := time.Parse(time.RFC3339Nano, s)
	if err == nil {
		return t, nil
	}
	t, err = time.Parse("2006-01-02", s)
	if err == nil {
		return t, nil
	}
	t, err = time.ParseInLocation("2006-01-02T15:04", s, time.Local)
	return t, err
}

func jadwalStrPtr(v *string) any {
	if v == nil {
		return nil
	}
	return *v
}

func jadwalUniqueIDs[T interface{ ~string }](values []T) []string {
	ids := []string{}
	seen := map[string]bool{}
	for _, value := range values {
		id := string(value)
		if id != "" && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	return ids
}

func jadwalGetSoalIDs(req jadwalStoreRequest) []string {
	values := make([]string, 0, len(req.Soals))
	for _, item := range req.Soals {
		values = append(values, item.ID)
	}
	return jadwalUniqueIDs(values)
}

func jadwalGetRuangValues(req jadwalStoreRequest) []string {
	values := make([]string, 0, len(req.Ruangs))
	for _, item := range req.Ruangs {
		values = append(values, item.Text)
	}
	return jadwalUniqueIDs(values)
}

func jadwalGetPenilaiIDs(req jadwalStoreRequest) []string {
	values := make([]string, 0, len(req.Penilais))
	for _, item := range req.Penilais {
		values = append(values, item.ID)
	}
	return jadwalUniqueIDs(values)
}

func (a *App) jadwalList(ctx context.Context, jadwalKategoryID, search, userID, role, sekolahID string, page, limit, offset int) (map[string]any, error) {
	operator := role == "OPERATOR" || role == "SUPERADMIN"
	where := `WHERE j."jadwalKategoryId"=$1::uuid AND k."sekolahId"=$2::uuid`
	args := []any{jadwalKategoryID, sekolahID}
	if !operator {
		args = append(args, userID)
		where += fmt.Sprintf(` AND EXISTS(SELECT 1 FROM user_jadwal uj WHERE uj."jadwalId"=j.id AND uj."userId"=$%d::uuid)`, len(args))
	}
	if trimmed := strings.TrimSpace(search); trimmed != "" {
		args = append(args, "%"+trimmed+"%")
		p := len(args)
		where += fmt.Sprintf(` AND (j.name ILIKE $%d OR COALESCE(j."desc", '') ILIKE $%d)`, p, p)
	}

	query := `SELECT j.id::text,j.name,j."desc",j.start,j."end",j.duration,j.soal_count,j.shuffle,j.show_score,j.partial_scoring,j.strict_page,j.active,COALESCE(j."jadwalKategoryId"::text,''),k.name,k."desc",COUNT(*) OVER() FROM jadwals j LEFT JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" ` + where +
		` ORDER BY j.active DESC,j.start DESC,j.name ASC,j."desc" ASC LIMIT $` + strconv.Itoa(len(args)+1) + ` OFFSET $` + strconv.Itoa(len(args)+2)
	args = append(args, limit, offset)

	rows, err := a.DB.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	datas := []map[string]any{}
	ids := make([]string, 0)
	var total int64
	for rows.Next() {
		var id, name, categoryName string
		var desc, categoryDesc *string
		var start, end time.Time
		var duration, soalCount *int16
		var shuffle, showScore, partialScoring, strictPage, active *bool
		var categoryID *string
		if err := rows.Scan(&id, &name, &desc, &start, &end, &duration, &soalCount, &shuffle, &showScore, &partialScoring, &strictPage, &active, &categoryID, &categoryName, &categoryDesc, &total); err != nil {
			continue
		}
		datas = append(datas, map[string]any{"id": id, "name": name, "desc": jadwalStrPtr(desc), "start": start, "end": end, "duration": jadwalInt16Ptr(duration), "soal_count": jadwalInt16Ptr(soalCount), "shuffle": jadwalBoolPtr(shuffle), "show_score": jadwalBoolPtr(showScore), "partial_scoring": jadwalBoolPtr(partialScoring), "strict_page": jadwalBoolPtr(strictPage), "active": jadwalBoolPtr(active), "jadwalKategoryId": categoryID, "jadwal_kategory": map[string]any{"name": categoryName, "desc": jadwalStrPtr(categoryDesc)}})
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	if len(datas) == 0 {
		countArgs := args[:len(args)-2]
		if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" `+where, countArgs...).Scan(&total); err != nil {
			return nil, err
		}
	}

	pesertasByJadwal := make(map[string][]map[string]any, len(ids))
	usersByJadwal := make(map[string][]map[string]any, len(ids))
	soalsByJadwal := make(map[string][]map[string]any, len(ids))
	for _, id := range ids {
		pesertasByJadwal[id] = []map[string]any{}
		usersByJadwal[id] = []map[string]any{}
		soalsByJadwal[id] = []map[string]any{}
	}

	if len(ids) > 0 {
		pesertaRows, err := a.DB.Query(ctx, `SELECT jp."jadwalId"::text,p.username,p.name,p.ruang FROM jadwal_peserta jp JOIN pesertas p ON p.id=jp."pesertaId" WHERE jp."jadwalId"=ANY($1::uuid[]) ORDER BY jp."jadwalId",p.username ASC`, ids)
		if err != nil {
			return nil, err
		}
		for pesertaRows.Next() {
			var jadwalID, username, participantName string
			var ruang *string
			if err := pesertaRows.Scan(&jadwalID, &username, &participantName, &ruang); err != nil {
				pesertaRows.Close()
				return nil, err
			}
			pesertasByJadwal[jadwalID] = append(pesertasByJadwal[jadwalID], map[string]any{"username": username, "name": participantName, "text": jadwalStrPtr(ruang)})
		}
		if err := pesertaRows.Err(); err != nil {
			pesertaRows.Close()
			return nil, err
		}
		pesertaRows.Close()

		penilaiRows, err := a.DB.Query(ctx, `SELECT uj."jadwalId"::text,u.id::text,u.name FROM user_jadwal uj JOIN users u ON u.id=uj."userId" WHERE uj."jadwalId"=ANY($1::uuid[]) ORDER BY uj."jadwalId",u.name ASC,u.id ASC`, ids)
		if err != nil {
			return nil, err
		}
		for penilaiRows.Next() {
			var jadwalID, penilaiID, penilaiName string
			if err := penilaiRows.Scan(&jadwalID, &penilaiID, &penilaiName); err != nil {
				penilaiRows.Close()
				return nil, err
			}
			usersByJadwal[jadwalID] = append(usersByJadwal[jadwalID], map[string]any{"id": penilaiID, "text": penilaiName})
		}
		if err := penilaiRows.Err(); err != nil {
			penilaiRows.Close()
			return nil, err
		}
		penilaiRows.Close()

		soalRows, err := a.DB.Query(ctx, `SELECT js."jadwalId"::text,s.id::text,CASE WHEN s."desc" IS NULL OR s."desc"='' THEN s.name ELSE s.name || ' (' || s."desc" || ')' END,COALESCE(m.id::text,''),COALESCE(m.name,''),COALESCE(m."desc",''),COALESCE(m."sekolahId"::text,'') FROM jadwal_soal js JOIN soals s ON s.id=js."soalId" LEFT JOIN mapels m ON m.id=s."mapelId" WHERE js."jadwalId"=ANY($1::uuid[]) ORDER BY js."jadwalId",s.name ASC,s.id ASC`, ids)
		if err != nil {
			return nil, err
		}
		for soalRows.Next() {
			var jadwalID, soalID, soalText, mapelID, mapelName, mapelDesc, mapelSchool string
			if err := soalRows.Scan(&jadwalID, &soalID, &soalText, &mapelID, &mapelName, &mapelDesc, &mapelSchool); err != nil {
				soalRows.Close()
				return nil, err
			}
			mapel := map[string]any{"id": mapelID, "name": mapelName, "desc": mapelDesc, "sekolahId": mapelSchool}
			soalsByJadwal[jadwalID] = append(soalsByJadwal[jadwalID], map[string]any{"id": soalID, "text": soalText, "mapel": mapel})
		}
		if err := soalRows.Err(); err != nil {
			soalRows.Close()
			return nil, err
		}
		soalRows.Close()
	}

	for i, id := range ids {
		datas[i]["pesertas"] = pesertasByJadwal[id]
		datas[i]["users"] = usersByJadwal[id]
		datas[i]["soals"] = soalsByJadwal[id]
	}
	totalPages := int((total + int64(limit) - 1) / int64(limit))
	return map[string]any{"totalItems": total, "datas": datas, "totalPages": totalPages, "currentPage": page}, nil
}

func jadwalInt16Ptr(v *int16) any {
	if v == nil {
		return nil
	}
	return *v
}

func jadwalBoolPtr(v *bool) any {
	if v == nil {
		return nil
	}
	return *v
}

func (a *App) jadwalFind(ctx context.Context, id, categoryID, sekolahID string) (map[string]any, error) {
	var name string
	var desc *string
	var start, end time.Time
	var duration, soalCount *int16
	var shuffle, showScore, strictPage, active *bool
	var partialScoring *bool
	var categoryName string
	var categoryDesc *string
	err := a.DB.QueryRow(ctx, `SELECT j.id::text,j.name,j."desc",j.start,j."end",j.duration,j.soal_count,j.shuffle,j.show_score,j.partial_scoring,j.strict_page,j.active,COALESCE(j."jadwalKategoryId"::text,''),k.name,k."desc" FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" AND k."sekolahId"=$3::uuid WHERE j.id=$1::uuid AND j."jadwalKategoryId"=$2::uuid`, id, categoryID, sekolahID).Scan(&id, &name, &desc, &start, &end, &duration, &soalCount, &shuffle, &showScore, &partialScoring, &strictPage, &active, &categoryID, &categoryName, &categoryDesc)
	if err == pgx.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	item := map[string]any{"id": id, "name": name, "desc": jadwalStrPtr(desc), "start": start, "end": end, "duration": jadwalInt16Ptr(duration), "soal_count": jadwalInt16Ptr(soalCount), "shuffle": jadwalBoolPtr(shuffle), "show_score": jadwalBoolPtr(showScore), "strict_page": jadwalBoolPtr(strictPage), "active": jadwalBoolPtr(active), "partial_scoring": jadwalBoolPtr(partialScoring), "jadwalKategoryId": categoryID, "jadwal_kategory": map[string]any{"name": categoryName, "desc": jadwalStrPtr(categoryDesc)}}

	pesertaRows, err := a.DB.Query(ctx, `SELECT p.id::text,p.username,p.name,p.ruang FROM jadwal_peserta jp JOIN pesertas p ON p.id=jp."pesertaId" WHERE jp."jadwalId"=$1::uuid ORDER BY p.username ASC`, id)
	pesertas := []map[string]any{}
	if err == nil {
		for pesertaRows.Next() {
			var pesertaID, username, participantName string
			var ruang *string
			if pesertaRows.Scan(&pesertaID, &username, &participantName, &ruang) == nil {
				pesertas = append(pesertas, map[string]any{"id": pesertaID, "username": username, "name": participantName, "ruang": jadwalStrPtr(ruang), "text": jadwalStrPtr(ruang)})
			}
		}
		pesertaRows.Close()
	}
	item["pesertas"] = pesertas

	soalRows, err := a.DB.Query(ctx, `SELECT s.id::text,CASE WHEN s."desc" IS NULL OR s."desc"='' THEN s.name ELSE s.name || ' (' || s."desc" || ')' END,COALESCE(m.id::text,''),COALESCE(m.name,''),COALESCE(m."desc",'') FROM jadwal_soal js JOIN soals s ON s.id=js."soalId" LEFT JOIN mapels m ON m.id=s."mapelId" WHERE js."jadwalId"=$1::uuid`, id)

	soals := []map[string]any{}
	if err == nil {
		for soalRows.Next() {
			var soalID, soalText string
			var mapelID, mapelName *string
			var mapelDesc *string
			if soalRows.Scan(&soalID, &soalText, &mapelID, &mapelName, &mapelDesc) == nil {
				mapel := map[string]any{}
				if mapelID != nil {
					mapel["id"] = *mapelID
					mapel["name"] = jadwalStrPtr(mapelName)
					mapel["desc"] = jadwalStrPtr(mapelDesc)
				}
				soals = append(soals, map[string]any{"id": soalID, "text": soalText, "mapel": mapel})
			}
		}
		soalRows.Close()
	}
	item["soals"] = soals

	penilaiRows, err := a.DB.Query(ctx, `SELECT u.id::text,u.name FROM user_jadwal uj JOIN users u ON u.id=uj."userId" WHERE uj."jadwalId"=$1::uuid`, id)
	penilais := []map[string]any{}
	if err == nil {
		for penilaiRows.Next() {
			var penilaiID, penilaiName string
			if penilaiRows.Scan(&penilaiID, &penilaiName) == nil {
				penilais = append(penilais, map[string]any{"id": penilaiID, "text": penilaiName})
			}
		}
		penilaiRows.Close()
	}
	item["users"] = penilais
	return item, nil
}

func jadwalSetSync(tx pgx.Tx, ctx context.Context, table, parentColumn, childColumn, parentID string, childIDs []string) error {
	deleteSQL := `DELETE FROM ` + table + ` WHERE "` + parentColumn + `"=$1::uuid`
	if _, err := tx.Exec(ctx, deleteSQL, parentID); err != nil {
		return err
	}
	insertSQL := `INSERT INTO ` + table + `("` + parentColumn + `","` + childColumn + `") VALUES($1::uuid,$2::uuid)`
	for _, childID := range childIDs {
		if _, err := tx.Exec(ctx, insertSQL, parentID, childID); err != nil {
			return err
		}
	}
	return nil
}

func (a *App) jadwalCountSoalItems(ctx context.Context, soalIDs []string) (int64, error) {
	if len(soalIDs) == 0 {
		return 0, nil
	}
	var count int64
	err := a.DB.QueryRow(ctx, `SELECT count(si.id) FROM soal_items si JOIN soals s ON s.id=si."soalId" WHERE s.id=ANY($1::uuid[])`, soalIDs).Scan(&count)
	return count, err
}

func (a *App) jadwalSave(ctx context.Context, id, categoryID, sekolahID string, u *User, req jadwalStoreRequest) (int, string, error) {
	if req.Name == nil || strings.TrimSpace(*req.Name) == "" || req.Start == nil || req.End == nil || req.Duration == nil || req.SoalCount == nil || len(req.Soals) == 0 || len(req.Ruangs) == 0 {
		return 406, "Data yang dikirim tidak lengkap", nil
	}
	duration, okDuration := jadwalInt(req.Duration)
	soalCount, okSoalCount := jadwalInt(req.SoalCount)
	if !okDuration || duration < 1 {
		return 406, "Durasi harus minimal 1 menit", nil
	}
	if !okSoalCount || soalCount < 1 {
		return 406, "Jumlah soal harus minimal 1", nil
	}
	start, err := jadwalParseTime(*req.Start)
	if err != nil {
		return 406, "Format tanggal tidak valid", nil
	}
	end, err := jadwalParseTime(*req.End)
	if err != nil {
		return 406, "Format tanggal tidak valid", nil
	}
	if !end.After(start) {
		return 406, "Tanggal selesai harus setelah tanggal mulai", nil
	}
	soalIDs := jadwalGetSoalIDs(req)
	ruangValues := jadwalGetRuangValues(req)
	penilaiIDs := jadwalGetPenilaiIDs(req)
	if len(soalIDs) == 0 || len(ruangValues) == 0 {
		return 406, "Data soal atau ruang tidak valid", nil
	}

	for _, soalID := range soalIDs {
		if !uuidPattern.MatchString(soalID) {
			return 406, "Data soal tidak valid", nil
		}
	}
	var ownedSoal int64
	if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE s.id=ANY($1::uuid[]) AND k."sekolahId"=$2::uuid`, soalIDs, sekolahID).Scan(&ownedSoal); err != nil {
		return 500, "", err
	}
	if ownedSoal != int64(len(soalIDs)) {
		return 406, "Data soal tidak valid", nil
	}
	if u.Role == "OPERATOR" || u.Role == "SUPERADMIN" {
		for _, penilaiID := range penilaiIDs {
			if !uuidPattern.MatchString(penilaiID) {
				return 406, "Penilai yang dipilih tidak valid", nil
			}
		}
		if len(penilaiIDs) > 0 {
			var ownedPenilai int64
			if err := a.DB.QueryRow(ctx, `SELECT count(*) FROM users WHERE id=ANY($1::uuid[]) AND role='PENILAI' AND "sekolahId"=$2::uuid`, penilaiIDs, sekolahID).Scan(&ownedPenilai); err != nil {
				return 500, "", err
			}
			if ownedPenilai != int64(len(penilaiIDs)) {
				return 406, "Penilai yang dipilih tidak valid", nil
			}
		}
	}

	count, err := a.jadwalCountSoalItems(ctx, soalIDs)
	if err != nil {
		return 500, "", err
	}
	if count < 1 {
		return 406, "Bank soal yang dipilih tidak memiliki soal. Tambahkan soal ke bank soal terlebih dahulu.", nil
	}
	effectiveCount := soalCount
	if effectiveCount > int(count) {
		effectiveCount = int(count)
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return 500, "", err
	}
	defer tx.Rollback(ctx)

	pesertaRows, err := tx.Query(ctx, `SELECT id::text FROM pesertas WHERE "sekolahId"=$1::uuid AND ruang=ANY($2::text[])`, sekolahID, ruangValues)
	if err != nil {
		return 500, "", err
	}
	pesertaIDs := []string{}
	for pesertaRows.Next() {
		var pesertaID string
		if pesertaRows.Scan(&pesertaID) == nil {
			pesertaIDs = append(pesertaIDs, pesertaID)
		}
	}
	pesertaRows.Close()

	var jadwalID string
	if id != "" {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE j.id=$1::uuid AND j."jadwalKategoryId"=$2::uuid AND k."sekolahId"=$3::uuid)`, id, categoryID, sekolahID).Scan(&exists); err != nil {
			return 500, "", err
		}
		if !exists {
			return 404, "Data tidak ditemukan", nil
		}
		if _, err := tx.Exec(ctx, `UPDATE jadwals SET name=$1,"desc"=$2,start=$3,"end"=$4,duration=$5,soal_count=$6,shuffle=$7,show_score=$8,partial_scoring=$9,strict_page=$10,active=$11,"updatedAt"=now() WHERE id=$12::uuid AND "jadwalKategoryId"=$13::uuid`, *req.Name, req.Desc, start, end, duration, effectiveCount, jadwalAsBool(req.Shuffle), jadwalAsBool(req.ShowScore), jadwalPartialDefault(req.PartialScore), jadwalAsBool(req.StrictPage), jadwalAsBool(req.Active), id, categoryID); err != nil {
			return 500, "", err
		}
		jadwalID = id
	} else {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM jadwal_kategories WHERE id=$1::uuid AND "sekolahId"=$2::uuid)`, categoryID, sekolahID).Scan(&exists); err != nil {
			return 404, "Kategori jadwal tidak ditemukan", nil
		}
		if !exists {
			return 404, "Kategori jadwal tidak ditemukan", nil
		}
		if err := tx.QueryRow(ctx, `INSERT INTO jadwals(id,name,"desc",start,"end",duration,soal_count,shuffle,show_score,partial_scoring,strict_page,active,"createdAt","updatedAt","jadwalKategoryId") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),now(),$12::uuid) RETURNING id::text`, *req.Name, req.Desc, start, end, duration, effectiveCount, jadwalAsBool(req.Shuffle), jadwalAsBool(req.ShowScore), jadwalPartialDefault(req.PartialScore), jadwalAsBool(req.StrictPage), jadwalAsBool(req.Active), categoryID).Scan(&jadwalID); err != nil {
			return 500, "", err
		}
	}

	if err := jadwalSetSync(tx, ctx, "jadwal_soal", "jadwalId", "soalId", jadwalID, soalIDs); err != nil {
		return 500, "", err
	}
	if err := jadwalSetSync(tx, ctx, "jadwal_peserta", "jadwalId", "pesertaId", jadwalID, pesertaIDs); err != nil {
		return 500, "", err
	}
	if u.Role == "OPERATOR" || u.Role == "SUPERADMIN" {
		if err := jadwalSetSync(tx, ctx, "user_jadwal", "jadwalId", "userId", jadwalID, penilaiIDs); err != nil {
			return 500, "", err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 500, "", err
	}
	if id != "" {
		a.cacheDel(ctx, "soal:jadwal:"+id+":itemIds")
	}
	if effectiveCount < soalCount {
		return 201, fmt.Sprintf("Data berhasil disimpan. Jumlah soal disesuaikan dari %d menjadi %d sesuai total soal yang tersedia di bank soal.", soalCount, effectiveCount), nil
	}
	return 201, "Data berhasil disimpan", nil
}

func (a *App) jadwalRemove(ctx context.Context, id, categoryID, sekolahID string) (int, string, error) {
	tag, err := a.DB.Exec(ctx, `DELETE FROM jadwals j USING jadwal_kategories k WHERE j.id=$1::uuid AND j."jadwalKategoryId"=$2::uuid AND k.id=j."jadwalKategoryId" AND k."sekolahId"=$3::uuid`, id, categoryID, sekolahID)
	if err != nil {
		return 500, "", err
	}
	if tag.RowsAffected() == 0 {
		return 404, "Data tidak ditemukan", nil
	}
	a.cacheDel(ctx, "soal:jadwal:"+id+":itemIds")
	return 202, "Data berhasil dihapus", nil
}

func (a *App) jadwalRuangs(ctx context.Context, jadwalID, sekolahID string) ([]string, error) {
	rows, err := a.DB.Query(ctx, `SELECT DISTINCT p.ruang FROM jadwal_peserta jp JOIN pesertas p ON p.id=jp."pesertaId" JOIN jadwals j ON j.id=jp."jadwalId" JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE jp."jadwalId"=$1::uuid AND k."sekolahId"=$2::uuid AND p.ruang IS NOT NULL ORDER BY p.ruang ASC`, jadwalID, sekolahID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ruangs := []string{}
	for rows.Next() {
		var ruang string
		if rows.Scan(&ruang) == nil {
			ruangs = append(ruangs, ruang)
		}
	}
	return ruangs, rows.Err()
}

func (a *App) jadwalMonitor(ctx context.Context, jadwalID, ruang, search, sekolahID string) ([]map[string]any, error) {
	query := `SELECT p.id::text,p.username,p.name,p.ruang,p.token,j.duration,pl.id::text,pl.start,pl."end",pl.current_number,pl.checked,COUNT(pt.id),COALESCE(ROUND(SUM(pt.nilai)::numeric,2),0)::float8,
	COUNT(pt.id) FILTER (WHERE CASE
		WHEN pt.jawaban IS NULL THEN false
		WHEN pg_input_is_valid(pt.jawaban, 'jsonb') THEN CASE
			WHEN jsonb_typeof(pt.jawaban::jsonb) <> 'object' THEN false
			ELSE CASE pt.type
				WHEN 'IS' THEN jsonb_typeof(pt.jawaban::jsonb -> 'answer') = 'string' AND (pt.jawaban::jsonb ->> 'answer') <> ''
				WHEN 'U' THEN jsonb_typeof(pt.jawaban::jsonb -> 'answer') = 'string' AND (pt.jawaban::jsonb ->> 'answer') <> ''
				WHEN 'PG' THEN EXISTS (SELECT 1 FROM jsonb_each(COALESCE(pt.jawaban::jsonb -> 'corrects', pt.jawaban::jsonb)) e WHERE e.value = 'true'::jsonb)
				WHEN 'PGK' THEN EXISTS (SELECT 1 FROM jsonb_each(COALESCE(pt.jawaban::jsonb -> 'corrects', pt.jawaban::jsonb)) e WHERE e.value = 'true'::jsonb)
				WHEN 'BS' THEN EXISTS (SELECT 1 FROM jsonb_each(COALESCE(pt.jawaban::jsonb -> 'corrects', pt.jawaban::jsonb)) e WHERE jsonb_typeof(e.value) = 'boolean')
				WHEN 'JD' THEN EXISTS (SELECT 1 FROM jsonb_each(COALESCE(pt.jawaban::jsonb -> 'corrects', pt.jawaban::jsonb)) e WHERE jsonb_typeof(e.value) = 'string' AND (e.value #>> '{}') <> '')
				ELSE false
			END
		END
		ELSE false
	END) FROM jadwal_peserta jp JOIN pesertas p ON p.id=jp."pesertaId" JOIN jadwals j ON j.id=jp."jadwalId" JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" LEFT JOIN peserta_logins pl ON pl."jadwalId"=j.id AND pl."pesertaId"=p.id LEFT JOIN peserta_tests pt ON pt."pesertaLoginId"=pl.id WHERE jp."jadwalId"=$1::uuid AND k."sekolahId"=$2::uuid AND p.ruang=$3`
	args := []any{jadwalID, sekolahID, ruang}
	if trimmed := strings.TrimSpace(search); trimmed != "" {
		args = append(args, "%"+trimmed+"%")
		p := len(args)
		query += fmt.Sprintf(` AND (p.username ILIKE $%d OR p.name ILIKE $%d)`, p, p)
	}
	query += ` GROUP BY p.id,p.username,p.name,p.ruang,p.token,j.duration,pl.id,pl.start,pl."end",pl.current_number,pl.checked ORDER BY p.username ASC,p.name ASC`

	rows, err := a.DB.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	datas := []map[string]any{}
	for rows.Next() {
		var id, username, name, participantRuang string
		var pesertaToken *string
		var duration int16
		var loginID *string
		var start, end *time.Time
		var currentNumber *int16
		var checked *bool
		var totalSoal, dikerja int64
		var totalNilai float64
		if err := rows.Scan(&id, &username, &name, &participantRuang, &pesertaToken, &duration, &loginID, &start, &end, &currentNumber, &checked, &totalSoal, &totalNilai, &dikerja); err != nil {
			continue
		}

		pesertaLogins := []map[string]any{}
		if loginID != nil {
			pesertaLogins = append(pesertaLogins, map[string]any{"id": *loginID, "start": start, "end": end, "current_number": jadwalInt16Ptr(currentNumber), "checked": jadwalBoolPtr(checked), "peserta_tests": []map[string]any{{"total_soal": totalSoal, "dikerja": dikerja, "total_nilai": totalNilai}}})
		}
		datas = append(datas, map[string]any{"id": id, "username": username, "name": name, "ruang": participantRuang, "token": pesertaToken, "jadwals": []map[string]any{{"duration": duration}}, "peserta_logins": pesertaLogins})
	}

	if search == "" && a.isRedisReady() {
		rawEntries, err := a.Redis.HGetAll(ctx, examMonitorKey(jadwalID, ruang)).Result()
		if err == nil && len(rawEntries) > 0 {
			redisMap := map[string]map[string]any{}
			for pesertaID, raw := range rawEntries {
				var entry map[string]any
				if json.Unmarshal([]byte(raw), &entry) == nil {
					redisMap[pesertaID] = entry
				}
			}
			for _, row := range datas {
				pesertaID, _ := row["id"].(string)
				entry, ok := redisMap[pesertaID]
				if !ok {
					continue
				}
				if entry["start"] == nil {
					continue
				}
				loginID, _ := entry["loginId"].(string)
				start, _ := entry["start"].(string)
				end, _ := entry["end"]
				if end == nil {
					end = nil
				}
				totalSoal, _ := entry["totalSoal"].(float64)
				dikerja, _ := entry["dikerja"].(float64)
				totalNilai, _ := entry["totalNilai"].(float64)
				row["peserta_logins"] = []map[string]any{{"id": loginID, "start": start, "end": end, "peserta_tests": []map[string]any{{"total_soal": int(totalSoal), "dikerja": int(dikerja), "total_nilai": totalNilai}}}}
				if duration, ok := entry["duration"].(float64); ok {
					row["jadwals"] = []map[string]any{{"duration": int(duration)}}
				}
			}
		}
	}
	sort.SliceStable(datas, func(i, j int) bool {
		return fmt.Sprint(datas[i]["username"])+fmt.Sprint(datas[i]["name"]) < fmt.Sprint(datas[j]["username"])+fmt.Sprint(datas[j]["name"])
	})
	return datas, rows.Err()
}

func (a *App) jadwalStop(ctx context.Context, loginID, jadwalID, sekolahID string) (int, string, error) {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return 500, "", err
	}
	defer tx.Rollback(ctx)
	var pesertaID, ruang string
	err = tx.QueryRow(ctx, `SELECT pl."pesertaId"::text,COALESCE(p.ruang,'') FROM peserta_logins pl JOIN pesertas p ON p.id=pl."pesertaId" JOIN jadwals j ON j.id=pl."jadwalId" JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE pl.id=$1::uuid AND pl."jadwalId"=$2::uuid AND k."sekolahId"=$3::uuid FOR UPDATE OF pl`, loginID, jadwalID, sekolahID).Scan(&pesertaID, &ruang)
	if err == pgx.ErrNoRows {
		return 404, "Data tidak ditemukan", nil
	}
	if err != nil {
		return 500, "", err
	}
	if err := a.ujianFlushExam(ctx, loginID); err != nil {
		return 500, "", err
	}
	if _, err := tx.Exec(ctx, `UPDATE peserta_logins SET "end"=now(),"updatedAt"=now() WHERE id=$1::uuid`, loginID); err != nil {
		return 500, "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return 500, "", err
	}
	session := a.examGetSession(ctx, loginID)
	if session != nil && session.Ruang != nil && *session.Ruang != "" {
		ruang = *session.Ruang
	}
	a.examMarkEnded(ctx, loginID, pesertaID, jadwalID, ruang)
	a.publishExamEvent(ctx, examEvent{Type: "exam.stop", JadwalID: jadwalID, LoginID: loginID, PesertaID: pesertaID, Ruang: ruang})
	return 202, "Ujian berhasil dihentikan", nil
}

func (a *App) jadwalReset(ctx context.Context, loginID, jadwalID, sekolahID string) (int, string, error) {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return 500, "", err
	}
	defer tx.Rollback(ctx)
	var pesertaID, ruang string
	err = tx.QueryRow(ctx, `SELECT pl."pesertaId"::text,COALESCE(p.ruang,'') FROM peserta_logins pl JOIN pesertas p ON p.id=pl."pesertaId" JOIN jadwals j ON j.id=pl."jadwalId" JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE pl.id=$1::uuid AND pl."jadwalId"=$2::uuid AND k."sekolahId"=$3::uuid FOR UPDATE OF pl`, loginID, jadwalID, sekolahID).Scan(&pesertaID, &ruang)
	if err == pgx.ErrNoRows {
		return 404, "Data tidak ditemukan", nil
	}
	if err != nil {
		return 500, "", err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM peserta_logins WHERE id=$1::uuid`, loginID); err != nil {
		return 500, "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return 500, "", err
	}
	session := a.examGetSession(ctx, loginID)
	if session != nil && session.Ruang != nil && *session.Ruang != "" {
		ruang = *session.Ruang
	}
	a.examCleanup(ctx, loginID, pesertaID)
	a.examRemoveMonitorEntry(ctx, jadwalID, ruang, pesertaID)
	a.publishExamEvent(ctx, examEvent{Type: "exam.reset", JadwalID: jadwalID, LoginID: loginID, PesertaID: pesertaID, Ruang: ruang})
	return 202, "Ujian berhasil direset", nil
}

func (a *App) jadwalResetLogin(ctx context.Context, jadwalID, sekolahID string) (int, string, error) {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return 500, "", err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `SELECT DISTINCT p.id::text FROM jadwal_peserta jp JOIN pesertas p ON p.id=jp."pesertaId" JOIN jadwals j ON j.id=jp."jadwalId" JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId" WHERE jp."jadwalId"=$1::uuid AND k."sekolahId"=$2::uuid`, jadwalID, sekolahID)
	if err != nil {
		return 500, "", err
	}
	pesertaIDs := []string{}
	for rows.Next() {
		var pesertaID string
		if rows.Scan(&pesertaID) == nil {
			pesertaIDs = append(pesertaIDs, pesertaID)
		}
	}
	rows.Close()
	if _, err := tx.Exec(ctx, `UPDATE pesertas SET token=NULL,"updatedAt"=now() WHERE "sekolahId"=$1::uuid AND id=ANY($2::uuid[])`, sekolahID, pesertaIDs); err != nil {
		return 500, "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return 500, "", err
	}
	for _, pesertaID := range pesertaIDs {
		a.cacheDel(ctx, "auth:peserta:"+pesertaID)
		a.cacheSet(ctx, "auth:peserta:token:"+pesertaID, "__REVOKED__", 300)
	}
	a.publishExamEvent(ctx, examEvent{Type: "jadwal.resetlogin", JadwalID: jadwalID})
	return 202, "Data login berhasil direset", nil
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		role := func(h http.HandlerFunc) http.HandlerFunc { return a.auth(a.role([]string{"OPERATOR", "PENILAI"}, h)) }

		mux.HandleFunc("GET /api/v1/jadwals/{jid}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			if u == nil || u.SekolahID == nil {
				writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
				return
			}
			page, size := parsePagination(r)
			limit, offset := getPagination(page, size)
			data, err := a.jadwalList(r.Context(), r.PathValue("jid"), r.URL.Query().Get("search"), u.ID, u.Role, *u.SekolahID, page, limit, offset)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			writeJSON(w, 200, data)
		}))

		mux.HandleFunc("POST /api/v1/jadwals/{jid}", role(func(w http.ResponseWriter, r *http.Request) {
			var req jadwalStoreRequest
			if err := a.readJSON(r, &req); err != nil {
				writeErr(w, err)
				return
			}
			u := currentUser(r)
			status, message, err := a.jadwalSave(r.Context(), "", r.PathValue("jid"), *u.SekolahID, u, req)
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			writeError(w, status, message)
		}))

		mux.HandleFunc("GET /api/v1/jadwals/{jid}/{id}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			data, err := a.jadwalFind(r.Context(), r.PathValue("id"), r.PathValue("jid"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			writeJSON(w, 200, data)
		}))

		mux.HandleFunc("PUT /api/v1/jadwals/{jid}/{id}", role(func(w http.ResponseWriter, r *http.Request) {
			var req jadwalStoreRequest
			if err := a.readJSON(r, &req); err != nil {
				writeErr(w, err)
				return
			}
			u := currentUser(r)
			status, message, err := a.jadwalSave(r.Context(), r.PathValue("id"), r.PathValue("jid"), *u.SekolahID, u, req)
			if err != nil {
				writeError(w, 500, "Data gagal disimpan")
				return
			}
			writeError(w, status, message)
		}))

		mux.HandleFunc("DELETE /api/v1/jadwals/{jid}/{id}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			status, message, err := a.jadwalRemove(r.Context(), r.PathValue("id"), r.PathValue("jid"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Data gagal dihapus")
				return
			}
			writeError(w, status, message)
		}))

		mux.HandleFunc("GET /api/v1/jadwals/{jid}/{id}/ruangs", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			ruangs, err := a.jadwalRuangs(r.Context(), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Gagal mengambil data")
				return
			}
			writeJSON(w, 200, ruangs)
		}))

		mux.HandleFunc("GET /api/v1/jadwals/{jid}/{id}/events", role(jadwalEventsHandler(a)))

		mux.HandleFunc("GET /api/v1/jadwals/{jid}/{id}/ruangs/{ruang}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			pesertas, err := a.jadwalMonitor(r.Context(), r.PathValue("id"), r.PathValue("ruang"), r.URL.Query().Get("search"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Gagal mengambil data")
				return
			}
			writeJSON(w, 200, pesertas)
		}))

		mux.HandleFunc("PATCH /api/v1/jadwals/{jid}/{id}/resetlogin", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			status, message, err := a.jadwalResetLogin(r.Context(), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Gagal mereset data")
				return
			}
			writeError(w, status, message)
		}))

		mux.HandleFunc("PATCH /api/v1/jadwals/{jid}/{id}/stop/{loginid}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			status, message, err := a.jadwalStop(r.Context(), r.PathValue("loginid"), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Gagal menghentikan ujian")
				return
			}
			writeError(w, status, message)
		}))

		mux.HandleFunc("PATCH /api/v1/jadwals/{jid}/{id}/reset/{loginid}", role(func(w http.ResponseWriter, r *http.Request) {
			u := currentUser(r)
			status, message, err := a.jadwalReset(r.Context(), r.PathValue("loginid"), r.PathValue("id"), *u.SekolahID)
			if err != nil {
				writeError(w, 500, "Gagal mereset ujian")
				return
			}
			writeError(w, status, message)
		}))
	})
}

var _ pgx.Tx
var _ pgxpool.Pool
var _ pgconn.PgError
