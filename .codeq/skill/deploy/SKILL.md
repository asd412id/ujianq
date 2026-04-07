---
name: deploy
description: Deploy dan manajemen project UjianQ ke server production via SSH (disdik) dengan Docker Compose
argumentHint: "Jelaskan apa yang ingin dideploy atau dikelola, misal: 'deploy perubahan backend', 'restart nginx', 'cek status server', 'deploy semua', 'rollback', 'cek logs app'"
triggers:
  - "when user mentions deploy"
  - "when user mentions production"
  - "when user mentions server"
  - "when user mentions ssh"
  - "when user mentions docker"
  - "when user mentions restart"
  - "when user mentions logs"
  - "when user mentions upload ke server"
  - "when user mentions push ke server"
userInvocable: true
disableModelInvocation: false
allowedTools:
  - bash
  - read
  - glob
  - grep
  - question
---

# Deploy & Manajemen Server Production — UjianQ

## Informasi Server

| Item | Value |
|------|-------|
| **SSH Alias** | `disdik` |
| **Remote Path** | `/opt/stacks/ujianq` |
| **Git Remote** | `git@github-ujianq:asd412id/ujianq.git` |
| **Deploy Key** | `~/.ssh/ujianq_deploy_key` (di server) |
| **SSH Host Alias** | `github-ujianq` (di server, untuk git) |
| **Orchestration** | Docker Compose (`compose.yaml`) |
| **Platform** | Windows lokal → Linux server |

## Deploy Key & Git Setup

Server sudah dikonfigurasi dengan **deploy key** untuk pull dari GitHub private repo:

- **Deploy key file:** `~/.ssh/ujianq_deploy_key` (ed25519)
- **SSH config alias:** `github-ujianq` di `~/.ssh/config` server — mengarahkan ke `github.com` dengan deploy key ujianq
- **Git repo:** `/opt/stacks/ujianq/.git` — remote `origin` → `git@github-ujianq:asd412id/ujianq.git`
- **Branch:** `master`

> **PENTING:** Server menggunakan SSH host alias `github-ujianq` (bukan `github.com`) agar deploy key ujianq tidak bentrok dengan deploy key repo lain (wacenter).

## Arsitektur Project

```
/opt/stacks/ujianq/
├── .git/                   # Git repo (pull dari GitHub)
├── compose.yaml            # Docker Compose orchestration
├── .env                    # Environment variables (JANGAN dioverwrite sembarangan!)
├── nginx.conf              # Nginx reverse proxy config
├── mariadb.conf.d/
│   └── 99-ujianq.cnf       # MariaDB custom config
├── be/                     # Backend Express.js (Node.js)
│   ├── app.js
│   ├── package.json
│   ├── package-lock.json
│   ├── configs/
│   ├── controllers/
│   ├── middlewares/
│   ├── models/
│   ├── routes/
│   └── utils/
├── fe/                     # Frontend React (CRA + Tailwind)
│   ├── package.json
│   ├── package-lock.json
│   ├── src/
│   ├── public/
│   ├── ckeditor5/
│   ├── tailwind.config.js
│   └── postcss.config.js
└── uploads/                # User uploads (persistent, git-ignored)
```

## Docker Compose Services

| Service | Image | Replicas | Fungsi |
|---------|-------|----------|--------|
| `db` | mariadb:latest | 1 | Database MariaDB |
| `fe_build` | node:lts-slim | 1 (run once) | Build frontend React → volume `ujianq_fe_build` |
| `app` | node:lts-slim | **4** | Backend Node.js (Express) |
| `nginx` | nginx:latest | 1 | Reverse proxy, serve static FE, proxy API |

**Volumes:** `ujianq_mariadb_data` (DB), `ujianq_fe_build` (FE build output)
**Networks:** `db_net` (internal, DB↔App), `app_net` (App↔Nginx)
**Port:** `NGINX_PORT` (default 8811) → container port 80

## Alur Kerja Deploy

### PENTING — Aturan Wajib

1. **SELALU cek status server SEBELUM deploy** — pastikan services running dan healthy
2. **JANGAN PERNAH overwrite file `.env` di server** — file ini berisi secrets production
3. **Gunakan `git pull` untuk update kode** — pastikan semua perubahan sudah di-push ke GitHub dulu
4. **SELALU backup sebelum deploy** jika ada perubahan major (compose.yaml, .env, database config)
5. **Setelah pull, restart/up service yang terdampak berdasarkan file yang berubah**
6. **SELALU verifikasi setelah deploy** — cek status, health, dan logs
7. **Pastikan lokal sudah `git push`** sebelum pull di server

### Step 1: Cek Status Server (WAJIB dilakukan pertama)

```bash
# Cek koneksi SSH
ssh disdik 'echo "Connected OK" && hostname && uptime'

# Cek status Docker Compose
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps'

# Cek health semua services
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps --format "table {{.Name}}\t{{.Status}}\t{{.Ports}}"'

# Cek disk space
ssh disdik 'df -h /opt'

# Cek docker resources
ssh disdik 'docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"'
```

