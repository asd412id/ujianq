package app

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sync"
	"time"
)

// examEventsChannel is a Redis Pub/Sub channel shared by every app replica and
// worker. Payloads are lightweight invalidations (never answer data); clients
// react by re-fetching the existing snapshot endpoint.
const examEventsChannel = "exam:events"

// examEvent is intentionally small: an entity reference plus the action that
// happened. JadwalID == "" means the change can affect every jadwal (for
// example a participant roster or login-token reset).
type examEvent struct {
	Rev       int64  `json:"rev"`
	Type      string `json:"type"`
	JadwalID  string `json:"jadwalId,omitempty"`
	LoginID   string `json:"loginId,omitempty"`
	PesertaID string `json:"pesertaId,omitempty"`
	Ruang     string `json:"ruang,omitempty"`
	At        int64  `json:"at"`
}

type examEventSub struct {
	ch   chan examEvent
	done chan struct{}
}

type examEventHub struct {
	mu      sync.RWMutex
	subs    map[string]map[*examEventSub]struct{}
	closing bool
}

func newExamEventHub() *examEventHub {
	return &examEventHub{subs: make(map[string]map[*examEventSub]struct{})}
}

func (h *examEventHub) subscribe(jadwalID string) *examEventSub {
	sub := &examEventSub{ch: make(chan examEvent, 16), done: make(chan struct{})}
	h.mu.Lock()
	if h.closing {
		close(sub.done)
		h.mu.Unlock()
		return sub
	}
	set := h.subs[jadwalID]
	if set == nil {
		set = make(map[*examEventSub]struct{})
		h.subs[jadwalID] = set
	}
	set[sub] = struct{}{}
	h.mu.Unlock()
	return sub
}

func (h *examEventHub) unsubscribe(jadwalID string, sub *examEventSub) {
	h.mu.Lock()
	if set := h.subs[jadwalID]; set != nil {
		delete(set, sub)
		if len(set) == 0 {
			delete(h.subs, jadwalID)
		}
	}
	h.mu.Unlock()
}

func (h *examEventHub) dispatch(ev examEvent) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	send := func(sub *examEventSub) {
		select {
		case sub.ch <- ev:
		default:
			// Slow consumer: drop. The client polls as a safety net and every
			// event is a full-snapshot invalidation, so no partial data is lost.
		}
	}
	if ev.JadwalID == "" {
		for _, set := range h.subs {
			for sub := range set {
				send(sub)
			}
		}
		return
	}
	for sub := range h.subs[ev.JadwalID] {
		send(sub)
	}
}

// closeAll terminates every active stream so server shutdown is not blocked by
// long-lived SSE connections.
func (h *examEventHub) closeAll() {
	h.mu.Lock()
	h.closing = true
	for _, set := range h.subs {
		for sub := range set {
			close(sub.done)
		}
	}
	h.subs = make(map[string]map[*examEventSub]struct{})
	h.mu.Unlock()
}

func (a *App) examEventsHub() *examEventHub {
	a.eventHubOnce.Do(func() { a.eventHub = newExamEventHub() })
	return a.eventHub
}

func (a *App) startExamEventRelay() {
	if !a.isRedisReady() {
		return
	}
	a.eventRelayMu.Lock()
	defer a.eventRelayMu.Unlock()
	if a.eventRelayCancel != nil {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.eventRelayCancel = cancel
	go a.consumeExamEvents(ctx)
}

func (a *App) stopExamEventRelay() {
	a.examEventsHub().closeAll()
	a.eventRelayMu.Lock()
	cancel := a.eventRelayCancel
	a.eventRelayCancel = nil
	a.eventRelayMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// consumeExamEvents keeps the Redis Pub/Sub subscription alive for the lifetime
// of the app: a dropped connection is retried instead of silently disabling
// realtime updates until the next restart.
func (a *App) consumeExamEvents(ctx context.Context) {
	for {
		a.consumeExamEventsSession(ctx)
		select {
		case <-ctx.Done():
			return
		case <-time.After(3 * time.Second):
		}
	}
}

func (a *App) consumeExamEventsSession(ctx context.Context) {
	pubsub := a.Redis.Subscribe(ctx, examEventsChannel)
	defer pubsub.Close()
	if _, err := pubsub.Receive(ctx); err != nil {
		if ctx.Err() == nil {
			log.Printf("[Realtime] subscribe failed: %v", err)
		}
		return
	}
	log.Printf("[Realtime] subscribed to %s", examEventsChannel)
	ch := pubsub.Channel()
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-ch:
			if !ok {
				log.Printf("[Realtime] subscription closed, reconnecting")
				return
			}
			var ev examEvent
			if json.Unmarshal([]byte(msg.Payload), &ev) == nil {
				a.examEventsHub().dispatch(ev)
			}
		}
	}
}

