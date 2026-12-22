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
)

const examLateSubmitWindow = 30 * time.Minute
const examClockSkewTolerance = 5 * time.Second

type examLoginContext struct {
	ID         string
	Start      time.Time
	End        *time.Time
	TotalBobot float64
	Partial    bool
	JadwalID   string
	Duration   int
	FromRedis  bool
	AutoClose  bool
}

type examLoginContextKey struct{}

func examUUIDValid(value string) bool {
	return uuidPattern.MatchString(value)
}

func examParseJSONText(raw []byte) any {
	if len(raw) == 0 {
		return nil
	}

	var value any
	if err := json.Unmarshal(raw, &value); err == nil {
		return value
	}

	return string(raw)
}

func examSimilarity(left, right string) float64 {
	left = strings.ToLower(examSanitizePlain(left))
	right = strings.ToLower(examSanitizePlain(right))

	if left == right {
		return 1
	}
	if len(left) < 2 || len(right) < 2 {
		return 0
	}

	tokens := func(value string) map[string]int {
		result := make(map[string]int)
		for i := 0; i+1 < len(value); i++ {
			result[value[i:i+2]]++
		}
		return result
	}

	leftTokens := tokens(left)
	rightTokens := tokens(right)
	intersection := 0
	leftCount := 0
	rightCount := 0

	for token, count := range leftTokens {
		rightCountForToken := rightTokens[token]
		if rightCountForToken > 0 {
			if count < rightCountForToken {
				intersection += count
			} else {
				intersection += rightCountForToken
			}
		}
	}

	for _, count := range leftTokens {
		leftCount += count
	}
	for _, count := range rightTokens {
		rightCount += count
	}

	if leftCount+rightCount == 0 {
		return 0
	}

	return float64(2*intersection) / float64(leftCount+rightCount)
}

func examSanitizePlain(value string) string {
	return SanitizePlainText(value)
}

func examClampNilai(value float64) float64 {
	if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
		return 0
	}
	return value
}

func examScoreAnswer(testType string, bobot, totalBobot float64, partialScoring bool, correctsRaw, relationsRaw, answerRaw, jawabanRaw []byte) (float64, any) {
	maxNilai := bobot
	if totalBobot > 0 {
		maxNilai = bobot / totalBobot * 100
	}

	corrects := make(map[string]any)
	_ = json.Unmarshal(correctsRaw, &corrects)

	payload := make(map[string]any)
	_ = json.Unmarshal(jawabanRaw, &payload)

	incoming := make(map[string]any)
	if jawaban, ok := payload["jawaban"].(map[string]any); ok {
		if selected, ok := jawaban["corrects"].(map[string]any); ok {
			incoming = selected
		}
	}

	if testType == "PG" || testType == "PGK" || testType == "BS" || testType == "JD" {
		normalized := make(map[string]any)

		switch testType {
		case "PG":
			chosen := ""
			allowedKeys := make([]string, 0, len(corrects))
			for key := range corrects {
				allowedKeys = append(allowedKeys, key)
			}
			sort.Strings(allowedKeys)
			for _, key := range allowedKeys {
				if incoming[key] == true {
					chosen = key
					break
				}
			}
			for _, key := range allowedKeys {
				normalized[key] = chosen != "" && key == chosen
			}
		case "PGK":
			for key := range corrects {
				normalized[key] = incoming[key] == true
			}
		case "BS":
			for key, _ := range corrects {
				value := incoming[key]
				if value == true || value == false {
					normalized[key] = value
				} else {
					normalized[key] = nil
				}
			}
		case "JD":
			relations := make([]map[string]any, 0)
			_ = json.Unmarshal(relationsRaw, &relations)
			allowedValues := make(map[string]bool)
			for _, relation := range relations {
				if key, ok := relation["key"].(string); ok {
					allowedValues[key] = true
				}
			}
			for key := range corrects {
				value, _ := incoming[key].(string)
				if allowedValues[value] {
					normalized[key] = value
				} else {
					normalized[key] = nil
				}
			}
		}

		benar := 0
		for key, wanted := range corrects {
			if fmt.Sprint(wanted) == fmt.Sprint(normalized[key]) {
				benar++
			}
		}

		denominator := len(corrects)
		if denominator == 0 {
			denominator = 1
		}

		nilai := float64(benar) / float64(denominator) * maxNilai
		if testType == "PG" && math.Abs(nilai-maxNilai) > 0.001 {
			nilai = 0
		}
		if testType == "PGK" {
			selectedCount := 0
			correctCount := 0
			for _, value := range normalized {
				if value == true {
					selectedCount++
				}
			}
			for _, value := range corrects {
				if value == true {
					correctCount++
				}
			}
			if selectedCount == 0 || selectedCount > correctCount {
				nilai = 0
			}
		}
		if !partialScoring && (testType == "PGK" || testType == "BS" || testType == "JD") && benar < denominator {
			nilai = 0
		}

		return examClampNilai(nilai), map[string]any{"corrects": normalized}
	}

	if testType == "IS" || testType == "U" {
		participant := ""
		if jawaban, ok := payload["jawaban"].(map[string]any); ok {
			if answer, ok := jawaban["answer"].(string); ok {
				participant = answer
			}
		}
		participant = examSanitizePlain(participant)
		kunciAnswer := examSanitizePlain(string(answerRaw))
		nilai := examSimilarity(participant, kunciAnswer) * maxNilai
		return examClampNilai(nilai), map[string]any{"answer": participant}
	}

	return -1, nil
}

func examCorrectsMap(jawaban any) map[string]any {
	value, ok := jawaban.(map[string]any)
	if !ok || value == nil {
		return nil
	}
	if raw, exists := value["corrects"]; exists {
		corrects, _ := raw.(map[string]any)
		return corrects
	}
	return value
}

