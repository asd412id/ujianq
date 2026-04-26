const SoalItemRepository = require('../repositories/SoalItemRepository');
const SoalItem = require('../models/SoalItemModel');
const { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } = require('fs');
const path = require('path');
const { sanitizeRichHtml, sanitizePlainText } = require('../utils/SanitizeHtml');
const { Op } = require('sequelize');
const { assertSekolahStorageQuota, applySekolahStorageDelta, syncSekolahStorageUsedBytes, getFileSizeSafe, getDirSizeSafe } = require('../utils/StorageUsage');

const repo = new SoalItemRepository(SoalItem);

// ---------------------------------------------------------------------------
// Private helpers (file I/O + computation)
// ---------------------------------------------------------------------------

const ensureSafeSoalIdSegment = (dir) => {
  const safeDir = String(dir || '').trim();
  if (!safeDir || !/^[a-zA-Z0-9_-]+$/.test(safeDir)) {
    throw new Error('Direktori asset tidak valid');
  }
  return safeDir;
};

/**
 * Validate asset paths and prepare write operations without touching the filesystem.
 * Returns { newAssets, pendingWrites: [{ fullPath, base64Data }] }.
 */
const prepareAssets = (dir, assets) => {
  const safeDir = ensureSafeSoalIdSegment(dir);

  // basePath is only required when writing new files (base64Data present).
  // Resolve lazily so text-only soals (no new uploads) succeed even when
  // APP_ASSETS_PATH is not configured.
  let _basePath = null;
  const getBasePath = () => {
    if (_basePath) return _basePath;
    _basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    if (!_basePath) throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
    return _basePath;
  };

  const resolveSoalAssetPath = (filename) => {
    const bp = getBasePath();
    if (typeof filename !== 'string' || filename.length === 0) {
      throw new Error('Filename asset tidak valid');
    }
    if (filename.includes('\0')) {
      throw new Error('Filename asset tidak valid');
    }

    const expectedPrefix = `/assets/${safeDir}/`;
    if (!filename.startsWith(expectedPrefix)) {
      throw new Error('Asset harus berada di direktori yang benar');
    }

    const allowedBase = path.resolve(bp, 'assets', safeDir);
    const fullPath = path.resolve(bp, '.' + filename);
    if (!fullPath.startsWith(allowedBase + path.sep) && fullPath !== allowedBase) {
      throw new Error('Path asset tidak valid');
    }
    return fullPath;
  };

  const newAssets = [];
  const pendingWrites = [];
  const safeAssets = Array.isArray(assets) ? assets : [];
  if (safeAssets.length) {
    safeAssets.forEach((v) => {
      if (!v || typeof v !== 'object') {
        return;
      }

      const filename = typeof v.filename === 'string' ? v.filename : '';
      const hasBase64Data = Object.prototype.hasOwnProperty.call(v, 'base64Data');

      // Ignore external URL/blob images from editor payload.
      // We only manage files inside /assets/{soalId}/.
      if (!hasBase64Data && !filename.startsWith(`/assets/${safeDir}/`)) {
        return;
      }

      if (hasBase64Data) {
        const bp = getBasePath();
        const fullPath = resolveSoalAssetPath(filename);
        pendingWrites.push({ fullPath, base64Data: v.base64Data, dir: path.resolve(bp, 'assets', safeDir) });
      } else {
        // Validate existing managed asset path before persisting.
        resolveSoalAssetPath(filename);
      }

      newAssets.push({ filename });
    });
  }

  return { newAssets, pendingWrites };
};

/** Flush pending asset writes to disk. */
const flushAssetWrites = (pendingWrites) => {
  if (!pendingWrites.length) return;
  const dirsCreated = new Set();
  const written = [];
  try {
    pendingWrites.forEach(({ fullPath, base64Data, dir }) => {
      if (!dirsCreated.has(dir)) {
        mkdirSync(dir, { recursive: true });
        dirsCreated.add(dir);
      }

      const existedBefore = existsSync(fullPath);
      writeFileSync(fullPath, base64Data, 'base64');
      written.push({ fullPath, existedBefore });
    });
  } catch (error) {
    written.forEach(({ fullPath, existedBefore }) => {
      if (!existedBefore && existsSync(fullPath)) {
        try {
          rmSync(fullPath, { force: true });
        } catch {
          // ignore cleanup failure and rethrow original write error
        }
      }
    });
    throw error;
  }
};

