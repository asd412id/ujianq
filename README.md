# UjianQ

Monorepo untuk aplikasi ujian:

- `be/` = Backend (Node.js + Express + Sequelize + MariaDB)
- `fe/` = Frontend (React / CRA) + PWA (manifest + service worker)
- `nginx.conf` = Reverse proxy (API) + static hosting build frontend
- `compose.yaml` = Orkestrasi service (db, app, nginx)

## Prasyarat

- Node.js (LTS) + npm
- Docker + Docker Compose (untuk mode production/container)

## Struktur Project

- `be/`
  - `app.js` entrypoint backend
  - `.env.example` contoh environment
- `fe/`
  - `src/` source React
  - `public/manifest.json` metadata PWA
  - `public/service-worker.js` service worker

## Konfigurasi Environment

### Backend (`be`)

- Copy file contoh:
  - `be/.env.example` -> `be/.env`
- Isi variabel sesuai kebutuhan (DB, JWT, dll).

Catatan: backend akan membuat user **SUPERADMIN** pertama otomatis jika tabel user masih kosong.

### Frontend (`fe`)

- Copy file contoh:
  - `fe/.env.example` -> `fe/.env.local` (development)
  - `fe/.env.example` -> `fe/.env.production` (build)

## Menjalankan Secara Lokal (Development)

### Backend

```bash
npm install
npm run dev
```

Jalankan dari folder `be/`.

### Frontend

```bash
npm install
npm start
```

Jalankan dari folder `fe/`.

## Menjalankan Dengan Docker (disarankan untuk production)

### 1) Build frontend

Karena Nginx akan melayani file dari `fe/build`, lakukan build terlebih dahulu:

```bash
npm install
npm run build
```

Jalankan dari folder `fe/`.

### 2) Jalankan stack

Dari root project:

```bash
docker compose -f compose.yaml up -d
```

Akses aplikasi via:

- Frontend (Nginx): `http://localhost:8811/`
- API: `http://localhost:8811/api/v1/`

## PWA

Frontend sudah memiliki:

- `manifest.json`
- `service-worker.js`
- registrasi SW di `fe/src/index.js`

Catatan untuk deploy: server diset agar `service-worker.js` dan `manifest.json` tidak di-cache terlalu lama (supaya update PWA tidak nyangkut).

## Git

Repo Git sudah di-init di root (bukan nested), dan file yang tidak perlu dipush sudah ditangani oleh `.gitignore` di root.
