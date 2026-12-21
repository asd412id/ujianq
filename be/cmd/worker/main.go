package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"ujianq/backend/internal/app"
)

func main() {
	cfg, err := app.LoadConfig()
	if err != nil {
		log.Fatal(err)
	}
	ctx := context.Background()
	a, err := app.New(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}
	workerCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	go func() { s := <-sig; log.Printf("[Worker] %s received, shutting down...", s); cancel() }()
	if err := a.RunWorker(workerCtx); err != nil {
		log.Fatal(err)
	}
	shutCtx, cancelClose := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancelClose()
	_ = a.Close(shutCtx)
	log.Printf("[Worker] Shutdown complete")
	os.Exit(0)
}