### Step 2: Pastikan Kode Sudah di-Push ke GitHub

Sebelum pull di server, pastikan semua perubahan lokal sudah di-push:

```bash
# Cek status lokal — pastikan clean
git status

# Cek apakah ada commit yang belum di-push
git log origin/master..HEAD --oneline

# Push jika belum
git push origin master
```

### Step 3: Pull Perubahan di Server via Git

```bash
# Cek commit terakhir di server SEBELUM pull (untuk perbandingan)
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -1'

# Pull perubahan terbaru
ssh disdik 'cd /opt/stacks/ujianq && git pull origin master'

# Lihat file apa saja yang berubah (antara commit lama vs baru)
ssh disdik 'cd /opt/stacks/ujianq && git diff --name-only HEAD~1'

# Atau bandingkan dengan commit spesifik (sebelum pull)
ssh disdik 'cd /opt/stacks/ujianq && git diff --name-only <old-commit>..HEAD'
```

**Jika pull gagal karena conflict (file lokal server berubah):**

```bash
# Cek apa yang conflict
ssh disdik 'cd /opt/stacks/ujianq && git status'

# Stash perubahan lokal server, pull, lalu re-apply
ssh disdik 'cd /opt/stacks/ujianq && git stash && git pull origin master && git stash pop'

# ATAU force reset ke remote (HATI-HATI, menghapus perubahan lokal server)
ssh disdik 'cd /opt/stacks/ujianq && git fetch origin && git reset --hard origin/master'
```

**Jika pertama kali pull (repo baru diinit, belum ada history):**

```bash
ssh disdik 'cd /opt/stacks/ujianq && git fetch origin && git reset --hard origin/master'
```

### Step 4: Restart/Recreate Services

Pilih strategi restart berdasarkan file yang berubah dari `git pull`:

#### Perubahan Backend (`be/`)
```bash
# Restart app service (zero-downtime karena 4 replicas, rolling restart)
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart app'

# Jika ada perubahan package.json (dependency baru):
ssh disdik 'cd /opt/stacks/ujianq && docker compose up -d --force-recreate app'
```

#### Perubahan Frontend (`fe/`)
```bash
# Hapus build cache lalu rebuild
ssh disdik 'cd /opt/stacks/ujianq && docker compose run --rm fe_build sh -c "rm -f build/.build_done && npm run build && touch build/.build_done"'

# Jika ada perubahan package.json (dependency baru):
ssh disdik 'cd /opt/stacks/ujianq && docker compose run --rm fe_build sh -c "rm -rf node_modules build/.build_done && npm install --include=dev && npm run build && touch build/.build_done"'

# Restart nginx untuk serve build baru (opsional, biasanya otomatis via volume)
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart nginx'
```

#### Perubahan Nginx Config (`nginx.conf`)
```bash
# Test config dulu sebelum restart
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec nginx nginx -t'

# Jika OK, reload (graceful, tanpa downtime)
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec nginx nginx -s reload'

# Jika gagal reload, restart
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart nginx'
```

#### Perubahan Compose/Config (`compose.yaml`, `mariadb.conf.d/`)
```bash
# Backup dulu
ssh disdik 'cd /opt/stacks/ujianq && cp compose.yaml compose.yaml.bak'

# Recreate services (hanya yang berubah config-nya)
ssh disdik 'cd /opt/stacks/ujianq && docker compose up -d'

# Jika perubahan MariaDB config:
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart db'
```

#### Deploy Semua (Full Deploy)
```bash
# Pull semua perubahan, lalu recreate semua
ssh disdik 'cd /opt/stacks/ujianq && git pull origin master && docker compose down && docker compose up -d'
```

### Step 5: Verifikasi (WAJIB setelah deploy)

```bash
# Cek semua services running & healthy
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps'

# Cek logs untuk error (tail 50 baris terakhir)
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs --tail=50 app'
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs --tail=50 nginx'

# Quick health check via HTTP
ssh disdik 'curl -sf http://localhost:8811/ > /dev/null && echo "Frontend OK" || echo "Frontend FAIL"'
ssh disdik 'curl -sf http://localhost:8811/api/v1/ > /dev/null && echo "Backend OK" || echo "Backend FAIL"'

# Konfirmasi commit yang aktif di server
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -3'
```

## Perintah Manajemen Server

### Git Status & Comparison

```bash
# Cek commit aktif di server
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -5'

# Bandingkan server vs remote (tanpa pull)
ssh disdik 'cd /opt/stacks/ujianq && git fetch origin && git log --oneline HEAD..origin/master'

# Cek apakah ada perubahan lokal di server (seharusnya tidak ada)
ssh disdik 'cd /opt/stacks/ujianq && git status'

# Lihat diff antara server dan remote
ssh disdik 'cd /opt/stacks/ujianq && git fetch origin && git diff --stat HEAD..origin/master'
```

