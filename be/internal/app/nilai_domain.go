package app

import (
	"encoding/json"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

// peserta_tests.id berupa integer, jadi kunci payload berupa deretan angka.
var nilaiTestIDPattern = regexp.MustCompile(`(?i)^[0-9]{1,19}$`)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/v1/nilais/{loginId}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, nilaiGetHandler(a))))
		mux.HandleFunc("PATCH /api/v1/nilais/{loginId}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, nilaiSetHandler(a))))
		mux.HandleFunc("GET /api/v1/nilais/{jid}/{ruang}", a.auth(a.role([]string{"OPERATOR", "PENILAI"}, nilaiByJadwalHandler(a))))
	})
}

func nilaiGetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		loginID := r.PathValue("loginId")
		sekolahID := currentSekolahID(r)

		var login struct {
			ID           string
			Checked      bool
			TotalBobot   float64
			PesertaID    string
			PesertaName  string
			PesertaRuang string
			JadwalName   string
		}
		err := a.DB.QueryRow(r.Context(), `SELECT pl.id::text,COALESCE(pl.checked,false),COALESCE((SELECT SUM(pt.bobot) FROM peserta_tests pt WHERE pt."pesertaLoginId"=pl.id),0),p.id::text,p.name,COALESCE(p.ruang,''),COALESCE(j.name,'')
		FROM peserta_logins pl
		JOIN pesertas p ON p.id=pl."pesertaId"
		LEFT JOIN jadwals j ON j.id=pl."jadwalId"
		WHERE pl.id=$1::uuid AND p."sekolahId"=$2::uuid`, loginID, sekolahID).Scan(
			&login.ID,
			&login.Checked,
			&login.TotalBobot,
			&login.PesertaID,
			&login.PesertaName,
			&login.PesertaRuang,
			&login.JadwalName,
		)
		if err != nil {
			if err == pgx.ErrNoRows {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}

		rows, err := a.DB.Query(r.Context(), `SELECT pt.id,pt.num,COALESCE(pt.type,''),COALESCE(pt.text,''),COALESCE(pt.bobot,0),COALESCE(pt.nilai,0),COALESCE(pt.options,''),COALESCE(pt.corrects,''),COALESCE(pt.jawaban,''),COALESCE(si.id::text,''),COALESCE(si."soalId"::text,''),si.type,si.num,si.bobot,COALESCE(si.text,''),COALESCE(si.options,''),COALESCE(si.corrects,'')
			FROM peserta_tests pt
			LEFT JOIN soal_items si ON si.id=pt."soalItemId"
			WHERE pt."pesertaLoginId"=$1::uuid
			ORDER BY pt.num ASC,pt.id ASC`, loginID)
		if err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		defer rows.Close()

		tests := make([]map[string]any, 0)
		for rows.Next() {
			var ptID int
			var ptNum int
			var ptType, ptText, ptOptions, ptCorrects, ptJawaban string
			var ptBobot, ptNilai float64
			var siID, siSoalID, siType, siText, siOptions, siCorrects string
			var siNum int
			var siBobot float64
			var siTypePtr, siTextPtr, siOptionsPtr, siCorrectsPtr *string
			var siNumPtr *int
			var siBobotPtr *float64
			var siIDPtr, siSoalIDPtr *string
			if err := rows.Scan(
				&ptID,
				&ptNum,
				&ptType,
				&ptText,
				&ptBobot,
				&ptNilai,
				&ptOptions,
				&ptCorrects,
				&ptJawaban,
				&siIDPtr,
				&siSoalIDPtr,
				&siTypePtr,
				&siNumPtr,
				&siBobotPtr,
				&siTextPtr,
				&siOptionsPtr,
				&siCorrectsPtr,
			); err != nil {
				continue
			}
			if siIDPtr != nil {
				siID = *siIDPtr
			}
			if siSoalIDPtr != nil {
				siSoalID = *siSoalIDPtr
			}
			if siTypePtr != nil {
				siType = *siTypePtr
			}
			if siNumPtr != nil {
				siNum = *siNumPtr
			}
			if siBobotPtr != nil {
				siBobot = *siBobotPtr
			}
			if siTextPtr != nil {
				siText = *siTextPtr
			}
			if siOptionsPtr != nil {
				siOptions = *siOptionsPtr
			}
			if siCorrectsPtr != nil {
				siCorrects = *siCorrectsPtr
			}

			options := nilaiParseTextJSON(ptOptions)
			if siOptions != "" && options == nil {
				options = nilaiParseTextJSON(siOptions)
			}
			corrects := nilaiParseTextJSON(ptCorrects)
			if siCorrects != "" && corrects == nil {
				corrects = nilaiParseTextJSON(siCorrects)
			}
			jawaban := nilaiParseTextJSON(ptJawaban)

			tests = append(tests, map[string]any{
				"id":       strconv.Itoa(ptID),
				"num":      ptNum,
				"type":     ptType,
				"text":     ptText,
				"bobot":    ptBobot,
				"nilai":    ptNilai,
				"options":  options,
				"corrects": corrects,
				"jawaban":  jawaban,
				"soalItem": map[string]any{
					"id":       siID,
					"soalId":   siSoalID,
					"type":     siType,
					"num":      siNum,
					"bobot":    siBobot,
					"text":     siText,
					"options":  nilaiParseTextJSON(siOptions),
					"corrects": nilaiParseTextJSON(siCorrects),
				},
			})
		}
		if err := rows.Err(); err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}

		writeJSON(w, 200, map[string]any{
			"id":          login.ID,
			"checked":     login.Checked,
			"total_bobot": login.TotalBobot,
			"peserta": map[string]any{
				"id":    login.PesertaID,
				"name":  login.PesertaName,
				"ruang": login.PesertaRuang,
			},
			"jadwal":        map[string]any{"name": login.JadwalName},
			"peserta_tests": tests,
		})
	}
}