const remapPendingWritesToStaging = (pendingWrites, targetDir, stagingDir) => {
  const safePendingWrites = Array.isArray(pendingWrites) ? pendingWrites : [];
  return safePendingWrites.map((asset) => {
    const currentPath = path.resolve(asset.fullPath);
    if (!currentPath.startsWith(targetDir + path.sep) && currentPath !== targetDir) {
      throw new Error('Path asset tidak valid untuk staging import');
    }
    const relativePath = path.relative(targetDir, currentPath);
    const stagedDir = path.resolve(stagingDir, path.dirname(relativePath));
    const stagedPath = path.resolve(stagingDir, relativePath);
    return {
      ...asset,
      dir: stagedDir,
      fullPath: stagedPath
    };
  });
};

const createImportStagingDir = (assetsBase, soalId) => {
  const safeSoalId = ensureSafeSoalIdSegment(soalId);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return path.resolve(assetsBase, `.tmp-soal-import-${String(safeSoalId)}-${suffix}`);
};

const normalizeWebAssetPath = (filename) => String(filename || '').replace(/\\/g, '/');

const calculateRemovableBytesForUpdate = async ({ soalId, itemId, currentAssets, nextAssets }) => {
  const safeSoalId = ensureSafeSoalIdSegment(soalId);
  const nextSet = new Set(
    (Array.isArray(nextAssets) ? nextAssets : [])
      .map((a) => normalizeWebAssetPath(a?.filename))
      .filter((f) => typeof f === 'string')
  );

  const candidates = (Array.isArray(currentAssets) ? currentAssets : [])
    .map((a) => normalizeWebAssetPath(a?.filename))
    .filter((filename) => filename.startsWith(`/assets/${safeSoalId}/`) && !nextSet.has(filename));

  if (!candidates.length) return 0;

  const rows = await repo.findAll({
    where: { soalId: safeSoalId, id: { [Op.ne]: itemId } },
    attributes: ['assets']
  });

  const referencedByOthers = new Set();
  rows.forEach((row) => {
    const assets = Array.isArray(row?.assets) ? row.assets : [];
    assets.forEach((asset) => {
      const filename = normalizeWebAssetPath(asset?.filename);
      if (filename.startsWith(`/assets/${safeSoalId}/`)) {
        referencedByOthers.add(filename);
      }
    });
  });

  const removable = candidates.filter((filename) => !referencedByOthers.has(filename));
  if (!removable.length) return 0;

  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) return 0;

  const sizes = await Promise.all(removable.map((filename) => getFileSizeSafe(path.resolve(basePath, '.' + filename))));
  return sizes.reduce((sum, size) => sum + size, 0);
};

const calculateIncomingAssetsBytes = (dir, assets) => {
  const safeDir = String(dir || '').trim();
  const safeAssets = Array.isArray(assets) ? assets : [];
  if (!safeDir || !safeAssets.length) {
    return 0;
  }

  let total = 0;
  safeAssets.forEach(v => {
    if (v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, 'base64Data') && typeof v.base64Data === 'string') {
      try {
        total += Buffer.byteLength(v.base64Data, 'base64');
      } catch {
        total += 0;
      }
    }
  });
  return total;
};

const collectReferencedManagedAssets = async (soalId) => {
  const safeSoalId = ensureSafeSoalIdSegment(soalId);
  const prefix = `/assets/${safeSoalId}/`;
  const rows = await repo.findAll({ where: { soalId: safeSoalId }, attributes: ['assets'] });

  const refs = new Set();
  rows.forEach((row) => {
    const assets = Array.isArray(row?.assets) ? row.assets : [];
    assets.forEach((asset) => {
      const filename = normalizeWebAssetPath(asset?.filename);
      if (filename.startsWith(prefix)) {
        refs.add(filename);
      }
    });
  });
  return refs;
};

const pruneOrphanAssetsForSoal = async (soalId, candidateFilenames = []) => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) return { deletedBytes: 0, deletedCount: 0 };

  const safeSoalId = ensureSafeSoalIdSegment(soalId);
  const prefix = `/assets/${safeSoalId}/`;
  const referenced = await collectReferencedManagedAssets(safeSoalId);

  const candidates = Array.from(new Set(
    (Array.isArray(candidateFilenames) ? candidateFilenames : [])
      .map((v) => normalizeWebAssetPath(v))
      .filter((v) => typeof v === 'string' && v.startsWith(prefix))
  ));

  let deletedBytes = 0;
  let deletedCount = 0;

  candidates.forEach((filename) => {
    if (referenced.has(filename)) return;

    const fullPath = path.resolve(basePath, '.' + filename);
    const allowedBase = path.resolve(basePath, 'assets', safeSoalId);
    if (!fullPath.startsWith(allowedBase + path.sep)) return;
    if (!existsSync(fullPath)) return;

    try {
      const size = statSync(fullPath).size || 0;
      rmSync(fullPath, { force: true });
      deletedBytes += size;
      deletedCount += 1;
    } catch (error) {
      console.error('[SoalItemService] prune orphan asset failed:', fullPath, error.message);
    }
  });

  return { deletedBytes, deletedCount };
};