// examJawabanDikerja mirrors the monitor SQL predicate: an answer only counts as
// worked when it contains a real selection, not an empty normalized shell.
func examJawabanDikerja(test map[string]any) bool {
	if test == nil || test["jawaban"] == nil {
		return false
	}
	testType, _ := test["type"].(string)
	jawaban, ok := test["jawaban"].(map[string]any)
	if !ok || jawaban == nil {
		return false
	}
	if testType == "IS" || testType == "U" {
		answer, _ := jawaban["answer"].(string)
		return answer != ""
	}
	corrects := examCorrectsMap(jawaban)
	if corrects == nil {
		return false
	}
	switch testType {
	case "PG", "PGK":
		for _, value := range corrects {
			if selected, ok := value.(bool); ok && selected {
				return true
			}
		}
	case "BS":
		for _, value := range corrects {
			if _, ok := value.(bool); ok {
				return true
			}
		}
	case "JD":
		for _, value := range corrects {
			if mapped, ok := value.(string); ok && mapped != "" {
				return true
			}
		}
	}
	return false
}

func examAcceptedAnsweredAt(payload []byte, examEnd time.Time, requireAnsweredAt bool) bool {
	var value map[string]any
	if err := json.Unmarshal(payload, &value); err != nil {
		return !requireAnsweredAt
	}

	answeredAt, ok := value["answeredAt"].(float64)
	if !ok {
		return !requireAnsweredAt
	}
	if examEnd.IsZero() {
		return true
	}

	return answeredAt <= float64(examEnd.UnixMilli())+float64(examClockSkewTolerance.Milliseconds())
}

func examMapPayload(request *http.Request) map[string]json.RawMessage {
	var value map[string]json.RawMessage
	_ = json.NewDecoder(request.Body).Decode(&value)
	if value == nil {
		value = make(map[string]json.RawMessage)
	}
	return value
}

