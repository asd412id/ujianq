package app

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"html"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
)

const testPNGBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

func testPNGBytes(t *testing.T) []byte {
	t.Helper()
	b, err := base64.StdEncoding.DecodeString(testPNGBase64)
	if err != nil {
		t.Fatalf("png fixture tidak valid: %v", err)
	}
	return b
}

func buildTestZip(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func paraList(lines ...string) []docPara {
	out := make([]docPara, 0, len(lines))
	for _, l := range lines {
		out = append(out, docPara{HTML: html.EscapeString(l), Text: l})
	}
	return out
}

func TestSoalDocxRoundTrip(t *testing.T) {
	png := testPNGBytes(t)
	imgURI := "data:image/png;base64," + testPNGBase64
	items := []soalDocItem{
		{
			Type: "PG", Num: 1, Bobot: 2, Shuffle: true,
			Labels: []string{"HOTS", "Sukar"},
			Text:   `<p>Perhatikan gambar <strong>berikut</strong>.</p><p><img src="` + imgURI + `"></p>`,
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Pilihan <em>satu</em></p>"},
				{Key: "B", Text: "<p>Pilihan dua</p>"},
				{Key: "C", Text: "<p>Pilihan tiga</p>"},
			},
			Corrects: map[string]any{"B": true},
		},
		{
			Type: "U", Num: 2, Bobot: 5,
			Text:   "<p>Jelaskan <strong>proses</strong> fotosintesis.</p>",
			Answer: "<p>Jawaban <strong>lengkap</strong>.</p>",
		},
		{
			Type: "JD", Num: 3, Bobot: 1,
			Text:    "<p>Jodohkan pasangan berikut.</p>",
			Options: []soalDocChoice{{Key: "A", Text: "<p>Satu</p>"}, {Key: "B", Text: "<p>Dua</p>"}},
			Relations: []soalDocChoice{
				{Key: "1", Text: "<p>First</p>"},
				{Key: "2", Text: "<p>Second</p>"},
			},
			Corrects: map[string]any{"A": "2", "B": "1"},
		},
		{
			Type: "IS", Num: 4, Bobot: 1,
			Text:   "<p>Sebutkan ibu kota Indonesia.</p>",
			Answer: "Jakarta",
		},
	}

	data, err := buildSoalDocx("Bank Soal Uji", items, "soal-1", "")
	if err != nil {
		t.Fatalf("build docx gagal: %v", err)
	}
	paras, err := parseDocumentBytes(data, "bank.docx")
	if err != nil {
		t.Fatalf("parse docx gagal: %v", err)
	}
	parsed, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatalf("parse marker gagal: %v", err)
	}
	if len(parsed) != 4 {
		t.Fatalf("jumlah soal hasil round-trip salah: %d", len(parsed))
	}
	parsed, err = soalDocCollectAssets("soal-1", parsed)
	if err != nil {
		t.Fatalf("koleksi aset gagal: %v", err)
	}

	pg := parsed[0]
	if pg.Type != "PG" || pg.Num == nil || int(*pg.Num) != 1 {
		t.Fatalf("item PG salah: %+v", pg)
	}
	if pg.Bobot == nil || float64(*pg.Bobot) != 2 {
		t.Fatalf("bobot PG salah: %+v", pg.Bobot)
	}
	if pg.Shuffle == nil || !*pg.Shuffle {
		t.Fatalf("shuffle PG tidak terbaca")
	}
	if pg.Text == nil {
		t.Fatalf("teks PG nil")
	}
	if !strings.Contains(*pg.Text, "<strong>berikut</strong>") {
		t.Fatalf("format teks PG hilang: %s", *pg.Text)
	}
	if strings.Contains(*pg.Text, "data:image") || !strings.Contains(*pg.Text, `<img src="/assets/soal-1/`) {
		t.Fatalf("gambar PG tidak dikonversi ke aset: %s", *pg.Text)
	}
	var opts []soalDocChoice
	if err := json.Unmarshal(pg.Options, &opts); err != nil || len(opts) != 3 {
		t.Fatalf("opsi PG salah: %s (%v)", pg.Options, err)
	}
	if opts[0].Key != "A" || !strings.Contains(opts[0].Text, "<em>satu</em>") {
		t.Fatalf("opsi A salah: %+v", opts[0])
	}
	var corr map[string]bool
	if err := json.Unmarshal(pg.Corrects, &corr); err != nil || !corr["B"] || len(corr) != 1 {
		t.Fatalf("kunci PG salah: %s (%v)", pg.Corrects, err)
	}
	var labels []string
	if err := json.Unmarshal(pg.Labels, &labels); err != nil || len(labels) != 2 || labels[0] != "HOTS" || labels[1] != "Sukar" {
		t.Fatalf("label PG salah: %s (%v)", pg.Labels, err)
	}
	var assets []map[string]string
	if err := json.Unmarshal(pg.Assets, &assets); err != nil || len(assets) != 1 {
		t.Fatalf("aset PG salah: %s (%v)", pg.Assets, err)
	}
	if !strings.HasPrefix(assets[0]["filename"], "/assets/soal-1/") || !strings.HasSuffix(assets[0]["filename"], ".png") {
		t.Fatalf("nama aset salah: %+v", assets[0])
	}
	raw, err := base64.StdEncoding.DecodeString(assets[0]["base64Data"])
	if err != nil || !bytes.Equal(raw, png) {
		t.Fatalf("isi aset tidak sama dengan gambar asli")
	}

	u := parsed[1]
	if u.Type != "U" || u.Num == nil || int(*u.Num) != 2 {
		t.Fatalf("item U salah: %+v", u)
	}
	var answer string
	if err := json.Unmarshal(u.Answer, &answer); err != nil || !strings.Contains(answer, "<strong>lengkap</strong>") {
		t.Fatalf("jawaban U salah: %s (%v)", u.Answer, err)
	}

	jd := parsed[2]
	if jd.Type != "JD" {
		t.Fatalf("item JD salah: %+v", jd)
	}
	var rel []soalDocChoice
	if err := json.Unmarshal(jd.Relations, &rel); err != nil || len(rel) != 2 || rel[0].Key != "1" {
		t.Fatalf("relasi JD salah: %s (%v)", jd.Relations, err)
	}
	var jdCorr map[string]any
	if err := json.Unmarshal(jd.Corrects, &jdCorr); err != nil || jdCorr["A"] != "2" || jdCorr["B"] != "1" {
		t.Fatalf("kunci JD salah: %s (%v)", jd.Corrects, err)
	}

	is := parsed[3]
	if is.Type != "IS" {
		t.Fatalf("item IS salah: %+v", is)
	}
	var isAnswer string
	if err := json.Unmarshal(is.Answer, &isAnswer); err != nil || isAnswer != "Jakarta" {
		t.Fatalf("jawaban IS salah: %s (%v)", is.Answer, err)
	}

	// Hasil impor harus dapat diekspor ulang tanpa kehilangan struktur.
	rebuilt, err := buildSoalDocx("Bank Soal Uji", items, "soal-1", "")
	if err != nil {
		t.Fatalf("build ulang gagal: %v", err)
	}
	if _, err := parseDocumentBytes(rebuilt, "ulang.docx"); err != nil {
		t.Fatalf("docx hasil build ulang tidak dapat dibaca: %v", err)
	}
}

