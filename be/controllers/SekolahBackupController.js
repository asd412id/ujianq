const archiver = require('archiver');
const { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, copyFileSync, readdirSync, statSync } = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const unzipper = require('unzipper');
const { QueryTypes } = require('sequelize');
const db = require('../configs/Database.js');
const Sekolah = require('../models/SekolahModel.js');
const { assertSekolahStorageQuota, getDirSizeSafe, getFileSizeSafe, getSekolahStorageUsedBytes, isWithin, syncSekolahStorageUsedBytes } = require('../utils/StorageUsage.js');

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
};

const getBaseAssetsPaths = () => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  }
  return {
    basePath,
    assetsBase: path.resolve(basePath, 'assets')
  };
};

const resolveTargetSekolahId = (req) => {
  if (req.params?.id) {
    return String(req.params.id);
  }
  return String(req.user.sekolahId);
};

const ALL_SECTIONS = ['sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'];

const parseInclude = (raw) => {
  const value = raw == null ? '' : String(raw);
  const parts = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!parts.length) {
    return new Set(ALL_SECTIONS);
  }

  const normalized = new Set();
  for (const p of parts) {
    if (ALL_SECTIONS.includes(p)) {
      normalized.add(p);
    }
  }
  return normalized.size ? normalized : new Set(ALL_SECTIONS);
};

const shouldIncludePivot = (include, a, b) => {
  return include.has(a) && include.has(b);
};

const normalizeDateValue = (v) => {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!s) return v;
  if (!s.includes('T')) return v;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return v;
  return d;
};

const normalizeRowsDates = (rows) => {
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
};

const parseBool = (v) => {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'y';
};

const rewriteSekolahIdInTables = (backup, targetSekolahId, include) => {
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
};

const readIds = (rows, key = 'id') => {
  return Array.isArray(rows) ? rows.map((r) => String(r?.[key] ?? '')).filter(Boolean) : [];
};

const copyDirRecursive = (srcDir, destDir) => {
  const srcStat = statSync(srcDir);
  if (!srcStat.isDirectory()) {
    throw new Error('Sumber assets tidak valid');
  }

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
};

