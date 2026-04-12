const SoalItemRepository = require('../repositories/SoalItemRepository');
const SoalItem = require('../models/SoalItemModel');
const { existsSync, mkdirSync, rmSync, writeFileSync } = require('fs');
const path = require('path');
const { sanitizeRichHtml, sanitizePlainText } = require('../utils/SanitizeHtml');
const { assertSekolahStorageQuota, applySekolahStorageDelta, getFileSizeSafe, getDirSizeSafe } = require('../utils/StorageUsage');

const repo = new SoalItemRepository(SoalItem);

// ---------------------------------------------------------------------------
// Private helpers (file I/O + computation)
// ---------------------------------------------------------------------------

/**
 * Validate asset paths and prepare write operations without touching the filesystem.
 * Returns { newAssets, pendingWrites: [{ fullPath, base64Data }] }.
 */
const prepareAssets = (dir, assets) => {
  const safeDir = String(dir || '').trim();
  if (!safeDir) {
    throw new Error('Direktori asset tidak valid');
  }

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
    safeAssets.forEach(v => {
      if (Object.prototype.hasOwnProperty.call(v, 'base64Data')) {
        const bp = getBasePath();
        const fullPath = resolveSoalAssetPath(v.filename);
        pendingWrites.push({ fullPath, base64Data: v.base64Data, dir: path.resolve(bp, 'assets', safeDir) });
      }
      newAssets.push({ filename: v.filename });
    });
  }

  return { newAssets, pendingWrites };
};

/** Flush pending asset writes to disk. */
const flushAssetWrites = (pendingWrites) => {
  if (!pendingWrites.length) return;
  const dirsCreated = new Set();
  pendingWrites.forEach(({ fullPath, base64Data, dir }) => {
    if (!dirsCreated.has(dir)) {
      mkdirSync(dir, { recursive: true });
      dirsCreated.add(dir);
    }
    writeFileSync(fullPath, base64Data, 'base64');
  });
};

const calculateRemovedAssetsBytes = async (currentAssets, nextAssets) => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    return 0;
  }

  const allowedBase = path.resolve(basePath, 'assets');

  const keep = new Set(
    (Array.isArray(nextAssets) ? nextAssets : [])
      .map((a) => a?.filename)
      .filter((f) => typeof f === 'string')
  );

  const items = (Array.isArray(currentAssets) ? currentAssets : []).filter((a) => {
    const filename = a?.filename;
    if (typeof filename !== 'string') return false;
    if (keep.has(filename)) return false;
    if (!filename.startsWith('/assets/')) return false;
    const fullPath = path.resolve(basePath, '.' + filename);
    if (!fullPath.startsWith(allowedBase + path.sep) && fullPath !== allowedBase) return false;
    if (!existsSync(fullPath)) return false;
    return true;
  });

  const sizes = await Promise.all(
    items.map((a) => getFileSizeSafe(path.resolve(basePath, '.' + a.filename)))
  );
  return sizes.reduce((sum, s) => sum + s, 0);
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

