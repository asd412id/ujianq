package etl

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const advisoryLockKey = "ujianq:etl"

// Options controls an ETL run. VerifyOnly compares source and target without
// writing; otherwise all target tables are replaced in one transaction.
type Options struct {
	BatchSize      int
	VerifyOnly     bool
	SourceTimezone string
	Logf           func(format string, args ...any)
}

type tableStats struct {
	rows     int64
	checksum string
}

// Run copies (or verifies) all UjianQ tables. The source is read inside one
// REPEATABLE READ consistent-snapshot transaction and the target is modified
// in one transaction; any validation/checksum failure rolls the target back.
func Run(ctx context.Context, src *sql.DB, dst *pgxpool.Pool, opts Options) error {
	if opts.BatchSize <= 0 {
		opts.BatchSize = 2000
	}
	if opts.SourceTimezone == "" {
		opts.SourceTimezone = "+08:00"
	}
	if opts.Logf == nil {
		opts.Logf = func(string, ...any) {}
	}
	loc, err := parseSourceLocation(opts.SourceTimezone)
	if err != nil {
		return err
	}
	started := time.Now()
	dec := &rowDecoder{loc: loc}

	srcConn, err := openSourceSnapshot(ctx, src)
	if err != nil {
		return err
	}
	defer srcConn.Close()
	defer func() {
		rctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = srcConn.ExecContext(rctx, "ROLLBACK")
	}()

	if opts.VerifyOnly {
		opts.Logf("[etl] verify-only: membandingkan %d tabel (snapshot sumber, timezone %s)", len(tables), opts.SourceTimezone)
		expected := make(map[string]tableStats, len(tables))
		for i := range tables {
			st, err := sourceStats(ctx, srcConn, &tables[i], dec)
			if err != nil {
				return err
			}
			expected[tables[i].name] = st
		}
		tx, err := dst.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
		if err != nil {
			return fmt.Errorf("target transaction: %w", err)
		}
		defer tx.Rollback(ctx)
		if err := verifyTarget(ctx, tx, expected, opts); err != nil {
			return err
		}
		var total int64
		for _, st := range expected {
			total += st.rows
		}
		opts.Logf("[etl] verify-only OK: %d tabel, %d baris identik (%s)", len(tables), total, time.Since(started).Round(time.Millisecond))
		return nil
	}

	tx, err := dst.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("target transaction: %w", err)
	}
	defer tx.Rollback(ctx)

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, advisoryLockKey); err != nil {
		return fmt.Errorf("target advisory lock: %w", err)
	}
	if _, err := tx.Exec(ctx, truncateTablesSQL()); err != nil {
		return fmt.Errorf("truncate target tables: %w", err)
	}
	opts.Logf("[etl] target dikosongkan dalam transaksi (%d tabel, RESTART IDENTITY)", len(tables))

	expected := make(map[string]tableStats, len(tables))
	for i := range tables {
		t := &tables[i]
		t0 := time.Now()
		st, err := copyTable(ctx, tx, srcConn, t, opts.BatchSize, dec)
		if err != nil {
			return err
		}
		expected[t.name] = st
		opts.Logf("[etl] copy   %-34s rows=%-8d checksum=%s (%s)", t.name, st.rows, st.checksum[:12], time.Since(t0).Round(time.Millisecond))
	}

	if err := resetSequences(ctx, tx, opts); err != nil {
		return err
	}
	if err := verifyTarget(ctx, tx, expected, opts); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit target: %w", err)
	}
	var total int64
	for _, st := range expected {
		total += st.rows
	}
	opts.Logf("[etl] selesai: %d tabel, %d baris, checksum cocok, commit (%s)", len(tables), total, time.Since(started).Round(time.Millisecond))
	return nil
}

func openSourceSnapshot(ctx context.Context, db *sql.DB) (*sql.Conn, error) {
	conn, err := db.Conn(ctx)
	if err != nil {
		return nil, fmt.Errorf("source connection: %w", err)
	}
	if _, err := conn.ExecContext(ctx, "SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ"); err != nil {
		conn.Close()
		return nil, fmt.Errorf("source isolation: %w", err)
	}
	if _, err := conn.ExecContext(ctx, "START TRANSACTION WITH CONSISTENT SNAPSHOT"); err != nil {
		conn.Close()
		return nil, fmt.Errorf("source consistent snapshot: %w", err)
	}
	return conn, nil
}

func truncateTablesSQL() string {
	idents := make([]string, len(tables))
	for i := range tables {
		idents[i] = pgx.Identifier{tables[i].name}.Sanitize()
	}
	return "TRUNCATE TABLE " + strings.Join(idents, ", ") + " RESTART IDENTITY"
}

