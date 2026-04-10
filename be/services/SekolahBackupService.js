const archiver = require('archiver');
const { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, copyFileSync, readdirSync, statSync } = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const unzipper = require('unzipper');

const SekolahBackupRepository = require('../repositories/SekolahBackupRepository');
const db = require('../configs/Database.js');
const Sekolah = require('../models/SekolahModel.js');
const { encrypt, decrypt } = require('../utils/Crypto.js');
const {
  assertSekolahStorageQuota,
  getDirSizeSafe,
  getFileSizeSafe,
  getSekolahStorageUsedBytes,
  isWithin,
  syncSekolahStorageUsedBytes
} = require('../utils/StorageUsage.js');

const repo = new SekolahBackupRepository(db, Sekolah);

/* ───── constants ───── */

const ALL_SECTIONS = ['sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'];

const ALLOWED_CONFLICT_TABLES = new Set([
  'users', 'mapels', 'pesertas', 'soal_kategories', 'soals',
  'soal_items', 'jadwal_kategories', 'jadwals', 'peserta_logins', 'peserta_tests'
]);

/* ───── pure helpers ───── */

function getBaseAssetsPaths() {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  }
  return { basePath, assetsBase: path.resolve(basePath, 'assets') };
}

function resolveTargetSekolahId({ paramId, sekolahId }) {
  if (paramId) return String(paramId);
  return String(sekolahId);
}

function parseInclude(raw) {
  const value = raw == null ? '' : String(raw);
  const parts = value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return new Set(ALL_SECTIONS);
  const normalized = new Set();
  for (const p of parts) {
    if (ALL_SECTIONS.includes(p)) normalized.add(p);
  }
  return normalized.size ? normalized : new Set(ALL_SECTIONS);
}

function shouldIncludePivot(include, a, b) {
  return include.has(a) && include.has(b);
}

function parseBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'y';
}

function readIds(rows, key = 'id') {
  return Array.isArray(rows) ? rows.map((r) => String(r?.[key] ?? '')).filter(Boolean) : [];
}

function normalizeDateValue(v) {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!s) return v;
  if (!s.includes('T')) return v;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return v;
  return d;
}

function normalizeRowsDates(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const dateKeys = new Set(['createdAt', 'updatedAt', 'start', 'end']);
  return rows.map((r) => {
    if (!r || typeof r !== 'object') return r;
    const out = { ...r };
    for (const k of Object.keys(out)) {
      if (dateKeys.has(k) || k.endsWith('At') || k === 'start' || k === 'end') {
        out[k] = normalizeDateValue(out[k]);
      }
    }
    return out;
  });
}

function rewriteSekolahIdInTables(backup, targetSekolahId, include) {
  if (!backup || !backup.tables) return backup;
  const out = { ...backup, tables: { ...backup.tables } };
  const rewrite = (rows) => {
    if (!Array.isArray(rows) || !rows.length) return rows;
    return rows.map((r) => {
      if (!r || typeof r !== 'object') return r;
      if (!Object.prototype.hasOwnProperty.call(r, 'sekolahId')) return r;
      return { ...r, sekolahId: targetSekolahId };
    });
  };
  if (include.has('users')) out.tables.users = rewrite(out.tables.users);
  if (include.has('mapel')) out.tables.mapels = rewrite(out.tables.mapels);
  if (include.has('peserta')) out.tables.pesertas = rewrite(out.tables.pesertas);
  if (include.has('soal')) out.tables.soal_kategories = rewrite(out.tables.soal_kategories);
  if (include.has('jadwal')) out.tables.jadwal_kategories = rewrite(out.tables.jadwal_kategories);
  out.meta = { ...(out.meta || {}), sourceSekolahId: String(backup?.meta?.sekolahId ?? ''), sekolahId: String(targetSekolahId) };
  return out;
}

function copyDirRecursive(srcDir, destDir) {
  const srcStat = statSync(srcDir);
  if (!srcStat.isDirectory()) throw new Error('Sumber assets tidak valid');
  mkdirSync(destDir, { recursive: true });
  const entries = readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(src, dest);
    } else if (entry.isFile()) {
      mkdirSync(path.dirname(dest), { recursive: true });
      copyFileSync(src, dest);
    }
  }
}

/* ───── async helpers ───── */