func nilaiParseTextJSON(raw string) any {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var value any
	if json.Unmarshal([]byte(raw), &value) == nil {
		return value
	}
	return raw
}

func nilaiNormalizeInput(input, bobot, totalBobot float64) float64 {
	if math.IsNaN(input) || math.IsInf(input, 0) {
		input = 0
	}
	if totalBobot > 0 {
		maxNilai := bobot / totalBobot * 100
		if input > maxNilai {
			input = maxNilai
		}
	}
	if input < 0 {
		input = 0
	}
	return input
}

func nilaiSetHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body map[string]json.RawMessage
		if err := a.readJSON(r, &body); err != nil {
			writeErr(w, err)
			return
		}
		if len(body) > 200 {
			writeError(w, 406, "Terlalu banyak data nilai")
			return
		}

		filtered := make(map[string]float64)
		for key, raw := range body {
			if !nilaiTestIDPattern.MatchString(strings.TrimSpace(key)) {
				continue
			}
			var number float64
			var text string
			if json.Unmarshal(raw, &number) == nil {
				filtered[key] = number
				continue
			}
			if json.Unmarshal(raw, &text) == nil {
				parsed, err := strconv.ParseFloat(strings.TrimSpace(text), 64)
				if err == nil {
					filtered[key] = parsed
					continue
				}
			}
			filtered[key] = 0
		}
		if len(filtered) == 0 {
			writeJSON(w, 200, map[string]string{"message": "Tidak ada perubahan nilai"})
			return
		}

		loginID := r.PathValue("loginId")
		sekolahID := currentSekolahID(r)
		var totalBobot float64
		var jadwalID, pesertaID, ruang string
		err := a.DB.QueryRow(r.Context(), `SELECT COALESCE((SELECT SUM(pt.bobot) FROM peserta_tests pt WHERE pt."pesertaLoginId"=pl.id),0), pl."jadwalId"::text, p.id::text, COALESCE(p.ruang,'')
			FROM peserta_logins pl
			JOIN pesertas p ON p.id=pl."pesertaId"
			WHERE pl.id=$1::uuid AND p."sekolahId"=$2::uuid`, loginID, sekolahID).Scan(&totalBobot, &jadwalID, &pesertaID, &ruang)
		if err != nil {
			if err == pgx.ErrNoRows {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}

		ids := make([]string, 0, len(filtered))
		for id := range filtered {
			ids = append(ids, id)
		}

		tx, err := a.DB.Begin(r.Context())
		if err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		defer tx.Rollback(r.Context())

		rows, err := tx.Query(r.Context(), `SELECT pt.id::text,COALESCE(pt.bobot,0)
			FROM peserta_tests pt
			JOIN peserta_logins pl ON pl.id=pt."pesertaLoginId"
			JOIN pesertas p ON p.id=pl."pesertaId"
			WHERE pl.id=$1::uuid
			AND p."sekolahId"=$2::uuid
			AND pt.id::text = ANY($3)`, loginID, sekolahID, ids)
		if err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}

		updates := make(map[string]float64)
		for rows.Next() {
			var testID string
			var bobot float64
			if err := rows.Scan(&testID, &bobot); err != nil {
				continue
			}
			updates[testID] = nilaiNormalizeInput(filtered[testID], bobot, totalBobot)
		}
		rows.Close()
		if len(updates) == 0 {
			writeJSON(w, 200, map[string]string{"message": "Tidak ada perubahan nilai"})
			return
		}
		for testID, nilai := range updates {
			if _, err := tx.Exec(r.Context(), `UPDATE peserta_tests SET nilai=$1,"updatedAt"=now() WHERE id=$2::text::integer`, nilai, testID); err != nil {
				writeError(w, 500, "Tidak dapat memuat data")
				return
			}
		}
		if _, err := tx.Exec(r.Context(), `UPDATE peserta_logins SET checked=true,"updatedAt"=now() WHERE id=$1::uuid`, loginID); err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		var totalNilai float64
		if err := tx.QueryRow(r.Context(), `SELECT COALESCE(SUM(pt.nilai),0) FROM peserta_tests pt WHERE pt."pesertaLoginId"=$1::uuid`, loginID).Scan(&totalNilai); err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		a.examSyncMonitorTotalNilai(r.Context(), jadwalID, ruang, pesertaID, totalNilai)
		a.publishExamEvent(r.Context(), examEvent{Type: "nilai.update", JadwalID: jadwalID, LoginID: loginID})
		writeJSON(w, 200, map[string]string{"message": "Nilai berhasil diupdate"})
	}
}

func nilaiByJadwalHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		jid := r.PathValue("jid")
		ruang := r.PathValue("ruang")
		sekolahID := currentSekolahID(r)

		rows, err := a.DB.Query(r.Context(), `SELECT p.id::text,p.name,COALESCE(p.username,''),COALESCE(p.ruang,''),COALESCE(pl.id::text,''),COALESCE(SUM(pt.nilai),0),COUNT(pt.id)
			FROM pesertas p
			JOIN jadwal_peserta jp ON jp."pesertaId"=p.id
			LEFT JOIN peserta_logins pl ON pl."pesertaId"=p.id AND pl."jadwalId"=$1::uuid
			LEFT JOIN peserta_tests pt ON pt."pesertaLoginId"=pl.id
			WHERE p."sekolahId"=$2::uuid AND jp."jadwalId"=$1::uuid AND COALESCE(p.ruang,'')=$3
			GROUP BY p.id,p.name,p.username,p.ruang,pl.id
			ORDER BY p.username ASC,p.name ASC`, jid, sekolahID, ruang)
		if err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		defer rows.Close()

		pesertas := make([]map[string]any, 0)
		for rows.Next() {
			var id, name, username, participantRuang, loginID string
			var totalNilai float64
			var totalSoal int64
			if err := rows.Scan(&id, &name, &username, &participantRuang, &loginID, &totalNilai, &totalSoal); err != nil {
				continue
			}
			pesertas = append(pesertas, map[string]any{
				"id":       id,
				"name":     name,
				"username": username,
				"ruang":    participantRuang,
				"peserta_logins": []map[string]any{
					{
						"id": loginID,
						"peserta_tests": []map[string]any{
							{
								"nilai":      math.Round(totalNilai*100) / 100,
								"total_soal": totalSoal,
							},
						},
					},
				},
			})
		}
		if err := rows.Err(); err != nil {
			writeError(w, 500, "Tidak dapat memuat data")
			return
		}
		writeJSON(w, 200, pesertas)
	}
}
