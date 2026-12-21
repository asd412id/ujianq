package app

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

func excelTestCellFill(t *testing.T, f *excelize.File, sheet, cell string) string {
	t.Helper()
	styleID, err := f.GetCellStyle(sheet, cell)
	if err != nil {
		t.Fatalf("gagal membaca style %s: %v", cell, err)
	}
	style, err := f.GetStyle(styleID)
	if err != nil {
		t.Fatalf("gagal membaca definisi style %s: %v", cell, err)
	}
	if style == nil || style.Fill.Type != "pattern" || len(style.Fill.Color) == 0 {
		return ""
	}
	return strings.ToUpper(style.Fill.Color[0])
}

func excelTestMedia(t *testing.T, data []byte) []string {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatalf("workbook bukan zip valid: %v", err)
	}
	names := []string{}
	for _, f := range zr.File {
		if strings.HasPrefix(f.Name, "xl/media/") {
			names = append(names, f.Name)
		}
	}
	return names
}

func TestSoalExcelExportAllTypes(t *testing.T) {
	assetBase := t.TempDir()
	imgDir := filepath.Join(assetBase, "assets", "soal-1")
	if err := os.MkdirAll(imgDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(imgDir, "gambar.png"), testPNGBytes(t), 0o644); err != nil {
		t.Fatal(err)
	}

	items := []soalDocItem{
		{
			Type: "PG", Num: 1, Bobot: 2, Shuffle: true,
			Labels: []string{"HOTS", "Sukar"},
			Text:   `<p>Perhatikan <strong>gambar</strong>.</p><p><img src="/assets/soal-1/gambar.png"></p>`,
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Pilihan <em>satu</em></p>"},
				{Key: "B", Text: "<p>Pilihan dua</p>"},
				{Key: "C", Text: "<p>Pilihan tiga</p>"},
			},
			Corrects: map[string]any{"B": true},
		},
		{
			Type: "PGK", Num: 2, Bobot: 3,
			Text:     "<p>Pilih semua yang benar.</p>",
			Options:  []soalDocChoice{{Key: "A", Text: "Satu"}, {Key: "B", Text: "Dua"}, {Key: "C", Text: "Tiga"}},
			Corrects: map[string]any{"A": true, "C": true},
		},
		{
			Type: "BS", Num: 3, Bobot: 1,
			Text:     "<p>Pernyataan benar salah.</p>",
			Options:  []soalDocChoice{{Key: "A", Text: "Benar"}, {Key: "B", Text: "Salah"}},
			Corrects: map[string]any{"A": true},
		},
		{
			Type: "JD", Num: 4, Bobot: 4,
			Text:    "<p>Jodohkan pasangan berikut.</p>",
			Options: []soalDocChoice{{Key: "A", Text: "<p>Satu</p>"}, {Key: "B", Text: "<p>Dua</p>"}},
			Relations: []soalDocChoice{
				{Key: "1", Text: "<p>First</p>"},
				{Key: "2", Text: "<p>Second</p>"},
			},
			Corrects: map[string]any{"A": "2", "B": "1"},
		},
		{
			Type: "U", Num: 5, Bobot: 5,
			Text:   "<p>Jelaskan <strong>proses</strong> fotosintesis.</p>",
			Answer: "<p>Jawaban <strong>lengkap</strong>.</p>",
		},
		{
			Type: "IS", Num: 6, Bobot: 1,
			Text:   "<p>Ibu kota Indonesia?</p>",
			Answer: "Jakarta",
		},
	}

	data, err := buildSoalXlsx(items, assetBase)
	if err != nil {
		t.Fatalf("build xlsx gagal: %v", err)
	}

	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("workbook tidak dapat dibaca: %v", err)
	}
	defer f.Close()
	sheet := "Soal"
	if idx, _ := f.GetSheetIndex(sheet); idx < 0 {
		t.Fatalf("sheet %q hilang", sheet)
	}

	// Baris 2 = PG
	row2, err := f.GetRows(sheet)
	if err != nil {
		t.Fatal(err)
	}
	if len(row2) < 7 {
		t.Fatalf("baris data kurang: %d", len(row2))
	}
	pg := row2[1]
	if pg[0] != "1" || pg[2] != "PG" || pg[3] != "HOTS;Sukar" || pg[4] != "Ya" || pg[5] != "2" || pg[6] != "3" {
		t.Fatalf("kolom PG salah: %v", pg[:7])
	}
	if !strings.Contains(pg[1], "Perhatikan gambar.") {
		t.Fatalf("teks soal PG hilang: %q", pg[1])
	}
	if got := excelTestCellFill(t, f, sheet, "H2"); got == soalExcelCorrect {
		t.Fatalf("opsi A tidak boleh ditandai benar")
	}
	if got := excelTestCellFill(t, f, sheet, "I2"); got != soalExcelCorrect {
		t.Fatalf("opsi B harus ditandai benar, dapat %q", got)
	}
	runs, err := f.GetCellRichText(sheet, "B2")
	if err != nil || len(runs) < 2 {
		t.Fatalf("rich text PG tidak terbentuk: runs=%d err=%v", len(runs), err)
	}
	bold := false
	for _, r := range runs {
		if strings.Contains(r.Text, "gambar") && r.Font != nil && r.Font.Bold {
			bold = true
		}
	}
	if !bold {
		t.Fatalf("bagian tebal pada soal PG hilang")
	}

	// PGK: A dan C benar
	if got := excelTestCellFill(t, f, sheet, "H3"); got != soalExcelCorrect {
		t.Fatalf("PGK opsi A harus ditandai, dapat %q", got)
	}
	if got := excelTestCellFill(t, f, sheet, "I3"); got == soalExcelCorrect {
		t.Fatalf("PGK opsi B tidak boleh ditandai")
	}

	// BS: jumlah opsi 2
	if row2[3][6] != "2" || row2[3][2] != "BS" {
		t.Fatalf("baris BS salah: %v", row2[3][:7])
	}

	// JD: jumlah "2;2", warna pasangan sama untuk pasangan yang benar
	if row2[4][6] != "2;2" || row2[4][2] != "JD" {
		t.Fatalf("baris JD salah: %v", row2[4][:7])
	}
	if row2[4][7] != "Satu" || row2[4][8] != "Dua" || row2[4][9] != "First" || row2[4][10] != "Second" {
		t.Fatalf("isi pasangan JD salah: %v", row2[4][7:11])
	}
	pairA := excelTestCellFill(t, f, sheet, "H5")
	pairRel2 := excelTestCellFill(t, f, sheet, "K5")
	pairB := excelTestCellFill(t, f, sheet, "I5")
	pairRel1 := excelTestCellFill(t, f, sheet, "J5")
	if pairA == "" || pairA != pairRel2 {
		t.Fatalf("pasangan A-2 harus berwarna sama: %q vs %q", pairA, pairRel2)
	}
	if pairB == "" || pairB != pairRel1 {
		t.Fatalf("pasangan B-1 harus berwarna sama: %q vs %q", pairB, pairRel1)
	}
	if pairA == pairB {
		t.Fatalf("pasangan berbeda tidak boleh berwarna sama: %q", pairA)
	}

	// U: jawaban di kolom H, bobot 5
	if row2[5][2] != "U" || row2[5][5] != "5" || !strings.Contains(row2[5][7], "Jawaban lengkap.") {
		t.Fatalf("baris U salah: %v", row2[5][:8])
	}
	// IS: jawaban "Jakarta"
	if row2[6][2] != "IS" || row2[6][7] != "Jakarta" {
		t.Fatalf("baris IS salah: %v", row2[6][:8])
	}

	media := excelTestMedia(t, data)
	if len(media) != 1 {
		t.Fatalf("gambar soal tidak tersimpan di workbook: %v", media)
	}

	// Workbook tanpa soal tetap valid.
	empty, err := buildSoalXlsx(nil, "")
	if err != nil {
		t.Fatalf("build xlsx kosong gagal: %v", err)
	}
	if len(excelTestMedia(t, empty)) != 0 {
		t.Fatalf("workbook kosong tidak boleh memuat gambar")
	}
}