func TestSoalDocNaturalLayout(t *testing.T) {
	img := `<img src="data:image/png;base64,` + testPNGBase64 + `">`
	img2 := `<img src="data:image/png;base64,` + base64.StdEncoding.EncodeToString(append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, 7)) + `">`
	paras := []docPara{
		{HTML: html.EscapeString("Bank Soal"), Text: "Bank Soal"},
		{HTML: "1. [PG] Perhatikan " + img + " gambar berikut.", Text: "1. [PG] Perhatikan  gambar berikut."},
		{HTML: "a. Pilihan <strong>satu</strong>", Text: "a. Pilihan satu"},
		{HTML: "b. " + img2, Text: "b."},
		{HTML: "c. Pilihan tiga", Text: "c. Pilihan tiga"},
		{HTML: "Jawaban: B", Text: "Jawaban: B"},
		{HTML: "2. [U] Jelaskan fotosintesis.", Text: "2. [U] Jelaskan fotosintesis."},
		{HTML: "Jawaban:", Text: "Jawaban:"},
		{HTML: "Proses ini <em>menghasilkan</em> oksigen.", Text: "Proses ini menghasilkan oksigen."},
	}
	items, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatalf("parse natural gagal: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("jumlah soal natural salah: %d", len(items))
	}
	pg := items[0]
	if pg.Text == nil || strings.Contains(*pg.Text, "1. [PG]") || strings.Contains(*pg.Text, "Jawaban") {
		t.Fatalf("label soal tidak terpotong: %v", pg.Text)
	}
	i1 := strings.Index(*pg.Text, "Perhatikan ")
	i2 := strings.Index(*pg.Text, "<img")
	i3 := strings.Index(*pg.Text, " gambar berikut")
	if i1 < 0 || i2 < 0 || i3 < 0 || !(i1 < i2 && i2 < i3) {
		t.Fatalf("posisi gambar soal tidak dipertahankan: %s", *pg.Text)
	}
	var opts []soalDocChoice
	if err := json.Unmarshal(pg.Options, &opts); err != nil || len(opts) != 3 {
		t.Fatalf("opsi natural salah: %s (%v)", pg.Options, err)
	}
	if opts[0].Key != "A" || !strings.Contains(opts[0].Text, "<strong>satu</strong>") {
		t.Fatalf("opsi A salah: %+v", opts[0])
	}
	if opts[1].Key != "B" || !strings.Contains(opts[1].Text, "<img") {
		t.Fatalf("opsi bergambar salah: %+v", opts[1])
	}
	var corr map[string]bool
	if err := json.Unmarshal(pg.Corrects, &corr); err != nil || !corr["B"] || len(corr) != 1 {
		t.Fatalf("jawaban PG di bawah opsi salah: %s (%v)", pg.Corrects, err)
	}
	var ans string
	if err := json.Unmarshal(items[1].Answer, &ans); err != nil || !strings.Contains(ans, "<em>menghasilkan</em>") {
		t.Fatalf("jawaban uraian natural salah: %s (%v)", items[1].Answer, err)
	}
}

func TestSoalDocxNaturalExportOrder(t *testing.T) {
	items := []soalDocItem{{
		Type: "PG", Num: 1, Text: "<p>Soal</p>", Corrects: map[string]any{"B": true},
		Options: []soalDocChoice{{Key: "A", Text: "<p>Satu</p>"}, {Key: "B", Text: "<p>Dua</p>"}},
	}}
	data, err := buildSoalDocx("Uji", items, "s1", "")
	if err != nil {
		t.Fatalf("build gagal: %v", err)
	}
	paras, err := parseDocumentBytes(data, "uji.docx")
	if err != nil {
		t.Fatalf("parse gagal: %v", err)
	}
	lines := []string{}
	for _, p := range paras {
		lines = append(lines, p.Text)
	}
	joined := strings.Join(lines, "\n")
	for _, want := range []string{"1. [PG] Soal", "a. Satu", "b. Dua", "Jawaban: B"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("ekspor Word tidak memuat %q: %q", want, joined)
		}
	}
	if strings.Index(joined, "Jawaban: B") < strings.Index(joined, "b. Dua") {
		t.Fatalf("jawaban harus di bawah pilihan: %q", joined)
	}
}

func TestDocxNumberingAutoList(t *testing.T) {
	doc := `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
		`<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Soal satu</w:t></w:r></w:p>` +
		`<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Pilihan a</w:t></w:r></w:p>` +
		`<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Pilihan b</w:t></w:r></w:p>` +
		`<w:p><w:r><w:t>Jawaban: A</w:t></w:r></w:p>` +
		`<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Soal dua</w:t></w:r></w:p>` +
		`</w:body></w:document>`
	num := `<?xml version="1.0"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
		`<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>` +
		`<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2."/></w:lvl></w:abstractNum>` +
		`<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`
	data := buildTestZip(t, map[string][]byte{"word/document.xml": []byte(doc), "word/numbering.xml": []byte(num)})
	paras, err := parseDocumentBytes(data, "nomor.docx")
	if err != nil {
		t.Fatalf("parse numbering gagal: %v", err)
	}
	got := []string{}
	for _, p := range paras {
		got = append(got, p.Text)
	}
	want := []string{"1. Soal satu", "a. Pilihan a", "b. Pilihan b", "Jawaban: A", "2. Soal dua"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Fatalf("nomor otomatis Word salah: %v", got)
	}
}