const sanitizeOptions = (options) => {
  const opts = Array.isArray(options) ? options : [];
  return opts.map((o) => {
    if (!o || typeof o !== 'object') return o;
    if (typeof o.text === 'string') {
      return { ...o, text: sanitizeRichHtml(o.text) };
    }
    return o;
  });
};

const sanitizeRelations = (relations) => {
  const rels = Array.isArray(relations) ? relations : [];
  return rels.map((r) => {
    if (!r || typeof r !== 'object') return r;
    if (typeof r.text === 'string') {
      return { ...r, text: sanitizeRichHtml(r.text) };
    }
    return r;
  });
};

// ---------------------------------------------------------------------------
// Exported service functions
// ---------------------------------------------------------------------------

async function list({ soalId, sekolahId, page, size, search }) {
  return repo.findAllPaginated({ soalId, sekolahId, search, page, size });
}

async function findOne(id, soalId, sekolahId) {
  return repo.findByIdAndSoal(id, soalId, { sekolahId });
}

async function save({ id, soalId, sekolahId, type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer }) {
  if (!type || num === null || num === undefined || !text) {
    return { error: 'Data yang dikirim tidak lengkap', status: 406 };
  }

  let safeSoalId;
  try {
    safeSoalId = ensureSafeSoalIdSegment(soalId);
  } catch {
    return { error: 'Direktori asset tidak valid', status: 406 };
  }

  const safeText = sanitizeRichHtml(text);
  const safeOptions = sanitizeOptions(options);
  const safeRelations = sanitizeRelations(relations);
  const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);

  if (id) {
    // Update path
    const data = await repo.findByIdAndSoal(id, safeSoalId, { sekolahId });
    if (!data) {
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    const removableBytes = await calculateRemovableBytesForUpdate({
      soalId: safeSoalId,
      itemId: id,
      currentAssets: data.assets,
      nextAssets: assets
    });
    const incomingBytes = calculateIncomingAssetsBytes(safeSoalId, assets);
    if (incomingBytes > 0 || removableBytes > 0) {
      await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes, bytesToRemove: removableBytes });
    }
    const { newAssets, pendingWrites } = prepareAssets(safeSoalId, assets);
    await repo.updateByIdAndSoal(id, safeSoalId, {
      type, num, text: safeText, bobot, options: safeOptions, corrects,
      relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer
    });
    // FS writes after successful DB update.
    flushAssetWrites(pendingWrites);
    const candidateDeletes = (Array.isArray(data.assets) ? data.assets : []).map((a) => a?.filename);
    const { deletedBytes } = await pruneOrphanAssetsForSoal(safeSoalId, candidateDeletes);
    const delta = incomingBytes - deletedBytes;
    if (delta) {
      await applySekolahStorageDelta(sekolahId, delta);
    }
  } else {
    // Create path
    const incomingBytes = calculateIncomingAssetsBytes(safeSoalId, assets);
    if (incomingBytes > 0) {
      await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes });
    }
    const { newAssets, pendingWrites } = prepareAssets(safeSoalId, assets);
    await repo.createForSoal({
      type, num, text: safeText, bobot, options: safeOptions, corrects,
      relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId: safeSoalId
    });
    // FS writes after successful DB insert
    flushAssetWrites(pendingWrites);
    if (incomingBytes) {
      await applySekolahStorageDelta(sekolahId, incomingBytes);
    }
  }

  return { message: 'Data berhasil disimpan', status: 201 };
}

