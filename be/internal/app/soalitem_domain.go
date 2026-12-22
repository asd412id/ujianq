package app

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var soalitemSafeSegment = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)
var soalitemAssetNameRe = regexp.MustCompile(`^/assets/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|gif|webp)$`)

func init() {
	registerModule(func(a *App, mux *http.ServeMux) {
		roles := []string{"OPERATOR", "PENILAI"}
		mux.HandleFunc("GET /api/v1/soal-items/{soalid}", a.auth(a.role(roles, soalitemListHandler(a))))
		mux.HandleFunc("POST /api/v1/soal-items/{soalid}", a.auth(a.role(roles, soalitemSaveHandler(a))))
		mux.HandleFunc("POST /api/v1/soal-items/{soalid}/import", a.auth(a.role(roles, soalitemImportHandler(a))))
		mux.HandleFunc("POST /api/v1/soal-items/{soalid}/import-word", a.auth(a.role(roles, soalitemImportWordHandler(a))))
		mux.HandleFunc("GET /api/v1/soal-items/{soalid}/export-word", a.auth(a.role(roles, soalitemExportWordHandler(a))))
		mux.HandleFunc("GET /api/v1/soal-items/{soalid}/export-excel", a.auth(a.role(roles, soalitemExportExcelHandler(a))))
		mux.HandleFunc("GET /api/v1/soal-items/{soalid}/{id}", a.auth(a.role(roles, soalitemOneHandler(a))))
		mux.HandleFunc("PUT /api/v1/soal-items/{soalid}/{id}", a.auth(a.role(roles, soalitemSaveHandler(a))))
		mux.HandleFunc("DELETE /api/v1/soal-items/{soalid}/{id}", a.auth(a.role(roles, soalitemDeleteHandler(a))))
	})
}

// soalitemInt dan soalitemFloat menerima angka maupun string angka dari klien.
type soalitemInt int

func (v *soalitemInt) UnmarshalJSON(b []byte) error {
	s := strings.Trim(strings.TrimSpace(string(b)), `"`)
	if s == "" || s == "null" {
		*v = 0
		return nil
	}
	if n, err := strconv.Atoi(s); err == nil {
		*v = soalitemInt(n)
		return nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return fmt.Errorf("num tidak valid")
	}
	*v = soalitemInt(int(f))
	return nil
}

type soalitemFloat float64

func (v *soalitemFloat) UnmarshalJSON(b []byte) error {
	s := strings.Trim(strings.TrimSpace(string(b)), `"`)
	if s == "" || s == "null" {
		*v = 0
		return nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return fmt.Errorf("bobot tidak valid")
	}
	*v = soalitemFloat(f)
	return nil
}

type soalitemInput struct {
	Type      string          `json:"type"`
	Num       *soalitemInt    `json:"num"`
	Text      *string         `json:"text"`
	Bobot     *soalitemFloat  `json:"bobot"`
	Options   json.RawMessage `json:"options"`
	Corrects  json.RawMessage `json:"corrects"`
	Relations json.RawMessage `json:"relations"`
	Labels    json.RawMessage `json:"labels"`
	Assets    json.RawMessage `json:"assets"`
	Shuffle   *bool           `json:"shuffle"`
	Answer    json.RawMessage `json:"answer"`
}

