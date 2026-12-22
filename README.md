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

## Distribusi (Installer, Portable, Hosting)

### Build semua artefak

Dari root repo di Windows (butuh Go, Node/npm, Inno Setup 6/7, sumber runtime PostgreSQL Windows dan Redis Windows):

```powershell
powershell -ExecutionPolicy Bypass -File packaging\build-dist.ps1
```

Opsi: `-Version 2.0.1`, `-SkipFrontend` (pakai `fe/build` yang ada), `-SkipInstaller`,
`-PgSource <dir>`, `-RedisSource <dir>`, `-InnoCompiler <path iscc.exe>`.
Versi saat ini: **2.0.0** (versi 1.x adalah versi NodeJS).

Panduan pengguna tersedia terpisah per paket: `packaging/PANDUAN-INSTALLER.txt`
(dikemas sebagai `PANDUAN.txt` di installer) dan `packaging/PANDUAN-PORTABLE.txt`
(dikemas sebagai `PANDUAN.txt` di paket portable).

Hasil di folder `dist/`:

| Artefak | Isi |
|---|---|
| `UjianQ-Setup-2.0.0.exe` | Installer Windows per pengguna (Inno Setup, tanpa Administrator): memasang program ke `%LOCALAPPDATA%\Programs\UjianQ` dan data ke `%LOCALAPPDATA%\UjianQ`; PostgreSQL, Redis, Server, Worker dijalankan sebagai proses pengguna yang dikelola tray icon `UjianQ.exe` (autostart via HKCU Run), plus shortcut Start Menu/Desktop. |
| `UjianQ-Portable-2.0.0.zip` | Paket portable: ekstrak di folder mana saja (termasuk perangkat eksternal) lalu klik dua kali `UjianQ.exe`. Semua komponen berjalan sebagai proses lokal tanpa installer maupun Administrator. Data di `<folder>\data` (ditandai `portable.mode`). |
| `UjianQ-Hosting-2.0.0.zip` | Source code lengkap + binary Linux prebuilt (`built/server-linux-amd64`, `worker-linux-amd64`, `etl-linux-amd64`) + `built/fe-build` + `deploy/` (Dockerfile prebuilt, `compose.yaml`, `nginx.conf`, `.env.example`, `README-DEPLOY.md`). |

Default semua paket: port aplikasi **8123**, superadmin awal `superadmin@ujianq.local` / `Admin123!`,
database `ujianq` (PostgreSQL), cache Redis.

### Manager Windows (tray + start/stop) — `be/cmd/ujianq`

- `UjianQ.exe` — build GUI (`-tags gui -ldflags "-H=windowsgui"`): ikon tray dengan menu
  status server (tanda `● Server Berjalan` / `○ Server Berhenti`), Buka Halaman Admin,
  item toggle **Mulai Server / Hentikan Server** (bergantian sesuai status),
  Restart Server, Set Port..., Status Layanan, dan **Keluar** (menghentikan seluruh
  layanan lebih dulu). Ikon tray berwarna saat server berjalan dan abu-abu saat berhenti.
  Juga menerima subcommand (`start`, `stop`, `restart`, `status`, `open`,
  `set-port`, `setup`, `service`).
- `ujianq-cli.exe` — build console untuk CLI/otomasi.

Paket portable membawa penanda `portable.mode`: data selalu di `<folder>\data` dan
path absolut di `.env` disinkronkan ulang saat start, sehingga folder dapat dipindahkan
atau dijalankan dari perangkat eksternal walau huruf drive berubah.

Mode hybrid berdasarkan `<dataDir>\config\ujianq.json`:

- `"mode": "portable"` (default installer per pengguna & zip): menjalankan/menghentikan proses lokal
  (PostgreSQL via `pg_ctl`, Redis, server, worker) dengan graceful shutdown dan PID file di `<dataDir>\run`.
- `"mode": "service"` (opsional, butuh Administrator): mengontrol 4 Windows Service
  `UjianQPostgres`, `UjianQRedis`, `UjianQServer`, `UjianQWorker`.

Konfigurasi runtime dibuat otomatis di `<dataDir>\config\.env` (secret acak) dan
`<dataDir>\config\ujianq.json` (mode, port aplikasi, port PostgreSQL, port Redis).
Perintah penting:

```text
ujianq-cli.exe setup [--app-dir <dir>] [--data-dir <dir>] [--port 8123] [--mode portable|service] [--service]
ujianq-cli.exe start | stop | restart | status
ujianq-cli.exe set-port 8123
ujianq-cli.exe service install | uninstall | start | stop | restart | status
```

### Frontend dilayani backend Go (`APP_FE_PATH`)

Backend dapat menyajikan halaman admin sekaligus API dari satu port:

- `APP_FE_PATH=<path ke folder hasil build frontend>` (contoh `fe/build`).
  Jika kosong (default production Docker/nginx), backend hanya melayani API.
- `APP_ASSETS_PATH=<folder uploads>` — aset unggahan tetap dilayani lewat `/assets/`.
- Handler static ada di `be/internal/app/spa.go`: fallback SPA ke `index.html`,
  cache header mengikuti `nginx.conf` (`service-worker.js`/`manifest.json` no-store,
  asset hashed immutable), `/api/*` yang tidak dikenal mengembalikan 404 JSON,
  dan CSP untuk halaman admin.

Installer dan portable mengisi `APP_FE_PATH` otomatis ke folder `fe` di dalam paket.

### Deploy hosting (tanpa build ulang)

Ekstrak `UjianQ-Hosting-<versi>.zip`, lalu ikuti `README-DEPLOY.md` di dalam paket:

```bash
cp deploy/.env.example .env    # isi secret
docker compose -f deploy/compose.yaml --env-file .env up -d --build
```

## Git

Repository Git diinisialisasi di root (bukan nested), dan file yang tidak perlu dipush ditangani oleh `.gitignore` root.
