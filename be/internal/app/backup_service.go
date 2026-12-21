package app

import (
	"archive/zip"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var backupAllSections = []string{"sekolah", "users", "mapel", "peserta", "soal", "jadwal", "history", "assets"}

var backupAllowedConflictTables = map[string]bool{
	"users": true, "mapels": true, "pesertas": true, "soal_kategories": true, "soals": true,
	"soal_items": true, "jadwal_kategories": true, "jadwals": true, "peserta_logins": true, "peserta_tests": true,
}

type backupPayload struct {
	Meta    map[string]any `json:"meta"`
	Sekolah map[string]any `json:"sekolah"`
	Assets  map[string]any `json:"assets"`
	Tables  map[string]any `json:"tables"`
}

func backupParseInclude(raw string) map[string]bool {
	out := map[string]bool{}
	if strings.TrimSpace(raw) == "" {
		for _, s := range backupAllSections {
			out[s] = true
		}
		return out
	}
	valid := map[string]bool{}
	for _, s := range backupAllSections {
		valid[s] = true
	}
	for _, p := range strings.Split(raw, ",") {
		p = strings.TrimSpace(p)
		if valid[p] {
			out[p] = true
		}
	}
	if len(out) == 0 {
		for _, s := range backupAllSections {
			out[s] = true
		}
	}
	return out
}

func backupParseBool(v any) bool {
	if b, ok := v.(bool); ok {
		return b
	}
	s := strings.ToLower(strings.TrimSpace(fmt.Sprint(v)))
	return s == "1" || s == "true" || s == "yes" || s == "y"
}

func backupReadIDs(rows any, key string) []string {
	b, _ := json.Marshal(rows)
	var list []map[string]json.RawMessage
	if json.Unmarshal(b, &list) != nil {
		return nil
	}
	if key == "" {
		key = "id"
	}
	out := []string{}
	for _, r := range list {
		var v string
		if raw, ok := r[key]; ok {
			_ = json.Unmarshal(raw, &v)
			if v != "" {
				out = append(out, v)
			}
		}
	}
	return out
}

func backupNormalizeRowsDates(rows any) any {
	b, _ := json.Marshal(rows)
	var list []map[string]any
	if json.Unmarshal(b, &list) != nil {
		return rows
	}
	dateKeys := map[string]bool{"createdAt": true, "updatedAt": true, "start": true, "end": true}
	for _, r := range list {
		for k, v := range r {
			if dateKeys[k] || strings.HasSuffix(k, "At") || k == "start" || k == "end" {
				s, ok := v.(string)
				if ok && strings.Contains(s, "T") {
					if t, err := time.Parse(time.RFC3339Nano, s); err == nil {
						r[k] = t
					}
				}
			}
		}
	}
	return list
}

func backupRewriteSchool(rows any, target string) any {
	b, _ := json.Marshal(rows)
	var list []map[string]any
	if json.Unmarshal(b, &list) != nil {
		return rows
	}
	for _, r := range list {
		if _, ok := r["sekolahId"]; ok {
			r["sekolahId"] = target
		}
	}
	return list
}

func backupMapRows(ctx context.Context, db interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, sql string, args ...any) ([]map[string]any, error) {
	rows, err := db.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []map[string]any
	fd := rows.FieldDescriptions()
	for rows.Next() {
		vals, err := rows.Values()
		if err != nil {
			return nil, err
		}
		m := map[string]any{}
		for i, f := range fd {
			m[f.Name] = backupJSONValue(vals[i])
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func backupJSONValue(v any) any {
	if raw, ok := v.([16]byte); ok {
		return fmt.Sprintf("%x-%x-%x-%x-%x", raw[0:4], raw[4:6], raw[6:8], raw[8:10], raw[10:16])
	}
	return v
}

func backupQueryRows(ctx context.Context, tx pgx.Tx, pool interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, sql string, args ...any) ([]map[string]any, error) {
	if tx != nil {
		return backupMapRows(ctx, tx, sql, args...)
	}
	return backupMapRows(ctx, pool, sql, args...)
}

func backupBuildPayload(ctx context.Context, a *App, sekolahID string, include map[string]bool) (*backupPayload, error) {
	var name, opt string
	var maxStorage int64
	if err := a.DB.QueryRow(ctx, `SELECT name,COALESCE(opt,''),"maxStorageBytes" FROM sekolahs WHERE id=$1`, sekolahID).Scan(&name, &opt, &maxStorage); err != nil {
		if err == pgx.ErrNoRows {
			return nil, &HTTPError{404, "Data sekolah tidak ditemukan"}
		}
		return nil, err
	}
	var optAny any
	if opt != "" {
		_ = json.Unmarshal([]byte(opt), &optAny)
	}
	if optAny == nil {
		optAny = map[string]any{}
	}

	users, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM users WHERE "sekolahId"=$1`, sekolahID)
	if !include["users"] {
		users = nil
	}
	mapels, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM mapels WHERE "sekolahId"=$1`, sekolahID)
	if !include["mapel"] {
		mapels = nil
	}
	pesertas, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM pesertas WHERE "sekolahId"=$1`, sekolahID)
	if !include["peserta"] {
		pesertas = nil
	}
	// Kredensial dienkripsi dengan secret server agar ZIP backup tidak dapat dipakai langsung.
	for _, u := range users {
		if s, ok := u["password"].(string); ok {
			u["password"] = backupSealValue(a, s)
		}
	}
	for _, p := range pesertas {
		if s, ok := p["password_plain"].(string); ok {
			p["password_plain"] = backupSealValue(a, a.Decrypt(s))
		}
		if s, ok := p["password"].(string); ok {
			p["password"] = backupSealValue(a, s)
		}
		p["token"] = ""
	}
	kats, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM soal_kategories WHERE "sekolahId"=$1`, sekolahID)
	if !include["soal"] {
		kats = nil
	}
	soals, _ := backupQueryRows(ctx, nil, a.DB, `SELECT s.* FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE k."sekolahId"=$1`, sekolahID)
	if !include["soal"] {
		soals = nil
	}
	jks, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM jadwal_kategories WHERE "sekolahId"=$1`, sekolahID)
	if !include["jadwal"] {
		jks = nil
	}

	ids := func(rows []map[string]any) []string {
		out := []string{}
		for _, r := range rows {
			if v, ok := r["id"]; ok {
				out = append(out, fmt.Sprint(v))
			}
		}
		return out
	}
	soalIDs, jadwalKIDs, pesertaIDs, userIDs, mapelIDs, soalKIDs := ids(soals), ids(jks), ids(pesertas), ids(users), ids(mapels), ids(kats)
	soalItems, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM soal_items WHERE "soalId"=ANY($1::uuid[])`, backupUUIDArray(soalIDs))
	if !include["soal"] || len(soalIDs) == 0 {
		soalItems = nil
	}
	jadwals, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM jadwals WHERE "jadwalKategoryId"=ANY($1::uuid[])`, backupUUIDArray(jadwalKIDs))
	if !include["jadwal"] || len(jadwalKIDs) == 0 {
		jadwals = nil
	}
	logins, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM peserta_logins WHERE "pesertaId"=ANY($1::uuid[])`, backupUUIDArray(pesertaIDs))
	if !include["history"] || len(pesertaIDs) == 0 {
		logins = nil
	}
	loginIDs := ids(logins)
	tests, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM peserta_tests WHERE "pesertaLoginId"=ANY($1::uuid[])`, backupUUIDArray(loginIDs))
	if !include["history"] || len(loginIDs) == 0 {
		tests = nil
	}
	jadwalIDs := ids(jadwals)

	userMapel, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM user_mapel WHERE "userId"=ANY($1::uuid[]) AND "mapelId"=ANY($2::uuid[])`, backupUUIDArray(userIDs), backupUUIDArray(mapelIDs))
	if !(include["users"] && include["mapel"]) {
		userMapel = nil
	}
	userJadwal, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM user_jadwal WHERE "userId"=ANY($1::uuid[]) AND "jadwalId"=ANY($2::uuid[])`, backupUUIDArray(userIDs), backupUUIDArray(jadwalIDs))
	if !(include["users"] && include["jadwal"]) {
		userJadwal = nil
	}
	jksk, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM jadwalkategori_soalkategori WHERE "jadwalKategoryId"=ANY($1::uuid[]) AND "soalKategoryId"=ANY($2::uuid[])`, backupUUIDArray(jadwalKIDs), backupUUIDArray(soalKIDs))
	if !(include["jadwal"] && include["soal"]) {
		jksk = nil
	}
	jadwalSoal, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM jadwal_soal WHERE "jadwalId"=ANY($1::uuid[]) AND "soalId"=ANY($2::uuid[])`, backupUUIDArray(jadwalIDs), backupUUIDArray(soalIDs))
	if !(include["jadwal"] && include["soal"]) {
		jadwalSoal = nil
	}
	jadwalPeserta, _ := backupQueryRows(ctx, nil, a.DB, `SELECT * FROM jadwal_peserta WHERE "jadwalId"=ANY($1::uuid[]) AND "pesertaId"=ANY($2::uuid[])`, backupUUIDArray(jadwalIDs), backupUUIDArray(pesertaIDs))
	if !(include["jadwal"] && include["peserta"]) {
		jadwalPeserta = nil
	}

	kop, _ := optAny.(map[string]any)["kop"].(string)
	if !include["assets"] {
		kop = ""
	}
	inc := []string{}
	for _, s := range backupAllSections {
		if include[s] {
			inc = append(inc, s)
		}
	}
	return &backupPayload{
		Meta:    map[string]any{"version": 1, "createdAt": time.Now().UTC().Format(time.RFC3339Nano), "sekolahId": sekolahID, "include": inc},
		Sekolah: map[string]any{"id": sekolahID, "name": name, "opt": optAny, "maxStorageBytes": maxStorage},
		Assets: map[string]any{"kopPath": kop, "soalIds": func() []string {
			if include["assets"] {
				return soalIDs
			}
			return []string{}
		}()},
		Tables: map[string]any{"users": users, "mapels": mapels, "pesertas": pesertas, "soal_kategories": kats, "soals": soals, "soal_items": soalItems, "jadwal_kategories": jks, "jadwals": jadwals, "peserta_logins": logins, "peserta_tests": tests, "user_mapel": userMapel, "user_jadwal": userJadwal, "jadwalkategori_soalkategori": jksk, "jadwal_soal": jadwalSoal, "jadwal_peserta": jadwalPeserta},
	}, nil
}

func backupUUIDArray(ids []string) []string { return ids }

func backupCreateZip(ctx context.Context, a *App, payload *backupPayload, include map[string]bool, w io.Writer) (string, error) {
	zw := zip.NewWriter(w)
	data, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	h, err := zw.Create("db.json")
	if err != nil {
		return "", err
	}
	if _, err = h.Write(data); err != nil {
		return "", err
	}
	if include["assets"] && a.Storage != nil && a.Storage.AssetsPath != "" {
		assetsBase := filepath.Join(a.Storage.AssetsPath, "assets")
		if kop, ok := payload.Assets["kopPath"].(string); ok && strings.HasPrefix(kop, "/assets/kop/") {
			rel := strings.TrimPrefix(kop, "/")
			full := filepath.Join(a.Storage.AssetsPath, filepath.FromSlash(rel))
			if a.Storage.IsWithin(filepath.Join(assetsBase, "kop"), full) {
				backupZipAddFile(zw, full, rel)
			}
		}
		if include["soal"] {
			if ids, ok := payload.Assets["soalIds"].([]string); ok {
				for _, id := range ids {
					dir := filepath.Join(assetsBase, id)
					if a.Storage.IsWithin(assetsBase, dir) {
						_ = backupZipAddDir(zw, dir, "assets/"+id)
					}
				}
			}
		}
	}
	if err = zw.Close(); err != nil {
		return "", err
	}
	id, _ := payload.Meta["sekolahId"].(string)
	return fmt.Sprintf("backup-%s-%d.zip", id, time.Now().UnixMilli()), nil
}

func backupZipAddFile(zw *zip.Writer, src, name string) {
	st, err := os.Lstat(src)
	if err != nil || st.Mode().IsRegular() == false {
		return
	}
	f, err := os.Open(src)
	if err != nil {
		return
	}
	defer f.Close()
	h, err := zw.Create(name)
	if err != nil {
		return
	}
	_, _ = io.Copy(h, f)
}
func backupZipAddDir(zw *zip.Writer, dir, prefix string) error {
	return filepath.Walk(dir, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		f, err := os.Open(p)
		if err != nil {
			return err
		}
		defer f.Close()
		h, err := zw.Create(prefix + "/" + filepath.ToSlash(rel))
		if err != nil {
			return err
		}
		_, err = io.Copy(h, f)
		return err
	})
}

func backupSafeExtract(r io.Reader, tmpDir string) error {
	b, err := io.ReadAll(io.LimitReader(r, 1024*1024*1024+1))
	if err != nil {
		return err
	}
	if len(b) > 1024*1024*1024 {
		return fmt.Errorf("Zip extraction exceeds maximum size limit")
	}
	zr, err := zip.NewReader(strings.NewReader(string(b)), int64(len(b)))
	if err != nil {
		return err
	}
	root, err := filepath.Abs(tmpDir)
	if err != nil {
		return err
	}
	for _, f := range zr.File {
		clean := filepath.Clean(strings.ReplaceAll(f.Name, "\\", "/"))
		if clean == "." || strings.HasPrefix(clean, "../") || strings.HasPrefix(clean, "/") {
			continue
		}
		target := filepath.Join(root, filepath.FromSlash(clean))
		if !filepath.IsAbs(target) {
			target = filepath.Join(root, target)
		}
		rel, err := filepath.Rel(root, target)
		if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
			continue
		}
		if f.FileInfo().IsDir() {
			if err = os.MkdirAll(target, 0755); err != nil {
				return err
			}
			continue
		}
		if err = os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			return err
		}
		in, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
		if err != nil {
			in.Close()
			return err
		}
		_, copyErr := io.Copy(out, in)
		in.Close()
		closeErr := out.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}

func backupReadDBMeta(r io.Reader) (map[string]any, error) {
	b, err := io.ReadAll(r)
	if err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(strings.NewReader(string(b)), int64(len(b)))
	if err != nil {
		return nil, err
	}
	for _, f := range zr.File {
		if f.Name == "db.json" {
			in, err := f.Open()
			if err != nil {
				return nil, err
			}
			dec := json.NewDecoder(in)
			var v map[string]any
			err = dec.Decode(&v)
			in.Close()
			if err != nil {
				return nil, err
			}
			return v, nil
		}
	}
	return nil, nil
}

const backupCredentialPrefix = "enc:v1:"

var backupUUIDPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func backupCredentialKey(a *App) [32]byte {
	return sha256.Sum256([]byte("ujianq-backup-credentials-v1:" + a.Cfg.JWTSecret))
}

// backupSealValue mengenkripsi kredensial dengan secret server agar isi ZIP tidak dapat langsung dipakai.
func backupSealValue(a *App, v string) string {
	if v == "" || strings.HasPrefix(v, backupCredentialPrefix) {
		return v
	}
	key := backupCredentialKey(a)
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return ""
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return ""
	}
	return backupCredentialPrefix + base64.StdEncoding.EncodeToString(gcm.Seal(nonce, nonce, []byte(v), nil))
}

// backupOpenValue membuka nilai terenkripsi; backup lama tanpa prefix dikembalikan apa adanya.
func backupOpenValue(a *App, v string) string {
	if !strings.HasPrefix(v, backupCredentialPrefix) {
		return v
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(v, backupCredentialPrefix))
	if err != nil {
		return ""
	}
	key := backupCredentialKey(a)
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil || len(raw) < gcm.NonceSize() {
		return ""
	}
	out, err := gcm.Open(nil, raw[:gcm.NonceSize()], raw[gcm.NonceSize():], nil)
	if err != nil {
		return ""
	}
	return string(out)
}

func backupRowsList(v any) []map[string]any {
	if v == nil {
		return nil
	}
	b, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	var list []map[string]any
	if json.Unmarshal(b, &list) != nil {
		return nil
	}
	return list
}

func backupTableSections() map[string]string {
	return map[string]string{
		"users": "users", "mapels": "mapel", "pesertas": "peserta",
		"soal_kategories": "soal", "soals": "soal", "soal_items": "soal",
		"jadwal_kategories": "jadwal", "jadwals": "jadwal",
		"peserta_logins": "history", "peserta_tests": "history",
	}
}

func backupNewUUID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		n := time.Now().UnixNano()
		return fmt.Sprintf("%08x-%04x-4%03x-8%03x-%012x", uint32(n), uint16(n>>32), uint16(n)&0x0fff, uint16(n>>16)&0x0fff, uint64(n)&0xffffffffffff)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// backupRemapTables memberi ID baru untuk restore lintas sekolah agar tidak bentrok dengan
// baris sekolah lain di instance yang sama, lalu menulis ulang seluruh referensi (termasuk JSON/HTML).
func backupRemapTables(raw map[string]any, include map[string]bool) map[string]string {
	tables, _ := raw["tables"].(map[string]any)
	if tables == nil {
		return nil
	}
	sections := backupTableSections()
	idMap := map[string]string{}
	for _, table := range backupConflictTableOrder {
		if !include[sections[table]] {
			continue
		}
		list, _ := tables[table].([]any)
		for _, rowAny := range list {
			row, _ := rowAny.(map[string]any)
			if row == nil {
				continue
			}
			if table == "peserta_tests" {
				// id integer identity: biarkan database membuat nomor baru.
				delete(row, "id")
				continue
			}
			id, _ := row["id"].(string)
			if !backupUUIDPattern.MatchString(id) {
				continue
			}
			nw, ok := idMap[id]
			if !ok {
				nw = backupNewUUID()
				idMap[id] = nw
			}
			row["id"] = nw
		}
	}
	if len(idMap) == 0 {
		return idMap
	}
	b, err := json.Marshal(tables)
	if err != nil {
		return idMap
	}
	text := string(b)
	for old, nw := range idMap {
		text = strings.ReplaceAll(text, old, nw)
	}
	var out map[string]any
	if json.Unmarshal([]byte(text), &out) == nil {
		raw["tables"] = out
	}
	return idMap
}

func backupRemapAssetIDs(raw map[string]any, idMap map[string]string) {
	if len(idMap) == 0 {
		return
	}
	assetsMap, _ := raw["assets"].(map[string]any)
	ids, _ := assetsMap["soalIds"].([]any)
	for i, v := range ids {
		if nw, ok := idMap[fmt.Sprint(v)]; ok {
			ids[i] = nw
		}
	}
}

func backupRestore(ctx context.Context, a *App, paramID, sekolahID, mode, rawInclude, rawAllow string, zipData []byte, super bool) (map[string]any, int) {
	include := backupParseInclude(rawInclude)
	resolved := paramID
	if resolved == "" {
		resolved = sekolahID
	}
	allow := backupParseBool(rawAllow) && super
	if mode == "" || mode == "replace" == false && mode == "append" == false {
		return map[string]any{"error": "Mode restore tidak valid", "status": 406}, 406
	}
	if len(zipData) == 0 {
		return map[string]any{"error": "File backup tidak ditemukan", "status": 406}, 406
	}
	tmp, err := os.MkdirTemp("", "ujianq-restore-")
	if err != nil {
		return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
	}
	defer os.RemoveAll(tmp)
	if err = backupSafeExtract(strings.NewReader(string(zipData)), tmp); err != nil {
		return map[string]any{"error": err.Error(), "status": 500}, 500
	}
	b, err := os.ReadFile(filepath.Join(tmp, "db.json"))
	if err != nil {
		return map[string]any{"error": "File db.json tidak ditemukan pada backup", "status": 406}, 406
	}
	var raw map[string]any
	if err = json.Unmarshal(b, &raw); err != nil {
		return map[string]any{"error": "Format backup tidak valid", "status": 406}, 406
	}
	meta, _ := raw["meta"].(map[string]any)
	from, _ := meta["sekolahId"].(string)
	different := from != "" && from != resolved
	if different && !allow {
		return map[string]any{"error": "Backup tidak sesuai sekolah", "status": 406, "fromSekolahId": from, "toSekolahId": resolved}, 406
	}
	if _, ok := raw["tables"].(map[string]any); !ok {
		return map[string]any{"error": "Format backup tidak valid", "status": 406}, 406
	}
	var idMap map[string]string
	if different && allow {
		idMap = backupRemapTables(raw, include)
		backupRemapAssetIDs(raw, idMap)
	}
	if mode == "replace" {
		for _, s := range backupAllSections {
			if !include[s] {
				return map[string]any{"error": "Mode hapus data lama hanya bisa untuk restore semua data. Untuk sebagian data, gunakan mode append.", "status": 406}, 406
			}
		}
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
	}
	defer tx.Rollback(ctx)
	if mode == "replace" {
		if err = backupDeleteExistingSchool(ctx, tx, resolved); err != nil {
			return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
		}
	}
	if mode == "append" {
		if err = backupAppendConflicts(ctx, a.DB, raw, resolved, include); err != nil {
			return map[string]any{"error": err.Error(), "status": 406}, 406
		}
	}
	if include["sekolah"] {
		if school, ok := raw["sekolah"].(map[string]any); ok {
			if name, ok := school["name"].(string); ok {
				var opt any = school["opt"]
				ob, _ := json.Marshal(opt)
				if _, err = tx.Exec(ctx, `UPDATE sekolahs SET name=$1,opt=$2::text,"updatedAt"=now() WHERE id=$3`, name, string(ob), resolved); err != nil {
					return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
				}
			}
		}
	}
	if err = backupInsertTables(ctx, tx, raw, resolved, include, different, allow, a); err != nil {
		return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
	}
	if err = tx.Commit(ctx); err != nil {
		return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
	}
	if mode == "replace" || include["assets"] {
		if err = backupRestoreAssets(ctx, a, tmp, raw, resolved, mode, idMap); err != nil {
			return map[string]any{"error": "Gagal restore: " + err.Error(), "status": 500}, 500
		}
	}
	_, _ = a.Storage.SyncSekolah(ctx, resolved)
	return map[string]any{"message": "Restore berhasil", "status": 201}, 201
}

var backupConflictTableOrder = []string{
	"users", "mapels", "pesertas", "soal_kategories", "soals",
	"soal_items", "jadwal_kategories", "jadwals", "peserta_logins", "peserta_tests",
}

func backupConflictValues(rows any, field string) []string {
	if rows == nil {
		return nil
	}
	b, err := json.Marshal(rows)
	if err != nil {
		return nil
	}
	var list []map[string]any
	if json.Unmarshal(b, &list) != nil {
		return nil
	}
	values := make([]string, 0, len(list))
	for _, row := range list {
		value, ok := row[field]
		if !ok || value == nil {
			continue
		}
		s, ok := value.(string)
		if !ok {
			s = fmt.Sprint(value)
		}
		s = strings.TrimSpace(s)
		if s != "" {
			values = append(values, s)
		}
	}
	return values
}

func backupAppendConflicts(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, raw map[string]any, school string, include map[string]bool) error {
	tables, _ := raw["tables"].(map[string]any)
	sections := backupTableSections()
	for _, table := range backupConflictTableOrder {
		if !backupAllowedConflictTables[table] {
			return fmt.Errorf("Nama tabel tidak valid: %s", table)
		}
		if include != nil && !include[sections[table]] {
			continue
		}
		ids := backupConflictValues(tables[table], "id")
		if len(ids) == 0 {
			continue
		}
		var exists bool
		if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM `+table+` WHERE id::text = ANY($1::text[]))`, ids).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return fmt.Errorf("Data lama bentrok (id sudah ada), gunakan mode hapus data lama")
		}
	}
	emails := backupConflictValues(tables["users"], "email")
	if include != nil && !include["users"] {
		emails = nil
	}
	if len(emails) > 0 {
		var exists bool
		if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE email = ANY($1::text[]))`, emails).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return fmt.Errorf("Email user bentrok, gunakan mode hapus data lama")
		}
	}
	usernames := backupConflictValues(tables["pesertas"], "username")
	if include != nil && !include["peserta"] {
		usernames = nil
	}
	if len(usernames) > 0 {
		var exists bool
		if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pesertas WHERE username = ANY($1::text[]))`, usernames).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return fmt.Errorf("Username peserta bentrok, gunakan mode hapus data lama")
		}
	}
	return nil
}

