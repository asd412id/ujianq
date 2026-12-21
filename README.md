# UjianQ

Monorepo aplikasi ujian online yang terdiri dari backend, frontend, dan deployment stack berbasis Docker.

## Ringkasan

- `be/` — Backend (`Go`, `net/http`, `pgx`, `PostgreSQL`, `Redis`)
- `fe/` — Frontend (`React`/CRA) + PWA (`manifest`, `service worker`)
- `nginx.conf` — Reverse proxy API + static hosting frontend build
- `compose.yaml` — Orkestrasi service: `db`, `fe_build`, `app`, `nginx`

## Prasyarat

- `Go` 1.27+ (backend)
- `PostgreSQL` 19 dan `Redis` 7+ (lokal), atau `Docker` + `Docker Compose` (untuk mode container/production)
- `Node.js` (LTS) dan `npm` (hanya untuk frontend)

## Struktur Project

- `be/`
  - `cmd/server` (entrypoint API)
  - `cmd/worker` (entrypoint worker background)
  - `internal/app/` (handler, domain, worker)
  - `migrations/001_init.sql` (skema PostgreSQL)
  - `.env.example` (contoh environment backend)
- `fe/`
  - `src/` (source code React)
  - `public/manifest.json` (metadata PWA)
  - `public/service-worker.js` (service worker)

## Konfigurasi Environment

### Backend (`be`)

1. Salin file environment:
   - `be/.env.example` -> `be/.env`
2. Sesuaikan variabel penting (`DB_*` PostgreSQL, `REDIS_*`, `JWT_SECRET`, `ENCRYPTION_KEY`, dll).

Catatan: backend membuat user **SUPERADMIN** pertama otomatis jika tabel user masih kosong.

### Frontend (`fe`)

1. Salin file environment:
   - `fe/.env.example` -> `fe/.env.local` (development)
   - `fe/.env.example` -> `fe/.env.production` (build production)

## Menjalankan Secara Lokal (Development)

### Backend

Jalankan dari folder `be/` (server menjalankan migrasi `be/migrations/001_init.sql` saat start):

```bash
go run ./cmd/server
```

Worker background (opsional saat development):

```bash
go run ./cmd/worker
```

### Frontend

Jalankan dari folder `fe/`:

```bash
npm install
npm start
```

## Menjalankan Dengan Docker

### 1. Build frontend

Karena `nginx` melayani file dari `fe/build`, build frontend terlebih dahulu dari folder `fe/`:

```bash
npm install
npm run build
```

### 2. Jalankan stack

Jalankan dari root project:

```bash
docker compose -f compose.yaml up -d
```

Akses aplikasi:

- Frontend (Nginx): `http://localhost:8811/`
- API: `http://localhost:8811/api/v1/`

## Arsitektur Flow Request

Alur request dari browser ke service di dalam stack:

```text
                    +----------------------+
                    |     User/Browser     |
                    |  http://localhost:8811
                    +----------+-----------+
                               |
                               v
                    +----------------------+
                    |        Nginx         |
                    |   (reverse proxy)    |
                    +----+------------+----+
                         |            |
            request "/"  |            | request "/api/v1/*"
            (frontend)   |            | (API)
                         v            v
              +----------------+   +----------------------+
              |  React Build   |   |   Backend (Go)       |
              |  /app/fe/build |   |      service: app    |
              +----------------+   +----------+-----------+
                                             |
                                             | query
                                             v
                                  +----------------------+
                                  | PostgreSQL service   |
                                  |        (db)          |
                                  +----------------------+

Response path:
PostgreSQL -> Backend -> Nginx -> Browser

Static frontend:
Nginx -> Browser
```

Contoh alur login:

1. Browser mengirim `POST /api/v1/auth/login`
2. Nginx meneruskan request ke backend (`app`)
3. Backend memvalidasi user ke PostgreSQL (`db`)
4. Backend mengembalikan hasil (cookie `_token`/error) ke Nginx
5. Nginx meneruskan response ke browser

## PWA

Frontend sudah memiliki:

- `manifest.json`
- `service-worker.js`
- Registrasi service worker di `fe/src/index.js`

Catatan deploy: server dikonfigurasi agar `service-worker.js` dan `manifest.json` tidak di-cache terlalu lama supaya update PWA tidak tertahan.

## Git

Repository Git diinisialisasi di root (bukan nested), dan file yang tidak perlu dipush ditangani oleh `.gitignore` root.