async function buildBackupPayload(sekolahId, include) {
  const sekolah = await repo.findSekolahByPk(sekolahId);
  if (!sekolah) throw new Error('Data sekolah tidak ditemukan');

  // Phase 1: independent base-table fetches in parallel
  const [userRows, mapelRows, pesertaRowsRaw, soalKategoriRows, soalRows, jadwalKategoriRows] = await Promise.all([
    include.has('users') ? repo.fetchUsersBySekolah(sekolahId) : [],
    include.has('mapel') ? repo.fetchMapelsBySekolah(sekolahId) : [],
    include.has('peserta') ? repo.fetchPesertasBySekolah(sekolahId) : [],
    include.has('soal') ? repo.fetchSoalKategoriesBySekolah(sekolahId) : [],
    include.has('soal') ? repo.fetchSoalsBySekolah(sekolahId) : [],
    include.has('jadwal') ? repo.fetchJadwalKategoriesBySekolah(sekolahId) : []
  ]);

  const pesertaRows = pesertaRowsRaw.map(r => {
    const decrypted = r.password_plain ? decrypt(r.password_plain) : null;
    return {
      ...r,
      password_plain: decrypted !== null ? decrypted : r.password_plain
    };
  });

  // Derive IDs for phase-2 queries
  const soalIds = include.has('soal') ? readIds(soalRows) : [];
  const jadwalKategoriIds = include.has('jadwal') ? readIds(jadwalKategoriRows) : [];
  const pesertaIds = include.has('peserta') ? readIds(pesertaRows) : [];
  const userIds = include.has('users') ? readIds(userRows) : [];
  const mapelIds = include.has('mapel') ? readIds(mapelRows) : [];
  const soalKategoriIds = include.has('soal') ? readIds(soalKategoriRows) : [];

  // Phase 2: dependent queries (need IDs from phase 1)
  const [soalItemRows, jadwalRows, loginRows] = await Promise.all([
    include.has('soal') && soalIds.length ? repo.fetchSoalItemsBySoalIds(soalIds) : [],
    include.has('jadwal') && jadwalKategoriIds.length ? repo.fetchJadwalsByKategoriIds(jadwalKategoriIds) : [],
    include.has('history') && pesertaIds.length ? repo.fetchPesertaLoginsByPesertaIds(pesertaIds) : []
  ]);

  const jadwalIds = include.has('jadwal') ? readIds(jadwalRows) : [];
  const loginIds = include.has('history') ? readIds(loginRows) : [];

  // Phase 3: queries needing jadwalIds and loginIds
  const [testRows, userMapelRows, userJadwalRows, jadwalKategoriSoalKategoriRows, jadwalSoalRows, jadwalPesertaRows] = await Promise.all([
    include.has('history') && loginIds.length ? repo.fetchPesertaTestsByLoginIds(loginIds) : [],
    shouldIncludePivot(include, 'users', 'mapel') && userIds.length && mapelIds.length
      ? repo.fetchUserMapel(userIds, mapelIds) : [],
    shouldIncludePivot(include, 'users', 'jadwal') && userIds.length && jadwalIds.length
      ? repo.fetchUserJadwal(userIds, jadwalIds) : [],
    shouldIncludePivot(include, 'jadwal', 'soal') && jadwalKategoriIds.length && soalKategoriIds.length
      ? repo.fetchJadwalKategoriSoalKategori(jadwalKategoriIds, soalKategoriIds) : [],
    shouldIncludePivot(include, 'jadwal', 'soal') && jadwalIds.length && soalIds.length
      ? repo.fetchJadwalSoal(jadwalIds, soalIds) : [],
    shouldIncludePivot(include, 'jadwal', 'peserta') && jadwalIds.length && pesertaIds.length
      ? repo.fetchJadwalPeserta(jadwalIds, pesertaIds) : []
  ]);

  return {
    meta: {
      version: 1,
      createdAt: new Date().toISOString(),
      sekolahId: String(sekolahId),
      include: Array.from(include)
    },
    sekolah: {
      id: sekolah.id,
      name: sekolah.name,
      opt: sekolah.opt,
      maxStorageBytes: sekolah.maxStorageBytes
    },
    assets: {
      kopPath: include.has('assets') && typeof sekolah.opt?.kop === 'string' ? sekolah.opt.kop : null,
      soalIds: include.has('assets') ? soalIds : []
    },
    tables: {
      users: userRows,
      mapels: mapelRows,
      pesertas: pesertaRows,
      soal_kategories: soalKategoriRows,
      soals: soalRows,
      soal_items: soalItemRows,
      jadwal_kategories: jadwalKategoriRows,
      jadwals: jadwalRows,
      peserta_logins: loginRows,
      peserta_tests: testRows,
      user_mapel: userMapelRows,
      user_jadwal: userJadwalRows,
      jadwalkategori_soalkategori: jadwalKategoriSoalKategoriRows,
      jadwal_soal: jadwalSoalRows,
      jadwal_peserta: jadwalPesertaRows
    }
  };
}