func sourceStats(ctx context.Context, conn *sql.Conn, t *tableSpec, dec *rowDecoder) (tableStats, error) {
	cs := newChecksum()
	var n int64
	err := streamSource(ctx, conn, t, dec, func(vals []any) error {
		n++
		if err := cs.addRow(t.cols, vals); err != nil {
			return fmt.Errorf("%s row %d checksum: %w", t.name, n, err)
		}
		return nil
	})
	if err != nil {
		return tableStats{}, err
	}
	return tableStats{rows: n, checksum: cs.hex()}, nil
}

func copyTable(ctx context.Context, tx pgx.Tx, conn *sql.Conn, t *tableSpec, batchSize int, dec *rowDecoder) (tableStats, error) {
	cs := newChecksum()
	cols := pgColumns(t)
	batch := make([][]any, 0, batchSize)
	var n int64

	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		first := n - int64(len(batch)) + 1
		copied, err := tx.CopyFrom(ctx, pgx.Identifier{t.name}, cols, pgx.CopyFromRows(batch))
		if err != nil {
			return fmt.Errorf("copy %s rows %d-%d: %w", t.name, first, n, err)
		}
		if int(copied) != len(batch) {
			return fmt.Errorf("copy %s rows %d-%d: copied %d of %d", t.name, first, n, copied, len(batch))
		}
		batch = batch[:0]
		return nil
	}

	err := streamSource(ctx, conn, t, dec, func(vals []any) error {
		n++
		if err := cs.addRow(t.cols, vals); err != nil {
			return fmt.Errorf("%s row %d checksum: %w", t.name, n, err)
		}
		batch = append(batch, vals)
		if len(batch) >= batchSize {
			return flush()
		}
		return nil
	})
	if err != nil {
		return tableStats{}, err
	}
	if err := flush(); err != nil {
		return tableStats{}, err
	}
	return tableStats{rows: n, checksum: cs.hex()}, nil
}