func TestSoalDocMarkerTextParsing(t *testing.T) {
	paras := paraList(
		"Judul dokumen diabaikan",
		"[SOAL]",
		"NOMOR: 1", "TIPE: PG", "BOBOT: 2", "ACAK: YA", "LABEL: HOTS; Sukar",
		"[TEKS]",
		"Berapa hasil 2 + 2?",
		"[OPSI A]", "3",
		"[OPSI B]", "4",
		"[KUNCI] B",
		"[SELESAI]",
		"[SOAL]",
		"TIPE: PGK",
		"[TEKS]", "Pilih bilangan genap.",
		"[OPSI A]", "1",
		"[OPSI B]", "2",
		"[OPSI C]", "4",
		"[KUNCI]", "B, C",
		"[SELESAI]",
	)
	items, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatalf("parse gagal: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("jumlah soal salah: %d", len(items))
	}
	first := items[0]
	if first.Type != "PG" || first.Num == nil || int(*first.Num) != 1 {
		t.Fatalf("soal pertama salah: %+v", first)
	}
	if first.Bobot == nil || float64(*first.Bobot) != 2 || first.Shuffle == nil || !*first.Shuffle {
		t.Fatalf("meta soal pertama salah: bobot=%v shuffle=%v", first.Bobot, first.Shuffle)
	}
	if first.Text == nil || !strings.Contains(*first.Text, "Berapa hasil 2 + 2?") || strings.Contains(*first.Text, "NOMOR") {
		t.Fatalf("teks soal pertama salah: %s", *first.Text)
	}
	var corr map[string]bool
	if err := json.Unmarshal(first.Corrects, &corr); err != nil || !corr["B"] || len(corr) != 1 {
		t.Fatalf("kunci soal pertama salah: %s", first.Corrects)
	}
	var opts []soalDocChoice
	if err := json.Unmarshal(first.Options, &opts); err != nil || len(opts) != 2 || opts[0].Key != "A" || opts[1].Key != "B" {
		t.Fatalf("opsi soal pertama salah: %s", first.Options)
	}
	var labels []string
	if err := json.Unmarshal(first.Labels, &labels); err != nil || len(labels) != 2 || labels[0] != "HOTS" || labels[1] != "Sukar" {
		t.Fatalf("label soal pertama salah: %s", first.Labels)
	}

	second := items[1]
	if second.Type != "PGK" || second.Num == nil || int(*second.Num) != 2 {
		t.Fatalf("soal kedua salah: %+v", second)
	}
	var corr2 map[string]bool
	if err := json.Unmarshal(second.Corrects, &corr2); err != nil || !corr2["B"] || !corr2["C"] || len(corr2) != 2 {
		t.Fatalf("kunci PGK salah: %s", second.Corrects)
	}
}

func TestSoalDocMarkerErrors(t *testing.T) {
	cases := []struct {
		name  string
		lines []string
		want  string
	}{
		{"tanpa penanda", []string{"teks bebas saja"}, "Tidak ada soal"},
		{"pg tanpa opsi", []string{"[SOAL]", "[TEKS]", "Pertanyaan", "[KUNCI] A", "[SELESAI]"}, "minimal 2 opsi"},
		{"pg tanpa kunci", []string{"[SOAL]", "[TEKS]", "Pertanyaan", "[OPSI A]", "a", "[OPSI B]", "b", "[SELESAI]"}, "belum memiliki kunci"},
		{"tipe tidak dikenal", []string{"[SOAL]", "TIPE: XX", "[TEKS]", "Pertanyaan", "[SELESAI]"}, "tidak dikenal"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := parseDocSoalItems(paraList(tc.lines...)); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error yang diharapkan memuat %q, dapat: %v", tc.want, err)
			}
		})
	}
}

func TestParseODT(t *testing.T) {
	png := testPNGBytes(t)
	content := `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink">
<office:automatic-styles>
<style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="T2" style:family="text"><style:text-properties fo:font-style="italic" style:text-underline-style="solid"/></style:style>
</office:automatic-styles>
<office:body><office:text>
<text:p>Baris <text:span text:style-name="T1">tebal</text:span> dan <text:span text:style-name="T2">miring</text:span>.</text:p>
<text:h text:style-name="Heading_20_1">Judul Dokumen</text:h>
<text:p><draw:image xlink:href="Pictures/p.png"/></text:p>
</office:text></office:body></office:document-content>`
	data := buildTestZip(t, map[string][]byte{
		"content.xml":    []byte(content),
		"Pictures/p.png": png,
		"mimetype":       []byte("application/vnd.oasis.opendocument.text"),
	})
	paras, err := parseDocumentBytes(data, "soal.odt")
	if err != nil {
		t.Fatalf("parse odt gagal: %v", err)
	}
	if len(paras) != 3 {
		t.Fatalf("jumlah paragraf odt salah: %d (%+v)", len(paras), paras)
	}
	if paras[0].Text != "Baris tebal dan miring." {
		t.Fatalf("teks paragraf odt salah: %q", paras[0].Text)
	}
	if !strings.Contains(paras[0].HTML, "<strong>tebal</strong>") || !strings.Contains(paras[0].HTML, "<em><u>miring</u></em>") {
		t.Fatalf("format paragraf odt salah: %s", paras[0].HTML)
	}
	if paras[1].Text != "Judul Dokumen" {
		t.Fatalf("heading odt salah: %q", paras[1].Text)
	}
	if !strings.Contains(paras[2].HTML, `src="data:image/png;base64,`) {
		t.Fatalf("gambar odt tidak terekstrak: %s", paras[2].HTML)
	}
}