### Rollback

```bash
# Rollback ke commit sebelumnya
ssh disdik 'cd /opt/stacks/ujianq && git log --oneline -10'  # cari commit yang diinginkan
ssh disdik 'cd /opt/stacks/ujianq && git reset --hard <commit-hash>'

# Rollback 1 commit
ssh disdik 'cd /opt/stacks/ujianq && git reset --hard HEAD~1'

# Setelah rollback, restart services yang terdampak (lihat Decision Tree)
```

### Monitoring & Logs

```bash
# Live logs semua services
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs -f --tail=100'

# Live logs service tertentu
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs -f --tail=100 app'
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs -f --tail=100 nginx'
ssh disdik 'cd /opt/stacks/ujianq && docker compose logs -f --tail=100 db'

# Resource usage
ssh disdik 'docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}"'

# Cek container health detail
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps --format "table {{.Name}}\t{{.Status}}\t{{.Health}}"'
```

### Database Management

```bash
# Masuk ke MariaDB shell
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec db mariadb -u root -p'

# Backup database
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec db mariadb-dump -u root -p"$(grep DB_ROOT_PASSWORD .env | cut -d= -f2)" ujianq > /opt/stacks/ujianq/backup_$(date +%Y%m%d_%H%M%S).sql'

# Cek database size
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec db mariadb -u root -p -e "SELECT table_schema, ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) AS size_mb FROM information_schema.tables WHERE table_schema = \"ujianq\" GROUP BY table_schema;"'
```

### Troubleshooting

```bash
# Cek service yang crash/restart loop
ssh disdik 'cd /opt/stacks/ujianq && docker compose ps -a'

# Inspect container tertentu
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec app sh -c "ls -la /app/be/"'

# Cek environment variables di container
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec app env | sort'

# Masuk ke container (debugging)
ssh disdik -t 'cd /opt/stacks/ujianq && docker compose exec app sh'

# Cek network connectivity antar services
ssh disdik 'cd /opt/stacks/ujianq && docker compose exec app sh -c "node -e \"require('"'"'net'"'"').connect(3306, '"'"'db'"'"').on('"'"'connect'"'"', ()=>{console.log('"'"'DB OK'"'"');process.exit(0)}).on('"'"'error'"'"', (e)=>{console.log('"'"'DB FAIL'"'"',e.message);process.exit(1)})\""'

# Restart single service yang bermasalah
ssh disdik 'cd /opt/stacks/ujianq && docker compose restart <service>'

# Force recreate (jika restart tidak cukup)
ssh disdik 'cd /opt/stacks/ujianq && docker compose up -d --force-recreate <service>'

# Test deploy key connection
ssh disdik 'ssh -T git@github-ujianq 2>&1'
```

### Cleanup & Maintenance

```bash
# Hapus unused Docker resources
ssh disdik 'docker system prune -f'

# Hapus unused images
ssh disdik 'docker image prune -f'

# Cek disk usage Docker
ssh disdik 'docker system df'

# Cek volume sizes
ssh disdik 'docker volume ls'
```

## Decision Tree — Apa yang Harus Di-restart?

```
File yang berubah → Service yang harus di-restart
─────────────────────────────────────────────────
be/**                    → restart app
be/package.json          → force-recreate app (install deps)
fe/src/**                → run fe_build (rebuild) → restart nginx
fe/public/**             → run fe_build (rebuild) → restart nginx
fe/package.json          → force-recreate fe_build (install deps + rebuild)
fe/tailwind.config.js    → run fe_build (rebuild)
fe/postcss.config.js     → run fe_build (rebuild)
nginx.conf               → reload/restart nginx
compose.yaml             → docker compose up -d (recreate changed)
mariadb.conf.d/*         → restart db (HATI-HATI, cek dulu)
.env                     → JANGAN deploy! Edit manual di server
```

## Catatan Penting

- **SSH alias `disdik`** sudah dikonfigurasi di `~/.ssh/config` lokal
- **Deploy key `github-ujianq`** sudah dikonfigurasi di `~/.ssh/config` server — khusus untuk repo ujianq
- **Deploy menggunakan `git pull`** — pastikan selalu `git push` dari lokal sebelum pull di server
- **App replicas = 4** — restart app biasanya zero-downtime (rolling)
- **`fe_build` service** bersifat run-once (`restart: "no"`), hanya jalan saat build
- **Volume `ujianq_fe_build`** di-share antara `fe_build` dan `nginx`
- **File `.env` di server** mengandung secrets production — JANGAN PERNAH overwrite (ada di `.gitignore`)
- **Jika ada perubahan di `package.json`** (FE atau BE), harus install ulang dependencies
- **MariaDB restart** bisa menyebabkan downtime — pastikan backup dulu
- **Selalu cek logs setelah deploy** untuk memastikan tidak ada error
- **Rollback mudah** — cukup `git reset --hard <commit>` lalu restart services
