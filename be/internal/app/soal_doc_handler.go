package app

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strings"
)

const docUploadMaxBytes = 10 << 20

//go:embed templates/contoh_gambar.png
var docxTemplateImage []byte

func docxTemplateImageTag() string {
	return `<img src="data:image/png;base64,` + base64.StdEncoding.EncodeToString(docxTemplateImage) + `">`
}

// docxTemplateOmml adalah contoh persamaan Word (OMML) pada template.
const docxTemplateOmml = `<m:oMath><m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>` +
	`<m:r><m:t>+</m:t></m:r><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>`

// docxTemplateMathSpan menampilkan rumus contoh sekaligus menyimpan OMML aslinya.
func docxTemplateMathSpan() string {
	return `<span class="math-omml" data-omml="` + base64.StdEncoding.EncodeToString([]byte(docxTemplateOmml)) + `">x<sup>2</sup> + 1/2</span>`
}

func safeDocFilename(s string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(s) {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '-', r == '_':
			b.WriteRune(r)
		case r == ' ':
			b.WriteRune('-')
		}
		if b.Len() >= 60 {
			break
		}
	}
	if b.Len() == 0 {
		return "soal"
	}
	return b.String()
}

func docxTemplateItems() []soalDocItem {
	return []soalDocItem{
		{
			Type: "PG", Num: 1, Bobot: 10, Shuffle: true,
			Text: `<p>Contoh soal pilihan ganda. Gaya teks yang didukung: <strong>tebal</strong>, <em>miring</em>, <u>garis bawah</u>, <s>coret</s>, <span style="color:#C00000">teks berwarna merah</span>, <mark>teks disorot</mark>, H<sub>2</sub>O, dan x<sup>2</sup>. Penanda [ACAK] di samping tipe soal membuat pilihan jawaban diacak saat ujian; tanpa penanda, pilihan tidak diacak. Bobot nilai diatur pada baris "Bobot: 10" di bawah soal; makin besar bobotnya, makin besar porsi nilainya terhadap total bobot. Ganti teks ini dengan pertanyaan Anda; gambar dapat disisipkan di dalam teks soal atau di bawahnya. Rumus matematika ditulis sebagai persamaan Word, contoh: ` + docxTemplateMathSpan() + `.</p><p>` + docxTemplateImageTag() + `</p>`,
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Pilihan pertama</p>"},
				{Key: "B", Text: "<p>Pilihan kedua</p>"},
				{Key: "C", Text: "<p>Pilihan ketiga</p>"},
				{Key: "D", Text: "<p>Pilihan keempat</p>"},
			},
			Corrects: map[string]any{"A": true},
		},
		{
			Type: "PGK", Num: 2, Bobot: 10,
			Text: "<p>Contoh soal pilihan ganda kompleks. Pilih lebih dari satu jawaban yang benar.</p>",
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Pilihan pertama</p>"},
				{Key: "B", Text: "<p>Pilihan kedua</p>"},
				{Key: "C", Text: "<p>Pilihan ketiga</p>"},
				{Key: "D", Text: "<p>Pilihan keempat</p>"},
			},
			Corrects: map[string]any{"B": true, "D": true},
		},
		{
			Type: "BS", Num: 3, Bobot: 20,
			Labels: []string{"Pernyataan", "Benar/Salah"},
			Text:   "<p>Contoh soal benar/salah. Tentukan Benar atau Salah untuk setiap pernyataan berikut.</p>",
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Ibu kota Indonesia adalah Jakarta.</p>"},
				{Key: "B", Text: "<p>Air mendidih pada suhu 50 °C di tekanan 1 atm.</p>"},
				{Key: "C", Text: "<p>Bumi mengelilingi Matahari.</p>"},
			},
			Corrects: map[string]any{"A": true, "B": false, "C": true},
		},
		{
			Type: "JD", Num: 4, Bobot: 15,
			Labels: []string{"Pernyataan", "Pasangan"},
			Text:   "<p>Contoh soal menjodohkan. Pasangkan pernyataan di kiri dengan pasangan yang tepat di kanan.</p>",
			Options: []soalDocChoice{
				{Key: "A", Text: "<p>Indonesia</p>"},
				{Key: "B", Text: "<p>Jepang</p>"},
				{Key: "C", Text: "<p>Mesir</p>"},
			},
			Relations: []soalDocChoice{
				{Key: "1", Text: "<p>Jakarta</p>"},
				{Key: "2", Text: "<p>Tokyo</p>"},
				{Key: "3", Text: "<p>Kairo</p>"},
			},
			Corrects: map[string]any{"A": "1", "B": "2", "C": "3"},
		},
		{
			Type: "U", Num: 5, Bobot: 10,
			Text:   "<p>Contoh soal uraian. Tuliskan jawaban pada bagian Jawaban di bawah soal.</p>",
			Answer: "<p>Contoh jawaban uraian.</p>",
		},
		{
			Type: "IS", Num: 6, Bobot: 15,
			Text:   "<p>Contoh soal isian singkat. Tuliskan jawaban singkat pada bagian Jawaban.</p>",
			Answer: "Contoh jawaban singkat",
		},
	}
}

func soalitemImportWordHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		soalID, sekolahID := r.PathValue("soalid"), currentSekolahID(r)
		if !soalitemSafeSegment.MatchString(soalID) {
			writeError(w, 406, "Direktori asset tidak valid")
			return
		}
		if !soalitemCheckOwned(r, a, soalID, sekolahID) {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		filename, data, err := readUpload(r, "file", docUploadMaxBytes)
		if err != nil {
			writeErr(w, err)
			return
		}
		if len(data) == 0 {
			writeError(w, 406, "Berkas dokumen kosong")
			return
		}
		paras, err := parseDocumentBytes(data, filename)
		if err != nil {
			writeError(w, 406, err.Error())
			return
		}
		items, err := parseDocSoalItems(paras)
		if err != nil {
			writeError(w, 406, err.Error())
			return
		}
		items, err = soalDocCollectAssets(soalID, items)
		if err != nil {
			writeError(w, 406, err.Error())
			return
		}
		status, msg := soalitemImportRows(a, r, soalID, sekolahID, items)
		writeError(w, status, msg)
	}
}

func soalitemExportWordHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		soalID, sekolahID := r.PathValue("soalid"), currentSekolahID(r)
		if !soalitemSafeSegment.MatchString(soalID) {
			writeError(w, 406, "Direktori asset tidak valid")
			return
		}
		if !soalitemCheckOwned(r, a, soalID, sekolahID) {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		title := soalDocTitle(r, a, soalID, sekolahID)
		items := []soalDocItem{}
		if r.URL.Query().Get("template") == "1" {
			items = docxTemplateItems()
		} else {
			var err error
			items, err = soalDocLoadItems(r, a, soalID)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
		}
		data, err := buildSoalDocx(title, items, soalID, a.Cfg.AppAssetsPath)
		if err != nil {
			writeError(w, 500, "Gagal membuat dokumen Word")
			return
		}
		name := safeDocFilename(title) + ".docx"
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="soal.docx"; filename*=UTF-8''%s`, url.PathEscape(name)))
		w.Header().Set("Content-Length", fmt.Sprint(len(data)))
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(200)
		_, _ = w.Write(data)
	}
}

func soalDocTitle(r *http.Request, a *App, soalID, sekolahID string) string {
	var title string
	_ = a.DB.QueryRow(r.Context(), `SELECT s.name FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE s.id=$1::uuid AND k."sekolahId"=$2::uuid`, soalID, sekolahID).Scan(&title)
	if strings.TrimSpace(title) == "" {
		return "Bank Soal"
	}
	return title
}

func soalDocLoadItems(r *http.Request, a *App, soalID string) ([]soalDocItem, error) {
	rows, err := a.DB.Query(r.Context(), `SELECT type,num,text,bobot,options,corrects,relations,labels,shuffle,answer FROM soal_items WHERE "soalId"=$1::uuid ORDER BY num ASC`, soalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []soalDocItem{}
	for rows.Next() {
		var typ, text string
		var num int
		var bobot float64
		var shuffle bool
		var options, corrects, relations, labels, answer *string
		if err := rows.Scan(&typ, &num, &text, &bobot, &options, &corrects, &relations, &labels, &shuffle, &answer); err != nil {
			return nil, err
		}
		it := soalDocItem{Type: typ, Num: num, Bobot: bobot, Text: text, Shuffle: shuffle}
		if options != nil {
			_ = json.Unmarshal([]byte(*options), &it.Options)
		}
		if corrects != nil {
			_ = json.Unmarshal([]byte(*corrects), &it.Corrects)
		}
		if relations != nil {
			_ = json.Unmarshal([]byte(*relations), &it.Relations)
		}
		if labels != nil {
			_ = json.Unmarshal([]byte(*labels), &it.Labels)
		}
		if answer != nil {
			it.Answer = *answer
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return items, nil
}

func soalitemExportExcelHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		soalID, sekolahID := r.PathValue("soalid"), currentSekolahID(r)
		if !soalitemSafeSegment.MatchString(soalID) {
			writeError(w, 406, "Direktori asset tidak valid")
			return
		}
		if !soalitemCheckOwned(r, a, soalID, sekolahID) {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		title := soalDocTitle(r, a, soalID, sekolahID)
		items, err := soalDocLoadItems(r, a, soalID)
		if err != nil {
			log.Printf("[Export Excel] gagal memuat soal %s: %v", soalID, err)
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		data, err := buildSoalXlsx(items, a.Cfg.AppAssetsPath)
		if err != nil {
			log.Printf("[Export Excel] gagal membuat workbook %s: %v", soalID, err)
			writeError(w, 500, "Gagal membuat dokumen Excel")
			return
		}
		name := safeDocFilename(title) + ".xlsx"
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="soal.xlsx"; filename*=UTF-8''%s`, url.PathEscape(name)))
		w.Header().Set("Content-Length", fmt.Sprint(len(data)))
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(200)
		_, _ = w.Write(data)
	}
}