func TestSoalDocCollectAssets(t *testing.T) {
	png := testPNGBytes(t)
	text := `<p>Lihat <img src="data:image/png;base64,` + testPNGBase64 + `"></p>`
	n := soalitemInt(1)
	items := []soalitemInput{{Type: "PG", Num: &n, Text: &text}}
	out, err := soalDocCollectAssets("s1", items)
	if err != nil {
		t.Fatalf("collect gagal: %v", err)
	}
	if strings.Contains(*out[0].Text, "data:image") {
		t.Fatalf("data URI masih tersisa: %s", *out[0].Text)
	}
	if !strings.Contains(*out[0].Text, `<img src="/assets/s1/`) {
		t.Fatalf("src tidak ditulis ulang: %s", *out[0].Text)
	}
	var assets []map[string]string
	if err := json.Unmarshal(out[0].Assets, &assets); err != nil || len(assets) != 1 {
		t.Fatalf("daftar aset salah: %s (%v)", out[0].Assets, err)
	}
	raw, err := base64.StdEncoding.DecodeString(assets[0]["base64Data"])
	if err != nil || !bytes.Equal(raw, png) {
		t.Fatalf("data aset tidak sesuai")
	}

	// Data URI yang bukan gambar raster yang didukung harus dibuang.
	bad := `<p><img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="></p>`
	n2 := soalitemInt(2)
	badItems := []soalitemInput{{Type: "U", Num: &n2, Text: &bad}}
	out2, err := soalDocCollectAssets("s1", badItems)
	if err != nil {
		t.Fatalf("collect data URI tak didukung gagal: %v", err)
	}
	if strings.Contains(*out2[0].Text, "data:") {
		t.Fatalf("data URI tak didukung masih tersisa: %s", *out2[0].Text)
	}

	// Gambar melebihi 5 MB harus ditolak.
	big := append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, make([]byte, 5<<20)...)
	bigURI := "data:image/png;base64," + base64.StdEncoding.EncodeToString(big)
	bigText := `<p><img src="` + bigURI + `"></p>`
	n3 := soalitemInt(3)
	if _, err := soalDocCollectAssets("s1", []soalitemInput{{Type: "U", Num: &n3, Text: &bigText}}); err == nil || !strings.Contains(err.Error(), "melebihi batas") {
		t.Fatalf("gambar besar seharusnya ditolak: %v", err)
	}
}

func TestParseDocumentBytesRejectsUnknown(t *testing.T) {
	if _, err := parseDocumentBytes([]byte("bukan dokumen"), "soal.docx"); err == nil {
		t.Fatalf("berkas acak berekstensi docx seharusnya ditolak")
	}
	if _, err := parseDocumentBytes(buildTestZip(t, map[string][]byte{"a.txt": []byte("x")}), "soal.docx"); err == nil {
		t.Fatalf("zip tanpa document.xml seharusnya ditolak")
	}
}

// ------------------------------------------------- legacy .doc fixture ----

func writeTestDirEntry(e []byte, name string, typ byte, start, size uint32) {
	for i := 0; i < len(name) && i < 31; i++ {
		binary.LittleEndian.PutUint16(e[i*2:], uint16(name[i]))
	}
	binary.LittleEndian.PutUint16(e[64:], uint16((len(name)+1)*2))
	e[66] = typ
	binary.LittleEndian.PutUint32(e[116:], start)
	binary.LittleEndian.PutUint32(e[120:], size)
}

// buildLegacyDocBinary membuat berkas .doc (OLE2) minimal satu bagian teks.
func buildLegacyDocBinary(text string, flags, nFib uint16, compressed bool) []byte {
	const ss = 512
	wd := make([]byte, 8*ss)
	tbl := make([]byte, 8*ss)
	le16 := func(b []byte, o int, v uint16) { binary.LittleEndian.PutUint16(b[o:], v) }
	le32 := func(b []byte, o int, v uint32) { binary.LittleEndian.PutUint32(b[o:], v) }

	le16(wd, 0, 0xA5EC)
	le16(wd, 2, nFib)
	le16(wd, 0x0A, flags)
	off := 32
	const csw = 14
	le16(wd, off, csw)
	off += 2 + csw*2
	const cslw = 22
	le16(wd, off, cslw)
	lwOff := off + 2
	off = lwOff + cslw*4

	const textOff = 1024
	count := 0
	if compressed {
		raw := []byte(text)
		count = len(raw)
		copy(wd[textOff:], raw)
	} else {
		u := utf16.Encode([]rune(text))
		count = len(u)
		for i, v := range u {
			le16(wd, textOff+i*2, v)
		}
	}
	le32(wd, lwOff+12, uint32(count))

	const cb = 93
	le16(wd, off, cb)
	blob := off + 2

	lcb := 4*2 + 8 // satu piece
	clx := make([]byte, 5+lcb)
	clx[0] = 0x02
	binary.LittleEndian.PutUint32(clx[1:], uint32(lcb))
	binary.LittleEndian.PutUint32(clx[5:], 0)
	binary.LittleEndian.PutUint32(clx[9:], uint32(count))
	fc := uint32(textOff)
	if compressed {
		fc = 0x40000000 | uint32(textOff)<<1
	}
	binary.LittleEndian.PutUint32(clx[15:], fc)
	copy(tbl, clx)
	le32(wd, blob+33*8, 0)
	le32(wd, blob+33*8+4, uint32(len(clx)))

	tblName := "0Table"
	if flags&0x0200 != 0 {
		tblName = "1Table"
	}
	streams := []struct {
		name string
		data []byte
	}{{"WordDocument", wd}, {tblName, tbl}}

	const numStreamSectors = 8
	totalSectors := 2 + len(streams)*numStreamSectors
	buf := make([]byte, (totalSectors+1)*ss)
	copy(buf[0:], []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1})
	put16 := func(o int, v uint16) { binary.LittleEndian.PutUint16(buf[o:], v) }
	put32 := func(o int, v uint32) { binary.LittleEndian.PutUint32(buf[o:], v) }
	put16(0x1E, 9)
	put16(0x20, 6)
	put32(0x2C, 1)
	put32(0x30, 1)
	put32(0x38, 4096)
	put32(0x3C, 0xFFFFFFFE)
	put32(0x40, 0)
	put32(0x44, 0xFFFFFFFE)
	put32(0x48, 0)
	for i := 0; i < 109; i++ {
		put32(0x4C+4*i, 0xFFFFFFFF)
	}
	put32(0x4C, 0)

	fat := make([]uint32, 128)
	for i := range fat {
		fat[i] = 0xFFFFFFFF
	}
	fat[0] = 0xFFFFFFFD
	fat[1] = 0xFFFFFFFE
	dirBase := buf[2*ss : 3*ss]
	writeTestDirEntry(dirBase[0:128], "Root Entry", 5, 0xFFFFFFFE, 0)
	next := uint32(2)
	for i, s := range streams {
		start := next
		for k := 0; k < numStreamSectors; k++ {
			if k == numStreamSectors-1 {
				fat[int(start)+k] = 0xFFFFFFFE
			} else {
				fat[int(start)+k] = start + uint32(k) + 1
			}
		}
		copy(buf[int(start+1)*ss:int(start+1)*ss+numStreamSectors*ss], s.data)
		writeTestDirEntry(dirBase[(i+1)*128:], s.name, 2, start, uint32(len(s.data)))
		next = start + numStreamSectors
	}
	for i, v := range fat {
		put32(ss+i*4, v)
	}
	return buf
}

