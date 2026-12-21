-- UjianQ PostgreSQL schema (16 tables).
-- Table creation is ordered so no foreign key references a table that does not
-- exist yet: all FKs are appended as ALTER TABLE statements after the tables.

-- ============================ TABLES ============================

CREATE TABLE sekolahs (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "maxStorageBytes" bigint NOT NULL DEFAULT 0,
  "storageUsedBytes" bigint NOT NULL DEFAULT 0,
  opt text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX sekolahs_name ON sekolahs(name);

CREATE TABLE users (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  email varchar(255) NOT NULL,
  password varchar(255) NOT NULL,
  role varchar(255) NOT NULL DEFAULT 'OPERATOR',
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "sekolahId" uuid DEFAULT NULL,
  PRIMARY KEY (id),
  CONSTRAINT users_email_key UNIQUE (email)
);
CREATE INDEX users_sekolah_id ON users("sekolahId");
CREATE INDEX users_sekolah_id_role_name ON users("sekolahId", role, name);

CREATE TABLE mapels (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "desc" text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "sekolahId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX mapels_sekolah_id ON mapels("sekolahId");
CREATE INDEX mapels_sekolah_id_name ON mapels("sekolahId", name);

CREATE TABLE soal_kategories (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "desc" text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "sekolahId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX soal_kategories_sekolah_id ON soal_kategories("sekolahId");
CREATE INDEX soal_kategories_sekolah_id_created_at ON soal_kategories("sekolahId", "createdAt");
CREATE INDEX soal_kategories_sekolah_id_name ON soal_kategories("sekolahId", name);

CREATE TABLE soals (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "desc" text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "mapelId" uuid DEFAULT NULL,
  "soalKategoryId" uuid DEFAULT NULL,
  "userId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX soals_soal_kategory_id ON soals("soalKategoryId");
CREATE INDEX soals_soal_kategory_id_name ON soals("soalKategoryId", name);
CREATE INDEX soals_mapel_id ON soals("mapelId");
CREATE INDEX soals_user_id ON soals("userId");

CREATE TABLE soal_items (
  id uuid NOT NULL,
  type varchar(3) NOT NULL DEFAULT 'PG',
  num integer NOT NULL DEFAULT 1,
  text text NOT NULL,
  bobot double precision NOT NULL DEFAULT 0,
  options text DEFAULT NULL,
  corrects text DEFAULT NULL,
  relations text DEFAULT NULL,
  labels text DEFAULT NULL,
  assets text DEFAULT NULL,
  shuffle boolean NOT NULL DEFAULT false,
  answer text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "soalId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX soal_items_soal_id ON soal_items("soalId");
CREATE INDEX soal_items_soal_id_num ON soal_items("soalId", num);

CREATE TABLE jadwal_kategories (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "desc" text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "sekolahId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX jadwal_kategories_sekolah_id ON jadwal_kategories("sekolahId");
CREATE INDEX jadwal_kategories_sekolah_id_created_at ON jadwal_kategories("sekolahId", "createdAt");

CREATE TABLE jadwals (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  "desc" text DEFAULT NULL,
  start timestamptz NOT NULL,
  "end" timestamptz NOT NULL,
  duration smallint DEFAULT NULL,
  soal_count smallint DEFAULT NULL,
  shuffle boolean DEFAULT NULL,
  show_score boolean DEFAULT NULL,
  partial_scoring boolean NOT NULL DEFAULT true,
  strict_page boolean DEFAULT NULL,
  active boolean DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "jadwalKategoryId" uuid DEFAULT NULL,
  PRIMARY KEY (id)
);
CREATE INDEX jadwals_jadwal_kategory_id ON jadwals("jadwalKategoryId");
CREATE INDEX jadwals_jadwal_kategory_id_start ON jadwals("jadwalKategoryId", start);
CREATE INDEX jadwals_active_start_end ON jadwals(active, start, "end");

CREATE TABLE jadwal_peserta (
  "jadwalId" uuid NOT NULL,
  "pesertaId" uuid NOT NULL,
  PRIMARY KEY ("jadwalId", "pesertaId")
);
CREATE UNIQUE INDEX uniq_jadwal_peserta_jadwal_peserta ON jadwal_peserta("jadwalId", "pesertaId");
CREATE INDEX jadwal_peserta_jadwal_id ON jadwal_peserta("jadwalId");
CREATE INDEX jadwal_peserta_peserta_id ON jadwal_peserta("pesertaId");

CREATE TABLE jadwal_soal (
  "jadwalId" uuid NOT NULL,
  "soalId" uuid NOT NULL,
  PRIMARY KEY ("jadwalId", "soalId")
);
CREATE UNIQUE INDEX uniq_jadwal_soal_jadwal_soal ON jadwal_soal("jadwalId", "soalId");
CREATE INDEX jadwal_soal_jadwal_id ON jadwal_soal("jadwalId");
CREATE INDEX jadwal_soal_soal_id ON jadwal_soal("soalId");

CREATE TABLE jadwalkategori_soalkategori (
  "soalKategoryId" uuid NOT NULL,
  "jadwalKategoryId" uuid NOT NULL,
  PRIMARY KEY ("soalKategoryId", "jadwalKategoryId")
);
CREATE INDEX jadwalKategoryId ON jadwalkategori_soalkategori("jadwalKategoryId");

CREATE TABLE pesertas (
  id uuid NOT NULL,
  name varchar(255) NOT NULL,
  jk char(1) DEFAULT 'L',
  username varchar(255) NOT NULL,
  password varchar(255) NOT NULL,
  ruang varchar(255) DEFAULT NULL,
  token varchar(255) DEFAULT NULL,
  password_plain text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "sekolahId" uuid DEFAULT NULL,
  PRIMARY KEY (id),
  CONSTRAINT pesertas_username_key UNIQUE (username)
);
CREATE INDEX pesertas_sekolah_id ON pesertas("sekolahId");
CREATE INDEX pesertas_sekolah_id_ruang ON pesertas("sekolahId", ruang);
CREATE INDEX pesertas_sekolah_id_username ON pesertas("sekolahId", username);

CREATE TABLE peserta_logins (
  id uuid NOT NULL,
  start timestamptz DEFAULT NULL,
  "end" timestamptz DEFAULT NULL,
  current_number smallint DEFAULT 0,
  checked boolean DEFAULT false,
  total_bobot double precision NOT NULL DEFAULT 1,
  partial_scoring boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "jadwalId" uuid DEFAULT NULL,
  "pesertaId" uuid DEFAULT NULL,
  PRIMARY KEY (id),
  CONSTRAINT uniq_peserta_logins_jadwal_peserta UNIQUE ("jadwalId", "pesertaId")
);
CREATE INDEX peserta_logins_peserta_id_end ON peserta_logins("pesertaId", "end");
CREATE INDEX peserta_logins_peserta_id_start ON peserta_logins("pesertaId", start);
CREATE INDEX peserta_logins_jadwal_id ON peserta_logins("jadwalId");

CREATE TABLE peserta_tests (
  id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  type varchar(3) NOT NULL DEFAULT 'PG',
  num integer NOT NULL DEFAULT 1,
  text text NOT NULL,
  bobot double precision NOT NULL DEFAULT 0,
  nilai double precision NOT NULL DEFAULT 0,
  options text DEFAULT NULL,
  corrects text DEFAULT NULL,
  relations text DEFAULT NULL,
  labels text DEFAULT NULL,
  answer text DEFAULT NULL,
  jawaban text DEFAULT NULL,
  "createdAt" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL,
  "pesertaLoginId" uuid DEFAULT NULL,
  "soalItemId" uuid DEFAULT NULL
);
CREATE INDEX peserta_tests_peserta_login_id ON peserta_tests("pesertaLoginId");
CREATE INDEX peserta_tests_peserta_login_id_num ON peserta_tests("pesertaLoginId", num);
CREATE INDEX peserta_tests_soal_item_id ON peserta_tests("soalItemId");

CREATE TABLE user_jadwal (
  "userId" uuid NOT NULL,
  "jadwalId" uuid NOT NULL,
  PRIMARY KEY ("userId", "jadwalId")
);
CREATE INDEX jadwalId ON user_jadwal("jadwalId");

CREATE TABLE user_mapel (
  "userId" uuid NOT NULL,
  "mapelId" uuid NOT NULL,
  PRIMARY KEY ("userId", "mapelId")
);
CREATE INDEX mapelId ON user_mapel("mapelId");

-- ====================== FOREIGN KEYS =======================

ALTER TABLE users
  ADD CONSTRAINT users_sekolahId_fkey FOREIGN KEY ("sekolahId") REFERENCES sekolahs(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE mapels
  ADD CONSTRAINT mapels_sekolahId_fkey FOREIGN KEY ("sekolahId") REFERENCES sekolahs(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE soal_kategories
  ADD CONSTRAINT soal_kategories_sekolahId_fkey FOREIGN KEY ("sekolahId") REFERENCES sekolahs(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE soals
  ADD CONSTRAINT soals_mapelId_fkey FOREIGN KEY ("mapelId") REFERENCES mapels(id) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT soals_soalKategoryId_fkey FOREIGN KEY ("soalKategoryId") REFERENCES soal_kategories(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT soals_userId_fkey FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE soal_items
  ADD CONSTRAINT soal_items_soalId_fkey FOREIGN KEY ("soalId") REFERENCES soals(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE jadwal_kategories
  ADD CONSTRAINT jadwal_kategories_sekolahId_fkey FOREIGN KEY ("sekolahId") REFERENCES sekolahs(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE jadwals
  ADD CONSTRAINT jadwals_jadwalKategoryId_fkey FOREIGN KEY ("jadwalKategoryId") REFERENCES jadwal_kategories(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE jadwal_peserta
  ADD CONSTRAINT jadwal_peserta_jadwalId_fkey FOREIGN KEY ("jadwalId") REFERENCES jadwals(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT jadwal_peserta_pesertaId_fkey FOREIGN KEY ("pesertaId") REFERENCES pesertas(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE jadwal_soal
  ADD CONSTRAINT jadwal_soal_jadwalId_fkey FOREIGN KEY ("jadwalId") REFERENCES jadwals(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT jadwal_soal_soalId_fkey FOREIGN KEY ("soalId") REFERENCES soals(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE jadwalkategori_soalkategori
  ADD CONSTRAINT jadwalkategori_soalkategori_soalKategoryId_fkey FOREIGN KEY ("soalKategoryId") REFERENCES soal_kategories(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT jadwalkategori_soalkategori_jadwalKategoryId_fkey FOREIGN KEY ("jadwalKategoryId") REFERENCES jadwal_kategories(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE pesertas
  ADD CONSTRAINT pesertas_sekolahId_fkey FOREIGN KEY ("sekolahId") REFERENCES sekolahs(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE peserta_logins
  ADD CONSTRAINT peserta_logins_jadwalId_fkey FOREIGN KEY ("jadwalId") REFERENCES jadwals(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT peserta_logins_pesertaId_fkey FOREIGN KEY ("pesertaId") REFERENCES pesertas(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE peserta_tests
  ADD CONSTRAINT peserta_tests_pesertaLoginId_fkey FOREIGN KEY ("pesertaLoginId") REFERENCES peserta_logins(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT peserta_tests_soalItemId_fkey FOREIGN KEY ("soalItemId") REFERENCES soal_items(id) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE user_jadwal
  ADD CONSTRAINT user_jadwal_userId_fkey FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT user_jadwal_jadwalId_fkey FOREIGN KEY ("jadwalId") REFERENCES jadwals(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE user_mapel
  ADD CONSTRAINT user_mapel_userId_fkey FOREIGN KEY ("userId") REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT user_mapel_mapelId_fkey FOREIGN KEY ("mapelId") REFERENCES mapels(id) ON DELETE CASCADE ON UPDATE CASCADE;