async function calcExtractedAssetsBytes(tmpDir, backup) {
  const assetsDir = path.resolve(tmpDir, 'assets');
  if (!existsSync(assetsDir)) return 0;
  let total = 0;
  if (backup?.assets?.kopPath && typeof backup.assets.kopPath === 'string' && backup.assets.kopPath.startsWith('/assets/kop/')) {
    const rel = backup.assets.kopPath.replace(/^\//, '');
    const full = path.resolve(tmpDir, rel);
    if (existsSync(full)) total += await getFileSizeSafe(full);
  }
  if (Array.isArray(backup?.assets?.soalIds)) {
    const dirSizes = await Promise.all(
      backup.assets.soalIds.map((sid) => {
        const dir = path.resolve(assetsDir, String(sid));
        return existsSync(dir) ? getDirSizeSafe(dir) : 0;
      })
    );
    total += dirSizes.reduce((sum, s) => sum + s, 0);
  }
  return total;
}

const MAX_EXTRACT_BYTES = 1024 * 1024 * 1024; // 1 GB limit

async function safeExtractZipBuffer(zipBuffer, tmpDir) {
  await new Promise((resolve, reject) => {
    const writes = [];
    let totalBytes = 0;
    let aborted = false;
    const stream = Readable.from(zipBuffer)
      .pipe(unzipper.Parse())
      .on('entry', (entry) => {
        if (aborted) { entry.autodrain(); return; }
        const rel = String(entry.path || '');
        const target = path.resolve(tmpDir, rel);
        if (!isWithin(tmpDir, target)) { entry.autodrain(); return; }
        if (entry.type === 'Directory') { mkdirSync(target, { recursive: true }); entry.autodrain(); return; }
        mkdirSync(path.dirname(target), { recursive: true });
        const out = createWriteStream(target);
        writes.push(new Promise((r, j) => { out.on('close', r); out.on('finish', r); out.on('error', j); }));
        entry.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_EXTRACT_BYTES) {
            aborted = true;
            entry.destroy();
            out.destroy();
            stream.destroy(new Error('Zip extraction exceeds maximum size limit'));
          }
        });
        entry.pipe(out);
      })
      .on('error', reject)
      .on('close', () => { Promise.all(writes).then(resolve).catch(reject); })
      .on('finish', () => { Promise.all(writes).then(resolve).catch(reject); });
  });
}