func TestDocLegacyParsing(t *testing.T) {
	text := "1. Apa ibu kota Indonesia?\rA. Jakarta\rB. Bandung\rKunci: A\r2. Jelaskan fotosintesis.\r"
	paras, err := parseDocumentBytes(buildLegacyDocBinary(text, 0, 0x00C1, false), "soal.doc")
	if err != nil {
		t.Fatalf("parse .doc gagal: %v", err)
	}
	if len(paras) != 5 {
		t.Fatalf("jumlah paragraf .doc salah: %d (%+v)", len(paras), paras)
	}
	joined := ""
	for _, p := range paras {
		joined += p.Text + "\n"
	}
	for _, want := range []string{"Apa ibu kota Indonesia?", "A. Jakarta", "B. Bandung", "Kunci: A", "Jelaskan fotosintesis."} {
		if !strings.Contains(joined, want) {
			t.Fatalf("teks .doc tidak memuat %q: %q", want, joined)
		}
	}

	compressed, err := parseDocumentBytes(buildLegacyDocBinary("Halo dunia\rBaris dua\r", 0, 0x00C1, true), "soal.doc")
	if err != nil {
		t.Fatalf("parse .doc terkompresi gagal: %v", err)
	}
	if len(compressed) != 2 || compressed[0].Text != "Halo dunia" || compressed[1].Text != "Baris dua" {
		t.Fatalf("isi .doc terkompresi salah: %+v", compressed)
	}

	if _, err := parseDocumentBytes(buildLegacyDocBinary("rahasia", 0x0100, 0x00C1, false), "soal.doc"); err == nil || !strings.Contains(err.Error(), "terenkripsi") {
		t.Fatalf("doc terenkripsi seharusnya ditolak: %v", err)
	}
	if _, err := parseDocumentBytes(buildLegacyDocBinary("lama", 0, 0x0065, false), "soal.doc"); err == nil || !strings.Contains(err.Error(), "versi lama") {
		t.Fatalf("doc Word 6/95 seharusnya ditolak: %v", err)
	}
}

// ------------------------------------------------- asset validation ----

func testAssetApp(t *testing.T) *App {
	t.Helper()
	dir := t.TempDir()
	return &App{
		Cfg:     &Config{AppAssetsPath: dir},
		Storage: &Storage{AssetsPath: dir},
	}
}

func TestSoalitemPrepareAssets(t *testing.T) {
	a := testAssetApp(t)
	png := testPNGBytes(t)
	b64 := base64.StdEncoding.EncodeToString(png)
	soalID := "soal-abc"

	saved, pending, err := soalitemPrepare(a, soalID, []soalitemAsset{
		{Filename: "/assets/soal-abc/gambar.png", Data: b64},
		{Filename: "/assets/soal-abc/gambar.png"}, // duplikat referensi tanpa data
		{Filename: "/assets/soal-abc/lama.png"},   // referensi ke aset yang sudah ada
	})
	if err != nil {
		t.Fatalf("prepare aset valid gagal: %v", err)
	}
	if len(saved) != 2 || len(pending) != 1 {
		t.Fatalf("hasil prepare salah: saved=%d pending=%d", len(saved), len(pending))
	}
	if !bytes.Equal(pending[0].Data, png) {
		t.Fatalf("data pending tidak sesuai")
	}
	wantFull := filepath.Join(a.Cfg.AppAssetsPath, "assets", soalID, "gambar.png")
	if pending[0].Full != wantFull {
		t.Fatalf("path pending salah: %s", pending[0].Full)
	}

	if err := soalitemWritePending(pending); err != nil {
		t.Fatalf("write pending gagal: %v", err)
	}
	if _, err := os.Stat(wantFull); err != nil {
		t.Fatalf("berkas aset tidak tertulis: %v", err)
	}

	bad := []struct {
		name string
		in   []soalitemAsset
		want string
	}{
		{"path di luar soal", []soalitemAsset{{Filename: "/assets/soal-lain/gambar.png", Data: b64}}, "Path asset tidak valid"},
		{"traversal", []soalitemAsset{{Filename: "/assets/soal-abc/../evil.png", Data: b64}}, "Path asset tidak valid"},
		{"ekstensi tidak didukung", []soalitemAsset{{Filename: "/assets/soal-abc/evil.svg", Data: b64}}, "Path asset tidak valid"},
		{"isi tidak sesuai ekstensi", []soalitemAsset{{Filename: "/assets/soal-abc/evil.jpg", Data: b64}}, "tidak sesuai dengan isinya"},
		{"base64 rusak", []soalitemAsset{{Filename: "/assets/soal-abc/a.png", Data: "!!!"}}, "Format asset tidak valid"},
		{"duplikat berdata", []soalitemAsset{{Filename: "/assets/soal-abc/a.png", Data: b64}, {Filename: "/assets/soal-abc/a.png", Data: b64}}, "duplikat"},
		{"melebihi 5 MB", []soalitemAsset{{Filename: "/assets/soal-abc/a.png", Data: base64.StdEncoding.EncodeToString(append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, make([]byte, 5<<20)...))}}, "melebihi batas 5 MB"},
	}
	for _, tc := range bad {
		t.Run(tc.name, func(t *testing.T) {
			if _, _, err := soalitemPrepare(a, soalID, tc.in); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error yang diharapkan memuat %q, dapat: %v", tc.want, err)
			}
		})
	}
}