func backupDeleteExistingSchool(ctx context.Context, tx pgx.Tx, sekolahID string) error {
	queries := []string{
		`DELETE FROM peserta_tests pt USING peserta_logins pl,pesertas p WHERE pt."pesertaLoginId"=pl.id AND pl."pesertaId"=p.id AND p."sekolahId"=$1`,
		`DELETE FROM peserta_logins pl USING pesertas p WHERE pl."pesertaId"=p.id AND p."sekolahId"=$1`,
		`DELETE FROM jadwal_peserta jp USING jadwals j,jadwal_kategories jk WHERE jp."jadwalId"=j.id AND j."jadwalKategoryId"=jk.id AND jk."sekolahId"=$1`,
		`DELETE FROM jadwal_soal js USING jadwals j,jadwal_kategories jk WHERE js."jadwalId"=j.id AND j."jadwalKategoryId"=jk.id AND jk."sekolahId"=$1`,
		`DELETE FROM user_mapel um USING users u WHERE um."userId"=u.id AND u."sekolahId"=$1`,
		`DELETE FROM user_jadwal uj USING users u WHERE uj."userId"=u.id AND u."sekolahId"=$1`,
		`DELETE FROM jadwalkategori_soalkategori jksk USING jadwal_kategories jk WHERE jksk."jadwalKategoryId"=jk.id AND jk."sekolahId"=$1`,
		`DELETE FROM soal_items si USING soals s,soal_kategories sk WHERE si."soalId"=s.id AND s."soalKategoryId"=sk.id AND sk."sekolahId"=$1`,
		`DELETE FROM soals s USING soal_kategories sk WHERE s."soalKategoryId"=sk.id AND sk."sekolahId"=$1`,
		`DELETE FROM soal_kategories WHERE "sekolahId"=$1`, `DELETE FROM mapels WHERE "sekolahId"=$1`, `DELETE FROM pesertas WHERE "sekolahId"=$1`, `DELETE FROM users WHERE "sekolahId"=$1`,
		`DELETE FROM jadwals j USING jadwal_kategories jk WHERE j."jadwalKategoryId"=jk.id AND jk."sekolahId"=$1`, `DELETE FROM jadwal_kategories WHERE "sekolahId"=$1`,
	}
	for _, q := range queries {
		if _, err := tx.Exec(ctx, q, sekolahID); err != nil {
			return err
		}
	}
	return nil
}