const deleteAssets = (assets, dassets) => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    return;
  }

  const safeDasssets = Array.isArray(dassets) ? dassets : [];
  const safeAssets = Array.isArray(assets) ? assets : [];

  const resolveAssetPath = (filename) => {
    if (typeof filename !== 'string' || filename.length === 0) {
      return null;
    }
    if (!filename.startsWith('/assets/')) {
      return null;
    }
    const allowedBase = path.resolve(basePath, 'assets');
    const fullPath = path.resolve(basePath, '.' + filename);
    if (!fullPath.startsWith(allowedBase + path.sep) && fullPath !== allowedBase) {
      return null;
    }
    return fullPath;
  };

  safeDasssets.forEach(v => {
    let skip = false;
    safeAssets.forEach(vv => {
      if (skip) {
        return;
      }

      if (v.filename === vv.filename) {
        skip = true;
        return;
      }
    });
    if (!skip) {
      try {
        const fullPath = resolveAssetPath(v.filename);
        if (fullPath && existsSync(fullPath)) rmSync(fullPath);
      } catch (e) {
        console.error('[SoalItemService] deleteAssets failed:', v.filename, e.message);
      }
    }
  });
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

  const safeText = sanitizeRichHtml(text);
  const safeOptions = sanitizeOptions(options);
  const safeRelations = sanitizeRelations(relations);
  const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);

  if (id) {
    // Update path
    const data = await repo.findByIdAndSoal(id, soalId, { sekolahId });
    if (!data) {
      return { error: 'Data tidak ditemukan', status: 404 };
    }
    const removedBytes = await calculateRemovedAssetsBytes(data.assets, assets);
    const incomingBytes = calculateIncomingAssetsBytes(soalId, assets);
    if (incomingBytes > 0 || removedBytes > 0) {
      await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes, bytesToRemove: removedBytes });
    }
    const { newAssets, pendingWrites } = prepareAssets(soalId, assets);
    await repo.updateByIdAndSoal(id, soalId, {
      type, num, text: safeText, bobot, options: safeOptions, corrects,
      relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer
    });
    // FS writes after successful DB update — flush new first, then delete old
    flushAssetWrites(pendingWrites);
    deleteAssets(assets, data.assets);
    const delta = incomingBytes - removedBytes;
    if (delta) {
      await applySekolahStorageDelta(sekolahId, delta);
    }
  } else {
    // Create path
    const incomingBytes = calculateIncomingAssetsBytes(soalId, assets);
    if (incomingBytes > 0) {
      await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes });
    }
    const { newAssets, pendingWrites } = prepareAssets(soalId, assets);
    await repo.createForSoal({
      type, num, text: safeText, bobot, options: safeOptions, corrects,
      relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId
    });
    // FS writes after successful DB insert
    flushAssetWrites(pendingWrites);
    if (incomingBytes > 0) {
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

  const assetsBase = path.resolve(basePath, 'assets');
  const targetDir = path.resolve(assetsBase, String(soalId));
  if (!targetDir.startsWith(assetsBase + path.sep) && targetDir !== assetsBase) {
    return { error: 'Direktori asset tidak valid', status: 406 };
  }

  const safeSoals = Array.isArray(soals) ? soals : [];
  const incomingBytes = safeSoals.reduce((acc, s) => {
    return acc + calculateIncomingAssetsBytes(soalId, s?.assets);
  }, 0);
  const removeBytes = existsSync(targetDir) ? await getDirSizeSafe(targetDir) : 0;
  if (incomingBytes > 0) {
    await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes, bytesToRemove: removeBytes });
  }

  // DB operations inside transaction; FS mutations deferred until after commit
  const tr = await repo.model.sequelize.transaction();
  const allPendingWrites = [];
  let count = 0;
  try {
    await repo.destroyBySoal(soalId, { transaction: tr });

    for (const item of safeSoals) {
      const { type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer } = item;
      const safeText = sanitizeRichHtml(text);
      const safeOptions = sanitizeOptions(options);
      const safeRelations = sanitizeRelations(relations);
      const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);
      const { newAssets, pendingWrites } = prepareAssets(soalId, assets);
      await repo.createForSoal({
        type, num, text: safeText, bobot, options: safeOptions, corrects,
        relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId
      }, { transaction: tr });
      allPendingWrites.push(...pendingWrites);
      count++;
    }
    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }

  // FS mutations only after successful DB commit — outside transaction try/catch
  // so a rollback() on an already-committed transaction never fires.
  if (existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  flushAssetWrites(allPendingWrites);

  const netDelta = incomingBytes - removeBytes;
  if (netDelta) {
    await applySekolahStorageDelta(sekolahId, netDelta);
  }

  return { message: `${count} soal berhasil diimpor`, status: 201 };
}

async function remove(id, soalId, sekolahId) {
  const data = await repo.findByIdAndSoal(id, soalId, { sekolahId });
  const oldAssets = data ? data.assets : [];
  const removedBytes = data ? await calculateRemovedAssetsBytes(oldAssets, []) : 0;

  // DB delete first, then filesystem cleanup
  await repo.destroyByIdAndSoal(id, soalId);

  if (data) {
    deleteAssets([], oldAssets);
    if (removedBytes > 0) {
      await applySekolahStorageDelta(sekolahId, -removedBytes);
    }
  }
  return { message: 'Data berhasil dihapus', status: 202 };
}

module.exports = { list, findOne, save, importExcel, remove };
