package app

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
)

func soalitemTypeValid(t string) bool {
	switch t {
	case "PG", "PGK", "BS", "JD", "U", "IS":
		return true
	}
	return false
}

// soalitemSanitizeChoices membersihkan HTML pada opsi/relasi tanpa mengubah
// bentuk JSON array {key,text} yang dipakai klien.
func soalitemSanitizeChoices(v json.RawMessage) string {
	raw := soalitemRaw(v)
	var arr []map[string]any
	if json.Unmarshal([]byte(raw), &arr) != nil {
		return "[]"
	}
	for _, m := range arr {
		if t, ok := m["text"].(string); ok {
			m["text"] = SanitizeRichHTML(t)
		}
	}
	// Jangan HTML-escape agar HTML opsi tersimpan apa adanya (tetap JSON valid).
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(arr); err != nil {
		return "[]"
	}
	return strings.TrimSpace(buf.String())
}

// soalitemSoalAssetRefs mengumpulkan seluruh nama aset yang masih dirujuk item
// lain pada satu soal. Mengembalikan nil jika daftar tidak dapat dibaca.
func soalitemSoalAssetRefs(a *App, r *http.Request, soalID string) map[string]bool {
	rows, err := a.DB.Query(r.Context(), `SELECT assets FROM soal_items WHERE "soalId"=$1::uuid`, soalID)
	if err != nil {
		return nil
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
	if rows.Err() != nil {
		return nil
	}
	return refs
}