func backupInsertTables(ctx context.Context, tx pgx.Tx, raw map[string]any, sekolahID string, include map[string]bool, different, allow bool, a *App) error {
	tables, _ := raw["tables"].(map[string]any)
	if different && allow {
		includeKey := map[string]string{"users": "users", "mapels": "mapel", "pesertas": "peserta", "soal_kategories": "soal", "jadwal_kategories": "jadwal"}
		for _, name := range []string{"users", "mapels", "pesertas", "soal_kategories", "jadwal_kategories"} {
			if include[includeKey[name]] {
				tables[name] = backupRewriteSchool(tables[name], sekolahID)
			}
		}
	}
	insert := func(table string, rows any) error { return backupBulkInsert(ctx, tx, table, rows) }
	if include["users"] {
		list := backupRowsList(tables["users"])
		for _, r := range list {
			if s, ok := r["password"].(string); ok {
				r["password"] = backupOpenValue(a, s)
			}
		}
		if err := insert("users", list); err != nil {
			return err
		}
	}
	if include["mapel"] {
		if err := insert("mapels", tables["mapels"]); err != nil {
			return err
		}
	}
	if include["peserta"] {
		list := backupRowsList(tables["pesertas"])
		for _, r := range list {
			if s, ok := r["password"].(string); ok {
				r["password"] = backupOpenValue(a, s)
			}
			if v, ok := r["password_plain"].(string); ok && v != "" {
				plain := backupOpenValue(a, v)
				if plain == "" {
					r["password_plain"] = ""
				} else {
					r["password_plain"] = _backupPasswordForRestore(a, plain)
				}
			}
		}
		if err := insert("pesertas", list); err != nil {
			return err
		}
	}
	if include["soal"] {
		for _, n := range []string{"soal_kategories", "soals", "soal_items"} {
			if err := insert(n, tables[n]); err != nil {
				return err
			}
		}
	}
	if include["jadwal"] {
		for _, n := range []string{"jadwal_kategories", "jadwals"} {
			if err := insert(n, tables[n]); err != nil {
				return err
			}
		}
	}
	if include["history"] {
		for _, n := range []string{"peserta_logins", "peserta_tests"} {
			if err := insert(n, tables[n]); err != nil {
				return err
			}
		}
	}
	if include["users"] && include["mapel"] {
		if err := insert("user_mapel", tables["user_mapel"]); err != nil {
			return err
		}
	}
	if include["users"] && include["jadwal"] {
		if err := insert("user_jadwal", tables["user_jadwal"]); err != nil {
			return err
		}
	}
	if include["jadwal"] && include["soal"] {
		for _, n := range []string{"jadwalkategori_soalkategori", "jadwal_soal"} {
			if err := insert(n, tables[n]); err != nil {
				return err
			}
		}
	}
	if include["jadwal"] && include["peserta"] {
		if err := insert("jadwal_peserta", tables["jadwal_peserta"]); err != nil {
			return err
		}
	}
	return nil
}

