//go:build windows

package main

import (
	"os"
	"testing"
)

// TestE2ETrayExitStopsRunningStack menguji jalur kode yang dipanggil menu tray
// "Keluar" (stopForExit) terhadap paket portable yang sedang berjalan.
//
// Test ini opt-in karena membutuhkan paket portable yang sudah dijalankan:
//
//	set UJIANQ_E2E_APP_DIR=<folder portable>
//	set UJIANQ_E2E_DATA_DIR=<folder portable>\data
//	go test ./cmd/ujianq -run TestE2ETrayExitStopsRunningStack -count=1
func TestE2ETrayExitStopsRunningStack(t *testing.T) {
	appDir := os.Getenv("UJIANQ_E2E_APP_DIR")
	dataDir := os.Getenv("UJIANQ_E2E_DATA_DIR")
	if appDir == "" || dataDir == "" {
		t.Skip("set UJIANQ_E2E_APP_DIR dan UJIANQ_E2E_DATA_DIR untuk menjalankan tes ini")
	}
	t.Setenv("UJIANQ_APP_DIR", appDir)
	t.Setenv("UJIANQ_DATA_DIR", dataDir)

	m, err := openManager()
	if err != nil {
		t.Fatalf("openManager: %v", err)
	}
	if !m.isRunning() {
		t.Fatal("server harus berjalan sebelum stopForExit dipanggil")
	}
	if err := stopForExit(); err != nil {
		t.Fatalf("stopForExit: %v", err)
	}
	if m.isRunning() {
		t.Fatal("server masih berjalan setelah stopForExit (Keluar tray) dipanggil")
	}
	if tcpOpen(m.Settings.PostgresPort) {
		t.Fatalf("PostgreSQL port %d masih terbuka setelah stopForExit", m.Settings.PostgresPort)
	}
	if tcpOpen(m.Settings.RedisPort) {
		t.Fatalf("Redis port %d masih terbuka setelah stopForExit", m.Settings.RedisPort)
	}
}