func streamSource(ctx context.Context, conn *sql.Conn, t *tableSpec, dec *rowDecoder, handle func([]any) error) error {
	rows, err := conn.QueryContext(ctx, sourceSelect(t))
	if err != nil {
		return fmt.Errorf("read source %s: %w", t.name, err)
	}
	defer rows.Close()

	raw := make([]any, len(t.cols))
	ptrs := make([]any, len(t.cols))
	for i := range raw {
		ptrs[i] = &raw[i]
	}
	var rowNum int64
	for rows.Next() {
		rowNum++
		for i := range raw {
			raw[i] = nil
		}
		if err := rows.Scan(ptrs...); err != nil {
			return fmt.Errorf("scan source %s row %d: %w", t.name, rowNum, err)
		}
		vals, err := dec.decodeTableRow(t, raw, rowNum)
		if err != nil {
			return err
		}
		if err := handle(vals); err != nil {
			return err
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("read source %s: %w", t.name, err)
	}
	return nil
}

func verifyTarget(ctx context.Context, tx pgx.Tx, expected map[string]tableStats, opts Options) error {
	for i := range tables {
		t := &tables[i]
		got, err := targetStats(ctx, tx, t)
		if err != nil {
			return err
		}
		want, ok := expected[t.name]
		if !ok {
			return fmt.Errorf("tidak ada checksum sumber untuk tabel %s", t.name)
		}
		if got.rows != want.rows || got.checksum != want.checksum {
			return fmt.Errorf("verifikasi %s gagal: sumber rows=%d checksum=%s, target rows=%d checksum=%s; transaksi dibatalkan",
				t.name, want.rows, want.checksum, got.rows, got.checksum)
		}
		if opts.VerifyOnly {
			opts.Logf("[etl] verify %-34s rows=%-8d checksum=%s OK", t.name, got.rows, got.checksum[:12])
		}
	}
	return nil
}

func targetStats(ctx context.Context, tx pgx.Tx, t *tableSpec) (tableStats, error) {
	rows, err := tx.Query(ctx, targetSelect(t))
	if err != nil {
		return tableStats{}, fmt.Errorf("read target %s: %w", t.name, err)
	}
	defer rows.Close()

	raw := make([]any, len(t.cols))
	ptrs := make([]any, len(t.cols))
	for i := range raw {
		ptrs[i] = &raw[i]
	}
	cs := newChecksum()
	var n int64
	for rows.Next() {
		n++
		for i := range raw {
			raw[i] = nil
		}
		if err := rows.Scan(ptrs...); err != nil {
			return tableStats{}, fmt.Errorf("scan target %s row %d: %w", t.name, n, err)
		}
		vals := make([]any, len(t.cols))
		for i, col := range t.cols {
			v, err := normalizeTargetValue(col, raw[i])
			if err != nil {
				return tableStats{}, fmt.Errorf("target %s row %d column %s: %w", t.name, n, col.name, err)
			}
			vals[i] = v
		}
		if err := cs.addRow(t.cols, vals); err != nil {
			return tableStats{}, fmt.Errorf("checksum target %s row %d: %w", t.name, n, err)
		}
	}
	if err := rows.Err(); err != nil {
		return tableStats{}, fmt.Errorf("read target %s: %w", t.name, err)
	}
	return tableStats{rows: n, checksum: cs.hex()}, nil
}

func resetSequences(ctx context.Context, tx pgx.Tx, opts Options) error {
	rows, err := tx.Query(ctx, `
		SELECT sn.nspname, s.relname, tn.nspname, t.relname, a.attname
		FROM pg_class s
		JOIN pg_namespace sn ON sn.oid = s.relnamespace
		JOIN pg_depend d ON d.objid = s.oid
			AND d.classid = 'pg_class'::regclass
			AND d.refclassid = 'pg_class'::regclass
			AND d.deptype IN ('a', 'i')
		JOIN pg_class t ON t.oid = d.refobjid
		JOIN pg_namespace tn ON tn.oid = t.relnamespace
		JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
		WHERE s.relkind = 'S'
		  AND sn.nspname = current_schema()
		  AND tn.nspname = current_schema()
		ORDER BY s.relname`)
	if err != nil {
		return fmt.Errorf("list target sequences: %w", err)
	}
	type sequence struct {
		seqSchema, seqName, tableSchema, tableName, column string
	}
	var seqs []sequence
	for rows.Next() {
		var s sequence
		if err := rows.Scan(&s.seqSchema, &s.seqName, &s.tableSchema, &s.tableName, &s.column); err != nil {
			rows.Close()
			return fmt.Errorf("scan target sequences: %w", err)
		}
		seqs = append(seqs, s)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("list target sequences: %w", err)
	}
	rows.Close()

	for _, s := range seqs {
		seqIdent := pgx.Identifier{s.seqSchema, s.seqName}.Sanitize()
		tableIdent := pgx.Identifier{s.tableSchema, s.tableName}.Sanitize()
		colIdent := pgx.Identifier{s.column}.Sanitize()
		q := fmt.Sprintf("SELECT setval($1::regclass, COALESCE((SELECT MAX(%s) FROM %s), 0) + 1, false)", colIdent, tableIdent)
		if _, err := tx.Exec(ctx, q, seqIdent); err != nil {
			return fmt.Errorf("reset sequence %s (%s.%s): %w", s.seqName, s.tableName, s.column, err)
		}
		opts.Logf("[etl] setval %-32s = MAX(%s.%s) + 1", s.seqName, s.tableName, s.column)
	}
	return nil
}

func pgColumns(t *tableSpec) []string {
	out := make([]string, len(t.cols))
	for i, c := range t.cols {
		out[i] = c.name
	}
	return out
}

func sourceSelect(t *tableSpec) string {
	cols := make([]string, len(t.cols))
	for i, c := range t.cols {
		cols[i] = mysqlIdent(c.name)
	}
	return "SELECT " + strings.Join(cols, ", ") + " FROM " + mysqlIdent(t.name) + " ORDER BY " + mysqlOrderBy(t)
}

func targetSelect(t *tableSpec) string {
	cols := make([]string, len(t.cols))
	for i, c := range t.cols {
		col := pgx.Identifier{c.name}.Sanitize()
		if c.kind == kindUUID {
			cols[i] = col + "::text"
		} else {
			cols[i] = col
		}
	}
	return "SELECT " + strings.Join(cols, ", ") + " FROM " + pgx.Identifier{t.name}.Sanitize() + " ORDER BY " + pgOrderBy(t)
}

func mysqlIdent(name string) string {
	return "`" + strings.ReplaceAll(name, "`", "``") + "`"
}

func mysqlOrderBy(t *tableSpec) string {
	parts := make([]string, 0, len(t.pk))
	for _, pk := range t.pk {
		c, _, _ := t.column(pk)
		ident := mysqlIdent(pk)
		if c.kind == kindUUID {
			// Normalize case before ordering so it matches PostgreSQL uuid order.
			ident = "LOWER(" + ident + ")"
		}
		parts = append(parts, ident)
	}
	return strings.Join(parts, ", ")
}

func pgOrderBy(t *tableSpec) string {
	parts := make([]string, 0, len(t.pk))
	for _, pk := range t.pk {
		parts = append(parts, pgx.Identifier{pk}.Sanitize())
	}
	return strings.Join(parts, ", ")
}
