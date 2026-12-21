package main

import (
	"context"
	"database/sql"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/go-sql-driver/mysql"
	"ujianq/backend/internal/app"
	"ujianq/backend/internal/etl"
)

type sourceConfig struct {
	Host     string
	Port     int
	Database string
	Username string
	Password string
	Timezone string
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func loadSourceConfig() (sourceConfig, error) {
	port, err := strconv.Atoi(envOr("SRC_DB_PORT", "3306"))
	if err != nil || port < 1 || port > 65535 {
		return sourceConfig{}, fmt.Errorf("SRC_DB_PORT tidak valid: %q", os.Getenv("SRC_DB_PORT"))
	}
	cfg := sourceConfig{
		Host:     envOr("SRC_DB_HOST", "127.0.0.1"),
		Port:     port,
		Database: os.Getenv("SRC_DB_DATABASE"),
		Username: os.Getenv("SRC_DB_USERNAME"),
		Password: os.Getenv("SRC_DB_PASSWORD"),
		Timezone: envOr("SRC_DB_TIMEZONE", "+08:00"),
	}
	if cfg.Database == "" || cfg.Username == "" {
		return sourceConfig{}, fmt.Errorf("SRC_DB_DATABASE dan SRC_DB_USERNAME wajib diisi")
	}
	return cfg, nil
}

func openSourceDB(ctx context.Context, c sourceConfig) (*sql.DB, error) {
	mc := mysql.NewConfig()
	mc.User = c.Username
	mc.Passwd = c.Password
	mc.Net = "tcp"
	mc.Addr = net.JoinHostPort(c.Host, strconv.Itoa(c.Port))
	mc.DBName = c.Database
	mc.Collation = "utf8mb4_bin"
	mc.ParseTime = false
	mc.InterpolateParams = false
	mc.AllowNativePasswords = true
	mc.CheckConnLiveness = true
	mc.Timeout = 30 * time.Second
	mc.ReadTimeout = 10 * time.Minute
	mc.WriteTimeout = 10 * time.Minute

	db, err := sql.Open("mysql", mc.FormatDSN())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	pingCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		db.Close()
		return nil, fmt.Errorf("koneksi MariaDB sumber %s:%d/%s: %w", c.Host, c.Port, c.Database, err)
	}
	return db, nil
}

func run(ctx context.Context, verifyOnly bool, batchSize int) error {
	cfg, err := app.LoadConfig()
	if err != nil {
		return fmt.Errorf("konfigurasi PostgreSQL target: %w", err)
	}
	if batchSize <= 0 {
		batchSize, err = strconv.Atoi(envOr("ETL_BATCH_SIZE", "2000"))
		if err != nil || batchSize <= 0 {
			batchSize = 2000
		}
	}
	srcCfg, err := loadSourceConfig()
	if err != nil {
		return err
	}
	pool, err := app.OpenDB(ctx, cfg)
	if err != nil {
		return fmt.Errorf("koneksi PostgreSQL target: %w", err)
	}
	defer pool.Close()
	if !verifyOnly {
		if err := app.RunMigrations(ctx, pool); err != nil {
			return fmt.Errorf("migrasi PostgreSQL: %w", err)
		}
	}
	src, err := openSourceDB(ctx, srcCfg)
	if err != nil {
		return err
	}
	defer src.Close()

	return etl.Run(ctx, src, pool, etl.Options{
		BatchSize:      batchSize,
		VerifyOnly:     verifyOnly,
		SourceTimezone: srcCfg.Timezone,
		Logf:           log.Printf,
	})
}

func main() {
	flag.Usage = func() {
		out := flag.CommandLine.Output()
		fmt.Fprintf(out, "Pemakaian: etl [-verify-only] [-batch-size N]\n\n")
		fmt.Fprintf(out, "ETL data MariaDB (sumber) ke PostgreSQL (target).\n")
		fmt.Fprintf(out, "Env sumber : SRC_DB_HOST SRC_DB_PORT SRC_DB_DATABASE SRC_DB_USERNAME SRC_DB_PASSWORD SRC_DB_TIMEZONE\n")
		fmt.Fprintf(out, "Env target : DB_* (sama dengan backend Go)\n")
		flag.PrintDefaults()
	}
	verifyOnly := flag.Bool("verify-only", false, "bandingkan jumlah baris dan checksum sumber vs target tanpa menulis")
	batchSize := flag.Int("batch-size", 0, "jumlah baris per batch COPY (default ETL_BATCH_SIZE atau 2000)")
	flag.Parse()
	log.SetFlags(log.LstdFlags | log.LUTC)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, *verifyOnly, *batchSize); err != nil {
		log.Fatalf("[etl] GAGAL: %v", err)
	}
}