function assertAppendNoAssetConflicts(tmpDir, backup) {
  const { basePath, assetsBase } = getBaseAssetsPaths();
  if (backup?.assets?.kopPath && typeof backup.assets.kopPath === 'string' && backup.assets.kopPath.startsWith('/assets/kop/')) {
    const rel = backup.assets.kopPath.replace(/^\//, '');
    const src = path.resolve(tmpDir, rel);
    const dest = path.resolve(basePath, rel);
    if (existsSync(src) && existsSync(dest)) {
      const err = new Error('KOP sekolah sudah ada, gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  }
  if (Array.isArray(backup?.assets?.soalIds)) {
    for (const sid of backup.assets.soalIds) {
      const src = path.resolve(tmpDir, 'assets', String(sid));
      const dest = path.resolve(assetsBase, String(sid));
      if (existsSync(src) && existsSync(dest)) {
        const err = new Error('Assets soal sudah ada, gunakan mode hapus data lama');
        err.status = 406;
        throw err;
      }
    }
  }
}

async function assertAppendNoDbConflicts(backup, tr) {
  const tables = backup?.tables || {};

  const assertNoExistingIds = async (table, rows) => {
    if (!ALLOWED_CONFLICT_TABLES.has(table)) throw new Error('Nama tabel tidak valid: ' + table);
    const ids = readIds(rows);
    if (!ids.length) return;
    const existing = await repo.fetchExistingIds(table, ids, tr);
    if (existing.length) {
      const err = new Error('Data lama bentrok (id sudah ada), gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  };

  await assertNoExistingIds('users', tables.users);
  await assertNoExistingIds('mapels', tables.mapels);
  await assertNoExistingIds('pesertas', tables.pesertas);
  await assertNoExistingIds('soal_kategories', tables.soal_kategories);
  await assertNoExistingIds('soals', tables.soals);
  await assertNoExistingIds('soal_items', tables.soal_items);
  await assertNoExistingIds('jadwal_kategories', tables.jadwal_kategories);
  await assertNoExistingIds('jadwals', tables.jadwals);
  await assertNoExistingIds('peserta_logins', tables.peserta_logins);
  await assertNoExistingIds('peserta_tests', tables.peserta_tests);

  const emails = Array.isArray(tables.users) ? tables.users.map((u) => String(u?.email || '')).filter(Boolean) : [];
  if (emails.length) {
    const existing = await repo.fetchExistingEmails(emails, tr);
    if (existing.length) {
      const err = new Error('Email user bentrok, gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  }

  const usernames = Array.isArray(tables.pesertas) ? tables.pesertas.map((p) => String(p?.username || '')).filter(Boolean) : [];
  if (usernames.length) {
    const existing = await repo.fetchExistingUsernames(usernames, tr);
    if (existing.length) {
      const err = new Error('Username peserta bentrok, gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  }
}

async function deleteExistingSchoolAssets({ kopPath, soalIds }) {
  const { basePath, assetsBase } = getBaseAssetsPaths();
  if (typeof kopPath === 'string' && kopPath.startsWith('/assets/kop/')) {
    const allowedKopBase = path.resolve(assetsBase, 'kop');
    const fullKop = path.resolve(basePath, '.' + kopPath);
    if (isWithin(allowedKopBase, fullKop) && existsSync(fullKop)) {
      rmSync(fullKop, { force: true });
    }
  }
  if (Array.isArray(soalIds)) {
    for (const sid of soalIds) {
      const dir = path.resolve(assetsBase, String(sid));
      if (isWithin(assetsBase, dir) && existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

async function restoreAssets(tmpDir, backup) {
  if (!process.env.APP_ASSETS_PATH) throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  const { basePath, assetsBase } = getBaseAssetsPaths();
  if (backup?.assets?.kopPath && typeof backup.assets.kopPath === 'string' && backup.assets.kopPath.startsWith('/assets/kop/')) {
    const rel = backup.assets.kopPath.replace(/^\//, '');
    const src = path.resolve(tmpDir, rel);
    const dest = path.resolve(basePath, rel);
    if (existsSync(src)) {
      mkdirSync(path.dirname(dest), { recursive: true });
      copyFileSync(src, dest);
    }
  }
  if (Array.isArray(backup?.assets?.soalIds)) {
    for (const sid of backup.assets.soalIds) {
      const srcDir = path.resolve(tmpDir, 'assets', String(sid));
      const destDir = path.resolve(assetsBase, String(sid));
      if (existsSync(srcDir)) copyDirRecursive(srcDir, destDir);
    }
  }
}

/* ═══════════════════════════════════════════════════════════════
   PUBLIC API
   ═══════════════════════════════════════════════════════════════ */

/**
 * Build the backup archive and pipe it to `archive`.
 * Returns the archive stream.
 */
async function backup({ paramId, sekolahId, queryInclude }) {
  const resolvedSekolahId = resolveTargetSekolahId({ paramId, sekolahId });
  const include = parseInclude(queryInclude);
  const backupData = await buildBackupPayload(resolvedSekolahId, include);

  const filename = `backup-${backupData.meta.sekolahId}-${Date.now()}.zip`;

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.append(JSON.stringify(backupData), { name: 'db.json' });

  if (process.env.APP_ASSETS_PATH && include.has('assets')) {
    const { basePath, assetsBase } = getBaseAssetsPaths();
    if (backupData?.assets?.kopPath && typeof backupData.assets.kopPath === 'string' && backupData.assets.kopPath.startsWith('/assets/kop/')) {
      const allowedKopBase = path.resolve(assetsBase, 'kop');
      const fullKop = path.resolve(basePath, '.' + backupData.assets.kopPath);
      if (isWithin(allowedKopBase, fullKop) && existsSync(fullKop)) {
        const rel = backupData.assets.kopPath.replace(/^\//, '');
        archive.file(fullKop, { name: rel });
      }
    }
    if (Array.isArray(backupData?.assets?.soalIds) && include.has('soal')) {
      for (const sid of backupData.assets.soalIds) {
        const dir = path.resolve(assetsBase, String(sid));
        if (isWithin(assetsBase, dir) && existsSync(dir)) {
          archive.directory(dir, `assets/${sid}`);
        }
      }
    }
  }

  return { archive, filename };
}

/**
 * Perform a full restore from a zip upload.
 * Returns { message, status } or { error, status }.
 */
async function restore({ paramId, sekolahId, mode: rawMode, include: rawInclude, allowDifferentSchoolId: rawAllowDiff, backupFile }) {
  let tmpDir = null;
  try {
    const resolvedSekolahId = resolveTargetSekolahId({ paramId, sekolahId });
    const mode = String(rawMode || '').trim();
    const include = parseInclude(rawInclude);
    const allowDifferentSchoolId = parseBool(rawAllowDiff);

    if (!mode || !['replace', 'append'].includes(mode)) {
      return { error: 'Mode restore tidak valid', status: 406 };
    }
    if (!backupFile) {
      return { error: 'File backup tidak ditemukan', status: 406 };
    }

    const zipFile = backupFile;
    tmpDir = path.resolve(os.tmpdir(), `ujianq-restore-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    mkdirSync(tmpDir, { recursive: true });

    await safeExtractZipBuffer(zipFile.data, tmpDir);

    const dbPath = path.resolve(tmpDir, 'db.json');
    if (!existsSync(dbPath)) {
      return { error: 'File db.json tidak ditemukan pada backup', status: 406 };
    }

    const backupRaw = JSON.parse(readFileSync(dbPath, 'utf8'));

    const fromSekolahId = String(backupRaw?.meta?.sekolahId || '');
    const toSekolahId = String(resolvedSekolahId);
    const isDifferentSekolah = fromSekolahId && fromSekolahId !== toSekolahId;
    if (isDifferentSekolah && !allowDifferentSchoolId) {
      return {
        error: 'Backup tidak sesuai sekolah',
        status: 406,
        fromSekolahId,
        toSekolahId
      };
    }

    const backupEffective = isDifferentSekolah
      ? rewriteSekolahIdInTables(backupRaw, toSekolahId, include)
      : backupRaw;

    if (!backupEffective?.tables || typeof backupEffective.tables !== 'object') {
      return { error: 'Format backup tidak valid', status: 406 };
    }

    if (mode === 'replace') {
      const wantsFull = ALL_SECTIONS.every((s) => include.has(s));
      if (!wantsFull) {
        return { error: 'Mode hapus data lama hanya bisa untuk restore semua data. Untuk sebagian data, gunakan mode append.', status: 406 };
      }
    }

    if (mode === 'append' && include.has('assets')) {
      assertAppendNoAssetConflicts(tmpDir, backupEffective);
    }

    const currentUsed = (await getSekolahStorageUsedBytes(resolvedSekolahId)).usedBytes;
    const bytesToRemove = mode === 'replace' ? (Number(currentUsed) || 0) : 0;
    const bytesToAdd = include.has('assets') ? await calcExtractedAssetsBytes(tmpDir, backupEffective) : 0;
    await assertSekolahStorageQuota({ sekolahId: resolvedSekolahId, bytesToAdd, bytesToRemove });

    let oldKopPath = null;
    let oldSoalIds = [];
    if (mode === 'replace') {
      const sekolahBefore = await repo.findSekolahByPk(resolvedSekolahId);
      oldKopPath = sekolahBefore?.opt?.kop ?? null;
      const soalRows = await repo.fetchSoalIdsBySekolah(resolvedSekolahId);
      oldSoalIds = readIds(soalRows);
    }

    const tr = await repo.beginTransaction();
    try {
      if (mode === 'append') {
        await assertAppendNoDbConflicts({
          ...backupEffective,
          tables: {
            users: include.has('users') ? backupEffective.tables.users : [],
            mapels: include.has('mapel') ? backupEffective.tables.mapels : [],
            pesertas: include.has('peserta') ? backupEffective.tables.pesertas : [],
            soal_kategories: include.has('soal') ? backupEffective.tables.soal_kategories : [],
            soals: include.has('soal') ? backupEffective.tables.soals : [],
            soal_items: include.has('soal') ? backupEffective.tables.soal_items : [],
            jadwal_kategories: include.has('jadwal') ? backupEffective.tables.jadwal_kategories : [],
            jadwals: include.has('jadwal') ? backupEffective.tables.jadwals : [],
            peserta_logins: include.has('history') ? backupEffective.tables.peserta_logins : [],
            peserta_tests: include.has('history') ? backupEffective.tables.peserta_tests : []
          }
        }, tr);
      }

      if (mode === 'replace') {
        await repo.deleteExistingSchoolData(resolvedSekolahId, tr);
      }

      const sekolah = await repo.findSekolahByPk(resolvedSekolahId, tr);
      if (!sekolah) {
        await tr.rollback();
        return { error: 'Data sekolah tidak ditemukan', status: 404 };
      }
      if (backupEffective?.sekolah?.name) {
        if (include.has('sekolah')) {
          await repo.updateSekolah(sekolah, { name: backupEffective.sekolah.name, opt: backupEffective.sekolah.opt }, tr);
        }
      }

      const tables = backupEffective.tables;
      if (include.has('users')) await repo.bulkInsertRaw('users', normalizeRowsDates(tables.users), tr);
      if (include.has('mapel')) await repo.bulkInsertRaw('mapels', normalizeRowsDates(tables.mapels), tr);
      if (include.has('peserta')) {
        const pesertasToInsert = normalizeRowsDates(tables.pesertas).map(r => {
          if (!r.password_plain) return r;
          // Try to decrypt: if it succeeds, value is already encrypted
          const decrypted = decrypt(r.password_plain);
          if (decrypted !== null && decrypted !== r.password_plain) return r;
          return {
            ...r,
            password_plain: encrypt(r.password_plain)
          };
        });
        await repo.bulkInsertRaw('pesertas', pesertasToInsert, tr);
      }
      if (include.has('soal')) {
        await repo.bulkInsertRaw('soal_kategories', normalizeRowsDates(tables.soal_kategories), tr);
        await repo.bulkInsertRaw('soals', normalizeRowsDates(tables.soals), tr);
        await repo.bulkInsertRaw('soal_items', normalizeRowsDates(tables.soal_items), tr);
      }
      if (include.has('jadwal')) {
        await repo.bulkInsertRaw('jadwal_kategories', normalizeRowsDates(tables.jadwal_kategories), tr);
        await repo.bulkInsertRaw('jadwals', normalizeRowsDates(tables.jadwals), tr);
      }
      if (include.has('history')) {
        await repo.bulkInsertRaw('peserta_logins', normalizeRowsDates(tables.peserta_logins), tr);
        await repo.bulkInsertRaw('peserta_tests', normalizeRowsDates(tables.peserta_tests), tr);
      }
      if (shouldIncludePivot(include, 'users', 'mapel')) {
        await repo.bulkInsertRaw('user_mapel', normalizeRowsDates(tables.user_mapel), tr);
      }
      if (shouldIncludePivot(include, 'users', 'jadwal')) {
        await repo.bulkInsertRaw('user_jadwal', normalizeRowsDates(tables.user_jadwal), tr);
      }
      if (shouldIncludePivot(include, 'jadwal', 'soal')) {
        await repo.bulkInsertRaw('jadwalkategori_soalkategori', normalizeRowsDates(tables.jadwalkategori_soalkategori), tr);
        await repo.bulkInsertRaw('jadwal_soal', normalizeRowsDates(tables.jadwal_soal), tr);
      }
      if (shouldIncludePivot(include, 'jadwal', 'peserta')) {
        await repo.bulkInsertRaw('jadwal_peserta', normalizeRowsDates(tables.jadwal_peserta), tr);
      }

      await tr.commit();
    } catch (error) {
      await tr.rollback();
      throw error;
    }

    if (mode === 'replace') {
      await deleteExistingSchoolAssets({ kopPath: oldKopPath, soalIds: oldSoalIds });
    }

    if (include.has('assets')) {
      await restoreAssets(tmpDir, backupEffective);
    }
    await syncSekolahStorageUsedBytes(resolvedSekolahId);

    return { message: 'Restore berhasil', status: 201 };
  } catch (error) {
    const status = Number(error?.status) || 500;
    const msg = status >= 500 ? ('Gagal restore: ' + error.message) : error.message;
    return { error: msg, status };
  } finally {
    if (tmpDir && existsSync(tmpDir)) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

/* ───── exported for testing ───── */

module.exports = {
  backup,
  restore,
  // exported for unit testing internal helpers
  _parseInclude: parseInclude,
  _parseBool: parseBool,
  _readIds: readIds,
  _normalizeRowsDates: normalizeRowsDates,
  _rewriteSekolahIdInTables: rewriteSekolahIdInTables,
  _resolveTargetSekolahId: ({ paramId, sekolahId }) => resolveTargetSekolahId({ paramId, sekolahId }),
  _shouldIncludePivot: shouldIncludePivot,
  _ALL_SECTIONS: ALL_SECTIONS
};
