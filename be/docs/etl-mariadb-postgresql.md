# Runbook ETL MariaDB → PostgreSQL (UjianQ)

Dokumen ini dipakai saat cutover production dari stack lama (Node + MariaDB)
ke stack baru (Go + PostgreSQL). Alat: binary `/app/etl` dari `be/cmd/etl`
(ikut dibangun oleh `be/Dockerfile`).

## Prinsip

- **Target tetap PostgreSQL.** Driver MySQL hanya diimpor `cmd/etl` untuk
  membaca data lama pada saat migrasi. `server` dan `worker` tidak memakainya.
- **Sumber dibaca konsisten.** ETL membuka satu koneksi MariaDB dengan
  `START TRANSACTION WITH CONSISTENT SNAPSHOT` + `REPEATABLE READ`, lalu membaca
  semua tabel dengan urutan primary key yang deterministik.
- **Validasi ketat.** UUID (`CHAR(36)`) dinormalisasi huruf kecil, waktu
  DATETIME sumber ditafsirkan di zona `SRC_DB_TIMEZONE` (default `+08:00`) lalu
  disimpan sebagai `timestamptz`, boolean `0/1` → `boolean`, angka dicek
  rentangnya (`smallint`/`integer`/`bigint`), teks dicek UTF-8 valid + tanpa NUL,
  `varchar(n)` dicek jumlah karakter, dan kolom `NOT NULL` ditolak bila NULL.
  Error menyebut tabel, nomor baris, primary key, dan kolom.
- **Atomik & dapat diulang.** Dalam satu transaksi PostgreSQL: advisory lock,
  `TRUNCATE ... RESTART IDENTITY` 16 tabel, `COPY` per batch, reset semua
  sequence milik tabel (`setval(..., MAX+1, false)`), lalu hitung ulang
  jumlah baris + checksum dari target. Bila ada selisih/error → ROLLBACK, target
  kembali seperti semula. Aman dijalankan ulang (mis. setelah memperbaiki data).
- **Nama constraint tidak ikut disalin.** Skema target hanya dari
  `be/migrations/*.sql`. Dump MariaDB 12.1+ bisa memuat byte `0xFF` pada nama FK
  internal; byte itu tidak dipakai ETL. Bila dump tersebut akan di-restore ke
  MariaDB lain, normalisasi dulu: `perl -0777 -pi -e 's/\xFF/_/g' dump.sql`.

## Prasyarat

- Stack lama (`/opt/stacks/ujianq`, Node + MariaDB) sedang melayani production.
- Repo branch `feat/go-backend-postgres` sudah ada di `/opt/stacks/ujianq-next`
  dengan `.env` baru untuk PostgreSQL (`DB_*`, `POSTGRES_*`, `JWT_SECRET`,
  `ENCRYPTION_KEY`, dll).
- Gambar baru sudah dibangun: `docker compose build app` (Dockerfile kini
  menghasilkan `/app/server`, `/app/worker`, `/app/etl`).
- Ruang disk cukup untuk dump backup + volume PostgreSQL.

Variabel ETL:

| Variabel | Arti |
| --- | --- |
| `SRC_DB_HOST` / `SRC_DB_PORT` | host/port MariaDB sumber (default `127.0.0.1:3306`) |
| `SRC_DB_DATABASE`, `SRC_DB_USERNAME`, `SRC_DB_PASSWORD` | kredensial MariaDB lama (wajib) |
| `SRC_DB_TIMEZONE` | zona DATETIME naive MariaDB (default `+08:00`) |
| `DB_*` | kredensial PostgreSQL target (sama dengan backend) |
| `ETL_BATCH_SIZE` | baris per batch COPY (default `2000`) |

Flag: `-verify-only` (bandingkan tanpa menulis) dan `-batch-size N`.

## 1. Rehearsal di staging

Jalankan prosedur yang sama persis di staging sebelum window production:

```bash
# Dari be/ (atau container app) dengan env DB_* staging + SRC_DB_* hasil restore dump:
go run ./cmd/etl -verify-only   # harus OK bila isi target sudah sama
go run ./cmd/etl                # salin + verifikasi + commit
go run ./cmd/etl -verify-only   # bukti ulang setelah commit
```

Yang harus terlihat di log:

- 16 baris `copy <tabel> rows=... checksum=...`
- `setval peserta_tests_id_seq = MAX(peserta_tests.id) + 1` (sequence lain bila ada)
- `verify <tabel> rows=... checksum=... OK` untuk semua tabel
- `selesai: 16 tabel, <total> baris, checksum cocok, commit`

Setelah itu smoke test API: login admin, login peserta, mulai ujian, autosave,
tunggu worker flush, selesai, lihat nilai. Cek juga `peserta_tests.id` baru
tidak bentrok (`nextval` > id maksimum hasil migrasi).

## 2. Persiapan cutover (sebelum downtime)

```bash
cd /opt/stacks/ujianq-next
cp .env .env.cutover.bak
docker compose build app worker
docker compose up -d db redis        # PostgreSQL + Redis baru; app belum dijalankan
docker compose ps                    # db harus healthy
```

Catat nama container database stack lama dan baru:

```bash
OLD_MDB=$(cd /opt/stacks/ujianq && docker compose ps -q db)
NEW_PG=$(cd /opt/stacks/ujianq-next && docker compose ps -q db)
echo "old mariadb: $OLD_MDB"; echo "new postgres: $NEW_PG"
```

## 3. Window cutover

1. **Hentikan penulis di stack lama** (MariaDB tetap hidup):

   ```bash
   cd /opt/stacks/ujianq
   docker compose stop app worker nginx
   ```