func TestSoalitemPrepareAssetsWithoutConfig(t *testing.T) {
	a := &App{Cfg: &Config{}, Storage: &Storage{}}
	b64 := base64.StdEncoding.EncodeToString(testPNGBytes(t))
	if _, _, err := soalitemPrepare(a, "soal-abc", []soalitemAsset{{Filename: "/assets/soal-abc/a.png", Data: b64}}); err == nil {
		t.Fatalf("aset berdata tanpa APP_ASSETS_PATH seharusnya ditolak")
	}
	if saved, pending, err := soalitemPrepare(a, "soal-abc", []soalitemAsset{{Filename: "/assets/soal-abc/a.png"}}); err != nil || len(saved) != 1 || len(pending) != 0 {
		t.Fatalf("referensi tanpa data seharusnya tetap boleh: saved=%v pending=%v err=%v", saved, pending, err)
	}
}

func TestSanitizeRichHTMLAndChoices(t *testing.T) {
	clean := SanitizeRichHTML(`<p onclick="x()">Halo<script>alert(1)</script><img src="/assets/s1/a.png" onerror="x()"><img src="data:image/png;base64,AAAA"></p>`)
	if strings.Contains(clean, "script") || strings.Contains(clean, "onclick") || strings.Contains(clean, "onerror") {
		t.Fatalf("atribut berbahaya masih ada: %s", clean)
	}
	if strings.Contains(clean, "data:image") {
		t.Fatalf("data URI masih lolos sanitasi: %s", clean)
	}
	if !strings.Contains(clean, `src="/assets/s1/a.png"`) {
		t.Fatalf("aset sah terhapus: %s", clean)
	}

	choices := soalitemSanitizeChoices(json.RawMessage(`[{"key":"A","text":"<p onclick=x>Pilihan <b>satu</b><img src=\"data:image/png;base64,AAAA\"></p>"},{"key":"B","text":"<p>Dua</p>"}]`))
	if strings.Contains(choices, "onclick") || strings.Contains(choices, "data:image") {
		t.Fatalf("opsi belum tersanitasi: %s", choices)
	}
	var arr []soalDocChoice
	if err := json.Unmarshal([]byte(choices), &arr); err != nil || len(arr) != 2 || arr[0].Key != "A" || !strings.Contains(arr[0].Text, "<b>satu</b>") {
		t.Fatalf("bentuk opsi berubah: %s (%v)", choices, err)
	}
	if got := soalitemSanitizeChoices(json.RawMessage(`bukan json`)); got != "[]" {
		t.Fatalf("opsi tidak valid seharusnya menjadi []: %s", got)
	}

	styled := SanitizeRichHTML(`<p><mark class="marker-yellow">sorot</mark> <span style="color:#FF0000">merah</span> <s>coret</s> x<sup>2</sup></p>`)
	for _, want := range []string{"<mark", `class="marker-yellow"`, "color:#FF0000", "<s>coret</s>", "<sup>2</sup>"} {
		if !strings.Contains(styled, want) {
			t.Fatalf("SanitizeRichHTML menghapus format %q: %s", want, styled)
		}
	}
}

func TestSoalDocNaturalAcakMarker(t *testing.T) {
	paras := paraList(
		"1. [PG][ACAK] Soal pilihan ganda yang opsinya diacak.",
		"a. Satu",
		"b. Dua",
		"Jawaban: A",
		"2. [PGK] [ACAK] Soal kedua, penanda acak dengan spasi.",
		"a. Satu",
		"b. Dua",
		"Jawaban: A; B",
		"3. [U] Soal uraian tanpa penanda acak.",
		"Jawaban:",
		"Jawaban uraian.",
		"4. [ACAK][PG] Penanda acak ditulis sebelum tipe soal.",
		"a. Satu",
		"b. Dua",
		"Jawaban: B",
	)
	items, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatalf("parse gagal: %v", err)
	}
	if len(items) != 4 {
		t.Fatalf("jumlah soal salah: %d", len(items))
	}
	wantTypes := []string{"PG", "PGK", "U", "PG"}
	wantShuffle := []bool{true, true, false, true}
	for i := range items {
		if items[i].Type != wantTypes[i] {
			t.Fatalf("soal ke-%d tipe = %q, seharusnya %q", i+1, items[i].Type, wantTypes[i])
		}
		if items[i].Shuffle == nil || *items[i].Shuffle != wantShuffle[i] {
			t.Fatalf("soal ke-%d shuffle = %v, seharusnya %v", i+1, items[i].Shuffle, wantShuffle[i])
		}
	}
	for i, text := range []string{*items[0].Text, *items[1].Text, *items[3].Text} {
		if strings.Contains(text, "[ACAK]") || strings.Contains(text, "[PG]") || strings.Contains(text, "[PGK]") {
			t.Fatalf("penanda tipe/acak soal ke-%d tidak terpotong: %s", i+1, text)
		}
	}
}

