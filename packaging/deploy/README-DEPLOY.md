# UjianQ - Deploy ke Hosting (Docker Compose)

Paket ini berisi UjianQ yang sudah **ter-build** (binary Go Linux + hasil build frontend),
sehingga hosting tidak perlu Go maupun Node.

## Isi paket

```
source/                  Source code UjianQ lengkap
built/
  server-linux-amd64    Binary API
  worker-linux-amd64    Binary worker latar belakang
  etl-linux-amd64       Binary ETL MariaDB -> PostgreSQL (opsional)
  fe-build/              Hasil build frontend (React CRA)
deploy/
  compose.yaml           Orkestrasi db, redis, app, worker, nginx
  Dockerfile.server     Image backend prebuilt
  Dockerfile.fe         Image frontend prebuilt
  docker-entrypoint.sh
  nginx.conf
  nginx-security-headers.conf
  .env.example
README-DEPLOY.md        Dokumen ini
```

## Prasyarat hosting

- Docker Engine 24+ dan Docker Compose v2
- Port publik untuk nginx (default 8123) dapat diakses

## Langkah deploy

1. Upload dan ekstrak paket di hosting, lalu masuk ke foldernya:

   ```bash
   unzip UjianQ-Hosting-<versi>.zip
   cd UjianQ-Hosting-<versi>
   ```

2. Siapkan konfigurasi:

   ```bash
   cp deploy/.env.example .env
   ```

   Isi minimal: `DB_PASSWORD`, `JWT_SECRET`, `ENCRYPTION_KEY`, `REDIS_PASSWORD`,
   `SUPERADMIN_PASSWORD` (contoh generate: `openssl rand -hex 32`).

3. Bangun image (hanya memasang binary & file, tanpa compile Go/Node) dan jalankan:

   ```bash
   docker compose -f deploy/compose.yaml --env-file .env up -d --build
   ```

4. Buka `http://<host>:8123/` dan login:

   - Email: `superadmin@ujianq.local`
   - Password: `Admin123!` (atau sesuai `SUPERADMIN_PASSWORD`)

5. Cek status:

   ```bash
   docker compose -f deploy/compose.yaml ps
   docker compose -f deploy/compose.yaml logs --tail=50 app
   ```

## Catatan

- Migrasi database berjalan otomatis saat `app` pertama kali start.
- Data persisten: volume `ujianq_postgres_data`, `ujianq_redis_data`, dan folder `./uploads`.
- Frontend dilayani nginx dari `/app/fe/build` pada image `Dockerfile.fe`.
- Untuk menggunakan nginx dari image bawaan dengan konfigurasi `nginx.conf` repo,
  volume `deploy/nginx.conf` dipasang sebagai template `/etc/nginx/templates/default.conf.template`.
- Port publik diatur lewat `NGINX_PORT` (default 8123) di `.env`.
- `/api/v1/check` dapat dipakai untuk health check.

## Alternatif: deploy tanpa Docker

Binary `built/*-linux-amd64` dapat dijalankan langsung di Linux:

```bash
./built/server-linux-amd64     # dengan env APP_PORT, DB_*, REDIS_*, JWT_SECRET, ...
./built/worker-linux-amd64
```

Gunakan `deploy/nginx.conf` untuk menyajikan `built/fe-build` dan mem-proxy `/api/v1`.
Frontend statis juga dapat dilayani langsung oleh backend dengan mengisi
`APP_FE_PATH=/path/ke/fe-build` (satu port melayani UI + API).
