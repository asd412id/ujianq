//go:build windows

package main

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var dbIdentifierPattern = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*$`)

func pgDSN(host string, port int, user, pass, dbname string) string {
	return fmt.Sprintf("postgres://%s@%s:%d/%s?sslmode=disable",
		url.UserPassword(user, pass).String(), host, port, dbname)
}

// writePostgresAutoConf mengatur port, bind address, dan log PostgreSQL.
// File ini dibaca setelah postgresql.conf sehingga nilainya yang menang.
func writePostgresAutoConf(p Paths, env map[string]string) error {
	port := envInt(env, "DB_PORT", defaultPGPort)
	content := strings.Join([]string{
		"# Dihasilkan otomatis oleh UjianQ",
		"listen_addresses = '127.0.0.1'",
		fmt.Sprintf("port = %d", port),
		"max_connections = 200",
		"logging_collector = on",
		"log_directory = 'log'",
		"log_filename = 'postgresql.log'",
		"log_truncate_on_rotation = on",
		"",
	}, "\n")
	return os.WriteFile(filepath.Join(p.PGData, "postgresql.auto.conf"), []byte(content), 0o644)
}

// pgInit menjalankan initdb bila cluster belum ada.
func pgInit(p Paths, env map[string]string) error {
	if fileExists(filepath.Join(p.PGData, "PG_VERSION")) {
		return nil
	}
	if !dirExists(filepath.Join(p.PGDir, "bin")) {
		return fmt.Errorf("komponen PostgreSQL tidak ditemukan di %s", filepath.Join(p.PGDir, "bin"))
	}
	if err := os.MkdirAll(p.PGData, 0o755); err != nil {
		return err
	}
	pass := envString(env, "DB_PASSWORD", "")
	if pass == "" {
		return fmt.Errorf("DB_PASSWORD kosong pada konfigurasi")
	}
	tmp, err := os.CreateTemp(p.DataDir, "pgpass-")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err := tmp.WriteString(pass + "\n"); err != nil {
		tmp.Close()
		os.Remove(tmpPath)
		return err
	}
	tmp.Close()
	defer os.Remove(tmpPath)

	initdb := filepath.Join(p.PGDir, "bin", "initdb.exe")
	args := []string{
		"-D", p.PGData,
		"-U", envString(env, "DB_USERNAME", "postgres"),
		"-A", "scram-sha-256",
		"-E", "UTF8",
		"--locale=C",
		"--pwfile=" + tmpPath,
	}
	cmd := exec.Command(initdb, args...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		_ = os.RemoveAll(p.PGData)
		return fmt.Errorf("initdb gagal: %v: %s", err, strings.TrimSpace(string(out)))
	}
	return writePostgresAutoConf(p, env)
}

func pgCtlPath(p Paths) string {
	return filepath.Join(p.PGDir, "bin", "pg_ctl.exe")
}

func pgStatus(p Paths) bool {
	if !fileExists(pgCtlPath(p)) || !fileExists(filepath.Join(p.PGData, "PG_VERSION")) {
		return false
	}
	cmd := exec.Command(pgCtlPath(p), "status", "-D", p.PGData)
	cmd.SysProcAttr = hiddenProcAttr()
	return cmd.Run() == nil
}

// pgStart menjalankan PostgreSQL. Output pg_ctl diarahkan ke file (bukan pipe) agar
// proses postgres yang tetap hidup tidak menahan pipe dan membuat perintah menggantung.
func pgStart(p Paths) error {
	if pgStatus(p) {
		return nil
	}
	logFile := filepath.Join(p.LogsDir, "postgres.log")
	ctlLogPath := filepath.Join(p.LogsDir, "pg_ctl.log")
	ctlLog, err := os.OpenFile(ctlLogPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer ctlLog.Close()
	cmd := exec.Command(pgCtlPath(p), "-D", p.PGData, "-l", logFile, "-w", "-t", "60", "start")
	cmd.Stdout = ctlLog
	cmd.Stderr = ctlLog
	cmd.SysProcAttr = hiddenProcAttr()
	if err := cmd.Run(); err != nil {
		detail := tailLines(filepath.Join(p.PGData, "log", "postgresql.log"), 10)
		if detail == "" {
			detail = tailLines(ctlLogPath, 10)
		}
		return fmt.Errorf("gagal menjalankan PostgreSQL: %v: %s", err, detail)
	}
	return nil
}

// tailLines membaca n baris terakhir sebuah file log (kosong bila file tidak ada).
func tailLines(path string, n int) string {
	b, err := os.ReadFile(path)
	if err != nil || len(b) == 0 {
		return ""
	}
	lines := strings.Split(strings.TrimRight(string(b), "\r\n"), "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

func pgStop(p Paths) error {
	if !pgStatus(p) {
		return nil
	}
	cmd := exec.Command(pgCtlPath(p), "-D", p.PGData, "-m", "fast", "-w", "-t", "60", "stop")
	cmd.SysProcAttr = hiddenProcAttr()
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("gagal menghentikan PostgreSQL: %v: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

// ensureDatabase membuat database UjianQ bila belum ada. Menunggu sampai
// PostgreSQL siap menerima koneksi (maksimal wait).
func ensureDatabase(env map[string]string, wait time.Duration) error {
	host := envString(env, "DB_HOST", "127.0.0.1")
	port := envInt(env, "DB_PORT", defaultPGPort)
	user := envString(env, "DB_USERNAME", "postgres")
	pass := envString(env, "DB_PASSWORD", "")
	dbname := envString(env, "DB_DATABASE", "ujianq")
	if !dbIdentifierPattern.MatchString(dbname) {
		return fmt.Errorf("DB_DATABASE tidak valid: %q", dbname)
	}

	deadline := time.Now().Add(wait)
	var lastErr error
	for {
		lastErr = ensureDatabaseOnce(host, port, user, pass, dbname)
		if lastErr == nil {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("database belum siap: %v", lastErr)
		}
		time.Sleep(500 * time.Millisecond)
	}
}

func ensureDatabaseOnce(host string, port int, user, pass, dbname string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, err := pgx.Connect(ctx, pgDSN(host, port, user, pass, "postgres"))
	if err != nil {
		return err
	}
	defer conn.Close(ctx)

	var exists bool
	if err := conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname=$1)`, dbname).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	_, err = conn.Exec(ctx, `CREATE DATABASE "`+dbname+`" TEMPLATE template0 ENCODING 'UTF8'`)
	return err
}
