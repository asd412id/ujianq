package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// soalitemImportRows mengganti seluruh item pada satu soal secara atomik:
// validasi dulu, tulis aset ke direktori staging, baru tukar setelah commit DB.
func soalitemImportRows(a *App, r *http.Request, soalID, sekolahID string, in []soalitemInput) (int, string) {
	if !soalitemCheckOwned(r, a, soalID, sekolahID) {
		return 404, "Data tidak ditemukan"
	}
	if len(in) == 0 {
		return 406, "Data soal yang diimpor kosong"
	}
	if len(in) > 500 {
		return 406, "Jumlah soal yang diimpor melebihi batas 500"
	}
	type prepared struct {
		input   soalitemInput
		saved   []soalitemAsset
		pending []soalitemPending
		num     int
		typ     string
		text    string
	}
	all := make([]prepared, 0, len(in))
	var incoming int64
	seenNum := map[int]bool{}
	for i := range in {
		x := in[i]
		typ := strings.ToUpper(strings.TrimSpace(x.Type))
		if !soalitemTypeValid(typ) {
			return 406, fmt.Sprintf("Tipe soal pada data ke-%d tidak dikenal", i+1)
		}
		num := i + 1
		if x.Num != nil && int(*x.Num) > 0 {
			num = int(*x.Num)
		}
		if seenNum[num] {
			return 406, fmt.Sprintf("Nomor soal %d duplikat", num)
		}
		seenNum[num] = true
		if x.Text == nil || strings.TrimSpace(*x.Text) == "" {
			return 406, fmt.Sprintf("Teks soal nomor %d belum diisi", num)
		}
		text := SanitizeRichHTML(*x.Text)
		if strings.TrimSpace(text) == "" {
			return 406, fmt.Sprintf("Teks soal nomor %d tidak valid", num)
		}
		raw, err := soalitemParseAssets(x.Assets)
		if err != nil {
			return 406, err.Error()
		}
		saved, pending, err := soalitemPrepare(a, soalID, raw)
		if err != nil {
			return 406, err.Error()
		}
		if len(saved) != len(pending) {
			return 406, "Semua aset harus disertakan ulang saat impor"
		}
		for _, p := range pending {
			incoming += int64(len(p.Data))
		}
		all = append(all, prepared{input: x, saved: saved, pending: pending, num: num, typ: typ, text: text})
	}
	if incoming > 64<<20 {
		return 406, "Total ukuran aset melebihi batas"
	}
	base := ""
	target := ""
	if a.Cfg.AppAssetsPath != "" {
		base, _ = filepath.Abs(a.Cfg.AppAssetsPath)
		target = filepath.Join(base, "assets", soalID)
	}
	var removed int64
	if target != "" {
		removed = soalitemDirSize(target)
	}
	if incoming > 0 || removed > 0 {
		if err := soalitemQuota(a, r, incoming, removed); err != nil {
			return 406, err.Error()
		}
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		return 500, "Data gagal disimpan"
	}
	fail := func() (int, string) {
		_ = tx.Rollback(r.Context())
		return 500, "Data gagal disimpan"
	}
	if _, err = tx.Exec(r.Context(), `DELETE FROM soal_items WHERE "soalId"=$1::uuid`, soalID); err != nil {
		return fail()
	}
	for _, x := range all {
		ans := ""
		if x.typ == "U" || x.typ == "IS" {
			if v := soalitemAnswer(x.typ, x.input.Answer); v != nil {
				ans = *v
			}
		}
		bobot := 1.0
		if x.input.Bobot != nil && float64(*x.input.Bobot) > 0 {
			bobot = float64(*x.input.Bobot)
		}
		shuffle := false
		if x.input.Shuffle != nil {
			shuffle = *x.input.Shuffle
		}
		aj, _ := json.Marshal(x.saved)
		if _, err = tx.Exec(r.Context(), `INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,relations,labels,assets,shuffle,answer,"createdAt","updatedAt","soalId") VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),now(),$12::uuid)`, x.typ, x.num, x.text, bobot, soalitemSanitizeChoices(x.input.Options), soalitemRaw(x.input.Corrects), soalitemSanitizeChoices(x.input.Relations), soalitemRaw(x.input.Labels), string(aj), shuffle, ans, soalID); err != nil {
			return fail()
		}
	}
	staging := target + ".tmp-staging-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	backup := target + ".tmp-backup-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	hasFiles := false
	if target != "" {
		for _, x := range all {
			for _, p := range x.pending {
				hasFiles = true
				rel, e := filepath.Rel(target, p.Full)
				if e != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
					_ = os.RemoveAll(staging)
					return fail()
				}
				dst := filepath.Join(staging, rel)
				if err := os.MkdirAll(filepath.Dir(dst), 0755); err != nil {
					_ = os.RemoveAll(staging)
					return fail()
				}
				if err := os.WriteFile(dst, p.Data, 0644); err != nil {
					_ = os.RemoveAll(staging)
					return fail()
				}
			}
		}
	}
	hadTarget := false
	if target != "" {
		if _, e := os.Stat(target); e == nil {
			hadTarget = true
		}
	}
	renamedOld, renamedNew := false, false
	if hasFiles {
		if hadTarget {
			if err := os.Rename(target, backup); err != nil {
				_ = os.RemoveAll(staging)
				return fail()
			}
			renamedOld = true
		}
		if err := os.Rename(staging, target); err != nil {
			if renamedOld {
				_ = os.Rename(backup, target)
			}
			_ = os.RemoveAll(staging)
			return fail()
		}
		renamedNew = true
	}
	if err := tx.Commit(r.Context()); err != nil {
		if renamedNew {
			_ = os.RemoveAll(target)
		}
		if renamedOld {
			_ = os.Rename(backup, target)
		}
		_ = os.RemoveAll(staging)
		return 500, "Data gagal disimpan"
	}
	if hasFiles {
		if renamedOld {
			_ = os.RemoveAll(backup)
		}
	} else if hadTarget {
		_ = os.RemoveAll(target)
	}
	_ = os.RemoveAll(staging)
	soalitemApplyDelta(a, r, incoming-removed)
	a.cacheDel(r.Context(), "soal:jadwal:*")
	return 201, fmt.Sprintf("%d soal berhasil diimpor", len(all))
}
