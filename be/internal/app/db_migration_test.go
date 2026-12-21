package app

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestRunMigrationsConcurrent needs a scratch PostgreSQL database supplied as
// UJIANQ_TEST_PG_DSN (for example postgres://postgres@127.0.0.1:5432/ujianq_migration_test?sslmode=disable).
// It creates and drops its own schema, so the database must be empty of the
// same temporary schema name only.
func TestRunMigrationsConcurrent(t *testing.T) {
	dsn := os.Getenv("UJIANQ_TEST_PG_DSN")
	if dsn == "" {
		t.Skip("UJIANQ_TEST_PG_DSN not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer admin.Close(ctx)

	schema := fmt.Sprintf("migration_test_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize()); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	defer func() {
		c, c2 := context.WithTimeout(context.Background(), 10*time.Second)
		defer c2()
		_, _ = admin.Exec(c, "DROP SCHEMA IF EXISTS "+pgx.Identifier{schema}.Sanitize()+" CASCADE")
	}()

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	cfg.MaxConns = 8
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer pool.Close()

	const workers = 5
	var wg sync.WaitGroup
	errs := make([]error, workers)
	start := make(chan struct{})
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			errs[i] = RunMigrations(ctx, pool)
		}(i)
	}
	close(start)
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("worker %d: %v", i, err)
		}
	}

	rows, err := pool.Query(ctx, "SELECT version, checksum FROM schema_migrations ORDER BY version")
	if err != nil {
		t.Fatalf("query migrations: %v", err)
	}
	defer rows.Close()
	count := 0
	for rows.Next() {
		var version string
		var checksum *string
		if err := rows.Scan(&version, &checksum); err != nil {
			t.Fatal(err)
		}
		count++
		if checksum == nil || *checksum == "" {
			t.Fatalf("migration %s has no checksum", version)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if count != 2 {
		t.Fatalf("schema_migrations rows = %d, want 2 (one per migration file)", count)
	}

	// A changed, already-applied migration must be rejected.
	if _, err := pool.Exec(ctx, "UPDATE schema_migrations SET checksum='deadbeef' WHERE version='001_init.sql'"); err != nil {
		t.Fatal(err)
	}
	if err := RunMigrations(ctx, pool); err == nil {
		t.Fatal("RunMigrations accepted a checksum mismatch")
	}
}
