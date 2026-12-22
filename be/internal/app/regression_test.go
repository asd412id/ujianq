package app

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

func TestSoalitemInputAcceptsStringNumbers(t *testing.T) {
	var in []soalitemInput
	payload := `[{"type":"PG","num":"3","text":"<p>a</p>","bobot":"6.5","shuffle":true,"answer":null}]`
	if err := json.Unmarshal([]byte(payload), &in); err != nil {
		t.Fatalf("unmarshal gagal: %v", err)
	}
	if len(in) != 1 || in[0].Num == nil || int(*in[0].Num) != 3 {
		t.Fatalf("num string tidak terbaca: %+v", in)
	}
	if in[0].Bobot == nil || float64(*in[0].Bobot) != 6.5 {
		t.Fatalf("bobot string tidak terbaca: %+v", in[0].Bobot)
	}
}

func TestSoalitemInputRejectsInvalidNumbers(t *testing.T) {
	var in []soalitemInput
	if err := json.Unmarshal([]byte(`[{"num":"abc"}]`), &in); err == nil {
		t.Fatalf("num bukan angka seharusnya ditolak")
	}
	if err := json.Unmarshal([]byte(`[{"bobot":"x"}]`), &in); err == nil {
		t.Fatalf("bobot bukan angka seharusnya ditolak")
	}
}

func TestNilaiTestIDPattern(t *testing.T) {
	for _, v := range []string{"19077", "1", "9999999999999999999"} {
		if !nilaiTestIDPattern.MatchString(v) {
			t.Fatalf("id %q seharusnya valid", v)
		}
	}
	for _, v := range []string{"", "abc", "62fd85e6-8417-4443-9123-d72ac1f04f37", "12 34", "-1"} {
		if nilaiTestIDPattern.MatchString(v) {
			t.Fatalf("id %q seharusnya ditolak", v)
		}
	}
}

func TestBackupSealValueRoundtrip(t *testing.T) {
	a := &App{Cfg: &Config{JWTSecret: "unit-test-secret-0123456789"}}
	plain := "Rahasia123!"
	sealed := backupSealValue(a, plain)
	if !strings.HasPrefix(sealed, backupCredentialPrefix) {
		t.Fatalf("nilai tidak dienkripsi: %q", sealed)
	}
	if strings.Contains(sealed, plain) {
		t.Fatalf("nilai terenkripsi masih memuat plaintext")
	}
	if got := backupOpenValue(a, sealed); got != plain {
		t.Fatalf("hasil dekripsi salah: %q", got)
	}
	if got := backupOpenValue(a, plain); got != plain {
		t.Fatalf("backup lama tanpa prefix harus dikembalikan apa adanya: %q", got)
	}
	other := &App{Cfg: &Config{JWTSecret: "secret-berbeda-0123456789"}}
	if got := backupOpenValue(other, sealed); got != "" {
		t.Fatalf("secret berbeda seharusnya gagal membuka: %q", got)
	}
	if sealedAgain := backupSealValue(a, sealed); sealedAgain != sealed {
		t.Fatalf("nilai terenkripsi tidak boleh dienkripsi ulang")
	}
}

func TestBackupRemapTables(t *testing.T) {
	oldKat := "11111111-1111-4111-8111-111111111111"
	oldSoal := "22222222-2222-4222-8222-222222222222"
	oldItem := "33333333-3333-4333-8333-333333333333"
	oldUser := "44444444-4444-4444-8444-444444444444"
	raw := map[string]any{
		"tables": map[string]any{
			"users":           []any{map[string]any{"id": oldUser, "email": "a@b.c"}},
			"soal_kategories": []any{map[string]any{"id": oldKat, "sekolahId": "lama"}},
			"soals":           []any{map[string]any{"id": oldSoal, "soalKategoryId": oldKat, "userId": oldUser}},
			"soal_items": []any{map[string]any{
				"id":     oldItem,
				"soalId": oldSoal,
				"assets": `[{"filename":"/assets/` + oldSoal + `/x.png"}]`,
				"text":   `<p><img src="/assets/` + oldSoal + `/x.png"></p>`,
			}},
			"peserta_tests": []any{map[string]any{"id": float64(19077), "soalItemId": oldItem}},
		},
	}
	include := map[string]bool{"soal": true, "history": true}
	idMap := backupRemapTables(raw, include)
	if len(idMap) != 3 {
		t.Fatalf("jumlah id yang di-remap salah: %d", len(idMap))
	}
	if idMap[oldKat] == oldKat || idMap[oldSoal] == oldSoal || idMap[oldItem] == oldItem {
		t.Fatalf("id tidak berubah: %+v", idMap)
	}
	if _, ok := idMap[oldUser]; ok {
		t.Fatalf("users tidak termasuk include, tidak boleh di-remap")
	}
	tables := raw["tables"].(map[string]any)
	b, _ := json.Marshal(tables)
	out := string(b)
	if strings.Contains(out, oldSoal) || strings.Contains(out, oldItem) || strings.Contains(out, oldKat) {
		t.Fatalf("masih ada referensi id lama: %s", out)
	}
	if !strings.Contains(out, "/assets/"+idMap[oldSoal]+"/x.png") {
		t.Fatalf("referensi aset tidak ikut di-remap: %s", out)
	}
	tests := tables["peserta_tests"].([]any)
	row := tests[0].(map[string]any)
	if _, ok := row["id"]; ok {
		t.Fatalf("id integer peserta_tests harus dihapus agar dibuat database: %+v", row)
	}
	if row["soalItemId"] != idMap[oldItem] {
		t.Fatalf("soalItemId tidak di-remap: %+v", row["soalItemId"])
	}
}