func TestSoalExcelTemplateExampleFormatting(t *testing.T) {
	f, err := excelize.OpenReader(bytes.NewReader(soalExcelTemplate))
	if err != nil {
		t.Fatalf("template Excel tidak dapat dibaca: %v", err)
	}
	defer f.Close()
	pics, err := f.GetPictureCells(soalExcelSheet)
	if err != nil {
		t.Fatal(err)
	}
	if len(pics) == 0 {
		t.Fatalf("template Excel tidak memuat gambar contoh")
	}
	runs, err := f.GetCellRichText(soalExcelSheet, "B2")
	if err != nil {
		t.Fatal(err)
	}
	bold, italic, strike, red := false, false, false, false
	for _, r := range runs {
		if r.Font == nil {
			continue
		}
		if r.Font.Bold && strings.Contains(r.Text, "tebal") {
			bold = true
		}
		if r.Font.Italic && strings.Contains(r.Text, "miring") {
			italic = true
		}
		if r.Font.Strike && strings.Contains(r.Text, "coret") {
			strike = true
		}
		if strings.Contains(strings.ToUpper(r.Font.Color), "C00000") && strings.Contains(r.Text, "merah") {
			red = true
		}
	}
	if !bold || !italic || !strike || !red {
		t.Fatalf("contoh gaya template Excel tidak lengkap: bold=%v italic=%v strike=%v red=%v", bold, italic, strike, red)
	}
}
