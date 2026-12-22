// Package runner menjalankan komponen UjianQ (HTTP server dan worker) dengan
// graceful shutdown yang sama untuk binary Linux (cmd/server, cmd/worker)
// maupun Windows manager (cmd/ujianq, termasuk saat berjalan sebagai service).
package runner

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"ujianq/backend/internal/app"
)

const shutdownTimeout = 15 * time.Second

// withSignals membatalkan context saat SIGINT/SIGTERM diterima.
func withSignals(parent context.Context, prefix string) (context.Context, context.CancelFunc) {
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithCancel(parent)
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		select {
		case s := <-sig:
			log.Printf("%s %s received, shutting down...", prefix, s)
			cancel()
		case <-ctx.Done():
		}
		signal.Stop(sig)
	}()
	return ctx, cancel
}

// RunServer menjalankan HTTP API hingga ctx dibatalkan atau sinyal OS diterima.
func RunServer(ctx context.Context, cfg *app.Config) error {
	ctx, cancel := withSignals(ctx, "[App]")
	defer cancel()

	a, err := app.New(ctx, cfg)
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", "0.0.0.0:"+strconv.Itoa(cfg.AppPort))
	if err != nil {
		_ = a.Close(context.Background())
		return err
	}
	server := &http.Server{Handler: a.BuildHandler(), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}

	serveErr := make(chan error, 1)
	go func() { serveErr <- server.Serve(ln) }()
	log.Printf("Listening Port %d", cfg.AppPort)

	var runErr error
	select {
	case <-ctx.Done():
	case runErr = <-serveErr:
		if runErr != nil && !errors.Is(runErr, http.ErrServerClosed) {
			_ = a.Close(context.Background())
			return runErr
		}
	}

	shutCtx, shutCancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer shutCancel()
	_ = server.Shutdown(shutCtx)
	_ = a.Close(shutCtx)
	log.Printf("[App] Shutdown complete")
	return nil
}

// RunWorker menjalankan worker latar belakang hingga ctx dibatalkan atau sinyal OS diterima.
func RunWorker(ctx context.Context, cfg *app.Config) error {
	ctx, cancel := withSignals(ctx, "[Worker]")
	defer cancel()

	a, err := app.New(ctx, cfg)
	if err != nil {
		return err
	}
	workerCtx, cancelWorker := context.WithCancel(ctx)
	defer cancelWorker()
	if err := a.RunWorker(workerCtx); err != nil {
		return err
	}
	shutCtx, shutCancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer shutCancel()
	_ = a.Close(shutCtx)
	log.Printf("[Worker] Shutdown complete")
	return nil
}
