package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"ujianq/backend/migrations"
)

const migrationsAdvisoryLockKey = "ujianq:schema_migrations"

func OpenDB(ctx context.Context, cfg *Config) (*pgxpool.Pool, error) {
	dsn := fmt.Sprintf("postgres://%s:%s@%s:%d/%s?sslmode=%s", cfg.DBUsername, cfg.DBPassword, cfg.DBHost, cfg.DBPort, cfg.DBDatabase, cfg.DBSSLMode)
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, err
	}
	maxConns := cfg.DBPoolMax
	if maxConns <= 0 {
		maxConns = 10
	}
	minConns := cfg.DBPoolMin
	if minConns < 0 {
		minConns = 0
	}
	if minConns > maxConns {
		minConns = maxConns
	}
	poolCfg.MaxConns = int32(maxConns)
	poolCfg.MinConns = int32(minConns)
	poolCfg.MaxConnLifetime = cfg.DBPoolLifetime
	poolCfg.MaxConnIdleTime = cfg.DBPoolIdle
	if cfg.DBPoolAcquire > 0 {
		poolCfg.ConnConfig.ConnectTimeout = cfg.DBPoolAcquire
	}
	poolCfg.HealthCheckPeriod = 30 * time.Second

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, err
	}
	pingCtx := ctx
	var cancel context.CancelFunc
	if cfg.DBPoolAcquire > 0 {
		pingCtx, cancel = context.WithTimeout(ctx, cfg.DBPoolAcquire)
		defer cancel()
	}
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}

func migrationChecksum(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// RunMigrations serializes schema changes across app replicas and workers.
// The session advisory lock is held on one pooled connection for the whole run;
// each migration still commits in its own transaction.
func RunMigrations(ctx context.Context, db *pgxpool.Pool) error {
	conn, err := db.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended($1, 0))`, migrationsAdvisoryLockKey); err != nil {
		return err
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = conn.Exec(unlockCtx, `SELECT pg_advisory_unlock(hashtextextended($1, 0))`, migrationsAdvisoryLockKey)
	}()

	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations(version text primary key, applied_at timestamptz not null default now(), checksum text)`); err != nil {
		return err
	}
	if _, err := conn.Exec(ctx, `ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text`); err != nil {
		return err
	}

	entries, err := migrations.FS.ReadDir(".")
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		if !e.IsDir() && filepath.Ext(e.Name()) == ".sql" {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		b, err := migrations.FS.ReadFile(name)
		if err != nil {
			return err
		}
		checksum := migrationChecksum(b)

		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		var stored *string
		err = tx.QueryRow(ctx, `SELECT checksum FROM schema_migrations WHERE version=$1`, name).Scan(&stored)
		switch {
		case err == nil:
			if stored != nil && *stored != "" && *stored != checksum {
				_ = tx.Rollback(ctx)
				return fmt.Errorf("migration %s checksum mismatch: applied %s, current %s", name, *stored, checksum)
			}
			if stored == nil || *stored == "" {
				if _, err := tx.Exec(ctx, `UPDATE schema_migrations SET checksum=$1 WHERE version=$2`, checksum, name); err != nil {
					_ = tx.Rollback(ctx)
					return err
				}
			}
			if err := tx.Commit(ctx); err != nil {
				return err
			}
			continue
		case !errors.Is(err, pgx.ErrNoRows):
			_ = tx.Rollback(ctx)
			return err
		}

		if _, err := tx.Exec(ctx, string(b)); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("migration %s: %w", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations(version, checksum) VALUES($1,$2)`, name, checksum); err != nil {
			_ = tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
	}
	return nil
}