const buildBackupPayload = async (sekolahId, include) => {
  const sekolah = await Sekolah.findByPk(sekolahId);
  if (!sekolah) {
    throw new Error('Data sekolah tidak ditemukan');
  }

  const userRows = include.has('users') ? await db.query('SELECT * FROM users WHERE sekolahId = :sekolahId', {
    replacements: { sekolahId },
    type: QueryTypes.SELECT
  }) : [];
  const mapelRows = include.has('mapel') ? await db.query('SELECT * FROM mapels WHERE sekolahId = :sekolahId', {
    replacements: { sekolahId },
    type: QueryTypes.SELECT
  }) : [];
  const pesertaRows = include.has('peserta') ? await db.query('SELECT * FROM pesertas WHERE sekolahId = :sekolahId', {
    replacements: { sekolahId },
    type: QueryTypes.SELECT
  }) : [];

  const soalKategoriRows = include.has('soal') ? await db.query('SELECT * FROM soal_kategories WHERE sekolahId = :sekolahId', {
    replacements: { sekolahId },
    type: QueryTypes.SELECT
  }) : [];
  const soalRows = include.has('soal') ? await db.query(
    'SELECT s.* FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    {
      replacements: { sekolahId },
      type: QueryTypes.SELECT
    }
  ) : [];
  const soalIds = include.has('soal') ? readIds(soalRows) : [];
  const soalItemRows = include.has('soal') && soalIds.length
    ? await db.query('SELECT * FROM soal_items WHERE soalId IN (:soalIds)', {
      replacements: { soalIds },
      type: QueryTypes.SELECT
    })
    : [];

  const jadwalKategoriRows = include.has('jadwal') ? await db.query('SELECT * FROM jadwal_kategories WHERE sekolahId = :sekolahId', {
    replacements: { sekolahId },
    type: QueryTypes.SELECT
  }) : [];
  const jadwalKategoriIds = include.has('jadwal') ? readIds(jadwalKategoriRows) : [];
  const jadwalRows = include.has('jadwal') && jadwalKategoriIds.length
    ? await db.query('SELECT * FROM jadwals WHERE jadwalKategoryId IN (:jkids)', {
      replacements: { jkids: jadwalKategoriIds },
      type: QueryTypes.SELECT
    })
    : [];
  const jadwalIds = include.has('jadwal') ? readIds(jadwalRows) : [];

  const pesertaIds = include.has('peserta') ? readIds(pesertaRows) : [];
  const loginRows = include.has('history') && pesertaIds.length
    ? await db.query('SELECT * FROM peserta_logins WHERE pesertaId IN (:pids)', {
      replacements: { pids: pesertaIds },
      type: QueryTypes.SELECT
    })
    : [];
  const loginIds = include.has('history') ? readIds(loginRows) : [];
  const testRows = include.has('history') && loginIds.length
    ? await db.query('SELECT * FROM peserta_tests WHERE pesertaLoginId IN (:lids)', {
      replacements: { lids: loginIds },
      type: QueryTypes.SELECT
    })
    : [];

  const userIds = include.has('users') ? readIds(userRows) : [];
  const mapelIds = include.has('mapel') ? readIds(mapelRows) : [];

  const userMapelRows = shouldIncludePivot(include, 'users', 'mapel') && userIds.length && mapelIds.length
    ? await db.query('SELECT * FROM user_mapel WHERE userId IN (:uids) OR mapelId IN (:mids)', {
      replacements: { uids: userIds, mids: mapelIds },
      type: QueryTypes.SELECT
    })
    : [];

  const userJadwalRows = shouldIncludePivot(include, 'users', 'jadwal') && userIds.length && jadwalIds.length
    ? await db.query('SELECT * FROM user_jadwal WHERE userId IN (:uids) OR jadwalId IN (:jids)', {
      replacements: { uids: userIds, jids: jadwalIds },
      type: QueryTypes.SELECT
    })
    : [];

  const soalKategoriIds = include.has('soal') ? readIds(soalKategoriRows) : [];
  const jadwalKategoriSoalKategoriRows = shouldIncludePivot(include, 'jadwal', 'soal') && jadwalKategoriIds.length && soalKategoriIds.length
    ? await db.query('SELECT * FROM jadwalkategori_soalkategori WHERE jadwalKategoryId IN (:jkids) OR soalKategoryId IN (:skids)', {
      replacements: { jkids: jadwalKategoriIds, skids: soalKategoriIds },
      type: QueryTypes.SELECT
    })
    : [];

  const jadwalSoalRows = shouldIncludePivot(include, 'jadwal', 'soal') && jadwalIds.length && soalIds.length
    ? await db.query('SELECT * FROM jadwal_soal WHERE jadwalId IN (:jids) OR soalId IN (:sids)', {
      replacements: { jids: jadwalIds, sids: soalIds },
      type: QueryTypes.SELECT
    })
    : [];

  const jadwalPesertaRows = shouldIncludePivot(include, 'jadwal', 'peserta') && jadwalIds.length && pesertaIds.length
    ? await db.query('SELECT * FROM jadwal_peserta WHERE jadwalId IN (:jids) OR pesertaId IN (:pids)', {
      replacements: { jids: jadwalIds, pids: pesertaIds },
      type: QueryTypes.SELECT
    })
    : [];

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
};