func _backupPasswordForRestore(a *App, v string) string {
	d := a.Decrypt(v)
	if d != "" && d != v {
		return v
	}
	return a.Encrypt(v)
}

func backupBulkInsert(ctx context.Context, tx pgx.Tx, table string, rows any) error {
	allowed := map[string][]string{"users": {"id", "name", "email", "password", "role", "createdAt", "updatedAt", "sekolahId"}, "mapels": {"id", "name", "desc", "createdAt", "updatedAt", "sekolahId"}, "pesertas": {"id", "name", "jk", "username", "password", "ruang", "token", "password_plain", "createdAt", "updatedAt", "sekolahId"}, "soal_kategories": {"id", "name", "desc", "createdAt", "updatedAt", "sekolahId"}, "soals": {"id", "name", "desc", "createdAt", "updatedAt", "mapelId", "soalKategoryId", "userId"}, "soal_items": {"id", "type", "num", "text", "bobot", "options", "corrects", "relations", "labels", "assets", "shuffle", "answer", "createdAt", "updatedAt", "soalId"}, "jadwal_kategories": {"id", "name", "desc", "createdAt", "updatedAt", "sekolahId"}, "jadwals": {"id", "name", "desc", "start", "end", "duration", "soal_count", "shuffle", "show_score", "partial_scoring", "strict_page", "active", "createdAt", "updatedAt", "jadwalKategoryId"}, "peserta_logins": {"id", "start", "end", "current_number", "checked", "total_bobot", "partial_scoring", "createdAt", "updatedAt", "jadwalId", "pesertaId"}, "peserta_tests": {"id", "type", "num", "text", "bobot", "nilai", "options", "corrects", "relations", "labels", "answer", "jawaban", "createdAt", "updatedAt", "pesertaLoginId", "soalItemId"}, "user_mapel": {"userId", "mapelId"}, "user_jadwal": {"userId", "jadwalId"}, "jadwalkategori_soalkategori": {"soalKategoryId", "jadwalKategoryId"}, "jadwal_soal": {"jadwalId", "soalId"}, "jadwal_peserta": {"jadwalId", "pesertaId"}}
	cols, ok := allowed[table]
	if !ok {
		return fmt.Errorf("Nama tabel tidak valid: %s", table)
	}
	b, _ := json.Marshal(rows)
	var list []map[string]any
	if json.Unmarshal(b, &list) != nil || len(list) == 0 {
		return nil
	}
	var present []string
	for _, c := range cols {
		if _, ok := list[0][c]; ok {
			present = append(present, c)
		}
	}
	if len(present) == 0 {
		return nil
	}
	place := make([]string, len(present))
	for i := range present {
		place[i] = fmt.Sprintf("$%d", i+1)
	}
	for _, r := range list {
		vals := make([]any, len(present))
		for i, c := range present {
			vals[i] = backupDBValue(r[c])
		}
		quoted := make([]string, len(present))
		for i, c := range present {
			quoted[i] = `"` + strings.ReplaceAll(c, `"`, `""`) + `"`
		}
		q := fmt.Sprintf(`INSERT INTO %s (%s) VALUES (%s)`, table, strings.Join(quoted, ","), strings.Join(place, ","))
		if _, err := tx.Exec(ctx, q, vals...); err != nil {
			return err
		}
	}
	return nil
}