func (a *App) ujianFindAlreadyTaken(ctx context.Context, pesertaID string) ([]string, error) {
	rows, err := a.DB.Query(ctx, `
		SELECT DISTINCT j.id::text
		FROM jadwals j
		JOIN jadwal_peserta jp ON jp."jadwalId" = j.id
		JOIN peserta_logins pl ON pl."jadwalId" = j.id AND pl."pesertaId" = $1::uuid
		WHERE jp."pesertaId" = $1::uuid
		  AND j.active = true
		  AND j.start <= now()
		  AND j."end" >= now()
	`, pesertaID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	return ids, rows.Err()
}

func (a *App) ujianList(ctx context.Context, pesertaID string, page, size int) (map[string]any, error) {
	exclude, err := a.ujianFindAlreadyTaken(ctx, pesertaID)
	if err != nil {
		return nil, err
	}
	if size <= 0 {
		size = 10
	}
	if size > 100 {
		size = 100
	}
	if page < 0 {
		page = 0
	}
	offset := page * size

	query := `
		SELECT j.id::text, j.name, j."desc", j.start, j."end", j.duration,
		       j.soal_count, j.shuffle, j.show_score, j.strict_page, j.active,
		       COALESCE(j."jadwalKategoryId"::text,''), COALESCE(k.name,''), COALESCE(k."desc",'')
		FROM jadwals j
		JOIN jadwal_peserta jp ON jp."jadwalId" = j.id
		LEFT JOIN jadwal_kategories k ON k.id = j."jadwalKategoryId"
		WHERE jp."pesertaId" = $1::uuid
		  AND j.active = true
		  AND j.start <= now()
		  AND j."end" >= now()
	`
	args := []any{pesertaID, offset, size}
	if len(exclude) > 0 {
		query += ` AND NOT (j.id::text = ANY($4))`
		args = append(args, exclude)
	}
	query += ` ORDER BY j.start ASC OFFSET $2 LIMIT $3`

	rows, err := a.DB.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	datas := make([]map[string]any, 0)
	for rows.Next() {
		var id, name, desc, kname, kdesc string
		var start, end time.Time
		var duration, soalCount *int16
		var shuffle, showScore, strictPage, active *bool
		var categoryID *string
		if err := rows.Scan(
			&id, &name, &desc, &start, &end, &duration, &soalCount,
			&shuffle, &showScore, &strictPage, &active, &categoryID, &kname, &kdesc,
		); err != nil {
			continue
		}

		datas = append(datas, map[string]any{
			"id":               id,
			"name":             name,
			"desc":             desc,
			"start":            start,
			"end":              end,
			"duration":         examNumPtr(duration),
			"soal_count":       examNumPtr(soalCount),
			"shuffle":          examBoolPtr(shuffle),
			"show_score":       examBoolPtr(showScore),
			"strict_page":      examBoolPtr(strictPage),
			"active":           examBoolPtr(active),
			"jadwalKategoryId": categoryID,
			"jadwal_kategory":  map[string]any{"name": kname, "desc": kdesc},
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	countQuery := `
		SELECT count(DISTINCT j.id)
		FROM jadwals j
		JOIN jadwal_peserta jp ON jp."jadwalId" = j.id
		WHERE jp."pesertaId" = $1::uuid
		  AND j.active = true
		  AND j.start <= now()
		  AND j."end" >= now()
	`
	countArgs := []any{pesertaID}
	if len(exclude) > 0 {
		countQuery += ` AND NOT (j.id::text = ANY($2))`
		countArgs = append(countArgs, exclude)
	}

	var total int64
	if err := a.DB.QueryRow(ctx, countQuery, countArgs...).Scan(&total); err != nil {
		return nil, err
	}
	totalPages := int((total + int64(size) - 1) / int64(size))
	return map[string]any{
		"totalItems":  total,
		"datas":       datas,
		"totalPages":  totalPages,
		"currentPage": page,
	}, nil
}

func examNumPtr(value *int16) any {
	if value == nil {
		return nil
	}
	return *value
}

func examBoolPtr(value *bool) any {
	if value == nil {
		return nil
	}
	return *value
}

func (a *App) ujianGetActiveJadwal(ctx context.Context, jadwalID, pesertaID string) (map[string]any, error) {
	row := a.DB.QueryRow(ctx, `
		SELECT j.id::text, j.name, j.start, j."end", j.duration,
		       j.soal_count, j.shuffle, j.show_score, j.strict_page
		FROM jadwals j
		JOIN jadwal_peserta jp ON jp."jadwalId" = j.id AND jp."pesertaId" = $2::uuid
		WHERE j.id = $1::uuid
		  AND j.active = true
		  AND j.start <= now()
		  AND j."end" >= now()
	`, jadwalID, pesertaID)

	var id, name string
	var start, end time.Time
	var duration, count int16
	var shuffle, showScore, strictPage bool
	if err := row.Scan(&id, &name, &start, &end, &duration, &count, &shuffle, &showScore, &strictPage); err != nil {
		if err == pgx.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}

	return map[string]any{
		"id":              id,
		"name":            name,
		"start":           start,
		"end":             end,
		"duration":        int(duration),
		"soal_count":      int(count),
		"shuffle":         shuffle,
		"show_score":      showScore,
		"strict_page":     strictPage,
		"partial_scoring": true,
	}, nil
}

func examShowScore(jadwal map[string]any) bool {
	value, _ := jadwal["show_score"].(bool)
	return value
}

func examStrictPage(jadwal map[string]any) bool {
	value, _ := jadwal["strict_page"].(bool)
	return value
}

func (a *App) ujianCreateAndGet(ctx context.Context, jadwalID, pesertaID string) (map[string]any, *HTTPError) {
	jadwal, err := a.ujianGetActiveJadwal(ctx, jadwalID, pesertaID)
	if err != nil {
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}
	if jadwal == nil {
		return nil, &HTTPError{Status: 404, Message: "Jadwal tidak ditemukan"}
	}

	var exists bool
	err = a.DB.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM peserta_logins
			WHERE "jadwalId" = $1::uuid AND "pesertaId" = $2::uuid
		)
	`, jadwalID, pesertaID).Scan(&exists)
	if err != nil {
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}
	if exists {
		return nil, &HTTPError{Status: 406, Message: "Anda telah mengikuti ujian ini!"}
	}

	itemIDs := make([]string, 0)
	shuffleQuestions, _ := jadwal["shuffle"].(bool)
	count, _ := jadwal["soal_count"].(int)

	if shuffleQuestions {
		rows, queryErr := a.DB.Query(ctx, `
			SELECT DISTINCT si.id::text
			FROM soal_items si
			JOIN soals s ON s.id = si."soalId"
			JOIN jadwal_soal js ON js."soalId" = s.id
			WHERE js."jadwalId" = $1::uuid
		`, jadwalID)
		if queryErr != nil {
			return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
		}
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				itemIDs = append(itemIDs, id)
			}
		}
		rows.Close()
		if len(itemIDs) == 0 {
			return nil, &HTTPError{Status: 404, Message: "Soal tidak tersedia pada jadwal"}
		}

		itemIDs = ShuffleSeeded(itemIDs, fmt.Sprintf("%s:%s", jadwalID, pesertaID))
		if count > len(itemIDs) {
			count = len(itemIDs)
		}
		itemIDs = itemIDs[:count]
	} else {
		rows, queryErr := a.DB.Query(ctx, `
			SELECT si.id::text
			FROM soal_items si
			JOIN soals s ON s.id = si."soalId"
			JOIN jadwal_soal js ON js."soalId" = s.id
			WHERE js."jadwalId" = $1::uuid
			ORDER BY si.num ASC, si.id ASC
			LIMIT $2
		`, jadwalID, count)
		if queryErr != nil {
			return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
		}
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				itemIDs = append(itemIDs, id)
			}
		}
		rows.Close()
	}

	if len(itemIDs) == 0 {
		return nil, &HTTPError{Status: 404, Message: "Soal tidak tersedia pada jadwal"}
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}
	defer tx.Rollback(ctx)

	var loginID string
	var loginStart time.Time
	err = tx.QueryRow(ctx, `
		INSERT INTO peserta_logins(
			id, start, "end", current_number, checked,
			"createdAt", "updatedAt", "jadwalId", "pesertaId"
		)
		VALUES(
			gen_random_uuid(), now(), NULL, 0, false,
			now(), now(), $1::uuid, $2::uuid
		)
		RETURNING id::text, start
	`, jadwalID, pesertaID).Scan(&loginID, &loginStart)
	if err != nil {
		return nil, &HTTPError{Status: 406, Message: "Anda telah mengikuti ujian ini!"}
	}

	type createdTest struct {
		id                           int
		num                          int
		testType, text               string
		options, corrects, relations string
		labels, answer               string
		bobot                        float64
	}
	created := make([]createdTest, 0, len(itemIDs))
	rows, err := tx.Query(ctx, `
		INSERT INTO peserta_tests(
			type, num, text, bobot, nilai, options, corrects, relations,
			labels, answer, jawaban, "createdAt", "updatedAt",
			"pesertaLoginId", "soalItemId"
		)
		SELECT si.type, (u.ord - 1)::int, si.text, si.bobot, 0, si.options, si.corrects,
		       si.relations, si.labels, si.answer, NULL, now(), now(), $2::uuid, si.id
		FROM unnest($1::uuid[]) WITH ORDINALITY AS u(id, ord)
		JOIN soal_items si ON si.id = u.id
		ORDER BY u.ord
		RETURNING id, num, type, text, bobot, COALESCE(options, ''), COALESCE(corrects, ''),
		          COALESCE(relations, ''), COALESCE(labels, ''), COALESCE(answer, '')
	`, itemIDs, loginID)
	if err != nil {
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}
	for rows.Next() {
		var item createdTest
		if err := rows.Scan(&item.id, &item.num, &item.testType, &item.text, &item.bobot, &item.options, &item.corrects, &item.relations, &item.labels, &item.answer); err == nil {
			created = append(created, item)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}
	rows.Close()
	sort.Slice(created, func(i, j int) bool { return created[i].num < created[j].num })

	redisTests := make([]examRedisTest, 0, len(created))
	pesertaTests := make([]map[string]any, 0, len(created))
	totalBobot := 0.0
	for _, item := range created {
		optionsValue := examParseJSONText([]byte(item.options))
		relationsValue := examParseJSONText([]byte(item.relations))
		labelsValue := examParseJSONText([]byte(item.labels))
		totalBobot += item.bobot
		redisTests = append(redisTests, examRedisTest{
			ID: item.id, Num: item.num, Type: item.testType, Corrects: item.corrects,
			Relations: item.relations, Answer: item.answer, Bobot: item.bobot,
			Jawaban: "", Nilai: 0, Text: item.text, Options: item.options, Labels: item.labels,
		})
		pesertaTests = append(pesertaTests, map[string]any{
			"id": item.id, "type": item.testType, "num": item.num, "text": item.text,
			"options": optionsValue, "labels": labelsValue, "relations": relationsValue,
			"jawaban": nil,
		})
	}
	if len(redisTests) == 0 {
		return nil, &HTTPError{Status: 404, Message: "Soal tidak tersedia pada jadwal"}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, &HTTPError{Status: 500, Message: "Tidak dapat mengambil data"}
	}

	var pesertaName, pesertaUsername, pesertaRuang string
	_ = a.DB.QueryRow(ctx, `
		SELECT name, username, COALESCE(ruang, '')
		FROM pesertas
		WHERE id = $1::uuid
	`, pesertaID).Scan(&pesertaName, &pesertaUsername, &pesertaRuang)

	jadwalEnd, _ := jadwal["end"].(time.Time)
	duration, _ := jadwal["duration"].(int)
	jadwalName, _ := jadwal["name"].(string)

	a.examWarmUp(
		ctx,
		loginID,
		pesertaID,
		jadwalID,
		loginStart,
		duration,
		totalBobot,
		true,
		examShowScore(jadwal),
		examStrictPage(jadwal),
		jadwalName,
		&jadwalEnd,
		pesertaRuang,
		pesertaName,
		pesertaUsername,
		redisTests,
	)

	return map[string]any{
		"id":              loginID,
		"start":           loginStart,
		"end":             nil,
		"current_number":  0,
		"total_bobot":     totalBobot,
		"partial_scoring": true,
		"jadwal": map[string]any{
			"name":        jadwalName,
			"start":       loginStart,
			"end":         jadwalEnd,
			"duration":    duration,
			"show_score":  examShowScore(jadwal),
			"strict_page": examStrictPage(jadwal),
		},
		"peserta_tests": pesertaTests,
		"server_time":   time.Now().UnixMilli(),
	}, nil
}

func nilIfExamString(value *string) []byte {
	if value == nil {
		return nil
	}
	return []byte(*value)
}

func (a *App) ujianGetSelesai(ctx context.Context, pesertaID string, page, size int) (map[string]any, error) {
	if page < 0 {
		page = 0
	}
	if size <= 0 {
		size = 10
	}
	if size > 100 {
		size = 100
	}
	offset := page * size

	rows, err := a.DB.Query(ctx, `
		SELECT pl.id::text, pl.start, pl."end",
		       j.name, j."desc", j.duration, j.show_score, j.soal_count,
		       jk.name, jk."desc",
		       COALESCE(ROUND(SUM(pt.nilai)::numeric, 2), 0)::float8,
		       COUNT(pt.id)
		FROM peserta_logins pl
		JOIN jadwals j ON j.id = pl."jadwalId"
		LEFT JOIN jadwal_kategories jk ON jk.id = j."jadwalKategoryId"
		LEFT JOIN peserta_tests pt ON pt."pesertaLoginId" = pl.id
		WHERE pl."pesertaId" = $1::uuid
		  AND (
			pl."end" IS NOT NULL
			OR pl.start > now() - make_interval(mins => j.duration)
		  )
		GROUP BY pl.id, pl.start, pl."end", j.name, j."desc", j.duration,
		         j.show_score, j.soal_count, jk.name, jk."desc"
		ORDER BY pl."end" DESC NULLS LAST, pl.start DESC
		LIMIT $2 OFFSET $3
	`, pesertaID, size, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	datas := make([]map[string]any, 0)
	for rows.Next() {
		var id, name, desc, categoryName, categoryDesc string
		var start *time.Time
		var end *time.Time
		var duration, soalCount int16
		var showScore bool
		var nilai float64
		var total int64
		if err := rows.Scan(
			&id, &start, &end, &name, &desc, &duration, &showScore,
			&soalCount, &categoryName, &categoryDesc, &nilai, &total,
		); err == nil {
			datas = append(datas, map[string]any{
				"id":         id,
				"start":      start,
				"end":        end,
				"nilai":      nilai,
				"total_soal": total,
				"jadwal": map[string]any{
					"name":       name,
					"desc":       desc,
					"duration":   duration,
					"show_score": showScore,
					"soal_count": soalCount,
					"jadwal_kategory": map[string]any{
						"name": categoryName,
						"desc": categoryDesc,
					},
				},
			})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	var count int64
	if err := a.DB.QueryRow(ctx, `
		SELECT count(*)
		FROM peserta_logins pl
		JOIN jadwals j ON j.id = pl."jadwalId"
		WHERE pl."pesertaId" = $1::uuid
		  AND (
			pl."end" IS NOT NULL
			OR pl.start > now() - make_interval(mins => j.duration)
		  )
	`, pesertaID).Scan(&count); err != nil {
		return nil, err
	}

	pages := int((count + int64(size) - 1) / int64(size))
	return map[string]any{
		"totalItems":  count,
		"datas":       datas,
		"totalPages":  pages,
		"currentPage": page,
	}, nil
}

func (a *App) ujianSaveRedis(ctx context.Context, data map[string]json.RawMessage, loginID, pesertaID string, session *examRedisSession) bool {
	allTests := a.examGetTests(ctx, loginID)
	if allTests == nil {
		return false
	}

	maxNumber := -1
	updates := make(map[string]map[string]any)
	for testID, raw := range data {
		test, ok := allTests[testID]
		if !ok {
			continue
		}

		var payload map[string]any
		if err := json.Unmarshal(raw, &payload); err != nil {
			continue
		}
		examPayloadRaw, _ := json.Marshal(payload)

		start, err := time.Parse(time.RFC3339Nano, session.Start)
		if err != nil {
			continue
		}
		examEnd := start.Add(time.Duration(session.Duration) * time.Minute)
		if !examAcceptedAnsweredAt(examPayloadRaw, examEnd, false) {
			continue
		}

		testType, _ := test["type"].(string)
		bobot, _ := test["bobot"].(float64)
		correctRaw, _ := json.Marshal(test["corrects"])
		relationsRaw, _ := json.Marshal(test["relations"])
		answerRaw := []byte(fmt.Sprint(test["answer"]))
		if test["answer"] == nil {
			answerRaw = nil
		}

		nilai, jawaban := examScoreAnswer(testType, bobot, session.TotalBobot, session.PartialScoring, correctRaw, relationsRaw, answerRaw, examPayloadRaw)
		if nilai < 0 {
			continue
		}

		updated := make(map[string]any)
		for key, value := range test {
			updated[key] = value
		}
		updated["nilai"] = nilai
		updated["jawaban"] = jawaban
		updates[testID] = updated
		allTests[testID] = updated

		if num, ok := test["num"].(float64); ok && int(num) > maxNumber {
			maxNumber = int(num)
		}
	}
	if len(updates) > 0 {
		if !a.examSaveAnswers(ctx, loginID, updates) {
			return false
		}
	}

	if maxNumber >= 0 {
		a.examUpdateCurrentNumber(ctx, loginID, maxNumber)
	}

	totalNilai := 0.0
	dikerja := 0
	for _, test := range allTests {
		if nilai, ok := test["nilai"].(float64); ok {
			totalNilai += nilai
		}
		if examJawabanDikerja(test) {
			dikerja++
		}
	}

	if session.JadwalID != "" && session.Ruang != nil {
		a.examUpdateMonitor(ctx, session.JadwalID, *session.Ruang, pesertaID, map[string]any{
			"totalNilai":    math.Round(totalNilai*100) / 100,
			"dikerja":       dikerja,
			"currentNumber": maxNumber,
		})
	}
	return true
}

func (a *App) ujianFlushExam(ctx context.Context, loginID string) error {
	ids := a.examGetDirtyTestIDs(ctx, loginID)
	if len(ids) == 0 {
		a.examRemoveDirtyLogin(ctx, loginID)
		return nil
	}
	rawTests, err := a.examGetTestsRawByIDs(ctx, loginID, ids)
	if err != nil {
		return err
	}
	if len(rawTests) == 0 {
		return nil
	}
	allTests := examDecodeRawTests(rawTests)
	session := a.examGetSession(ctx, loginID)

	testIDs := make([]int32, 0, len(ids))
	nilais := make([]float64, 0, len(ids))
	jawabans := make([]string, 0, len(ids))
	for _, id := range ids {
		test := allTests[id]
		if test == nil {
			continue
		}
		testNumber, err := strconv.ParseInt(id, 10, 32)
		if err != nil {
			continue
		}
		nilai := 0.0
		if value, ok := test["nilai"].(float64); ok {
			nilai = value
		}
		jawaban, _ := json.Marshal(test["jawaban"])
		if test["jawaban"] == nil {
			jawaban = []byte("null")
		}
		testIDs = append(testIDs, int32(testNumber))
		nilais = append(nilais, nilai)
		jawabans = append(jawabans, string(jawaban))
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if len(testIDs) > 0 {
		_, err = tx.Exec(ctx, `
			UPDATE peserta_tests pt
			SET nilai = v.nilai, jawaban = v.jawaban, "updatedAt" = now()
			FROM unnest($1::int[], $2::float8[], $3::text[]) AS v(id, nilai, jawaban)
			WHERE pt.id = v.id AND pt."pesertaLoginId" = $4::uuid
		`, testIDs, nilais, jawabans, loginID)
		if err != nil {
			return err
		}
	}

	if session != nil {
		_, err = tx.Exec(ctx, `
			UPDATE peserta_logins
			SET current_number = GREATEST(COALESCE(current_number, 0), $1), "updatedAt" = now()
			WHERE id = $2::uuid
		`, session.CurrentNumber, loginID)
		if err != nil {
			return err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if err := a.examClearDirtyTestIDsIfUnchanged(ctx, loginID, rawTests); err != nil {
		return err
	}
	if len(testIDs) > 0 && session != nil && session.JadwalID != "" {
		a.publishExamEvent(ctx, examEvent{Type: "exam.flush", JadwalID: session.JadwalID, LoginID: loginID, PesertaID: session.PesertaID, Ruang: examStringPointer(session.Ruang)})
	}
	return nil
}

func (a *App) ujianSaveDB(ctx context.Context, data map[string]json.RawMessage, loginID, pesertaID string, allowClosed, requireAnsweredAt bool, examEnd time.Time) error {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	query := `
		SELECT pl.id::text,
		       COALESCE((SELECT SUM(pt.bobot) FROM peserta_tests pt WHERE pt."pesertaLoginId" = pl.id), 0),
		       true
		FROM peserta_logins pl
		WHERE pl.id = $1::uuid AND pl."pesertaId" = $2::uuid
	`
	if !allowClosed {
		query += ` AND pl."end" IS NULL`
	}

	var id string
	var totalBobot float64
	var partialScoring bool
	if err := tx.QueryRow(ctx, query, loginID, pesertaID).Scan(&id, &totalBobot, &partialScoring); err != nil {
		if err == pgx.ErrNoRows {
			return tx.Commit(ctx)
		}
		return err
	}

	maxNumber := -1
	for testID, raw := range data {
		number, err := strconv.Atoi(testID)
		if err != nil {
			continue
		}

		var payload map[string]any
		if err := json.Unmarshal(raw, &payload); err != nil {
			continue
		}
		payloadRaw, _ := json.Marshal(payload)
		if !examAcceptedAnsweredAt(payloadRaw, examEnd, requireAnsweredAt) {
			continue
		}

		var testType, corrects, relations, answer string
		var bobot float64
		var num int
		err = tx.QueryRow(ctx, `
			SELECT type, num, COALESCE(corrects, ''), COALESCE(relations, ''),
			       COALESCE(answer, ''), bobot
			FROM peserta_tests
			WHERE id = $1 AND "pesertaLoginId" = $2::uuid
			FOR UPDATE
		`, number, loginID).Scan(&testType, &num, &corrects, &relations, &answer, &bobot)
		if err != nil {
			continue
		}

		nilai, jawaban := examScoreAnswer(testType, bobot, totalBobot, partialScoring, []byte(corrects), []byte(relations), []byte(answer), payloadRaw)
		if nilai < 0 {
			continue
		}
		jawabanRaw, _ := json.Marshal(jawaban)
		_, err = tx.Exec(ctx, `
			UPDATE peserta_tests
			SET nilai = $1, jawaban = $2, "updatedAt" = now()
			WHERE id = $3 AND "pesertaLoginId" = $4::uuid
		`, nilai, string(jawabanRaw), number, loginID)
		if err != nil {
			return err
		}
		if num > maxNumber {
			maxNumber = num
		}
	}

	if maxNumber >= 0 {
		_, err = tx.Exec(ctx, `
			UPDATE peserta_logins
			SET current_number = GREATEST(COALESCE(current_number, 0), $1),
			    "updatedAt" = now()
			WHERE id = $2::uuid AND "pesertaId" = $3::uuid
		`, maxNumber, loginID, pesertaID)
		if err != nil {
			return err
		}
	}

	return tx.Commit(ctx)
}

func (a *App) examReadLoginMiddleware() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil {
			return
		}

		if a.isRedisReady() {
			loginID := a.examGetActiveLoginID(r.Context(), u.ID)
			if loginID != "" {
				session := a.examGetSession(r.Context(), loginID)
				if session != nil && session.End == nil {
					tests := a.examGetTests(r.Context(), loginID)
					if len(tests) > 0 {
						start, err := time.Parse(time.RFC3339Nano, session.Start)
						if err == nil {
							pesertaTests := make([]map[string]any, 0)
							for testID, test := range tests {
								number := 0
								if value, ok := test["num"].(float64); ok {
									number = int(value)
								}
								pesertaTests = append(pesertaTests, map[string]any{
									"id":        testID,
									"type":      test["type"],
									"num":       number,
									"text":      test["text"],
									"options":   test["options"],
									"labels":    test["labels"],
									"relations": test["relations"],
									"jawaban":   test["jawaban"],
								})
							}
							sort.Slice(pesertaTests, func(i, j int) bool {
								leftNum, _ := pesertaTests[i]["num"].(int)
								rightNum, _ := pesertaTests[j]["num"].(int)
								if leftNum != rightNum {
									return leftNum < rightNum
								}
								return fmt.Sprint(pesertaTests[i]["id"]) < fmt.Sprint(pesertaTests[j]["id"])
							})

							end := start.Add(time.Duration(session.Duration) * time.Minute)
							result := map[string]any{
								"id":              loginID,
								"pesertaId":       session.PesertaID,
								"jadwalId":        session.JadwalID,
								"start":           session.Start,
								"end":             session.End,
								"current_number":  session.CurrentNumber,
								"total_bobot":     session.TotalBobot,
								"partial_scoring": session.PartialScoring,
								"jadwal": map[string]any{
									"name":        session.JadwalName,
									"start":       session.Start,
									"end":         session.JadwalEnd,
									"duration":    session.Duration,
									"show_score":  session.ShowScore,
									"strict_page": session.StrictPage,
								},
								"peserta_tests": pesertaTests,
								"server_time":   time.Now().UnixMilli(),
							}
							if end.Before(time.Now()) {
								result["expired"] = true
							}
							writeJSON(w, http.StatusOK, result)
							return
						}
					}
				}
			}
		}

		var loginID string
		var start time.Time
		var currentNumber int16
		var totalBobot float64
		var jadwalID, name, desc string
		var jadwalEnd time.Time
		var duration int16
		var showScore, strictPage bool
		err := a.DB.QueryRow(r.Context(), `
			SELECT pl.id::text, pl.start, pl.current_number,
			       COALESCE((SELECT SUM(pt.bobot) FROM peserta_tests pt WHERE pt."pesertaLoginId" = pl.id), 0),
			       COALESCE(pl."jadwalId"::text,''), j.name, j."desc", j."end", j.duration,
			       j.show_score, j.strict_page
			FROM peserta_logins pl
			JOIN jadwals j ON j.id = pl."jadwalId"
			WHERE pl."pesertaId" = $1::uuid
			  AND pl."end" IS NULL
			  AND j.active = true
			LIMIT 1
		`, u.ID).Scan(&loginID, &start, &currentNumber, &totalBobot, &jadwalID, &name, &desc, &jadwalEnd, &duration, &showScore, &strictPage)
		if err != nil {
			a.ujianListAndNext(w, r)
			return
		}

		pesertaTests := make([]map[string]any, 0)
		rows, err := a.DB.Query(r.Context(), `
			SELECT id, type, num, text, options, labels, relations, jawaban
			FROM peserta_tests
			WHERE "pesertaLoginId" = $1::uuid
			ORDER BY num ASC, id ASC
		`, loginID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var testID int
				var testType, text string
				var number int
				var options, labels, relations, jawaban *string
				if rows.Scan(&testID, &testType, &number, &text, &options, &labels, &relations, &jawaban) == nil {
					pesertaTests = append(pesertaTests, map[string]any{
						"id":        testID,
						"type":      testType,
						"num":       number,
						"text":      text,
						"options":   examParseJSONText(nilIfExamString(options)),
						"labels":    examParseJSONText(nilIfExamString(labels)),
						"relations": examParseJSONText(nilIfExamString(relations)),
						"jawaban":   examParseJSONText(nilIfExamString(jawaban)),
					})
				}
			}
		}

		end := start.Add(time.Duration(duration) * time.Minute)
		result := map[string]any{
			"id":              loginID,
			"pesertaId":       u.ID,
			"jadwalId":        jadwalID,
			"start":           start,
			"end":             nil,
			"current_number":  currentNumber,
			"total_bobot":     totalBobot,
			"partial_scoring": true,
			"jadwal": map[string]any{
				"name":        name,
				"start":       start,
				"end":         jadwalEnd,
				"duration":    duration,
				"show_score":  showScore,
				"strict_page": strictPage,
			},
			"peserta_tests": pesertaTests,
			"server_time":   time.Now().UnixMilli(),
		}
		if end.Before(time.Now()) {
			result["expired"] = true
		}
		writeJSON(w, http.StatusOK, result)
	}
}

func (a *App) ujianListAndNext(w http.ResponseWriter, r *http.Request) {
	page, size := parsePagination(r)
	user := currentUser(r)
	if user == nil {
		writeError(w, 401, "Anda tidak memiliki akses")
		return
	}
	result, err := a.ujianList(r.Context(), user.ID, page, size)
	if err != nil {
		writeError(w, 500, "Tidak dapat mengambil data")
		return
	}
	writeJSON(w, 200, result)
}

func (a *App) examTesMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := currentUser(r)
		if user == nil {
			writeError(w, 401, "Sesi ujian tidak valid")
			return
		}
		loginID := r.PathValue("loginId")
		isLateSubmit := strings.HasSuffix(r.URL.Path, "/late-submit") || strings.HasSuffix(r.URL.Path, "force-stop")

		if a.isRedisReady() {
			session := a.examGetSession(r.Context(), loginID)
			if session != nil && session.PesertaID == user.ID {
				if !isLateSubmit && session.End != nil {
					writeError(w, 406, "Ujian telah selesai")
					return
				}

				start, err := time.Parse(time.RFC3339Nano, session.Start)
				if err != nil {
					writeError(w, 406, "Ujian telah selesai")
					return
				}
				end := start.Add(time.Duration(session.Duration) * time.Minute)
				if end.Before(time.Now()) {
					if isLateSubmit {
						contextValue := &examLoginContext{
							ID:         loginID,
							Start:      start,
							End:        session.EndTime(),
							TotalBobot: session.TotalBobot,
							Partial:    session.PartialScoring,
							JadwalID:   session.JadwalID,
							Duration:   session.Duration,
							FromRedis:  true,
							AutoClose:  true,
						}
						ctx := context.WithValue(r.Context(), examLoginContextKey{}, contextValue)
						next(w, r.WithContext(ctx))
						return
					}

					_, _ = a.DB.Exec(r.Context(), `
						UPDATE peserta_logins
						SET "end" = now(), "updatedAt" = now()
						WHERE id = $1::uuid AND "pesertaId" = $2::uuid AND "end" IS NULL
					`, loginID, user.ID)
					a.examMarkEnded(r.Context(), loginID, user.ID, session.JadwalID, examStringPointer(session.Ruang))
					a.publishExamEvent(r.Context(), examEvent{Type: "exam.stop", JadwalID: session.JadwalID, LoginID: loginID, PesertaID: user.ID, Ruang: examStringPointer(session.Ruang)})
					writeError(w, 406, "Ujian telah selesai")
					return
				}

				contextValue := &examLoginContext{
					ID:         loginID,
					Start:      start,
					End:        session.EndTime(),
					TotalBobot: session.TotalBobot,
					Partial:    session.PartialScoring,
					JadwalID:   session.JadwalID,
					Duration:   session.Duration,
					FromRedis:  true,
				}
				ctx := context.WithValue(r.Context(), examLoginContextKey{}, contextValue)
				next(w, r.WithContext(ctx))
				return
			}
		}

		query := `
			SELECT pl.id::text, pl.start, pl."end", j.duration, pl."jadwalId"::text
			FROM peserta_logins pl
			JOIN jadwals j ON j.id = pl."jadwalId"
			WHERE pl.id = $1::uuid AND pl."pesertaId" = $2::uuid
			  AND j.active = true
		`
		if !isLateSubmit {
			query += ` AND pl."end" IS NULL`
		}

		var id string
		var start time.Time
		var end *time.Time
		var duration int16
		var jadwalID string
		if err := a.DB.QueryRow(r.Context(), query, loginID, user.ID).Scan(&id, &start, &end, &duration, &jadwalID); err != nil {
			writeError(w, 406, "Ujian telah selesai")
			return
		}

		if start.Add(time.Duration(duration) * time.Minute).Before(time.Now()) {
			if isLateSubmit {
				contextValue := &examLoginContext{
					ID:        loginID,
					Start:     start,
					End:       end,
					Duration:  int(duration),
					AutoClose: true,
				}
				ctx := context.WithValue(r.Context(), examLoginContextKey{}, contextValue)
				next(w, r.WithContext(ctx))
				return
			}
			_, _ = a.DB.Exec(r.Context(), `
				UPDATE peserta_logins
				SET "end" = now(), "updatedAt" = now()
				WHERE id = $1::uuid AND "pesertaId" = $2::uuid AND "end" IS NULL
			`, loginID, user.ID)
			a.publishExamEvent(r.Context(), examEvent{Type: "exam.stop", JadwalID: jadwalID, LoginID: loginID, PesertaID: user.ID})
			writeError(w, 406, "Ujian telah selesai")
			return
		}

		contextValue := &examLoginContext{
			ID:       loginID,
			Start:    start,
			End:      end,
			Duration: int(duration),
		}
		ctx := context.WithValue(r.Context(), examLoginContextKey{}, contextValue)
		next(w, r.WithContext(ctx))
	}
}

func examLoginFromContext(request *http.Request) *examLoginContext {
	value, _ := request.Context().Value(examLoginContextKey{}).(*examLoginContext)
	return value
}

func examStringPointer(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func (session *examRedisSession) EndTime() *time.Time {
	if session.End == nil {
		return nil
	}
	value, err := time.Parse(time.RFC3339Nano, *session.End)
	if err != nil {
		return nil
	}
	return &value
}

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/ujian", a.auth(a.pesertaOnly(a.examReadLoginMiddleware())))

		mux.HandleFunc("GET /api/v1/ujian/selesai", a.auth(a.pesertaOnly(func(w http.ResponseWriter, r *http.Request) {
			user := currentUser(r)
			page, size := parsePagination(r)
			result, err := a.ujianGetSelesai(r.Context(), user.ID, page, size)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			writeJSON(w, 200, result)
		})))

		mux.HandleFunc("POST /api/v1/ujian/tes", a.auth(a.pesertaOnly(func(w http.ResponseWriter, r *http.Request) {
			user := currentUser(r)
			var body struct {
				ID string `json:"id"`
			}
			if err := a.readJSON(r, &body); err != nil {
				writeErr(w, err)
				return
			}
			if body.ID == "" || !examUUIDValid(body.ID) {
				writeError(w, 406, "Jadwal ID tidak valid")
				return
			}

			result, httpErr := a.ujianCreateAndGet(r.Context(), body.ID, user.ID)
			if httpErr != nil {
				writeError(w, httpErr.Status, httpErr.Message)
				return
			}
			a.publishExamEvent(r.Context(), examEvent{Type: "exam.start", JadwalID: body.ID, PesertaID: user.ID})
			writeJSON(w, 200, result)
		})))

		mux.HandleFunc("PUT /api/v1/ujian/{loginId}", a.auth(a.pesertaOnly(a.examTesMiddleware(func(w http.ResponseWriter, r *http.Request) {
			loginContext := examLoginFromContext(r)
			if loginContext == nil {
				writeError(w, 401, "Sesi ujian tidak valid")
				return
			}

			user := currentUser(r)
			data := examMapPayload(r)
			examEnd := loginContext.Start.Add(time.Duration(loginContext.Duration) * time.Minute)
			if loginContext.FromRedis {
				session := a.examGetSession(r.Context(), loginContext.ID)
				if session == nil || !a.ujianSaveRedis(r.Context(), data, loginContext.ID, user.ID, session) {
					writeError(w, 500, "Gagal menyimpan jawaban")
					return
				}
				if loginContext.AutoClose {
					if err := a.ujianFlushExam(r.Context(), loginContext.ID); err != nil {
						writeError(w, 500, "Gagal menyimpan data ujian ke database. Silakan coba lagi.")
						return
					}
					a.examMarkEnded(r.Context(), loginContext.ID, user.ID, session.JadwalID, examStringPointer(session.Ruang))
					a.publishExamEvent(r.Context(), examEvent{Type: "exam.stop", JadwalID: session.JadwalID, LoginID: loginContext.ID, PesertaID: user.ID, Ruang: examStringPointer(session.Ruang)})
					writeError(w, 202, "Data disimpan, ujian ditutup otomatis (waktu habis)")
					return
				}
			} else {
				if err := a.ujianSaveDB(r.Context(), data, loginContext.ID, user.ID, false, false, examEnd); err != nil {
					writeError(w, 500, "Gagal menyimpan jawaban")
					return
				}
			}

			if loginContext.AutoClose {
				_, _ = a.DB.Exec(r.Context(), `
					UPDATE peserta_logins
					SET "end" = now(), "updatedAt" = now()
					WHERE id = $1::uuid AND "pesertaId" = $2::uuid AND "end" IS NULL
				`, loginContext.ID, user.ID)
				writeError(w, 202, "Data disimpan, ujian ditutup otomatis (waktu habis)")
				return
			}
			writeError(w, 202, "Data berhasil disimpan")
		}))))

		stopHandler := func(w http.ResponseWriter, r *http.Request) {
			loginContext := examLoginFromContext(r)
			if loginContext == nil {
				writeError(w, 401, "Sesi ujian tidak valid")
				return
			}

			user := currentUser(r)
			jadwalID := loginContext.JadwalID
			ruang := ""
			if a.isRedisReady() {
				session := a.examGetSession(r.Context(), loginContext.ID)
				if session != nil {
					_ = a.ujianFlushExam(r.Context(), loginContext.ID)
					a.examMarkEnded(r.Context(), loginContext.ID, user.ID, session.JadwalID, examStringPointer(session.Ruang))
					jadwalID = session.JadwalID
					ruang = examStringPointer(session.Ruang)
				}
			}
			_, _ = a.DB.Exec(r.Context(), `
				UPDATE peserta_logins
				SET "end" = now(), "updatedAt" = now()
				WHERE id = $1::uuid AND "pesertaId" = $2::uuid AND "end" IS NULL
			`, loginContext.ID, user.ID)
			if jadwalID != "" {
				a.publishExamEvent(r.Context(), examEvent{Type: "exam.stop", JadwalID: jadwalID, LoginID: loginContext.ID, PesertaID: user.ID, Ruang: ruang})
			}
			writeError(w, 202, "Ujian berhasil dihentikan")
		}

		mux.HandleFunc("PATCH /api/v1/ujian/{loginId}", a.auth(a.pesertaOnly(a.examTesMiddleware(stopHandler))))
		mux.HandleFunc("POST /api/v1/ujian/{loginId}/force-stop", a.auth(a.pesertaOnly(a.examTesMiddleware(stopHandler))))

		mux.HandleFunc("POST /api/v1/ujian/{loginId}/late-submit", a.auth(a.pesertaOnly(a.examTesMiddleware(func(w http.ResponseWriter, r *http.Request) {
			loginContext := examLoginFromContext(r)
			if loginContext == nil {
				writeError(w, 401, "Sesi ujian tidak valid")
				return
			}

			user := currentUser(r)
			data := examMapPayload(r)
			if a.isRedisReady() {
				session := a.examGetSession(r.Context(), loginContext.ID)
				if session != nil && session.PesertaID == user.ID {
					if session.End != nil {
						closedAt, err := time.Parse(time.RFC3339Nano, *session.End)
						if err == nil && time.Since(closedAt) > examLateSubmitWindow {
							writeError(w, 410, "Batas waktu pengiriman jawaban telah habis")
							return
						}
					}
					if !a.ujianSaveRedis(r.Context(), data, loginContext.ID, user.ID, session) {
						writeError(w, 500, "Gagal menyimpan jawaban")
						return
					}
					if err := a.ujianFlushExam(r.Context(), loginContext.ID); err != nil {
						writeError(w, 500, "Gagal menyimpan jawaban")
						return
					}
					writeError(w, 202, "Jawaban terlambat berhasil disimpan")
					return
				}
			}

			var start time.Time
			var end time.Time
			var duration int16
			err := a.DB.QueryRow(r.Context(), `
				SELECT pl.start, pl."end", j.duration
				FROM peserta_logins pl
				JOIN jadwals j ON j.id = pl."jadwalId"
				WHERE pl.id = $1::uuid
				  AND pl."pesertaId" = $2::uuid
				  AND pl."end" IS NOT NULL
			`, loginContext.ID, user.ID).Scan(&start, &end, &duration)
			if err != nil {
				if err == pgx.ErrNoRows {
					writeError(w, 404, "Ujian tidak ditemukan")
					return
				}
				writeError(w, 500, "Gagal menyimpan jawaban")
				return
			}
			if time.Since(end) > examLateSubmitWindow {
				writeError(w, 410, "Batas waktu pengiriman jawaban telah habis")
				return
			}

			examEnd := start.Add(time.Duration(duration) * time.Minute)
			if err := a.ujianSaveDB(r.Context(), data, loginContext.ID, user.ID, true, true, examEnd); err != nil {
				writeError(w, 500, "Gagal menyimpan jawaban")
				return
			}
			writeError(w, 202, "Jawaban terlambat berhasil disimpan")
		}))))
	})
}