func TestSoalDocxTemplateRoundTrip(t *testing.T) {
	items := docxTemplateItems()
	wantTypes := []string{"PG", "PGK", "BS", "JD", "U", "IS"}
	if len(items) != len(wantTypes) {
		t.Fatalf("template memuat %d soal, seharusnya %d tipe", len(items), len(wantTypes))
	}
	for i, wt := range wantTypes {
		if items[i].Type != wt {
			t.Fatalf("tipe contoh template ke-%d = %q, seharusnya %q", i+1, items[i].Type, wt)
		}
	}
	data, err := buildSoalDocx("Template Bank Soal UjianQ", items, "template", "")
	if err != nil {
		t.Fatal(err)
	}
	paras, err := parseDocumentBytes(data, "template.docx")
	if err != nil {
		t.Fatal(err)
	}
	joined := make([]string, 0, len(paras))
	for _, p := range paras {
		joined = append(joined, p.Text)
	}
	text := strings.Join(joined, "\n")
	for _, want := range []string{"1. [PG][ACAK]", "a. Pilihan pertama", "Jawaban: A", "2. [PGK]", "Jawaban: B; D", "3. [BS]", "A=Benar", "B=Salah", "4. [JD]", "Pasangan:", "5. [U]", "6. [IS]", "Jawaban:"} {
		if !strings.Contains(text, want) {
			t.Fatalf("template tidak memuat %q:\n%s", want, text)
		}
	}
	if strings.Contains(text, "Acak: Ya") {
		t.Fatalf("penanda acak seharusnya menempel pada tipe soal, bukan baris meta:\n%s", text)
	}
	wantAnswers := []string{"Contoh jawaban uraian.", "Contoh jawaban singkat"}
	gotAnswers := 0
	for i, p := range paras {
		if strings.TrimSpace(p.Text) != "Jawaban:" {
			continue
		}
		if gotAnswers >= len(wantAnswers) {
			t.Fatalf("baris Jawaban: lebih banyak dari yang diharapkan")
		}
		if i+1 >= len(paras) || strings.TrimSpace(paras[i+1].Text) != wantAnswers[gotAnswers] {
			t.Fatalf("jawaban %q tidak berada tepat di bawah teks Jawaban:", wantAnswers[gotAnswers])
		}
		gotAnswers++
	}
	if gotAnswers != len(wantAnswers) {
		t.Fatalf("jumlah bagian Jawaban: = %d, seharusnya %d", gotAnswers, len(wantAnswers))
	}
	parsed, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatal(err)
	}
	if len(parsed) != len(items) {
		t.Fatalf("template items %d != %d", len(parsed), len(items))
	}
	for i, wt := range wantTypes {
		if parsed[i].Type != wt {
			t.Fatalf("hasil impor template ke-%d = %q, seharusnya %q", i+1, parsed[i].Type, wt)
		}
		if parsed[i].Shuffle == nil {
			t.Fatalf("shuffle soal template ke-%d nil", i+1)
		}
		if want := i == 0; *parsed[i].Shuffle != want {
			t.Fatalf("shuffle soal template ke-%d = %v, seharusnya %v", i+1, *parsed[i].Shuffle, want)
		}
	}
	var uAns, isAns string
	if err := json.Unmarshal(parsed[4].Answer, &uAns); err != nil || !strings.Contains(uAns, "Contoh jawaban uraian.") {
		t.Fatalf("jawaban U template salah: %s (%v)", parsed[4].Answer, err)
	}
	if err := json.Unmarshal(parsed[5].Answer, &isAns); err != nil || isAns != "Contoh jawaban singkat" {
		t.Fatalf("jawaban IS template salah: %s (%v)", parsed[5].Answer, err)
	}
	var bsCorr map[string]bool
	if err := json.Unmarshal(parsed[2].Corrects, &bsCorr); err != nil || !bsCorr["A"] || bsCorr["B"] || !bsCorr["C"] {
		t.Fatalf("kunci BS template salah: %s (%v)", parsed[2].Corrects, err)
	}
	var jdCorr map[string]any
	if err := json.Unmarshal(parsed[3].Corrects, &jdCorr); err != nil || jdCorr["A"] != "1" || jdCorr["B"] != "2" || jdCorr["C"] != "3" {
		t.Fatalf("kunci JD template salah: %s (%v)", parsed[3].Corrects, err)
	}
}

func TestSoalDocxStyleRoundTrip(t *testing.T) {
	items := []soalDocItem{
		{
			Type: "PG", Num: 1, Bobot: 1,
			Text: `<p>Teks <strong>tebal</strong> <em>miring</em> <u>garis</u> <s>coret</s> ` +
				`<span style="color:#FF0000">merah</span> <span style="background-color:#00FF00">sorot</span> ` +
				`<mark class="marker-yellow">marker</mark> H<sub>2</sub>O dan x<sup>2</sup>.</p>`,
			Options:  []soalDocChoice{{Key: "A", Text: "<p><strong>Ya</strong></p>"}, {Key: "B", Text: "<p>Tidak</p>"}},
			Corrects: map[string]any{"A": true},
		},
	}
	data, err := buildSoalDocx("Uji Gaya", items, "s1", "")
	if err != nil {
		t.Fatal(err)
	}
	docXML := ""
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range zr.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		docXML = string(raw)
	}
	for _, want := range []string{`<w:strike/>`, `w:color w:val="FF0000"`, `w:fill="00FF00"`, `w:fill="FDFD77"`, `<w:vertAlign w:val="subscript"/>`, `<w:vertAlign w:val="superscript"/>`, `<w:u w:val="single"/>`} {
		if !strings.Contains(docXML, want) {
			t.Fatalf("document.xml tidak memuat %q", want)
		}
	}
	paras, err := parseDocumentBytes(data, "gaya.docx")
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatal(err)
	}
	if len(parsed) != 1 || parsed[0].Text == nil {
		t.Fatalf("hasil impor gaya tidak lengkap: %+v", parsed)
	}
	htmlText := *parsed[0].Text
	for _, want := range []string{"<strong>tebal</strong>", "<em>miring</em>", "<u>garis</u>", "<s>coret</s>", "color:#FF0000", "background-color:#00FF00", "background-color:#FDFD77", "H<sub>2</sub>O", "x<sup>2</sup>"} {
		if !strings.Contains(htmlText, want) {
			t.Fatalf("HTML hasil impor tidak memuat %q: %s", want, htmlText)
		}
	}
	clean := SanitizeRichHTML(htmlText)
	for _, want := range []string{"<s>coret</s>", "color:#FF0000", "background-color:#FDFD77", "<sup>2</sup>"} {
		if !strings.Contains(clean, want) {
			t.Fatalf("SanitizeRichHTML menghapus %q: %s", want, clean)
		}
	}
}