2. **Ambil dump backup rollback** dan pastikan berisi 16 tabel:

   ```bash
   mkdir -p /opt/backups
   TS=$(date +%Y%m%d-%H%M%S)
   docker compose exec -T db sh -c \
     'exec mariadb-dump -uroot -p"$MARIADB_ROOT_PASSWORD" --single-transaction --quick --default-character-set=utf8mb4 --hex-blob "$MARIADB_DATABASE"' \
     > "/opt/backups/ujianq-mariadb-$TS.sql"
   test -s "/opt/backups/ujianq-mariadb-$TS.sql" && grep -c 'CREATE TABLE' "/opt/backups/ujianq-mariadb-$TS.sql"
   ```

3. **Hubungkan MariaDB lama + PostgreSQL baru + container ETL** lewat satu
   network sementara:

   ```bash
   docker network create ujianq_cutover
   docker network connect --alias mariadb-src ujianq_cutover "$OLD_MDB"
   docker network connect --alias postgres-dst ujianq_cutover "$NEW_PG"
   ```

4. **Jalankan ETL** memakai image baru. Kredensial MariaDB lama diambil dari
   `.env` lama tanpa mencetaknya ke layar/log; env PostgreSQL dari `.env` baru.

   ```bash
   cd /opt/stacks/ujianq-next
   APP_IMAGE=$(docker compose config --images app | head -n1)
   (
     set -a; . /opt/stacks/ujianq/.env; set +a
     export SRC_DB_DATABASE="$DB_DATABASE" SRC_DB_USERNAME="$DB_USERNAME" SRC_DB_PASSWORD="$DB_PASSWORD"
     docker run --rm --network ujianq_cutover --env-file .env \
       -e DB_HOST=postgres-dst -e DB_PORT=5432 \
       -e SRC_DB_HOST=mariadb-src -e SRC_DB_PORT=3306 -e SRC_DB_TIMEZONE='+08:00' \
       -e SRC_DB_DATABASE -e SRC_DB_USERNAME -e SRC_DB_PASSWORD \
       --entrypoint /app/etl "$APP_IMAGE" 2>&1 | tee "/opt/backups/etl-$TS.log"
   )
   ```

   ETL menjalankan migrasi skema target, menyalin semua tabel, dan baru
   COMMIT setelah checksum cocok. Bila gagal, target di-ROLLBACK; perbaiki
   penyebab (pesan error menyebut tabel/baris/PK/kolom) lalu ulangi perintah.

5. **Verifikasi ulang tanpa menulis**: jalankan perintah yang sama, tambahkan
   `-verify-only` setelah `--entrypoint /app/etl` (sebelum `$APP_IMAGE`).
   Semua tabel harus `OK`.

6. **Dekomisioning sumber sementara & nyalakan stack baru:**

   ```bash
   cd /opt/stacks/ujianq-next
   docker compose up -d        # fe_build, app (4 replika), worker, nginx
   docker compose ps           # semua healthy
   ```

   Smoke test: buka aplikasi lewat nginx, login admin + peserta, mulai ujian,
   jawab/autosave, tunggu flush worker, selesai, cek nilai.

7. **Bersih-bersih setelah yakin:** hentikan stack lama
   (`cd /opt/stacks/ujianq && docker compose down` **tanpa `-v`** agar volume
   MariaDB lama tetap utuh), lalu `docker network rm ujianq_cutover`. Jangan
   hapus volume lama/dump sampai masa tenang selesai.

## 4. Rollback ke stack lama

Selama cutover, MariaDB lama tidak diubah sama sekali (hanya dihentikan dan
di-dump), jadi rollback tidak perlu restore dump:

```bash
cd /opt/stacks/ujianq-next && docker compose down    # JANGAN pakai -v; volume PG baru disimpan
cd /opt/stacks/ujianq && docker compose up -d         # Node + MariaDB lama kembali melayani
```

Konsekuensi: jawaban/ujian yang sempat ditulis di PostgreSQL baru setelah
cutover tidak ada di MariaDB. Bila perlu, ekspor dari volume PostgreSQL baru
sebelum membuangnya. Rollback hanya bersih untuk data sebelum cutover; karena
itu lakukan smoke test segera dan putuskan rollback sebelum jam ujian berjalan.

## 5. Catatan pemeriksaan

- Jumlah baris + checksum dihitung dari data yang sudah ditransformasi di Go,
  diurutkan menurut primary key (UUID di MariaDB diurutkan dengan `LOWER()`
  agar sama dengan urutan `uuid` PostgreSQL). Perbedaan satu nilai/urutan
  membatalkan transaksi.
- `peserta_tests.id` memakai identity; ETL menyetel semua sequence yang dimiliki
  kolom tabel di schema aktif ke `MAX(kolom)+1` dengan `is_called=false`, jadi
  `nextval` berikutnya tidak bentrok. Tabel kosong disetel ke `1`.
- Kolom teks besar (`text`, `options`, `corrects`, `relations`, `labels`,
  `assets`, `answer`, `jawaban`) dibaca apa adanya; tidak ada sanitasi diam-diam.
  Byte UTF-8 tidak valid / NUL menggagalkan migrasi dengan lokasi tepat.
- ETL tidak menyalin nama constraint/index. Skema target selalu dari
  `be/migrations` (termasuk `002_optimize_indexes.sql`); dump MariaDB 12.1+
  yang memuat `0xFF` di nama FK internal dinormalisasi ke `_` hanya jika dump
  itu di-restore ke MariaDB lain.