func backupDBValue(v any) any {
	if v == nil {
		return nil
	}
	switch x := v.(type) {
	case string:
		if t, err := time.Parse(time.RFC3339Nano, x); err == nil {
			return t
		}
		return x
	case float64:
		if x == float64(int64(x)) {
			return int64(x)
		}
		return x
	case bool:
		return x
	default:
		return x
	}
}

func backupRestoreAssets(ctx context.Context, a *App, tmp string, raw map[string]any, sekolahID, mode string, idMap map[string]string) error {
	if a.Storage == nil || a.Storage.AssetsPath == "" {
		return fmt.Errorf("APP_ASSETS_PATH belum dikonfigurasi")
	}
	base := a.Storage.AssetsPath
	assets := filepath.Join(base, "assets")
	assetsMap, _ := raw["assets"].(map[string]any)
	if kop, ok := assetsMap["kopPath"].(string); ok && strings.HasPrefix(kop, "/assets/kop/") {
		rel := strings.TrimPrefix(kop, "/")
		src := filepath.Join(tmp, filepath.FromSlash(rel))
		dest := filepath.Join(base, filepath.FromSlash(rel))
		if _, err := os.Stat(src); err == nil && a.Storage.IsWithin(filepath.Join(assets, "kop"), dest) {
			os.MkdirAll(filepath.Dir(dest), 0755)
			if err := backupCopyFile(src, dest); err != nil {
				return err
			}
		}
	}
	srcIDFor := map[string]string{}
	for old, nw := range idMap {
		srcIDFor[nw] = old
	}
	if ids, ok := assetsMap["soalIds"].([]any); ok {
		for _, idv := range ids {
			newID := fmt.Sprint(idv)
			srcID := newID
			if old, ok := srcIDFor[newID]; ok {
				srcID = old
			}
			src := filepath.Join(tmp, "assets", srcID)
			dest := filepath.Join(assets, newID)
			if st, err := os.Stat(src); err == nil && st.IsDir() && a.Storage.IsWithin(assets, dest) {
				os.RemoveAll(dest)
				if err := backupCopyDir(src, dest); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func backupCopyFile(src, dst string) error {
	in, e := os.Open(src)
	if e != nil {
		return e
	}
	defer in.Close()
	out, e := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if e != nil {
		return e
	}
	defer out.Close()
	_, e = io.Copy(out, in)
	return e
}
func backupCopyDir(src, dst string) error {
	return filepath.Walk(src, func(p string, info os.FileInfo, e error) error {
		if e != nil {
			return e
		}
		rel, _ := filepath.Rel(src, p)
		q := filepath.Join(dst, rel)
		if info.IsDir() {
			return os.MkdirAll(q, 0755)
		}
		return backupCopyFile(p, q)
	})
}
