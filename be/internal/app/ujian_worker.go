package app

import (
	"context"
	"log"
	"sync"
	"time"
)

const examSchedulerLockKey = "exam-scheduler:lock"
const examSchedulerLockTTL = 60

func (a *App) ujianFindExpiredLogins(ctx context.Context, grace time.Duration, batch int) ([]string, error) {
	rows, err := a.DB.Query(ctx, `SELECT pl.id::text FROM peserta_logins pl JOIN jadwals j ON j.id=pl."jadwalId" WHERE pl."end" IS NULL AND now() > pl.start + make_interval(mins => j.duration) + $1::interval ORDER BY pl.start ASC LIMIT $2`, grace, batch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	return ids, rows.Err()
}

func (a *App) ujianCloseAbandoned(ctx context.Context) {
	if !a.isRedisReady() {
		// Node still closes abandoned exams without Redis; the lock requires Redis, however.
	}
	acquired := false
	if a.isRedisReady() {
		acquired = a.cacheSetNX(ctx, examSchedulerLockKey, map[string]any{"ts": time.Now().UnixMilli()}, examSchedulerLockTTL)
		if !acquired {
			return
		}
		defer a.cacheDel(ctx, examSchedulerLockKey)
	}
	grace := a.Cfg.ExamCleanupGrace
	ids, err := a.ujianFindExpiredLogins(ctx, grace, 100)
	if err != nil {
		log.Printf("[ExamScheduler] Error: %v", err)
		return
	}
	if len(ids) == 0 {
		return
	}
	if a.isRedisReady() {
		limit := a.Cfg.ExamFlushConcurrency
		if limit <= 0 {
			limit = 5
		}
		if limit > len(ids) {
			limit = len(ids)
		}
		sem := make(chan struct{}, limit)
		var wg sync.WaitGroup
		for _, id := range ids {
			wg.Add(1)
			go func(loginID string) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				if err := a.ujianFlushExam(ctx, loginID); err != nil {
					log.Printf("[ExamScheduler] flush failed for login %s: %v", loginID, err)
				}
			}(id)
		}
		wg.Wait()
	}
	n, err := a.DB.Exec(ctx, `UPDATE peserta_logins SET "end"=now(),"updatedAt"=now() WHERE id = ANY($1::uuid[]) AND "end" IS NULL`, ids)
	if err != nil {
		log.Printf("[ExamScheduler] Error: %v", err)
		return
	}
	if n.RowsAffected() > 0 {
		for _, loginID := range ids {
			if session := a.examGetSession(ctx, loginID); session != nil {
				a.examMarkEnded(ctx, loginID, session.PesertaID, session.JadwalID, examStringPointer(session.Ruang))
				a.publishExamEvent(ctx, examEvent{Type: "exam.stop", JadwalID: session.JadwalID, LoginID: loginID, PesertaID: session.PesertaID, Ruang: examStringPointer(session.Ruang)})
			}
		}
		log.Printf("[ExamScheduler] Auto-closed %d abandoned exam(s)", n.RowsAffected())
	}
}

type examWorker struct {
	a       *App
	cancel  context.CancelFunc
	wg      sync.WaitGroup
	mu      sync.Mutex
	closing bool
}

func (w *examWorker) Start(ctx context.Context) error {
	ctx, w.cancel = context.WithCancel(ctx)
	w.wg.Add(1)
	go func() { defer w.wg.Done(); w.ujianFlushLoop(ctx) }()
	w.wg.Add(1)
	go func() { defer w.wg.Done(); w.ujianSchedulerLoop(ctx) }()
	return nil
}
func (w *examWorker) Close(ctx context.Context) error {
	w.mu.Lock()
	w.closing = true
	w.mu.Unlock()
	if w.cancel != nil {
		w.cancel()
	}
	done := make(chan struct{})
	go func() { w.wg.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (w *examWorker) ujianFlushLoop(ctx context.Context) {
	interval := w.a.Cfg.ExamFlushDebounce
	if interval <= 0 {
		interval = 3000 * time.Millisecond
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.ujianFlushAllDirty(ctx)
		}
	}
}
func (w *examWorker) ujianFlushAllDirty(ctx context.Context) {
	if !w.a.isRedisReady() {
		return
	}
	ids := w.a.examGetAllDirtyLoginIDs(ctx)
	if len(ids) == 0 {
		return
	}
	limit := w.a.Cfg.ExamFlushConcurrency
	if limit <= 0 {
		limit = 5
	}
	if limit > len(ids) {
		limit = len(ids)
	}
	sem := make(chan struct{}, limit)
	var wg sync.WaitGroup
	for _, id := range ids {
		wg.Add(1)
		go func(loginID string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			if err := w.a.ujianFlushExam(ctx, loginID); err != nil {
				log.Printf("[ExamFlushWorker] failed for login %s: %v", loginID, err)
			}
		}(id)
	}
	wg.Wait()
}

func (w *examWorker) ujianSchedulerLoop(ctx context.Context) {
	interval := w.a.Cfg.ExamCleanupInterval
	if interval <= 0 {
		interval = 120 * time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	w.a.ujianCloseAbandoned(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.a.ujianCloseAbandoned(ctx)
		}
	}
}

func init() {
	registerWorker(func(a *App) Worker {
		ujianShutdownAppMu.Lock()
		ujianShutdownAppsStore = append(ujianShutdownAppsStore, a)
		ujianShutdownAppMu.Unlock()
		return &examWorker{a: a}
	})
	registerShutdownHook(func(ctx context.Context) {
		for _, a := range ujianShutdownApps() {
			if w := (&examWorker{a: a}); w.a != nil {
				w.ujianFlushAllDirty(ctx)
			}
		}
	})
}

var ujianShutdownAppMu sync.Mutex
var ujianShutdownAppsStore []*App

func ujianShutdownApps() []*App {
	ujianShutdownAppMu.Lock()
	defer ujianShutdownAppMu.Unlock()
	return append([]*App(nil), ujianShutdownAppsStore...)
}
