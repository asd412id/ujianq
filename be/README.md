# UjianQ Backend (Go + PostgreSQL)

Backend API UjianQ ditulis dengan Go (stdlib `net/http`, `pgx/v5`, `go-redis/v9`) dan PostgreSQL.

## Prasyarat

- Go 1.27+
- PostgreSQL 19 (database dibuat dengan `ENCODING 'UTF8'`)
- Redis (opsional; autosave ujian memakai Redis bila tersedia, fallback ke database)

## Konfigurasi

1. Salin `be/.env.example` menjadi `be/.env`.
2. Sesuaikan `DB_*`, `JWT_SECRET`, `ENCRYPTION_KEY`, `REDIS_*`, dan `SUPERADMIN_*`.
3. Database UTF-8:
   ```sql
   CREATE DATABASE ujianq TEMPLATE template0 ENCODING 'UTF8'
     LC_COLLATE 'und-u-ks-level2' LC_CTYPE 'und-u-ks-level2'
     LOCALE_PROVIDER icu ICU_LOCALE 'und-u-ks-level2';
   ```
4. Migrasi skema berjalan otomatis saat startup (`be/migrations/001_init.sql`, tercatat di `schema_migrations`).

Catatan: user **SUPERADMIN** pertama dibuat otomatis jika tabel `users` masih kosong.

## Menjalankan Lokal

Dari folder `be/`:

```bash
go run ./cmd/server     # API
go run ./cmd/worker     # worker exam flush / scheduler / backup
```

Build:

```bash
go build ./...
go vet ./...
```

## Struktur

- `cmd/server` — entrypoint HTTP API
- `cmd/worker` — entrypoint worker latar belakang
- `internal/app` — seluruh domain (auth, sekolah, mapel, penilai, peserta, soal, jadwal, nilai, search, ujian, backup)
- `migrations` — skema PostgreSQL (embed)