func TestParseDocxOmmlFormula(t *testing.T) {
	docXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>` +
		`<w:p><w:r><w:t>Hitung </w:t></w:r>` +
		`<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>` +
		`<m:r><m:t>+</m:t></m:r>` +
		`<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath>` +
		`<w:r><w:t> selesai.</w:t></w:r></w:p>` +
		`<w:p><m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e><m:r><m:t>y</m:t></m:r></m:e></m:rad></m:oMath></w:p>` +
		`</w:body></w:document>`
	data := buildTestZip(t, map[string][]byte{"word/document.xml": []byte(docXML)})
	paras, err := parseDocumentBytes(data, "rumus.docx")
	if err != nil {
		t.Fatal(err)
	}
	if len(paras) != 2 {
		t.Fatalf("jumlah paragraf = %d, seharusnya 2", len(paras))
	}
	if !strings.Contains(paras[0].HTML, "a/b") || !strings.Contains(paras[0].HTML, "x<sup>2</sup>") {
		t.Fatalf("rumus pecahan/pangkat tidak terbaca: %s", paras[0].HTML)
	}
	if !strings.Contains(paras[0].Text, "Hitung a/b+x2 selesai.") {
		t.Fatalf("teks rumus tidak terbaca: %q", paras[0].Text)
	}
	if !strings.Contains(paras[1].HTML, "√(y)") {
		t.Fatalf("rumus akar tidak terbaca: %s", paras[1].HTML)
	}
	if !strings.Contains(paras[0].HTML, `class="math-omml"`) || !strings.Contains(paras[0].HTML, "data-omml=") {
		t.Fatalf("OMML asli tidak disimpan pada HTML: %s", paras[0].HTML)
	}
	if !strings.Contains(paras[1].HTML, `class="math-omml"`) {
		t.Fatalf("rumus akar tidak menyimpan OMML: %s", paras[1].HTML)
	}
	clean := SanitizeRichHTML(paras[0].HTML)
	if !strings.Contains(clean, "data-omml=") || !strings.Contains(clean, "a/b") {
		t.Fatalf("SanitizeRichHTML menghapus data-omml: %s", clean)
	}
}

func TestSoalDocxOmmlRoundTrip(t *testing.T) {
	docXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
		`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>` +
		`<w:p><m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>` +
		`<m:r><m:t>+</m:t></m:r>` +
		`<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath></w:p>` +
		`</w:body></w:document>`
	data := buildTestZip(t, map[string][]byte{"word/document.xml": []byte(docXML)})
	paras, err := parseDocumentBytes(data, "rumus.docx")
	if err != nil {
		t.Fatal(err)
	}
	formula := SanitizeRichHTML(paras[0].HTML)
	if !strings.Contains(formula, "data-omml=") {
		t.Fatalf("data-omml hilang setelah sanitasi: %s", formula)
	}

	items := []soalDocItem{{
		Type: "PG", Num: 1, Bobot: 10, Text: formula,
		Options: []soalDocChoice{
			{Key: "A", Text: "<p>Pilihan pertama</p>"},
			{Key: "B", Text: "<p>Pilihan kedua</p>"},
		},
		Corrects: map[string]any{"A": true},
	}}
	out, err := buildSoalDocx("Bank Soal", items, "s1", "")
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(out), int64(len(out)))
	if err != nil {
		t.Fatal(err)
	}
	exported := ""
	for _, f := range zr.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		exported = string(raw)
	}
	for _, want := range []string{`xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`, `<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num>`, `<m:sSup>`} {
		if !strings.Contains(exported, want) {
			t.Fatalf("document.xml hasil ekspor tidak memuat %q", want)
		}
	}
	if strings.Contains(exported, "data-omml") {
		t.Fatalf("atribut data-omml terbawa ke document.xml: %s", exported)
	}

	reparsed, err := parseDocumentBytes(out, "ekspor.docx")
	if err != nil {
		t.Fatal(err)
	}
	again := ""
	for _, p := range reparsed {
		if strings.Contains(p.HTML, "math-omml") {
			again = SanitizeRichHTML(p.HTML)
			break
		}
	}
	if !strings.Contains(again, formula) {
		t.Fatalf("rumus berubah setelah ekspor-impor:\nsebelum: %s\nsesudah: %s", formula, again)
	}
}

func TestSoalDocxTemplateEmbedsExampleImageAndStyles(t *testing.T) {
	items := docxTemplateItems()
	if !strings.Contains(items[0].Text, "data:image/png;base64,") {
		t.Fatalf("soal contoh pertama tidak memuat gambar contoh")
	}
	data, err := buildSoalDocx("Bank Soal", items, "s1", "")
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	docXML := ""
	imageParts := 0
	for _, f := range zr.File {
		if strings.HasPrefix(f.Name, "word/media/") {
			imageParts++
			continue
		}
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		docXML = string(raw)
	}
	if imageParts == 0 {
		t.Fatalf("template Word tidak memuat gambar contoh")
	}
	for _, want := range []string{`<w:drawing`, `<w:strike/>`, `<w:u w:val="single"/>`, `w:color w:val="C00000"`, `w:vertAlign w:val="subscript"`, `w:vertAlign w:val="superscript"`} {
		if !strings.Contains(docXML, want) {
			t.Fatalf("document.xml template tidak memuat %q", want)
		}
	}
}

func TestDocCSSColorHSLAndRGB(t *testing.T) {
	cases := map[string]string{
		"hsl(0, 100%, 50%)":       "FF0000",
		"hsl(120, 100%, 25%)":     "008000",
		"hsl(240, 100%, 50%)":     "0000FF",
		"hsla(60, 100%, 50%, .5)": "FFFF00",
		"rgb(0, 0, 255)":          "0000FF",
		"#0f0":                    "00FF00",
		"red":                     "FF0000",
		"hsl(0, 100%, 25%)":       "800000",
	}
	for in, want := range cases {
		if got := docCSSColorToHex(in); got != want {
			t.Fatalf("docCSSColorToHex(%q) = %q, seharusnya %q", in, got, want)
		}
	}
}

func TestSoalDocxTemplateBobotExample(t *testing.T) {
	items := docxTemplateItems()
	data, err := buildSoalDocx("Bank Soal", items, "s1", "")
	if err != nil {
		t.Fatal(err)
	}
	paras, err := parseDocumentBytes(data, "template.docx")
	if err != nil {
		t.Fatal(err)
	}
	joined := make([]string, 0, len(paras))
	for _, p := range paras {
		joined = append(joined, p.Text)
	}
	text := strings.Join(joined, "\n")
	for _, want := range []string{"Bobot: 10", "Bobot: 20", "Bobot: 15", "baris \"Bobot: 10\" di bawah soal"} {
		if !strings.Contains(text, want) {
			t.Fatalf("template tidak memuat contoh bobot %q:\n%s", want, text)
		}
	}
	parsed, err := parseDocSoalItems(paras)
	if err != nil {
		t.Fatal(err)
	}
	wantBobot := []float64{10, 10, 20, 15, 10, 15}
	if len(parsed) != len(wantBobot) {
		t.Fatalf("jumlah soal template = %d, seharusnya %d", len(parsed), len(wantBobot))
	}
	for i, w := range wantBobot {
		if parsed[i].Bobot == nil || float64(*parsed[i].Bobot) != w {
			t.Fatalf("bobot soal ke-%d salah: %v, seharusnya %v", i+1, parsed[i].Bobot, w)
		}
	}
}