func soalitemCheckOwned(r *http.Request, a *App, soalID, sekolahID string) bool {
	var ok bool
	if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE s.id=$1::uuid AND k."sekolahId"=$2::uuid)`, soalID, sekolahID).Scan(&ok); err != nil {
		return false
	}
	return ok
}

func soalitemListHandler(a *App) http.HandlerFunc {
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
		page, size := parsePagination(r)
		limit, offset := getPagination(page, size)
		search := strings.TrimSpace(r.URL.Query().Get("search"))
		where := `WHERE si."soalId"=$1::uuid`
		args := []any{soalID}
		if search != "" {
			args = append(args, "%"+search+"%")
			p := len(args)
			where += fmt.Sprintf(` AND (si.text ILIKE $%d OR si.options ILIKE $%d OR si.labels ILIKE $%d)`, p, p, p)
		}
		var total int64
		if err := a.DB.QueryRow(r.Context(), `SELECT count(*) FROM soal_items si `+where, args...).Scan(&total); err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		qargs := append(append([]any{}, args...), limit, offset)
		rows, err := a.DB.Query(r.Context(), `SELECT id::text,type,num,text,bobot,options,corrects,relations,labels,assets,shuffle,answer FROM soal_items si `+where+` ORDER BY num ASC LIMIT $`+strconv.Itoa(len(args)+1)+` OFFSET $`+strconv.Itoa(len(args)+2), qargs...)
		if err != nil {
			writeError(w, 500, "Tidak dapat mengambil data")
			return
		}
		defer rows.Close()
		out := []map[string]any{}
		for rows.Next() {
			item, err := soalitemScanRow(rows)
			if err != nil {
				writeError(w, 500, "Tidak dapat mengambil data")
				return
			}
			out = append(out, item)
		}
		writeJSON(w, 200, getPagingData(total, out, page, size))
	}
}

type soalitemScanner interface{ Scan(...any) error }

func soalitemScanRow(row soalitemScanner) (map[string]any, error) {
	var id, typ, text string
	var num int
	var bobot float64
	var shuffle bool
	var options, corrects, relations, labels, assets, answer *string
	if err := row.Scan(&id, &typ, &num, &text, &bobot, &options, &corrects, &relations, &labels, &assets, &shuffle, &answer); err != nil {
		return nil, err
	}
	var answerAny any
	if answer != nil {
		answerAny = *answer
	}
	return map[string]any{"id": id, "type": typ, "num": num, "text": text, "bobot": bobot, "options": soalitemJSON(options), "corrects": soalitemJSON(corrects), "relations": soalitemJSON(relations), "labels": soalitemJSON(labels), "assets": soalitemJSON(assets), "shuffle": shuffle, "answer": answerAny}, nil
}
func soalitemJSON(v *string) any {
	if v == nil {
		return nil
	}
	var x any
	if json.Unmarshal([]byte(*v), &x) != nil {
		return nil
	}
	return x
}

func soalitemOneHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		soalID, id, sekolahID := r.PathValue("soalid"), r.PathValue("id"), currentSekolahID(r)
		row := a.DB.QueryRow(r.Context(), `SELECT si.id::text,si.type,si.num,si.text,si.bobot,si.options,si.corrects,si.relations,si.labels,si.assets,si.shuffle,si.answer FROM soal_items si JOIN soals s ON s.id=si."soalId" JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE si.id=$1::uuid AND si."soalId"=$2::uuid AND k."sekolahId"=$3::uuid`, id, soalID, sekolahID)
		item, err := soalitemScanRow(row)
		if err != nil {
			if err == pgx.ErrNoRows {
				writeError(w, 404, "Data tidak ditemukan")
			} else {
				writeError(w, 500, "Tidak dapat mengambil data")
			}
			return
		}
		writeJSON(w, 200, item)
	}
}

func soalitemRaw(v json.RawMessage) string {
	if len(v) == 0 {
		return "[]"
	}
	s := strings.TrimSpace(string(v))
	if s == "" || s == "null" {
		return "[]"
	}
	return s
}
func soalitemAnswer(typ string, v json.RawMessage) *string {
	if len(v) == 0 || string(v) == "null" {
		return nil
	}
	var s string
	if json.Unmarshal(v, &s) == nil {
		s = func() string {
			switch typ {
			case "U":
				return SanitizeRichHTML(s)
			case "IS":
				return SanitizePlainText(s)
			default:
				return s
			}
		}()
	}
	return &s
}

func soalitemParseAssets(v json.RawMessage) ([]soalitemAsset, error) {
	var raw []struct {
		Filename   string  `json:"filename"`
		Base64Data *string `json:"base64Data"`
	}
	if len(v) == 0 || string(v) == "null" {
		return []soalitemAsset{}, nil
	}
	if err := json.Unmarshal(v, &raw); err != nil {
		return nil, fmt.Errorf("Format asset tidak valid")
	}
	out := []soalitemAsset{}
	for _, x := range raw {
		if x.Filename == "" {
			continue
		}
		if x.Base64Data != nil {
			out = append(out, soalitemAsset{Filename: x.Filename, Data: *x.Base64Data})
		} else {
			if strings.HasPrefix(x.Filename, "/assets/") {
				out = append(out, soalitemAsset{Filename: x.Filename})
			}
		}
	}
	return out, nil
}

type soalitemAsset struct {
	Filename string `json:"filename"`
	Data     string `json:"base64Data,omitempty"`
}

func soalitemAssetExtOK(filename string, data []byte) bool {
	got := docExtFromMagic(data)
	if got == "" {
		return false
	}
	ext := strings.ToLower(strings.TrimPrefix(filepath.Ext(filename), "."))
	if ext == "jpg" {
		ext = "jpeg"
	}
	return ext == got
}

func soalitemPrepare(a *App, soalID string, assets []soalitemAsset) ([]soalitemAsset, []soalitemPending, error) {
	if a.Cfg.AppAssetsPath == "" && len(assets) > 0 {
		for _, x := range assets {
			if x.Data != "" {
				return nil, nil, fmt.Errorf("APP_ASSETS_PATH belum dikonfigurasi")
			}
		}
	}
	prefix := "/assets/" + soalID + "/"
	base, _ := filepath.Abs(a.Cfg.AppAssetsPath)
	targetAbs := filepath.Join(base, "assets", soalID)
	saved := []soalitemAsset{}
	pending := []soalitemPending{}
	seen := map[string]bool{}
	var total int64
	for _, x := range assets {
		if !strings.HasPrefix(x.Filename, prefix) || !soalitemAssetNameRe.MatchString(x.Filename) {
			return nil, nil, fmt.Errorf("Path asset tidak valid")
		}
		if seen[x.Filename] {
			if x.Data != "" {
				return nil, nil, fmt.Errorf("Asset duplikat: %s", x.Filename)
			}
			continue
		}
		seen[x.Filename] = true
		full := filepath.Join(base, "."+x.Filename)
		if !a.Storage.IsWithin(targetAbs, full) {
			return nil, nil, fmt.Errorf("Path asset tidak valid")
		}
		if x.Data == "" {
			saved = append(saved, soalitemAsset{Filename: x.Filename})
			continue
		}
		b, err := base64.StdEncoding.DecodeString(x.Data)
		if err != nil {
			b, err = base64.RawStdEncoding.DecodeString(strings.TrimRight(strings.TrimSpace(x.Data), "="))
			if err != nil {
				return nil, nil, fmt.Errorf("Format asset tidak valid")
			}
		}
		if len(b) == 0 {
			return nil, nil, fmt.Errorf("Ukuran asset kosong")
		}
		if len(b) > 5<<20 {
			return nil, nil, fmt.Errorf("Ukuran asset melebihi batas 5 MB")
		}
		total += int64(len(b))
		if total > 24<<20 {
			return nil, nil, fmt.Errorf("Total ukuran asset melebihi batas 24 MB")
		}
		if !soalitemAssetExtOK(x.Filename, b) {
			return nil, nil, fmt.Errorf("Tipe berkas asset tidak sesuai dengan isinya")
		}
		pending = append(pending, soalitemPending{Full: full, Dir: targetAbs, Data: b})
		saved = append(saved, soalitemAsset{Filename: x.Filename})
	}
	return saved, pending, nil
}

type soalitemPending struct {
	Full, Dir string
	Data      []byte
}

func soalitemWritePending(pending []soalitemPending) error {
	for _, p := range pending {
		if err := os.MkdirAll(p.Dir, 0755); err != nil {
			return err
		}
		tmp := p.Full + ".tmp-" + strconv.FormatInt(time.Now().UnixNano(), 36)
		if err := os.WriteFile(tmp, p.Data, 0644); err != nil {
			_ = os.Remove(tmp)
			return err
		}
		if err := os.Rename(tmp, p.Full); err != nil {
			_ = os.Remove(tmp)
			return err
		}
	}
	return nil
}
func soalitemDirSize(p string) int64 {
	var n int64
	_ = filepath.Walk(p, func(path string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			n += info.Size()
		}
		return nil
	})
	return n
}
func soalitemQuota(a *App, r *http.Request, add, remove int64) error {
	var used, max int64
	sid := currentSekolahID(r)
	if err := a.DB.QueryRow(r.Context(), `SELECT "storageUsedBytes","maxStorageBytes" FROM sekolahs WHERE id=$1::uuid`, sid).Scan(&used, &max); err != nil {
		return fmt.Errorf("Data sekolah tidak ditemukan")
	}
	if max <= 0 {
		return nil
	}
	after := used - remove + add
	if after < 0 {
		after = 0
	}
	if after > max {
		return fmt.Errorf("Kuota penyimpanan sekolah tidak mencukupi")
	}
	return nil
}
func soalitemApplyDelta(a *App, r *http.Request, d int64) {
	if d == 0 {
		return
	}
	_ = a.Storage.ApplySekolahDelta(r.Context(), currentSekolahID(r), d)
}

func soalitemSaveHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in soalitemInput
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		soalID, sekolahID := r.PathValue("soalid"), currentSekolahID(r)
		if !soalitemSafeSegment.MatchString(soalID) {
			writeError(w, 406, "Direktori asset tidak valid")
			return
		}
		if in.Type == "" || in.Num == nil || in.Text == nil || *in.Text == "" {
			writeError(w, 406, "Data yang dikirim tidak lengkap")
			return
		}
		if !soalitemCheckOwned(r, a, soalID, sekolahID) {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		typ := strings.ToUpper(strings.TrimSpace(in.Type))
		if !soalitemTypeValid(typ) {
			writeError(w, 406, "Tipe soal tidak dikenal")
			return
		}
		text := SanitizeRichHTML(*in.Text)
		if strings.TrimSpace(text) == "" {
			writeError(w, 406, "Teks soal tidak valid")
			return
		}
		answer := ""
		if typ == "U" || typ == "IS" {
			if ans := soalitemAnswer(typ, in.Answer); ans != nil {
				answer = *ans
			}
		}
		assets, err := soalitemParseAssets(in.Assets)
		if err != nil {
			writeError(w, 406, err.Error())
			return
		}
		saved, pending, err := soalitemPrepare(a, soalID, assets)
		if err != nil {
			writeError(w, 406, err.Error())
			return
		}
		var incoming int64
		for _, p := range pending {
			incoming += int64(len(p.Data))
		}
		var removable int64
		id := r.PathValue("id")
		if id != "" {
			var old *string
			if err := a.DB.QueryRow(r.Context(), `SELECT assets FROM soal_items WHERE id=$1::uuid AND "soalId"=$2::uuid`, id, soalID).Scan(&old); err != nil {
				if err == pgx.ErrNoRows {
					writeError(w, 404, "Data tidak ditemukan")
				} else {
					writeError(w, 500, "Data gagal disimpan")
				}
				return
			}
			removable = soalitemRemovable(a, r, soalID, id, old, saved)
		}
		if incoming > 0 || removable > 0 {
			if err := soalitemQuota(a, r, incoming, removable); err != nil {
				writeError(w, 406, err.Error())
				return
			}
		}
		// Berkas ditulis lebih dulu (atomik via temp+rename) agar kegagalan tulis
		// tidak meninggalkan baris DB yang menunjuk aset yang tidak ada.
		if len(pending) > 0 {
			if err := soalitemWritePending(pending); err != nil {
				soalitemPrune(a, r, soalID, saved)
				writeError(w, 500, "Data gagal disimpan")
				return
			}
		}
		options := soalitemSanitizeChoices(in.Options)
		corrects := soalitemRaw(in.Corrects)
		relations := soalitemSanitizeChoices(in.Relations)
		labels := soalitemRaw(in.Labels)
		assetsJSON, _ := json.Marshal(saved)
		bobot := 1.0
		if in.Bobot != nil && float64(*in.Bobot) > 0 {
			bobot = float64(*in.Bobot)
		}
		shuffle := false
		if in.Shuffle != nil {
			shuffle = *in.Shuffle
		}
		var dbErr error
		if id != "" {
			_, dbErr = a.DB.Exec(r.Context(), `UPDATE soal_items SET type=$1,num=$2,text=$3,bobot=$4,options=$5,corrects=$6,relations=$7,labels=$8,assets=$9,shuffle=$10,answer=$11,"updatedAt"=now() WHERE id=$12::uuid AND "soalId"=$13::uuid`, typ, int(*in.Num), text, bobot, options, corrects, relations, labels, string(assetsJSON), shuffle, answer, id, soalID)
		} else {
			_, dbErr = a.DB.Exec(r.Context(), `INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,relations,labels,assets,shuffle,answer,"createdAt","updatedAt","soalId") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),now(),$12::uuid)`, typ, int(*in.Num), text, bobot, options, corrects, relations, labels, string(assetsJSON), shuffle, answer, soalID)
		}
		if dbErr != nil {
			soalitemPrune(a, r, soalID, saved)
			writeError(w, 500, "Data gagal disimpan")
			return
		}
		deleted := soalitemPrune(a, r, soalID, saved)
		delta := incoming - deleted
		soalitemApplyDelta(a, r, delta)
		writeError(w, 201, "Data berhasil disimpan")
	}
}

func soalitemRemovable(a *App, r *http.Request, soalID, id string, old *string, next []soalitemAsset) int64 {
	if old == nil {
		return 0
	}
	var cur []soalitemAsset
	if json.Unmarshal([]byte(*old), &cur) != nil {
		return 0
	}
	nextSet := map[string]bool{}
	for _, x := range next {
		nextSet[x.Filename] = true
	}
	var cands []string
	for _, x := range cur {
		if strings.HasPrefix(x.Filename, "/assets/"+soalID+"/") && !nextSet[x.Filename] {
			cands = append(cands, x.Filename)
		}
	}
	if len(cands) == 0 {
		return 0
	}
	rows, err := a.DB.Query(r.Context(), `SELECT assets FROM soal_items WHERE "soalId"=$1::uuid AND id<>$2::uuid`, soalID, id)
	if err != nil {
		return 0
	}
	defer rows.Close()
	refs := map[string]bool{}
	for rows.Next() {
		var s *string
		if rows.Scan(&s) == nil && s != nil {
			var x []soalitemAsset
			if json.Unmarshal([]byte(*s), &x) == nil {
				for _, q := range x {
					refs[q.Filename] = true
				}
			}
		}
	}
	var n int64
	base, _ := filepath.Abs(a.Cfg.AppAssetsPath)
	for _, f := range cands {
		if !refs[f] {
			st, e := os.Stat(filepath.Join(base, "."+f))
			if e == nil && !st.IsDir() {
				n += st.Size()
			}
		}
	}
	return n
}

func soalitemPrune(a *App, r *http.Request, soalID string, current []soalitemAsset) int64 {
	if a.Cfg.AppAssetsPath == "" {
		return 0
	}
	base, _ := filepath.Abs(a.Cfg.AppAssetsPath)
	prefix := "/assets/" + soalID + "/"
	rows, err := a.DB.Query(r.Context(), `SELECT assets FROM soal_items WHERE "soalId"=$1::uuid`, soalID)
	if err != nil {
		return 0
	}
	defer rows.Close()
	refs := map[string]bool{}
	for rows.Next() {
		var s *string
		if rows.Scan(&s) == nil && s != nil {
			var x []soalitemAsset
			if json.Unmarshal([]byte(*s), &x) == nil {
				for _, q := range x {
					if strings.HasPrefix(q.Filename, prefix) {
						refs[q.Filename] = true
					}
				}
			}
		}
	}
	var deleted int64
	dir := filepath.Join(base, "assets", soalID)
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		f := "/assets/" + soalID + "/" + e.Name()
		if refs[f] {
			continue
		}
		p := filepath.Join(dir, e.Name())
		st, er := os.Stat(p)
		if er == nil {
			deleted += st.Size()
			_ = os.Remove(p)
		}
	}
	return deleted
}

func soalitemImportHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var in []soalitemInput
		if err := a.readJSON(r, &in); err != nil {
			writeErr(w, err)
			return
		}
		soalID, sekolahID := r.PathValue("soalid"), currentSekolahID(r)
		if !soalitemSafeSegment.MatchString(soalID) {
			writeError(w, 406, "Direktori asset tidak valid")
			return
		}
		status, msg := soalitemImportRows(a, r, soalID, sekolahID, in)
		writeError(w, status, msg)
	}
}

func soalitemDeleteHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		soalID, id, sekolahID := r.PathValue("soalid"), r.PathValue("id"), currentSekolahID(r)
		if !uuidPattern.MatchString(id) || !uuidPattern.MatchString(soalID) || !uuidPattern.MatchString(sekolahID) {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		var old *string
		if err := a.DB.QueryRow(r.Context(), `SELECT assets FROM soal_items si JOIN soals s ON s.id=si."soalId" JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE si.id=$1::uuid AND si."soalId"=$2::uuid AND k."sekolahId"=$3::uuid`, id, soalID, sekolahID).Scan(&old); err != nil {
			if err == pgx.ErrNoRows {
				writeError(w, 404, "Data tidak ditemukan")
				return
			}
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		if _, err := a.DB.Exec(r.Context(), `DELETE FROM soal_items si USING soals s, soal_kategories k
			WHERE si.id=$1::uuid AND si."soalId"=$2::uuid AND s.id=si."soalId" AND k.id=s."soalKategoryId" AND k."sekolahId"=$3::uuid`, id, soalID, sekolahID); err != nil {
			writeError(w, 500, "Data gagal dihapus")
			return
		}
		deleted := int64(0)
		if old != nil {
			var x []soalitemAsset
			if json.Unmarshal([]byte(*old), &x) == nil {
				refs := soalitemSoalAssetRefs(a, r, soalID)
				if refs != nil {
					seen := map[string]bool{}
					for _, q := range x {
						if seen[q.Filename] || refs[q.Filename] || !strings.HasPrefix(q.Filename, "/assets/"+soalID+"/") {
							continue
						}
						seen[q.Filename] = true
						deleted += soalitemPruneOne(a, soalID, q.Filename)
					}
				}
			}
		}
		if deleted > 0 {
			soalitemApplyDelta(a, r, -deleted)
		}
		writeError(w, 202, "Data berhasil dihapus")
	}
}
func soalitemPruneOne(a *App, soalID, f string) int64 {
	if a.Cfg.AppAssetsPath == "" {
		return 0
	}
	base, _ := filepath.Abs(a.Cfg.AppAssetsPath)
	p := filepath.Join(base, "."+f)
	target := filepath.Join(base, "assets", soalID)
	if !a.Storage.IsWithin(target, p) {
		return 0
	}
	st, e := os.Stat(p)
	if e != nil {
		return 0
	}
	_ = os.Remove(p)
	return st.Size()
}
