package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// reviewSetupDB membuat schema sementara dan menjalankan migrasi. Test dilewati
// bila UJIANQ_TEST_PG_DSN tidak diset.
func reviewSetupDB(t *testing.T, maxConns int32) (*pgxpool.Pool, *App) {
	t.Helper()
	dsn := os.Getenv("UJIANQ_TEST_PG_DSN")
	if dsn == "" {
		t.Skip("UJIANQ_TEST_PG_DSN not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	t.Cleanup(cancel)

	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	schema := fmt.Sprintf("review_fix_%d", time.Now().UnixNano())
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{schema}.Sanitize()); err != nil {
		_ = admin.Close(ctx)
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() {
		c, c2 := context.WithTimeout(context.Background(), 10*time.Second)
		defer c2()
		_, _ = admin.Exec(c, "DROP SCHEMA IF EXISTS "+pgx.Identifier{schema}.Sanitize()+" CASCADE")
		_ = admin.Close(c)
	})

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatalf("parse dsn: %v", err)
	}
	if maxConns > 0 {
		cfg.MaxConns = maxConns
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	t.Cleanup(pool.Close)

	if err := RunMigrations(ctx, pool); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	assetsPath := t.TempDir()
	a := &App{
		Cfg: &Config{
			AppAssetsPath:  assetsPath,
			UploadMaxBytes: 10 << 20,
			JWTSecret:      "review-fix-secret-0123456789",
			EncryptionKey:  "review-fix-encryption-key-0123456789",
		},
		DB:      pool,
		Storage: &Storage{DB: pool, AssetsPath: assetsPath},
	}
	return pool, a
}

func reviewUser(t *testing.T, id, role, sekolahID string) *User {
	t.Helper()
	u := &User{ID: id, Role: role}
	if sekolahID != "" {
		sid := sekolahID
		u.SekolahID = &sid
	}
	return u
}

func reviewRequest(method, target, body string, u *User) *http.Request {
	var rd io.Reader
	if body != "" {
		rd = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, target, rd)
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	if u != nil {
		req = req.WithContext(context.WithValue(req.Context(), authUserKey, u))
	}
	return req
}

func reviewDecodeJSON(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var out map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("respons bukan JSON (%d): %s", rec.Code, rec.Body.String())
	}
	return out
}

func reviewSeedSchool(t *testing.T, pool *pgxpool.Pool, id, name string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `INSERT INTO sekolahs(id,name,"createdAt","updatedAt") VALUES($1::uuid,$2,now(),now())`, id, name); err != nil {
		t.Fatalf("seed sekolah %s: %v", id, err)
	}
}

func reviewSeedUser(t *testing.T, pool *pgxpool.Pool, id, name, email, role, sekolahID string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `INSERT INTO users(id,name,email,password,role,"sekolahId","createdAt","updatedAt") VALUES($1::uuid,$2,$3,'hash',$4,$5::uuid,now(),now())`, id, name, email, role, sekolahID); err != nil {
		t.Fatalf("seed user %s: %v", id, err)
	}
}

func TestSekolahRoutesRegisteredWithoutTrailingSlash(t *testing.T) {
	a := &App{Cfg: &Config{AppEnv: "development"}}
	h := a.BuildHandler()
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		for _, path := range []string{"/api/v1/sekolah", "/api/v1/sekolah/"} {
			req := httptest.NewRequest(method, path, nil)
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code == http.StatusMovedPermanently {
				t.Fatalf("%s %s tidak boleh redirect (301), dapat %d", method, path, rec.Code)
			}
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("%s %s harus mencapai auth dan mengembalikan 401, dapat %d: %s", method, path, rec.Code, rec.Body.String())
			}
		}
	}
}

