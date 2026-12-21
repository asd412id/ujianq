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

## Migrasi data MariaDB lama

Production lama masih Node + MariaDB. Data dipindahkan ke PostgreSQL memakai
`cmd/etl` (satu transaksi, TRUNCATE + batch COPY, verifikasi jumlah baris dan
checksum per tabel, `setval` sequence). Prosedur cutover/rollback lengkap ada di
[`docs/etl-mariadb-postgresql.md`](docs/etl-mariadb-postgresql.md).

`github.com/go-sql-driver/mysql` hanya diimpor oleh `cmd/etl` untuk membaca
sumber lama; binary `server` dan `worker` murni PostgreSQL.

## Struktur

- `cmd/server` — entrypoint HTTP API
- `cmd/worker` — entrypoint worker latar belakang
- `cmd/etl` — ETL sekali pakai MariaDB → PostgreSQL (tidak dijalankan saat runtime)
- `internal/app` — seluruh domain (auth, sekolah, mapel, penilai, peserta, soal, jadwal, nilai, search, ujian, backup)
- `internal/etl` — logika ETL (validasi nilai, checksum, transaksi target)
- `migrations` — skema PostgreSQL (embed)
- `docs/etl-mariadb-postgresql.md` — runbook migrasi/cutover/rollback