func TestBackupAppendConflictsHonorsInclude(t *testing.T) {
	sections := backupTableSections()
	if sections["soal_items"] != "soal" || sections["peserta_tests"] != "history" || sections["users"] != "users" {
		t.Fatalf("pemetaan tabel ke bagian salah: %+v", sections)
	}
}

func TestNilaiNormalizeInput(t *testing.T) {
	cases := []struct {
		name                string
		input, bobot, total float64
		want                float64
	}{
		{"clamp to weight", 999, 4, 10, 40},
		{"keep within max", 35, 4, 10, 35},
		{"clamp negative", -5, 4, 10, 0},
		{"zero total allows raw value", 999, 4, 0, 999},
		{"nan becomes zero", math.NaN(), 4, 10, 0},
		{"positive infinity becomes zero", math.Inf(1), 4, 10, 0},
		{"negative infinity becomes zero", math.Inf(-1), 4, 10, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := nilaiNormalizeInput(tc.input, tc.bobot, tc.total)
			if math.IsNaN(got) || math.Abs(got-tc.want) > 1e-9 {
				t.Fatalf("nilaiNormalizeInput(%v, %v, %v) = %v, want %v", tc.input, tc.bobot, tc.total, got, tc.want)
			}
		})
	}
}

func TestSuperadminUserInputJSONBinding(t *testing.T) {
	payload := `{"name":"Operator QA","email":"operator@example.com","role":"OPERATOR","sekolahId":"11111111-1111-4111-8111-111111111111","password":"rahasia","confirm_password":"rahasia"}`
	var in superadminUserInput
	if err := json.Unmarshal([]byte(payload), &in); err != nil {
		t.Fatalf("unmarshal gagal: %v", err)
	}
	if in.Name != "Operator QA" || in.Email != "operator@example.com" || in.Role != "OPERATOR" ||
		in.SekolahID != "11111111-1111-4111-8111-111111111111" ||
		in.Password != "rahasia" || in.ConfirmPassword != "rahasia" {
		t.Fatalf("binding tidak sesuai: %+v", in)
	}

	var withNullSchool superadminUserInput
	if err := json.Unmarshal([]byte(`{"sekolahId":null}`), &withNullSchool); err != nil {
		t.Fatalf("null sekolahId seharusnya diterima: %v", err)
	}
	if withNullSchool.SekolahID != "" {
		t.Fatalf("sekolahId null harus menjadi kosong: %q", withNullSchool.SekolahID)
	}
}

func TestExamJawabanDikerjaMatchesMonitorSQL(t *testing.T) {
	cases := []struct {
		name string
		test map[string]any
		want bool
	}{
		{"nil answer", map[string]any{"type": "PG", "jawaban": nil}, false},
		{"pg selected", map[string]any{"type": "PG", "jawaban": map[string]any{"corrects": map[string]any{"A": true}}}, true},
		{"pg all false", map[string]any{"type": "PG", "jawaban": map[string]any{"corrects": map[string]any{"A": false}}}, false},
		{"pgk all false", map[string]any{"type": "PGK", "jawaban": map[string]any{"corrects": map[string]any{"A": false, "B": false}}}, false},
		{"pgk one true", map[string]any{"type": "PGK", "jawaban": map[string]any{"corrects": map[string]any{"A": false, "B": true}}}, true},
		{"bs false is answer", map[string]any{"type": "BS", "jawaban": map[string]any{"corrects": map[string]any{"A": false}}}, true},
		{"bs null is not answer", map[string]any{"type": "BS", "jawaban": map[string]any{"corrects": map[string]any{"A": nil}}}, false},
		{"jd partial is not answer", map[string]any{"type": "JD", "jawaban": map[string]any{"corrects": map[string]any{"A": nil}}}, false},
		{"jd mapped is answer", map[string]any{"type": "JD", "jawaban": map[string]any{"corrects": map[string]any{"A": "R1"}}}, true},
		{"is empty is not answer", map[string]any{"type": "IS", "jawaban": map[string]any{"answer": ""}}, false},
		{"is filled is answer", map[string]any{"type": "IS", "jawaban": map[string]any{"answer": "teks"}}, true},
		{"legacy top-level pg", map[string]any{"type": "PG", "jawaban": map[string]any{"A": true}}, true},
		{"unknown type", map[string]any{"type": "XX", "jawaban": map[string]any{"corrects": map[string]any{"A": true}}}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := examJawabanDikerja(tc.test); got != tc.want {
				t.Fatalf("examJawabanDikerja(%+v) = %v, want %v", tc.test, got, tc.want)
			}
		})
	}
}

func TestExamScoreAnswerJDPartialNotCountedAsDikerja(t *testing.T) {
	payload := []byte(`{"jawaban":{"corrects":{"A":null}}}`)
	nilai, jawaban := examScoreAnswer(
		"JD",
		10,
		100,
		true,
		[]byte(`{"A":"R1"}`),
		[]byte(`[{"key":"R1"}]`),
		nil,
		payload,
	)
	if nilai != 0 {
		t.Fatalf("nilai JD parsial = %v, want 0", nilai)
	}
	if jawaban == nil {
		t.Fatal("jawaban normalized seharusnya tetap non-nil")
	}
	if examJawabanDikerja(map[string]any{"type": "JD", "jawaban": jawaban}) {
		t.Fatalf("JD parsial tidak boleh dihitung dikerja: %+v", jawaban)
	}
}