func TestAuthRejectsUnknownTokenTypeAndID(t *testing.T) {
	a := &App{Cfg: &Config{JWTSecret: "review-fix-secret-0123456789"}}
	handler := a.auth(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	sign := func(t *testing.T, claims jwt.MapClaims) string {
		t.Helper()
		tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
		s, err := tok.SignedString([]byte(a.Cfg.JWTSecret))
		if err != nil {
			t.Fatalf("sign: %v", err)
		}
		return s
	}
	exp := time.Now().Add(time.Hour).Unix()
	cases := []struct {
		name   string
		claims jwt.MapClaims
	}{
		{"unknown type", jwt.MapClaims{"_id": "11111111-1111-4111-8111-111111111111", "_type": "owner", "exp": exp}},
		{"invalid id", jwt.MapClaims{"_id": "not-a-uuid", "_type": "admin", "exp": exp}},
		{"missing type", jwt.MapClaims{"_id": "11111111-1111-4111-8111-111111111111", "exp": exp}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/api/v1/mapels", nil)
			req.Header.Set("Authorization", "Bearer "+sign(t, tc.claims))
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

func TestSekolahUpdateMultipartAndKop(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const userID = "22222222-2222-4222-8222-222222222222"
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Lama")
	reviewSeedUser(t, pool, userID, "Operator", "op@example.com", "OPERATOR", sekolahID)
	u := reviewUser(t, userID, "OPERATOR", sekolahID)
	png := testPNGBytes(t)

	do := func(name, opt, kopName string, kop []byte) *httptest.ResponseRecorder {
		t.Helper()
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		if err := mw.WriteField("name", name); err != nil {
			t.Fatal(err)
		}
		if err := mw.WriteField("opt", opt); err != nil {
			t.Fatal(err)
		}
		if kopName != "" {
			fw, err := mw.CreateFormFile("kop", kopName)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := fw.Write(kop); err != nil {
				t.Fatal(err)
			}
		}
		if err := mw.Close(); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodPost, "/api/v1/sekolah", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		req = req.WithContext(context.WithValue(req.Context(), authUserKey, u))
		rec := httptest.NewRecorder()
		sekolahUpdateHandler(a)(rec, req)
		return rec
	}

	rec := do("Sekolah Baru", `{"address":"Jl. Uji"}`, "logo.png", png)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("upload kop harus 202, dapat %d: %s", rec.Code, rec.Body.String())
	}
	var name, optRaw string
	var used int64
	if err := pool.QueryRow(ctx, `SELECT name,COALESCE(opt,''),"storageUsedBytes" FROM sekolahs WHERE id=$1`, sekolahID).Scan(&name, &optRaw, &used); err != nil {
		t.Fatal(err)
	}
	if name != "Sekolah Baru" {
		t.Fatalf("nama sekolah tidak berubah: %q", name)
	}
	if used != int64(len(png)) {
		t.Fatalf("storageUsedBytes = %d, want %d", used, len(png))
	}
	var opt map[string]any
	if err := json.Unmarshal([]byte(optRaw), &opt); err != nil {
		t.Fatalf("opt bukan JSON valid: %v", err)
	}
	firstKop, _ := opt["kop"].(string)
	if !strings.HasPrefix(firstKop, "/assets/kop/") || !strings.HasSuffix(firstKop, ".png") {
		t.Fatalf("path kop tidak valid: %q", firstKop)
	}
	if opt["address"] != "Jl. Uji" {
		t.Fatalf("address tidak tersimpan: %+v", opt)
	}
	firstFull := filepath.Join(a.Cfg.AppAssetsPath, filepath.FromSlash(strings.TrimPrefix(firstKop, "/")))
	if got, err := os.ReadFile(firstFull); err != nil || !bytes.Equal(got, png) {
		t.Fatalf("berkas kop tidak tersimpan benar: err=%v", err)
	}

	// Upload kop pengganti: berkas lama dihapus dan pemakaian storage tidak dobel.
	rec = do("Sekolah Baru", `{"address":"Jl. Baru"}`, "logo2.png", png)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("upload kop pengganti harus 202, dapat %d: %s", rec.Code, rec.Body.String())
	}
	if err := pool.QueryRow(ctx, `SELECT COALESCE(opt,''),"storageUsedBytes" FROM sekolahs WHERE id=$1`, sekolahID).Scan(&optRaw, &used); err != nil {
		t.Fatal(err)
	}
	if used != int64(len(png)) {
		t.Fatalf("storageUsedBytes setelah ganti kop = %d, want %d", used, len(png))
	}
	opt = map[string]any{}
	_ = json.Unmarshal([]byte(optRaw), &opt)
	secondKop, _ := opt["kop"].(string)
	if secondKop == firstKop || !strings.HasPrefix(secondKop, "/assets/kop/") {
		t.Fatalf("path kop pengganti tidak valid: %q vs %q", secondKop, firstKop)
	}
	if _, err := os.Stat(firstFull); !os.IsNotExist(err) {
		t.Fatalf("berkas kop lama harus dihapus, err=%v", err)
	}
	secondFull := filepath.Join(a.Cfg.AppAssetsPath, filepath.FromSlash(strings.TrimPrefix(secondKop, "/")))
	if got, err := os.ReadFile(secondFull); err != nil || !bytes.Equal(got, png) {
		t.Fatalf("berkas kop pengganti tidak tersimpan: err=%v", err)
	}

	// Update JSON tanpa kop: kop lama dipertahankan.
	req := reviewRequest(http.MethodPost, "/api/v1/sekolah", `{"name":"Sekolah JSON","opt":{"address":"Jl. JSON"}}`, u)
	rec = httptest.NewRecorder()
	sekolahUpdateHandler(a)(rec, req)
	if rec.Code != http.StatusAccepted {
		t.Fatalf("update JSON harus 202, dapat %d: %s", rec.Code, rec.Body.String())
	}
	if err := pool.QueryRow(ctx, `SELECT name,COALESCE(opt,'') FROM sekolahs WHERE id=$1`, sekolahID).Scan(&name, &optRaw); err != nil {
		t.Fatal(err)
	}
	opt = map[string]any{}
	_ = json.Unmarshal([]byte(optRaw), &opt)
	if name != "Sekolah JSON" || opt["kop"] != secondKop || opt["address"] != "Jl. JSON" {
		t.Fatalf("update JSON mengubah data tak terduga: name=%q opt=%+v", name, opt)
	}

	rec = do("Sekolah Baru", `{"address":"x"}`, "logo.svg", []byte("<svg/>"))
	if rec.Code != http.StatusNotAcceptable {
		t.Fatalf("ekstensi kop tidak valid harus 406, dapat %d: %s", rec.Code, rec.Body.String())
	}
}

func TestAuthCheckIncludesSekolahForOperator(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const userID = "22222222-2222-4222-8222-222222222222"
	if _, err := pool.Exec(ctx, `INSERT INTO sekolahs(id,name,opt,"createdAt","updatedAt") VALUES($1::uuid,'SMA Harapan','{"kop":"/assets/kop/logo.png"}',now(),now())`, sekolahID); err != nil {
		t.Fatal(err)
	}
	reviewSeedUser(t, pool, userID, "Operator", "op@example.com", "OPERATOR", sekolahID)

	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"_id": userID, "_type": "admin", "exp": time.Now().Add(time.Hour).Unix(),
	})
	signed, err := tok.SignedString([]byte(a.Cfg.JWTSecret))
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/v1/check", nil)
	req.AddCookie(&http.Cookie{Name: "_token", Value: signed})
	rec := httptest.NewRecorder()
	a.auth(authCheckHandler(a)).ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		ID      string   `json:"id"`
		Role    string   `json:"role"`
		Sekolah *Sekolah `json:"sekolah"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v (%s)", err, rec.Body.String())
	}
	if out.Sekolah == nil || out.Sekolah.ID != sekolahID || out.Sekolah.Name != "SMA Harapan" {
		t.Fatalf("sekolah tidak ikut pada /check: %+v", out.Sekolah)
	}
	var opt map[string]any
	if err := json.Unmarshal(out.Sekolah.Opt, &opt); err != nil || opt["kop"] != "/assets/kop/logo.png" {
		t.Fatalf("opt sekolah tidak sesuai: err=%v opt=%+v", err, opt)
	}
}

func TestSoalHandlersEnforceSchoolOwnership(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const (
		sekolahA = "11111111-1111-4111-8111-111111111111"
		sekolahB = "22222222-2222-4222-8222-222222222222"
		userA    = "33333333-3333-4333-8333-333333333333"
		katA     = "44444444-4444-4444-8444-444444444444"
		katB     = "55555555-5555-4555-8555-555555555555"
		mapelA   = "66666666-6666-4666-8666-666666666666"
		mapelB   = "77777777-7777-4777-8777-777777777777"
		soalB    = "88888888-8888-4888-8888-888888888888"
		itemB    = "99999999-9999-4999-8999-999999999999"
	)
	reviewSeedSchool(t, pool, sekolahA, "Sekolah A")
	reviewSeedSchool(t, pool, sekolahB, "Sekolah B")
	reviewSeedUser(t, pool, userA, "Operator A", "opa@example.com", "OPERATOR", sekolahA)
	stmts := []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO mapels(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Mapel A',now(),now(),$2::uuid)`, []any{mapelA, sekolahA}},
		{`INSERT INTO mapels(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Mapel B',now(),now(),$2::uuid)`, []any{mapelB, sekolahB}},
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori A',now(),now(),$2::uuid)`, []any{katA, sekolahA}},
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori B',now(),now(),$2::uuid)`, []any{katB, sekolahB}},
		{`INSERT INTO soals(id,name,"mapelId","soalKategoryId","createdAt","updatedAt") VALUES($1::uuid,'Soal B',$2::uuid,$3::uuid,now(),now())`, []any{soalB, mapelB, katB}},
		{`INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,"createdAt","updatedAt","soalId") VALUES($1::uuid,'PG',1,'Soal B',1,'[]','{}',now(),now(),$2::uuid)`, []any{itemB, soalB}},
	}
	for _, s := range stmts {
		if _, err := pool.Exec(ctx, s.sql, s.args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
	assetDir := filepath.Join(a.Cfg.AppAssetsPath, "assets", soalB)
	if err := os.MkdirAll(assetDir, 0755); err != nil {
		t.Fatal(err)
	}
	assetFile := filepath.Join(assetDir, "gambar.png")
	if err := os.WriteFile(assetFile, []byte("asset"), 0644); err != nil {
		t.Fatal(err)
	}
	u := reviewUser(t, userA, "OPERATOR", sekolahA)

	// List kategori sekolah lain -> 404.
	req := reviewRequest(http.MethodGet, "/api/v1/soals/"+katB, "", u)
	req.SetPathValue("katid", katB)
	rec := httptest.NewRecorder()
	soalListHandler(a)(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("list kategori sekolah lain harus 404, dapat %d: %s", rec.Code, rec.Body.String())
	}

	// Simpan ke kategori sekolah lain -> 404.
	body := `{"name":"Soal Baru","desc":"","mapelId":"` + mapelA + `"}`
	req = reviewRequest(http.MethodPost, "/api/v1/soals/"+katB, body, u)
	req.SetPathValue("katid", katB)
	rec = httptest.NewRecorder()
	soalSaveHandler(a)(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("simpan ke kategori sekolah lain harus 404, dapat %d: %s", rec.Code, rec.Body.String())
	}

	// Update soal sekolah lain lewat kategori sendiri -> 404.
	req = reviewRequest(http.MethodPut, "/api/v1/soals/"+katA+"/"+soalB, body, u)
	req.SetPathValue("katid", katA)
	req.SetPathValue("id", soalB)
	rec = httptest.NewRecorder()
	soalSaveHandler(a)(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("update soal sekolah lain harus 404, dapat %d: %s", rec.Code, rec.Body.String())
	}

	// Mapel sekolah lain -> 406.
	crossMapel := `{"name":"Soal Baru","desc":"","mapelId":"` + mapelB + `"}`
	req = reviewRequest(http.MethodPost, "/api/v1/soals/"+katA, crossMapel, u)
	req.SetPathValue("katid", katA)
	rec = httptest.NewRecorder()
	soalSaveHandler(a)(rec, req)
	if rec.Code != http.StatusNotAcceptable {
		t.Fatalf("mapel sekolah lain harus 406, dapat %d: %s", rec.Code, rec.Body.String())
	}

	// Hapus soal sekolah lain lewat kategori sekolah lain maupun kategori sendiri -> 404, aset tetap ada.
	for _, kat := range []string{katB, katA} {
		req = reviewRequest(http.MethodDelete, "/api/v1/soals/"+kat+"/"+soalB, "", u)
		req.SetPathValue("katid", kat)
		req.SetPathValue("id", soalB)
		rec = httptest.NewRecorder()
		soalDeleteHandler(a)(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("hapus soal sekolah lain (kat %s) harus 404, dapat %d: %s", kat, rec.Code, rec.Body.String())
		}
	}
	var soalCount int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM soals WHERE id=$1::uuid`, soalB).Scan(&soalCount); err != nil {
		t.Fatal(err)
	}
	if soalCount != 1 {
		t.Fatalf("soal sekolah lain tidak boleh terhapus, count=%d", soalCount)
	}
	if _, err := os.Stat(assetFile); err != nil {
		t.Fatalf("aset soal sekolah lain tidak boleh terhapus: %v", err)
	}

	// Simpan dengan kategori & mapel sendiri -> 201.
	req = reviewRequest(http.MethodPost, "/api/v1/soals/"+katA, body, u)
	req.SetPathValue("katid", katA)
	rec = httptest.NewRecorder()
	soalSaveHandler(a)(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("simpan soal sendiri harus 201, dapat %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSoalitemDeleteRejectsOtherSchool(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const (
		sekolahA = "11111111-1111-4111-8111-111111111111"
		sekolahB = "22222222-2222-4222-8222-222222222222"
		userA    = "33333333-3333-4333-8333-333333333333"
		katB     = "44444444-4444-4444-8444-444444444444"
		soalB    = "55555555-5555-4555-8555-555555555555"
		itemB    = "66666666-6666-4666-8666-666666666666"
	)
	reviewSeedSchool(t, pool, sekolahA, "Sekolah A")
	reviewSeedSchool(t, pool, sekolahB, "Sekolah B")
	reviewSeedUser(t, pool, userA, "Operator A", "opa@example.com", "OPERATOR", sekolahA)
	for _, s := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori B',now(),now(),$2::uuid)`, []any{katB, sekolahB}},
		{`INSERT INTO soals(id,name,"soalKategoryId","createdAt","updatedAt") VALUES($1::uuid,'Soal B',$2::uuid,now(),now())`, []any{soalB, katB}},
		{`INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,"createdAt","updatedAt","soalId") VALUES($1::uuid,'PG',1,'Item B',1,'[]','{}',now(),now(),$2::uuid)`, []any{itemB, soalB}},
	} {
		if _, err := pool.Exec(ctx, s.sql, s.args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
	u := reviewUser(t, userA, "OPERATOR", sekolahA)
	req := reviewRequest(http.MethodDelete, "/api/v1/soal-items/"+soalB+"/"+itemB, "", u)
	req.SetPathValue("soalid", soalB)
	req.SetPathValue("id", itemB)
	rec := httptest.NewRecorder()
	soalitemDeleteHandler(a)(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("hapus item sekolah lain harus 404, dapat %d: %s", rec.Code, rec.Body.String())
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM soal_items WHERE id=$1::uuid`, itemB).Scan(&count); err != nil {
		t.Fatal(err)
	}
	if count != 1 {
		t.Fatalf("item sekolah lain tidak boleh terhapus, count=%d", count)
	}
}

func TestJadwalListScopesSchool(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const (
		sekolahA = "11111111-1111-4111-8111-111111111111"
		sekolahB = "22222222-2222-4222-8222-222222222222"
		userA    = "33333333-3333-4333-8333-333333333333"
		jkA      = "44444444-4444-4444-8444-444444444444"
		jkB      = "55555555-5555-4555-8555-555555555555"
		jA       = "66666666-6666-4666-8666-666666666666"
		jB       = "77777777-7777-4777-8777-777777777777"
	)
	reviewSeedSchool(t, pool, sekolahA, "Sekolah A")
	reviewSeedSchool(t, pool, sekolahB, "Sekolah B")
	reviewSeedUser(t, pool, userA, "Operator A", "opa@example.com", "OPERATOR", sekolahA)
	for _, s := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kat A',now(),now(),$2::uuid)`, []any{jkA, sekolahA}},
		{`INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kat B',now(),now(),$2::uuid)`, []any{jkB, sekolahB}},
		{`INSERT INTO jadwals(id,name,start,"end",duration,soal_count,shuffle,show_score,partial_scoring,strict_page,active,"createdAt","updatedAt","jadwalKategoryId") VALUES($1::uuid,'Jadwal A',now(),now()+interval '1 hour',60,1,false,false,true,false,true,now(),now(),$2::uuid)`, []any{jA, jkA}},
		{`INSERT INTO jadwals(id,name,start,"end",duration,soal_count,shuffle,show_score,partial_scoring,strict_page,active,"createdAt","updatedAt","jadwalKategoryId") VALUES($1::uuid,'Jadwal B',now(),now()+interval '1 hour',60,1,false,false,true,false,true,now(),now(),$2::uuid)`, []any{jB, jkB}},
	} {
		if _, err := pool.Exec(ctx, s.sql, s.args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}

	other, err := a.jadwalList(ctx, jkB, "", userA, "OPERATOR", sekolahA, 0, 10, 0)
	if err != nil {
		t.Fatal(err)
	}
	if other["totalItems"].(int64) != 0 || len(other["datas"].([]map[string]any)) != 0 {
		t.Fatalf("jadwal sekolah lain bocor: %+v", other)
	}

	own, err := a.jadwalList(ctx, jkA, "", userA, "OPERATOR", sekolahA, 0, 10, 0)
	if err != nil {
		t.Fatal(err)
	}
	if own["totalItems"].(int64) != 1 || len(own["datas"].([]map[string]any)) != 1 {
		t.Fatalf("jadwal sekolah sendiri tidak tampil: %+v", own)
	}
}

func TestJadwalSaveRejectsCrossSchoolReferences(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const (
		sekolahA = "11111111-1111-4111-8111-111111111111"
		sekolahB = "22222222-2222-4222-8222-222222222222"
		opA      = "33333333-3333-4333-8333-333333333333"
		penB     = "44444444-4444-4444-8444-444444444444"
		penA     = "55555555-5555-4555-8555-555555555555"
		jkA      = "66666666-6666-4666-8666-666666666666"
		katA     = "77777777-7777-4777-8777-777777777777"
		katB     = "88888888-8888-4888-8888-888888888888"
		soalA    = "99999999-9999-4999-8999-999999999999"
		soalB    = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
		pesertaA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	)
	reviewSeedSchool(t, pool, sekolahA, "Sekolah A")
	reviewSeedSchool(t, pool, sekolahB, "Sekolah B")
	reviewSeedUser(t, pool, opA, "Operator A", "opa@example.com", "OPERATOR", sekolahA)
	reviewSeedUser(t, pool, penA, "Penilai A", "pena@example.com", "PENILAI", sekolahA)
	reviewSeedUser(t, pool, penB, "Penilai B", "penb@example.com", "PENILAI", sekolahB)
	for _, s := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kat A',now(),now(),$2::uuid)`, []any{jkA, sekolahA}},
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Soal Kat A',now(),now(),$2::uuid)`, []any{katA, sekolahA}},
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Soal Kat B',now(),now(),$2::uuid)`, []any{katB, sekolahB}},
		{`INSERT INTO soals(id,name,"soalKategoryId","createdAt","updatedAt") VALUES($1::uuid,'Soal A',$2::uuid,now(),now())`, []any{soalA, katA}},
		{`INSERT INTO soals(id,name,"soalKategoryId","createdAt","updatedAt") VALUES($1::uuid,'Soal B',$2::uuid,now(),now())`, []any{soalB, katB}},
		{`INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,"createdAt","updatedAt","soalId") VALUES(gen_random_uuid(),'PG',1,'Item A',1,'[]','{}',now(),now(),$1::uuid)`, []any{soalA}},
		{`INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,"createdAt","updatedAt","soalId") VALUES(gen_random_uuid(),'PG',1,'Item B',1,'[]','{}',now(),now(),$1::uuid)`, []any{soalB}},
		{`INSERT INTO pesertas(id,name,jk,username,password,ruang,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Peserta A','L','peserta.a','hash','R1',now(),now(),$2::uuid)`, []any{pesertaA, sekolahA}},
	} {
		if _, err := pool.Exec(ctx, s.sql, s.args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}

	op := reviewUser(t, opA, "OPERATOR", sekolahA)
	start := time.Now().Format(time.RFC3339)
	end := time.Now().Add(time.Hour).Format(time.RFC3339)
	buildReq := func(soalID, penilaiID string) jadwalStoreRequest {
		name := "Jadwal Uji"
		req := jadwalStoreRequest{
			Name: &name, Start: &start, End: &end,
			Duration: float64(60), SoalCount: float64(1),
		}
		req.Soals = append(req.Soals, struct {
			ID string `json:"id"`
		}{ID: soalID})
		req.Ruangs = append(req.Ruangs, struct {
			Text string `json:"text"`
		}{Text: "R1"})
		if penilaiID != "" {
			req.Penilais = append(req.Penilais, struct {
				ID string `json:"id"`
			}{ID: penilaiID})
		}
		return req
	}

	if status, msg, err := a.jadwalSave(ctx, "", jkA, sekolahA, op, buildReq(soalB, penA)); err != nil || status != 406 || msg != "Data soal tidak valid" {
		t.Fatalf("soal sekolah lain: status=%d msg=%q err=%v", status, msg, err)
	}
	if status, msg, err := a.jadwalSave(ctx, "", jkA, sekolahA, op, buildReq(soalA, penB)); err != nil || status != 406 || msg != "Penilai yang dipilih tidak valid" {
		t.Fatalf("penilai sekolah lain: status=%d msg=%q err=%v", status, msg, err)
	}
	if status, msg, err := a.jadwalSave(ctx, "", jkA, sekolahA, op, buildReq(soalA, penA)); err != nil || status != 201 {
		t.Fatalf("data sendiri harus 201: status=%d msg=%q err=%v", status, msg, err)
	}
}

func TestUjianStartDoesNotLeakAnswer(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const (
		sekolahID = "11111111-1111-4111-8111-111111111111"
		pesertaID = "22222222-2222-4222-8222-222222222222"
		jkID      = "33333333-3333-4333-8333-333333333333"
		jadwalID  = "44444444-4444-4444-8444-444444444444"
		katID     = "55555555-5555-4555-8555-555555555555"
		soalID    = "66666666-6666-4666-8666-666666666666"
		mapelID   = "77777777-7777-4777-8777-777777777777"
	)
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Uji")
	stmts := []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO pesertas(id,name,jk,username,password,ruang,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Peserta','L','peserta.1','hash','R1',now(),now(),$2::uuid)`, []any{pesertaID, sekolahID}},
		{`INSERT INTO mapels(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Mapel',now(),now(),$2::uuid)`, []any{mapelID, sekolahID}},
		{`INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori',now(),now(),$2::uuid)`, []any{katID, sekolahID}},
		{`INSERT INTO soals(id,name,"mapelId","soalKategoryId","createdAt","updatedAt") VALUES($1::uuid,'Soal',$2::uuid,$3::uuid,now(),now())`, []any{soalID, mapelID, katID}},
		{`INSERT INTO soal_items(id,type,num,text,bobot,options,corrects,relations,labels,answer,shuffle,"createdAt","updatedAt","soalId") VALUES(gen_random_uuid(),'IS',1,'Teks soal',10,'[]','{}','[]','[]','Kunci Jawaban',false,now(),now(),$1::uuid)`, []any{soalID}},
		{`INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kat Jadwal',now(),now(),$2::uuid)`, []any{jkID, sekolahID}},
		{`INSERT INTO jadwals(id,name,start,"end",duration,soal_count,shuffle,show_score,partial_scoring,strict_page,active,"createdAt","updatedAt","jadwalKategoryId") VALUES($1::uuid,'Jadwal Uji',now(),now()+interval '1 hour',60,1,false,false,true,false,true,now(),now(),$2::uuid)`, []any{jadwalID, jkID}},
		{`INSERT INTO jadwal_peserta("jadwalId","pesertaId") VALUES($1::uuid,$2::uuid)`, []any{jadwalID, pesertaID}},
		{`INSERT INTO jadwal_soal("jadwalId","soalId") VALUES($1::uuid,$2::uuid)`, []any{jadwalID, soalID}},
	}
	for _, s := range stmts {
		if _, err := pool.Exec(ctx, s.sql, s.args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}

	result, httpErr := a.ujianCreateAndGet(ctx, jadwalID, pesertaID)
	if httpErr != nil {
		t.Fatalf("ujianCreateAndGet: %d %s", httpErr.Status, httpErr.Message)
	}
	payload, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(payload), "Kunci Jawaban") || strings.Contains(string(payload), `"answer"`) {
		t.Fatalf("answer key bocor pada respons mulai ujian: %s", string(payload))
	}
	tests, _ := result["peserta_tests"].([]map[string]any)
	if len(tests) != 1 {
		t.Fatalf("peserta_tests = %d, want 1", len(tests))
	}
	if _, exists := tests[0]["answer"]; exists {
		t.Fatalf("field answer tidak boleh ada: %+v", tests[0])
	}
}

func TestPenilaiListBatchMapelsWithSmallPool(t *testing.T) {
	pool, a := reviewSetupDB(t, 2)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const opID = "22222222-2222-4222-8222-222222222222"
	const mapelID = "33333333-3333-4333-8333-333333333333"
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Uji")
	reviewSeedUser(t, pool, opID, "Operator", "op@example.com", "OPERATOR", sekolahID)
	if _, err := pool.Exec(ctx, `INSERT INTO mapels(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Matematika',now(),now(),$2::uuid)`, mapelID, sekolahID); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 12; i++ {
		uid := fmt.Sprintf("10000000-0000-4000-8000-%012d", i+1)
		reviewSeedUser(t, pool, uid, fmt.Sprintf("Penilai %02d", i+1), fmt.Sprintf("penilai%d@example.com", i+1), "PENILAI", sekolahID)
		if _, err := pool.Exec(ctx, `INSERT INTO user_mapel("userId","mapelId") VALUES($1::uuid,$2::uuid)`, uid, mapelID); err != nil {
			t.Fatal(err)
		}
	}

	u := reviewUser(t, opID, "OPERATOR", sekolahID)
	req := reviewRequest(http.MethodGet, "/api/v1/penilais?page=0&size=20", "", u)
	req = req.WithContext(context.WithValue(ctx, authUserKey, u))
	rec := httptest.NewRecorder()
	penilaiListHandler(a)(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var out struct {
		TotalItems int `json:"totalItems"`
		Datas      []struct {
			ID     string           `json:"id"`
			Mapels []map[string]any `json:"mapels"`
		} `json:"datas"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out.TotalItems != 12 || len(out.Datas) != 12 {
		t.Fatalf("totalItems=%d datas=%d, want 12", out.TotalItems, len(out.Datas))
	}
	for _, row := range out.Datas {
		if len(row.Mapels) != 1 || row.Mapels[0]["text"] != "Matematika" {
			t.Fatalf("mapel penilai %s tidak lengkap: %+v", row.ID, row.Mapels)
		}
	}
}

func TestJadwalkatListWithSmallPool(t *testing.T) {
	pool, a := reviewSetupDB(t, 2)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const skID = "22222222-2222-4222-8222-222222222222"
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Uji")
	if _, err := pool.Exec(ctx, `INSERT INTO soal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Kategori Soal',now(),now(),$2::uuid)`, skID, sekolahID); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 12; i++ {
		jkID := fmt.Sprintf("10000000-0000-4000-8000-%012d", i+1)
		jID := fmt.Sprintf("20000000-0000-4000-8000-%012d", i+1)
		if _, err := pool.Exec(ctx, `INSERT INTO jadwal_kategories(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,$2,now(),now(),$3::uuid)`, jkID, fmt.Sprintf("Kategori %02d", i+1), sekolahID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO jadwals(id,name,start,"end",duration,soal_count,shuffle,show_score,partial_scoring,strict_page,active,"createdAt","updatedAt","jadwalKategoryId") VALUES($1::uuid,'Jadwal',now(),now()+interval '1 hour',60,1,false,false,true,false,true,now(),now(),$2::uuid)`, jID, jkID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO jadwalkategori_soalkategori("soalKategoryId","jadwalKategoryId") VALUES($1::uuid,$2::uuid)`, skID, jkID); err != nil {
			t.Fatal(err)
		}
	}

	data, err := a.jadwalkatList(ctx, sekolahID, "", 0, 20, 0)
	if err != nil {
		t.Fatalf("jadwalkatList: %v", err)
	}
	if data["totalItems"].(int64) != 12 {
		t.Fatalf("totalItems = %v, want 12", data["totalItems"])
	}
	datas := data["datas"].([]map[string]any)
	if len(datas) != 12 {
		t.Fatalf("datas = %d, want 12", len(datas))
	}
	for _, row := range datas {
		if len(row["jadwals"].([]map[string]any)) != 1 || len(row["soal_kategories"].([]map[string]any)) != 1 {
			t.Fatalf("relasi jadwal kategori tidak lengkap: %+v", row)
		}
	}
}

func TestPenilaiCreateDuplicateEmailReturns406(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	ctx := context.Background()
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const opID = "22222222-2222-4222-8222-222222222222"
	const mapelID = "33333333-3333-4333-8333-333333333333"
	const existingID = "44444444-4444-4444-8444-444444444444"
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Uji")
	reviewSeedUser(t, pool, opID, "Operator", "op@example.com", "OPERATOR", sekolahID)
	reviewSeedUser(t, pool, existingID, "Penilai Lama", "dup@example.com", "PENILAI", sekolahID)
	if _, err := pool.Exec(ctx, `INSERT INTO mapels(id,name,"createdAt","updatedAt","sekolahId") VALUES($1::uuid,'Mapel',now(),now(),$2::uuid)`, mapelID, sekolahID); err != nil {
		t.Fatal(err)
	}
	u := reviewUser(t, opID, "OPERATOR", sekolahID)
	body := `{"name":"Penilai Baru","email":"dup@example.com","password":"rahasia","confirm_password":"rahasia","mapels":[{"id":"` + mapelID + `"}]}`
	req := reviewRequest(http.MethodPost, "/api/v1/penilais", body, u)
	rec := httptest.NewRecorder()
	penilaiStoreHandler(a)(rec, req)
	if rec.Code != http.StatusNotAcceptable {
		t.Fatalf("email duplikat harus 406, dapat %d: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "sudah digunakan") {
		t.Fatalf("pesan email duplikat tidak sesuai: %s", rec.Body.String())
	}

	freshBody := `{"name":"Penilai Baru","email":"baru@example.com","password":"rahasia","confirm_password":"rahasia","mapels":[{"id":"` + mapelID + `"}]}`
	req = reviewRequest(http.MethodPost, "/api/v1/penilais", freshBody, u)
	rec = httptest.NewRecorder()
	penilaiStoreHandler(a)(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("penilai baru harus 201, dapat %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSuperadminSchoolGetWithNullOpt(t *testing.T) {
	pool, a := reviewSetupDB(t, 0)
	const sekolahID = "11111111-1111-4111-8111-111111111111"
	const saID = "22222222-2222-4222-8222-222222222222"
	reviewSeedSchool(t, pool, sekolahID, "Sekolah Tanpa Opt")
	reviewSeedUser(t, pool, saID, "Superadmin", "sa@example.com", "SUPERADMIN", sekolahID)
	u := reviewUser(t, saID, "SUPERADMIN", sekolahID)
	req := reviewRequest(http.MethodGet, "/api/v1/superadmin/sekolahs/"+sekolahID, "", u)
	req.SetPathValue("id", sekolahID)
	rec := httptest.NewRecorder()
	superadminSchoolGetHandler(a)(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET sekolah tanpa opt harus 200, dapat %d: %s", rec.Code, rec.Body.String())
	}
	out := reviewDecodeJSON(t, rec)
	if out["id"] != sekolahID {
		t.Fatalf("id sekolah tidak sesuai: %+v", out)
	}
}