async function importExcel({ soals, soalId, sekolahId }) {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    return { error: 'APP_ASSETS_PATH belum dikonfigurasi', status: 500 };
  }

  let safeSoalId;
  try {
    safeSoalId = ensureSafeSoalIdSegment(soalId);
  } catch {
    return { error: 'Direktori asset tidak valid', status: 406 };
  }

  const assetsBase = path.resolve(basePath, 'assets');
  const targetDir = path.resolve(assetsBase, safeSoalId);
  if (!targetDir.startsWith(assetsBase + path.sep)) {
    return { error: 'Direktori asset tidak valid', status: 406 };
  }

  const safeSoals = Array.isArray(soals) ? soals : [];
  const incomingBytes = safeSoals.reduce((acc, s) => {
    return acc + calculateIncomingAssetsBytes(safeSoalId, s?.assets);
  }, 0);
  const removeBytes = existsSync(targetDir) ? await getDirSizeSafe(targetDir) : 0;
  if (incomingBytes > 0) {
    await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes, bytesToRemove: removeBytes });
  }

  // Keep DB + filesystem changes as consistent as possible:
  // - Stage assets first
  // - Swap directory with backup
  // - Commit transaction
  // - Cleanup backup
  const tr = await repo.model.sequelize.transaction();
  const allPendingWrites = [];
  const stagingDir = createImportStagingDir(assetsBase, safeSoalId);
  const backupDir = createImportStagingDir(assetsBase, `${safeSoalId}-backup`);
  let targetMovedToBackup = false;
  let stagingMovedToTarget = false;
  let count = 0;

  try {
    await repo.destroyBySoal(safeSoalId, { transaction: tr });

    for (const item of safeSoals) {
      const { type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer } = item;
      const safeText = sanitizeRichHtml(text);
      const safeOptions = sanitizeOptions(options);
      const safeRelations = sanitizeRelations(relations);
      const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);
      const { newAssets, pendingWrites } = prepareAssets(safeSoalId, assets);
      await repo.createForSoal({
        type, num, text: safeText, bobot, options: safeOptions, corrects,
        relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId: safeSoalId
      }, { transaction: tr });
      allPendingWrites.push(...pendingWrites);
      count++;
    }

    const stagedWrites = remapPendingWritesToStaging(allPendingWrites, targetDir, stagingDir);
    const hasStagedAssets = stagedWrites.length > 0;
    if (hasStagedAssets) {
      if (existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
      flushAssetWrites(stagedWrites);
    }

    if (existsSync(targetDir)) {
      if (existsSync(backupDir)) {
        rmSync(backupDir, { recursive: true, force: true });
      }
      renameSync(targetDir, backupDir);
      targetMovedToBackup = true;
    }

    if (hasStagedAssets) {
      renameSync(stagingDir, targetDir);
      stagingMovedToTarget = true;
    }

    await tr.commit();
  } catch (error) {
    try {
      await tr.rollback();
    } catch {
      // ignore rollback errors
    }

    try {
      if (stagingMovedToTarget && existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true });
      }
      if (targetMovedToBackup && existsSync(backupDir)) {
        renameSync(backupDir, targetDir);
      }
      if (existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
    } catch (restoreError) {
      console.error('[SoalItemService] importExcel restore failed:', restoreError);
    }

    throw error;
  }

  let backupCleanupFailed = false;
  if (existsSync(backupDir)) {
    try {
      rmSync(backupDir, { recursive: true, force: true });
    } catch (error) {
      backupCleanupFailed = true;
      console.error('[SoalItemService] importExcel backup cleanup failed:', error.message);
    }
  }

  if (backupCleanupFailed) {
    await syncSekolahStorageUsedBytes(sekolahId);
  } else {
    const netDelta = incomingBytes - removeBytes;
    if (netDelta) {
      await applySekolahStorageDelta(sekolahId, netDelta);
    }
  }

  return { message: `${count} soal berhasil diimpor`, status: 201 };
}

async function remove(id, soalId, sekolahId) {
  let safeSoalId;
  try {
    safeSoalId = ensureSafeSoalIdSegment(soalId);
  } catch {
    return { error: 'Direktori asset tidak valid', status: 406 };
  }

  const data = await repo.findByIdAndSoal(id, safeSoalId, { sekolahId });
  // DB delete first, then filesystem cleanup
  await repo.destroyByIdAndSoal(id, safeSoalId);

  if (data) {
    const candidateDeletes = (Array.isArray(data.assets) ? data.assets : []).map((a) => a?.filename);
    const { deletedBytes } = await pruneOrphanAssetsForSoal(safeSoalId, candidateDeletes);
    if (deletedBytes > 0) {
      await applySekolahStorageDelta(sekolahId, -deletedBytes);
    }
  }
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, importExcel, remove };
