-- Query-path and write-amplification cleanup for the Go/PostgreSQL backend.
-- pg_trgm is trusted in supported PostgreSQL versions and can be installed by
-- the database owner. GIN trigram indexes accelerate leading-wildcard ILIKE.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Drop indexes that duplicate a primary/unique key or are a prefix of another
-- retained composite index. All names come from 001_init.sql.
DROP INDEX IF EXISTS users_sekolah_id;
DROP INDEX IF EXISTS mapels_sekolah_id;
DROP INDEX IF EXISTS soal_kategories_sekolah_id;
DROP INDEX IF EXISTS soals_soal_kategory_id;
DROP INDEX IF EXISTS soal_items_soal_id;
DROP INDEX IF EXISTS jadwal_kategories_sekolah_id;
DROP INDEX IF EXISTS jadwals_jadwal_kategory_id;
DROP INDEX IF EXISTS uniq_jadwal_peserta_jadwal_peserta;
DROP INDEX IF EXISTS jadwal_peserta_jadwal_id;
DROP INDEX IF EXISTS uniq_jadwal_soal_jadwal_soal;
DROP INDEX IF EXISTS jadwal_soal_jadwal_id;
DROP INDEX IF EXISTS pesertas_sekolah_id;
DROP INDEX IF EXISTS peserta_logins_jadwal_id;
DROP INDEX IF EXISTS peserta_tests_peserta_login_id;

-- Search text columns that use `ILIKE '%term%'` in the API. Expression indexes
-- match the COALESCE predicates already used by handlers.
CREATE INDEX idx_users_name_trgm ON users USING gin (name gin_trgm_ops);
CREATE INDEX idx_users_email_trgm ON users USING gin (COALESCE(email, '') gin_trgm_ops);
CREATE INDEX idx_mapels_name_trgm ON mapels USING gin (name gin_trgm_ops);
CREATE INDEX idx_mapels_desc_trgm ON mapels USING gin (COALESCE("desc", '') gin_trgm_ops);
CREATE INDEX idx_soals_name_trgm ON soals USING gin (name gin_trgm_ops);
CREATE INDEX idx_soals_desc_trgm ON soals USING gin (COALESCE("desc", '') gin_trgm_ops);
CREATE INDEX idx_soal_kategories_name_trgm ON soal_kategories USING gin (name gin_trgm_ops);
CREATE INDEX idx_soal_kategories_desc_trgm ON soal_kategories USING gin (COALESCE("desc", '') gin_trgm_ops);
CREATE INDEX idx_jadwal_kategories_name_trgm ON jadwal_kategories USING gin (name gin_trgm_ops);
CREATE INDEX idx_jadwals_name_trgm ON jadwals USING gin (name gin_trgm_ops);
CREATE INDEX idx_jadwals_desc_trgm ON jadwals USING gin (COALESCE("desc", '') gin_trgm_ops);
CREATE INDEX idx_pesertas_name_trgm ON pesertas USING gin (name gin_trgm_ops);
CREATE INDEX idx_pesertas_username_trgm ON pesertas USING gin (username gin_trgm_ops);
CREATE INDEX idx_pesertas_ruang_trgm ON pesertas USING gin (COALESCE(ruang, '') gin_trgm_ops);

-- The abandoned-exam scheduler scans only logins that are still open.
CREATE INDEX idx_peserta_logins_open_start ON peserta_logins (start) WHERE "end" IS NULL;