const calcExtractedAssetsBytes = (tmpDir, backup) => {
  const assetsDir = path.resolve(tmpDir, 'assets');
  if (!existsSync(assetsDir)) return 0;

  let total = 0;

  if (backup?.assets?.kopPath && typeof backup.assets.kopPath === 'string' && backup.assets.kopPath.startsWith('/assets/kop/')) {
    const rel = backup.assets.kopPath.replace(/^\//, '');
    const full = path.resolve(tmpDir, rel);
    if (existsSync(full)) {
      total += getFileSizeSafe(full);
    }
  }

  if (Array.isArray(backup?.assets?.soalIds)) {
    for (const sid of backup.assets.soalIds) {
      const dir = path.resolve(assetsDir, String(sid));
      if (existsSync(dir)) {
        total += getDirSizeSafe(dir);
      }
    }
  }

  return total;
};

const safeExtractZipBuffer = async (zipBuffer, tmpDir) => {
  await new Promise((resolve, reject) => {
    const writes = [];
    Readable.from(zipBuffer)
      .pipe(unzipper.Parse())
      .on('entry', (entry) => {
        const rel = String(entry.path || '');
        const target = path.resolve(tmpDir, rel);

        if (!isWithin(tmpDir, target)) {
          entry.autodrain();
          return;
        }

        if (entry.type === 'Directory') {
          mkdirSync(target, { recursive: true });
          entry.autodrain();
          return;
        }

        mkdirSync(path.dirname(target), { recursive: true });
        const out = createWriteStream(target);
        writes.push(new Promise((r, j) => {
          out.on('close', r);
          out.on('finish', r);
          out.on('error', j);
        }));
        entry.pipe(out);
      })
      .on('error', reject)
      .on('close', () => {
        Promise.all(writes).then(resolve).catch(reject);
      })
      .on('finish', () => {
        Promise.all(writes).then(resolve).catch(reject);
      });
  });
};

const assertAppendNoAssetConflicts = (tmpDir, backup) => {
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
};

const assertAppendNoDbConflicts = async (backup, tr) => {
  const tables = backup?.tables || {};

  const ALLOWED_TABLES = new Set([
    'users', 'mapels', 'pesertas', 'soal_kategories', 'soals',
    'soal_items', 'jadwal_kategories', 'jadwals', 'peserta_logins', 'peserta_tests'
  ]);
  const assertNoExistingIds = async (table, rows) => {
    if (!ALLOWED_TABLES.has(table)) {
      throw new Error('Nama tabel tidak valid: ' + table);
    }
    const ids = readIds(rows);
    if (!ids.length) return;
    const existing = await db.query(`SELECT id FROM ${table} WHERE id IN (:ids)`, {
      replacements: { ids },
      type: QueryTypes.SELECT,
      transaction: tr
    });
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
    const existing = await db.query('SELECT email FROM users WHERE email IN (:emails)', {
      replacements: { emails },
      type: QueryTypes.SELECT,
      transaction: tr
    });
    if (existing.length) {
      const err = new Error('Email user bentrok, gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  }

  const usernames = Array.isArray(tables.pesertas) ? tables.pesertas.map((p) => String(p?.username || '')).filter(Boolean) : [];
  if (usernames.length) {
    const existing = await db.query('SELECT username FROM pesertas WHERE username IN (:usernames)', {
      replacements: { usernames },
      type: QueryTypes.SELECT,
      transaction: tr
    });
    if (existing.length) {
      const err = new Error('Username peserta bentrok, gunakan mode hapus data lama');
      err.status = 406;
      throw err;
    }
  }
};

const deleteExistingSchoolData = async (sekolahId, tr) => {
  const t = { transaction: tr };

  const soalRowsBefore = await db.query(
    'SELECT s.id FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, type: QueryTypes.SELECT, ...t }
  );
  const soalIdsBefore = readIds(soalRowsBefore);

  await db.query(
    'DELETE pt FROM peserta_tests pt INNER JOIN peserta_logins pl ON pl.id = pt.pesertaLoginId INNER JOIN pesertas p ON p.id = pl.pesertaId WHERE p.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE pl FROM peserta_logins pl INNER JOIN pesertas p ON p.id = pl.pesertaId WHERE p.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE jp FROM jadwal_peserta jp INNER JOIN pesertas p ON p.id = jp.pesertaId WHERE p.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE jp FROM jadwal_peserta jp INNER JOIN jadwals j ON j.id = jp.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE js FROM jadwal_soal js INNER JOIN jadwals j ON j.id = js.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE js FROM jadwal_soal js INNER JOIN soals s ON s.id = js.soalId INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE um FROM user_mapel um INNER JOIN users u ON u.id = um.userId WHERE u.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE um FROM user_mapel um INNER JOIN mapels m ON m.id = um.mapelId WHERE m.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE uj FROM user_jadwal uj INNER JOIN users u ON u.id = uj.userId WHERE u.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE uj FROM user_jadwal uj INNER JOIN jadwals j ON j.id = uj.jadwalId INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE jksk FROM jadwalkategori_soalkategori jksk INNER JOIN jadwal_kategories jk ON jk.id = jksk.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE jksk FROM jadwalkategori_soalkategori jksk INNER JOIN soal_kategories sk ON sk.id = jksk.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );

  await db.query(
    'DELETE si FROM soal_items si INNER JOIN soals s ON s.id = si.soalId INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query(
    'DELETE s FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query('DELETE FROM soal_kategories WHERE sekolahId = :sekolahId', { replacements: { sekolahId }, ...t });

  await db.query('DELETE FROM mapels WHERE sekolahId = :sekolahId', { replacements: { sekolahId }, ...t });
  await db.query('DELETE FROM pesertas WHERE sekolahId = :sekolahId', { replacements: { sekolahId }, ...t });
  await db.query('DELETE FROM users WHERE sekolahId = :sekolahId', { replacements: { sekolahId }, ...t });

  await db.query(
    'DELETE j FROM jadwals j INNER JOIN jadwal_kategories jk ON jk.id = j.jadwalKategoryId WHERE jk.sekolahId = :sekolahId',
    { replacements: { sekolahId }, ...t }
  );
  await db.query('DELETE FROM jadwal_kategories WHERE sekolahId = :sekolahId', { replacements: { sekolahId }, ...t });

  return soalIdsBefore;
};

const deleteExistingSchoolAssets = async ({ kopPath, soalIds }) => {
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
};

const bulkInsertIfAny = async (table, rows, tr) => {
  if (!Array.isArray(rows) || !rows.length) return;
  const qi = db.getQueryInterface();
  await qi.bulkInsert(table, rows, { transaction: tr });
};

const restoreAssets = async (tmpDir, backup) => {
  if (!process.env.APP_ASSETS_PATH) {
    throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  }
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
      if (existsSync(srcDir)) {
        copyDirRecursive(srcDir, destDir);
      }
    }
  }
};

module.exports.backup = async (req, res) => {
  try {
    const sekolahId = resolveTargetSekolahId(req);

    const include = parseInclude(req.query?.include);
    const backup = await buildBackupPayload(sekolahId, include);

    const filename = `backup-${backup.meta.sekolahId}-${Date.now()}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', (err) => {
      try {
        res.status(500).end(err.message);
      } catch {
        void err;
      }
    });

    archive.pipe(res);
    archive.append(JSON.stringify(backup), { name: 'db.json' });

    if (process.env.APP_ASSETS_PATH && include.has('assets')) {
      const { basePath, assetsBase } = getBaseAssetsPaths();

      if (backup?.assets?.kopPath && typeof backup.assets.kopPath === 'string' && backup.assets.kopPath.startsWith('/assets/kop/')) {
        const allowedKopBase = path.resolve(assetsBase, 'kop');
        const fullKop = path.resolve(basePath, '.' + backup.assets.kopPath);
        if (isWithin(allowedKopBase, fullKop) && existsSync(fullKop)) {
          const rel = backup.assets.kopPath.replace(/^\//, '');
          archive.file(fullKop, { name: rel });
        }
      }

      if (Array.isArray(backup?.assets?.soalIds) && include.has('soal')) {
        for (const sid of backup.assets.soalIds) {
          const dir = path.resolve(assetsBase, String(sid));
          if (isWithin(assetsBase, dir) && existsSync(dir)) {
            archive.directory(dir, `assets/${sid}`);
          }
        }
      }
    }

    await archive.finalize();
  } catch (error) {
    return sendStatus(res, 500, 'Gagal membuat backup: ' + error.message);
  }
};

module.exports.restore = async (req, res) => {
  let tmpDir = null;
  try {
    const sekolahId = resolveTargetSekolahId(req);
    const mode = String(req.body?.mode || '').trim();

    const include = parseInclude(req.body?.include);
    const allowDifferentSchoolId = parseBool(req.body?.allowDifferentSchoolId);

    if (!mode || !['replace', 'append'].includes(mode)) {
      return sendStatus(res, 406, 'Mode restore tidak valid');
    }

    if (!req.files || !req.files.backup) {
      return sendStatus(res, 406, 'File backup tidak ditemukan');
    }

    const zipFile = req.files.backup;
    tmpDir = path.resolve(os.tmpdir(), `ujianq-restore-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    mkdirSync(tmpDir, { recursive: true });

    await safeExtractZipBuffer(zipFile.data, tmpDir);

    const dbPath = path.resolve(tmpDir, 'db.json');
    if (!existsSync(dbPath)) {
      return sendStatus(res, 406, 'File db.json tidak ditemukan pada backup');
    }

    const backup = JSON.parse(readFileSync(dbPath, 'utf8'));

    const fromSekolahId = String(backup?.meta?.sekolahId || '');
    const toSekolahId = String(sekolahId);
    const isDifferentSekolah = fromSekolahId && fromSekolahId !== toSekolahId;
    if (isDifferentSekolah && !allowDifferentSchoolId) {
      return res.status(406).json({
        message: 'Backup tidak sesuai sekolah',
        fromSekolahId,
        toSekolahId
      });
    }

    const backupEffective = isDifferentSekolah
      ? rewriteSekolahIdInTables(backup, toSekolahId, include)
      : backup;

    if (!backupEffective?.tables || typeof backupEffective.tables !== 'object') {
      return sendStatus(res, 406, 'Format backup tidak valid');
    }

    if (mode === 'replace') {
      const wantsFull = ALL_SECTIONS.every((s) => include.has(s));
      if (!wantsFull) {
        return sendStatus(res, 406, 'Mode hapus data lama hanya bisa untuk restore semua data. Untuk sebagian data, gunakan mode append.');
      }
    }

    if ((mode === 'append' || isDifferentSekolah) && include.has('assets')) {
      assertAppendNoAssetConflicts(tmpDir, backupEffective);
    }

    const currentUsed = (await getSekolahStorageUsedBytes(sekolahId)).usedBytes;
    const bytesToRemove = mode === 'replace' ? (Number(currentUsed) || 0) : 0;
    const bytesToAdd = include.has('assets') ? calcExtractedAssetsBytes(tmpDir, backupEffective) : 0;
    await assertSekolahStorageQuota({ sekolahId, bytesToAdd, bytesToRemove });

    let oldKopPath = null;
    let oldSoalIds = [];
    if (mode === 'replace') {
      const sekolahBefore = await Sekolah.findByPk(sekolahId);
      oldKopPath = sekolahBefore?.opt?.kop ?? null;
      oldSoalIds = await db.query(
        'SELECT s.id FROM soals s INNER JOIN soal_kategories sk ON sk.id = s.soalKategoryId WHERE sk.sekolahId = :sekolahId',
        { replacements: { sekolahId }, type: QueryTypes.SELECT }
      );
      oldSoalIds = readIds(oldSoalIds);
    }

    const tr = await db.transaction();
    try {
      if (mode === 'append' || isDifferentSekolah) {
        await assertAppendNoDbConflicts({ ...backupEffective, tables: {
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
        } }, tr);
      }

      if (mode === 'replace') {
        await deleteExistingSchoolData(sekolahId, tr);
      }

      const sekolah = await Sekolah.findByPk(sekolahId, { transaction: tr });
      if (!sekolah) {
        await tr.rollback();
        return sendStatus(res, 404, 'Data sekolah tidak ditemukan');
      }
      if (backupEffective?.sekolah?.name) {
        if (include.has('sekolah')) {
          await sekolah.update({ name: backupEffective.sekolah.name, opt: backupEffective.sekolah.opt }, { transaction: tr });
        }
      }

      const tables = backupEffective.tables;
      if (include.has('users')) await bulkInsertIfAny('users', normalizeRowsDates(tables.users), tr);
      if (include.has('mapel')) await bulkInsertIfAny('mapels', normalizeRowsDates(tables.mapels), tr);
      if (include.has('peserta')) await bulkInsertIfAny('pesertas', normalizeRowsDates(tables.pesertas), tr);
      if (include.has('soal')) {
        await bulkInsertIfAny('soal_kategories', normalizeRowsDates(tables.soal_kategories), tr);
        await bulkInsertIfAny('soals', normalizeRowsDates(tables.soals), tr);
        await bulkInsertIfAny('soal_items', normalizeRowsDates(tables.soal_items), tr);
      }
      if (include.has('jadwal')) {
        await bulkInsertIfAny('jadwal_kategories', normalizeRowsDates(tables.jadwal_kategories), tr);
        await bulkInsertIfAny('jadwals', normalizeRowsDates(tables.jadwals), tr);
      }
      if (include.has('history')) {
        await bulkInsertIfAny('peserta_logins', normalizeRowsDates(tables.peserta_logins), tr);
        await bulkInsertIfAny('peserta_tests', normalizeRowsDates(tables.peserta_tests), tr);
      }

      if (shouldIncludePivot(include, 'users', 'mapel')) {
        await bulkInsertIfAny('user_mapel', normalizeRowsDates(tables.user_mapel), tr);
      }
      if (shouldIncludePivot(include, 'users', 'jadwal')) {
        await bulkInsertIfAny('user_jadwal', normalizeRowsDates(tables.user_jadwal), tr);
      }
      if (shouldIncludePivot(include, 'jadwal', 'soal')) {
        await bulkInsertIfAny('jadwalkategori_soalkategori', normalizeRowsDates(tables.jadwalkategori_soalkategori), tr);
        await bulkInsertIfAny('jadwal_soal', normalizeRowsDates(tables.jadwal_soal), tr);
      }
      if (shouldIncludePivot(include, 'jadwal', 'peserta')) {
        await bulkInsertIfAny('jadwal_peserta', normalizeRowsDates(tables.jadwal_peserta), tr);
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
    await syncSekolahStorageUsedBytes(sekolahId);

    return sendStatus(res, 201, 'Restore berhasil');
  } catch (error) {
    const status = Number(error?.status) || 500;
    const msg = status >= 500 ? ('Gagal restore: ' + error.message) : error.message;
    return sendStatus(res, status, msg);
  } finally {
    if (tmpDir && existsSync(tmpDir)) {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }
};