// publishExamEvent fans an invalidation out through Redis Pub/Sub so all app
// replicas see it. Without Redis (single instance / degraded mode) it delivers
// locally; polling on the client remains the correctness fallback.
func (a *App) publishExamEvent(ctx context.Context, ev examEvent) {
	now := time.Now().UnixMilli()
	ev.At = now
	if ev.Rev == 0 {
		ev.Rev = now
	}
	if a.isRedisReady() {
		payload, err := json.Marshal(ev)
		if err == nil {
			pubCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
			err = a.Redis.Publish(pubCtx, examEventsChannel, payload).Err()
			cancel()
			if err == nil {
				return
			}
			log.Printf("[Realtime] publish failed: %v", err)
		}
	}
	a.examEventsHub().dispatch(ev)
}

// jadwalEventsHandler streams Server-Sent Events for one jadwal. Each `exam`
// event tells the client to re-fetch its current snapshot; heartbeat comments
// keep intermediaries from timing out an idle connection.
func jadwalEventsHandler(a *App) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u == nil || u.SekolahID == nil || *u.SekolahID == "" {
			writeError(w, 403, "Sekolah tidak terkait dengan akun Anda")
			return
		}
		jadwalID := r.PathValue("id")
		kategoriID := r.PathValue("jid")
		if !uuidPattern.MatchString(jadwalID) {
			writeError(w, 406, "Jadwal ID tidak valid")
			return
		}
		if !uuidPattern.MatchString(kategoriID) {
			writeError(w, 406, "Kategori ID tidak valid")
			return
		}
		var exists bool
		if err := a.DB.QueryRow(r.Context(), `
			SELECT EXISTS(
				SELECT 1 FROM jadwals j JOIN jadwal_kategories k ON k.id=j."jadwalKategoryId"
				WHERE j.id=$1::uuid AND k.id=$2::uuid AND k."sekolahId"=$3::uuid
			)`, jadwalID, kategoriID, *u.SekolahID).Scan(&exists); err != nil || !exists {
			writeError(w, 404, "Data tidak ditemukan")
			return
		}
		flusher, ok := w.(http.Flusher)
		if !ok {
			writeError(w, 500, "Server tidak mendukung streaming")
			return
		}

		h := w.Header()
		h.Set("Content-Type", "text/event-stream; charset=utf-8")
		h.Set("Cache-Control", "no-cache, no-transform")
		h.Set("Connection", "keep-alive")
		h.Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)

		sub := a.examEventsHub().subscribe(jadwalID)
		defer a.examEventsHub().unsubscribe(jadwalID, sub)

		fmt.Fprintf(w, "retry: 3000\nevent: ready\ndata: {\"rev\":%d}\n\n", time.Now().UnixMilli())
		flusher.Flush()

		heartbeat := time.NewTicker(15 * time.Second)
		defer heartbeat.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-sub.done:
				return
			case ev := <-sub.ch:
				payload, err := json.Marshal(ev)
				if err != nil {
					continue
				}
				fmt.Fprintf(w, "id: %d\nevent: exam\ndata: %s\n\n", ev.Rev, payload)
				flusher.Flush()
			case <-heartbeat.C:
				fmt.Fprint(w, ": ping\n\n")
				flusher.Flush()
			}
		}
	}
}
