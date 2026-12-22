package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// TestNilaiSetHandlerOnlyMarksCheckedWhenUpdated needs a scratch PostgreSQL
// database supplied as UJIANQ_TEST_PG_DSN (for example
// postgres://postgres@127.0.0.1:5432/postgres?sslmode=disable).
// It creates and drops its own temporary schema.
func TestNilaiSetHandlerOnlyMarksCheckedWhenUpdated(t *testing.T) {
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

	schema := fmt.Sprintf("nilai_set_test_%d", time.Now().UnixNano())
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
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	defer pool.Close()

	if err := RunMigrations(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	const (
		sekolahID     = "11111111-1111-4111-8111-111111111111"
		pesertaID     = "22222222-2222-4222-8222-222222222222"
		jadwalKatID   = "33333333-3333-4333-8333-333333333333"
		jadwalID      = "44444444-4444-4444-8444-444444444444"
		loginID       = "55555555-5555-4555-8555-555555555555"
		penilaiUserID = "66666666-6666-4666-8666-666666666666"
	)

	seeds := []struct {
		name string
		sql  string
		args []any
	}{
		{"sekolah", `INSERT INTO sekolahs(id,name,"createdAt","updatedAt") VALUES($1::uuid,'Sekolah Uji',now(),now())`, []any{sekolahID}},
		{"peserta", `INSERT INTO pesertas(id,name,jk,username,password,ruang,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Peserta Uji','L','peserta.uji','hash','RUANG 1',now(),now(),$2::uuid)`, []any{pesertaID, sekolahID}},
		{"kategori", `INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori Uji',now(),now(),$2::uuid)`, []any{jadwalKatID, sekolahID}},
		{"jadwal", `INSERT INTO jadwals(id,name,start,"end",duration,"createdAt","updatedAt","jadwalKategoryId") VALUES($1::uuid,'Jadwal Uji',now(),now()+interval '1 hour',60,now(),now(),$2::uuid)`, []any{jadwalID, jadwalKatID}},
		{"login", `INSERT INTO peserta_logins(id,start,checked,total_bobot,partial_scoring,"createdAt","updatedAt","jadwalId","pesertaId") VALUES($1::uuid,now(),false,1,true,now(),now(),$2::uuid,$3::uuid)`, []any{loginID, jadwalID, pesertaID}},
	}
	for _, seed := range seeds {
		if _, err := pool.Exec(ctx, seed.sql, seed.args...); err != nil {
			t.Fatalf("seed %s: %v", seed.name, err)
		}
	}

	var testID int
	if err := pool.QueryRow(ctx, `INSERT INTO peserta_tests(type,num,text,bobot,nilai,"createdAt","updatedAt","pesertaLoginId")
		VALUES('PG',1,'Soal uji',4,0,now(),now(),$1::uuid) RETURNING id`, loginID).Scan(&testID); err != nil {
		t.Fatalf("seed peserta_tests: %v", err)
	}

	a := &App{Cfg: &Config{}, DB: pool}
	handler := nilaiSetHandler(a)

	do := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPatch, "/api/v1/nilais/"+loginID, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.SetPathValue("loginId", loginID)
		sekolah := sekolahID
		req = req.WithContext(context.WithValue(req.Context(), authUserKey, &User{
			ID:        penilaiUserID,
			Role:      "PENILAI",
			SekolahID: &sekolah,
		}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	messageOf := func(rec *httptest.ResponseRecorder) string {
		var payload map[string]string
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
			t.Fatalf("respons bukan JSON: %s", rec.Body.String())
		}
		return payload["message"]
	}

	checked := func() bool {
		var value bool
		if err := pool.QueryRow(ctx, `SELECT checked FROM peserta_logins WHERE id=$1::uuid`, loginID).Scan(&value); err != nil {
			t.Fatalf("query checked: %v", err)
		}
		return value
	}
	nilai := func() float64 {
		var value float64
		if err := pool.QueryRow(ctx, `SELECT nilai FROM peserta_tests WHERE id=$1`, testID).Scan(&value); err != nil {
			t.Fatalf("query nilai: %v", err)
		}
		return value
	}

	rec := do(`{"999999":50}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("id tak dikenal harus 200, dapat %d: %s", rec.Code, rec.Body.String())
	}
	if got := messageOf(rec); got != "Tidak ada perubahan nilai" {
		t.Fatalf("pesan salah: %q", got)
	}
	if checked() {
		t.Fatal("checked tidak boleh berubah saat tidak ada test yang cocok")
	}
	if got := nilai(); got != 0 {
		t.Fatalf("nilai tidak boleh berubah saat tidak ada test yang cocok: %v", got)
	}

	rec = do(fmt.Sprintf(`{"%d":999}`, testID))
	if rec.Code != http.StatusOK {
		t.Fatalf("id valid harus 200, dapat %d: %s", rec.Code, rec.Body.String())
	}
	if got := messageOf(rec); got != "Nilai berhasil diupdate" {
		t.Fatalf("pesan salah: %q", got)
	}
	if !checked() {
		t.Fatal("checked harus true setelah nilai valid diupdate")
	}
	if got := nilai(); got != 100 {
		t.Fatalf("nilai harus di-clamp ke maksimum 100, dapat %v", got)
	}
}
