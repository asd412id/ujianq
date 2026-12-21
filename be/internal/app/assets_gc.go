package app

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Default tuning penyapu aset. Worker berjalan tiap ASSET_GC_INTERVAL_MS dan
// tidak menghapus berkas yang lebih muda dari ASSET_GC_GRACE_MS agar unggahan
// yang sedang berjalan (tulis atomik temp+rename) tidak salah dianggap sampah.
const (
	defaultAssetGCIntervalMS = 6 * 60 * 60 * 1000
	defaultAssetGCGraceMS    = 60 * 60 * 1000
)

type AssetGCResult struct {
	ScannedFiles  int
	RemovedFiles  int
	RemovedBytes  int64
	RemovedDirs   int
	SkippedRecent int
}

// assetGCRefs mengumpulkan path aset yang masih dirujuk: daftar assets pada
// soal_items dan logo kop pada sekolahs.opt.
func (a *App) assetGCRefs(ctx context.Context) (map[string]bool, error) {
	refs := map[string]bool{}
	rows, err := a.DB.Query(ctx, `SELECT assets FROM soal_items WHERE assets IS NOT NULL AND assets <> ''`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var raw *string
		if err := rows.Scan(&raw); err != nil {
			rows.Close()
			return nil, err
		}
		for _, f := range assetFilenamesFromColumn(raw) {
			refs[f] = true
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	krows, err := a.DB.Query(ctx, `SELECT opt FROM sekolahs WHERE opt IS NOT NULL AND opt <> ''`)
	if err != nil {
		return nil, err
	}
	defer krows.Close()
	for krows.Next() {
		var raw *string
		if err := krows.Scan(&raw); err != nil {
			return nil, err
		}
		if raw == nil {
			continue
		}
		var opt map[string]any
		if json.Unmarshal([]byte(*raw), &opt) != nil {
			continue
		}
		if kop, ok := opt["kop"].(string); ok && soalitemAssetNameRe.MatchString(kop) {
			refs[kop] = true
		}
	}
	return refs, krows.Err()
}

// assetFilenamesFromColumn membaca kolom assets (JSON array) dan hanya
// mengembalikan path yang bentuknya valid.
func assetFilenamesFromColumn(raw *string) []string {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil
	}
	var list []soalitemAsset
	if json.Unmarshal([]byte(*raw), &list) != nil {
		return nil
	}
	out := make([]string, 0, len(list))
	for _, x := range list {
		if soalitemAssetNameRe.MatchString(x.Filename) {
			out = append(out, x.Filename)
		}
	}
	return out
}

// GarbageCollectAssets menghapus berkas di <APP_ASSETS_PATH>/assets yang tidak
// lagi dirujuk oleh soal_items maupun sekolahs.opt. Berkas yang lebih muda dari
// minAge dilewati. Pemakaian storage sekolah yang masih ada dikoreksi dengan
// delta, bukan pemindaian ulang direktori.
func (a *App) GarbageCollectAssets(ctx context.Context, minAge time.Duration) (AssetGCResult, error) {
	var res AssetGCResult
	if a == nil || a.Cfg == nil || strings.TrimSpace(a.Cfg.AppAssetsPath) == "" || a.DB == nil {
		return res, nil
	}
	root, err := filepath.Abs(filepath.Join(a.Cfg.AppAssetsPath, "assets"))
	if err != nil {
		return res, err
	}
	if st, err := os.Stat(root); err != nil || !st.IsDir() {
		return res, nil
	}
	refs, err := a.assetGCRefs(ctx)
	if err != nil {
		return res, err
	}
	res, removedBySegment := gcAssetFiles(root, refs, minAge, time.Now())
	for segment, removed := range removedBySegment {
		if removed <= 0 || segment == "kop" {
			continue
		}
		var sekolahID string
		err := a.DB.QueryRow(ctx, `SELECT k."sekolahId"::text FROM soals s JOIN soal_kategories k ON k.id=s."soalKategoryId" WHERE s.id::text=$1`, segment).Scan(&sekolahID)
		if err != nil || sekolahID == "" {
			continue
		}
		if err := a.Storage.ApplySekolahDelta(ctx, sekolahID, -removed); err != nil {
			log.Printf("[AssetGC] gagal menyesuaikan storage sekolah %s: %v", sekolahID, err)
		}
	}
	return res, nil
}

// gcAssetFiles adalah bagian murni filesystem dari GarbageCollectAssets; ia
// mengembalikan byte terhapus per segmen direktori (soal id / "kop").
func gcAssetFiles(root string, refs map[string]bool, minAge time.Duration, now time.Time) (AssetGCResult, map[string]int64) {
	var res AssetGCResult
	removedBySegment := map[string]int64{}
	tops, err := os.ReadDir(root)
	if err != nil {
		return res, removedBySegment
	}
	for _, top := range tops {
		if !top.IsDir() || !soalitemSafeSegment.MatchString(top.Name()) {
			continue
		}
		segment := top.Name()
		dir := filepath.Join(root, segment)
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		remaining := 0
		for _, ent := range entries {
			if ent.IsDir() {
				remaining++
				continue
			}
			res.ScannedFiles++
			name := ent.Name()
			if refs["/assets/"+segment+"/"+name] {
				remaining++
				continue
			}
			info, err := ent.Info()
			if err != nil {
				remaining++
				continue
			}
			if minAge > 0 && now.Sub(info.ModTime()) < minAge {
				res.SkippedRecent++
				remaining++
				continue
			}
			if err := os.Remove(filepath.Join(dir, name)); err != nil {
				remaining++
				continue
			}
			res.RemovedFiles++
			res.RemovedBytes += info.Size()
			removedBySegment[segment] += info.Size()
		}
		if remaining == 0 {
			if err := os.Remove(dir); err == nil {
				res.RemovedDirs++
			}
		}
	}
	return res, removedBySegment
}

type assetGCWorker struct {
	a      *App
	cancel context.CancelFunc
	done   chan struct{}
}

func (w *assetGCWorker) Start(ctx context.Context) error {
	cfg := w.a.Cfg
	if cfg == nil || strings.TrimSpace(cfg.AppAssetsPath) == "" {
		return nil
	}
	interval := cfg.AssetGCInterval
	if interval <= 0 {
		interval = time.Duration(defaultAssetGCIntervalMS) * time.Millisecond
	}
	ctx, w.cancel = context.WithCancel(ctx)
	w.done = make(chan struct{})
	go func() {
		defer close(w.done)
		w.collect(ctx)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				w.collect(ctx)
			}
		}
	}()
	return nil
}

func (w *assetGCWorker) collect(ctx context.Context) {
	grace := w.a.Cfg.AssetGCGrace
	if grace <= 0 {
		grace = time.Duration(defaultAssetGCGraceMS) * time.Millisecond
	}
	started := time.Now()
	res, err := w.a.GarbageCollectAssets(ctx, grace)
	if err != nil {
		log.Printf("[AssetGC] gagal: %v", err)
		return
	}
	if res.RemovedFiles > 0 {
		log.Printf("[AssetGC] %d berkas (%d byte), %d direktori dihapus dalam %s", res.RemovedFiles, res.RemovedBytes, res.RemovedDirs, time.Since(started).Round(time.Millisecond))
	}
}

func (w *assetGCWorker) Close(ctx context.Context) error {
	if w.cancel != nil {
		w.cancel()
	}
	if w.done == nil {
		return nil
	}
	select {
	case <-w.done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func init() {
	registerWorker(func(a *App) Worker { return &assetGCWorker{a: a} })
}
