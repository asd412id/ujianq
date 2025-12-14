const { Op } = require("sequelize");
const SoalItem = require("../models/SoalItemModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const { existsSync, mkdirSync, rmSync, writeFileSync } = require("fs");
const path = require('path');
const { sanitizeRichHtml, sanitizePlainText } = require('../utils/SanitizeHtml.js');
const { assertSekolahStorageQuota, applySekolahStorageDelta, getFileSizeSafe, getDirSizeSafe } = require('../utils/StorageUsage.js');

module.exports.getSoalItems = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await SoalItem.findAndCountAll({
      subQuery: false,
      where: {
        [Op.or]: [
          {
            text: {
              [Op.substring]: safeSearch
            }
          },
          {
            options: {
              [Op.substring]: safeSearch
            }
          },
          {
            labels: {
              [Op.substring]: safeSearch
            }
          }
        ],
        soalId: req.params.soalid
      },
      order: [
        ['num', 'asc']
      ],
      limit: limit,
      offset: offset
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.getSoalItem = async (req, res) => {
  try {
    const data = await SoalItem.findOne({
      where: {
        id: req.params.id,
        soalId: req.params.soalid
      }
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
}

const saveAssets = (dir, assets) => {
  const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
  if (!basePath) {
    throw new Error('APP_ASSETS_PATH belum dikonfigurasi');
  }

  const safeDir = String(dir || '').trim();
  if (!safeDir) {
    throw new Error('Direktori asset tidak valid');
  }

  const resolveSoalAssetPath = (filename) => {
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

    const allowedBase = path.resolve(basePath, 'assets', safeDir);
    const fullPath = path.resolve(basePath, '.' + filename);
    if (!fullPath.startsWith(allowedBase + path.sep) && fullPath !== allowedBase) {
      throw new Error('Path asset tidak valid');
    }
    return fullPath;
  };

  const newAssets = [];
  const safeAssets = Array.isArray(assets) ? assets : [];
  if (safeAssets.length) {
    mkdirSync(path.resolve(basePath, 'assets', safeDir), { recursive: true });
    safeAssets.forEach(v => {
      if (Object.prototype.hasOwnProperty.call(v, 'base64Data')) {
        const fullPath = resolveSoalAssetPath(v.filename);
        writeFileSync(fullPath, v.base64Data, 'base64');
      }
      newAssets.push({ filename: v.filename });
    });
  }

  return newAssets;
}

const calculateRemovedAssetsBytes = (currentAssets, nextAssets) => {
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

  let total = 0;
  (Array.isArray(currentAssets) ? currentAssets : []).forEach((a) => {
    const filename = a?.filename;
    if (typeof filename !== 'string') return;
    if (keep.has(filename)) return;
    if (!filename.startsWith('/assets/')) return;

    const fullPath = path.resolve(basePath, '.' + filename);
    if (!fullPath.startsWith(allowedBase + path.sep) && fullPath !== allowedBase) return;
    if (!existsSync(fullPath)) return;
    total += getFileSizeSafe(fullPath);
  });

  return total;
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
      } catch (e) { void e; }
    }
  });
}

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

module.exports.store = async (req, res) => {
  const { type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer } = req.body;
  if (!type || !num || !text) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  try {
    const safeText = sanitizeRichHtml(text);
    const safeOptions = sanitizeOptions(options);
    const safeRelations = sanitizeRelations(relations);
    const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);

    if (req.params?.id) {
      try {
        const data = await SoalItem.findOne({
          where: {
            id: req.params.id,
            soalId: req.params.soalid
          }
        });
        if (data) {
          const removedBytes = calculateRemovedAssetsBytes(data.assets, assets);
          const incomingBytes = calculateIncomingAssetsBytes(req.params.soalid, assets);
          if (incomingBytes > 0 || removedBytes > 0) {
            await assertSekolahStorageQuota({ sekolahId: req.user.sekolahId, bytesToAdd: incomingBytes, bytesToRemove: removedBytes });
          }
          deleteAssets(assets, data.assets);
          const delta = incomingBytes - removedBytes;
          if (delta) {
            await applySekolahStorageDelta(req.user.sekolahId, delta);
          }
        }
      } catch (error) {
        return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
      }
      const newAssets = saveAssets(req.params.soalid, assets);
      await SoalItem.update({ type, num, text: safeText, bobot, options: safeOptions, corrects, relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer }, {
        where: {
          id: req.params.id,
          soalId: req.params.soalid
        }
      });
    } else {
      const incomingBytes = calculateIncomingAssetsBytes(req.params.soalid, assets);
      if (incomingBytes > 0) {
        await assertSekolahStorageQuota({ sekolahId: req.user.sekolahId, bytesToAdd: incomingBytes });
      }
      const newAssets = saveAssets(req.params.soalid, assets);
      await SoalItem.create({ type, num, text: safeText, bobot, options: safeOptions, corrects, relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId: req.params.soalid });
      if (incomingBytes > 0) {
        await applySekolahStorageDelta(req.user.sekolahId, incomingBytes);
      }
    }
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

const importProcess = (soals, soalId, sekolahId) => {
  return new Promise((resolve, reject) => {
    const loop = async (i) => {
      if (i === soals.length) {
        resolve(i);
      }

      try {
        const { type, num, text, bobot, options, corrects, relations, labels, assets, shuffle, answer } = soals[i];
        const safeText = sanitizeRichHtml(text);
        const safeOptions = sanitizeOptions(options);
        const safeRelations = sanitizeRelations(relations);
        const safeAnswer = type === 'U' ? sanitizeRichHtml(answer) : (type === 'IS' ? sanitizePlainText(answer) : answer);
        const incomingBytes = calculateIncomingAssetsBytes(soalId, assets);
        if (incomingBytes > 0) {
          await assertSekolahStorageQuota({ sekolahId, bytesToAdd: incomingBytes });
        }
        const newAssets = saveAssets(soalId, assets);
        await SoalItem.create({ type, num, text: safeText, bobot, options: safeOptions, corrects, relations: safeRelations, labels, assets: newAssets, shuffle, answer: safeAnswer, soalId });
        setTimeout(() => {
          loop(i + 1);
        }, 0);
      } catch (error) {
        reject(error.message);
      }
    }
    setTimeout(() => {
      loop(0);
    }, 0);
  });
}

module.exports.importExcel = async (req, res) => {
  const soals = req.body;
  try {
    const basePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
    if (!basePath) {
      return sendStatus(res, 500, 'APP_ASSETS_PATH belum dikonfigurasi');
    }

    const assetsBase = path.resolve(basePath, 'assets');
    const targetDir = path.resolve(assetsBase, String(req.params.soalid));
    if (!targetDir.startsWith(assetsBase + path.sep) && targetDir !== assetsBase) {
      return sendStatus(res, 406, 'Direktori asset tidak valid');
    }

    if (existsSync(targetDir)) {
      const removeBytes = getDirSizeSafe(targetDir);
      rmSync(targetDir, { recursive: true, force: true });
      if (removeBytes > 0) {
        await applySekolahStorageDelta(req.user.sekolahId, -removeBytes);
      }
    }

    await SoalItem.destroy({
      where: {
        soalId: req.params.soalid
      }
    });

    const incomingBytes = Array.isArray(soals) ? soals.reduce((acc, s) => {
      return acc + calculateIncomingAssetsBytes(req.params.soalid, s?.assets);
    }, 0) : 0;
    if (incomingBytes > 0) {
      await assertSekolahStorageQuota({ sekolahId: req.user.sekolahId, bytesToAdd: incomingBytes });
    }

    const proc = importProcess(soals, req.params.soalid, req.user.sekolahId);
    const count = await proc;
    if (incomingBytes > 0) {
      await applySekolahStorageDelta(req.user.sekolahId, incomingBytes);
    }
    return sendStatus(res, 201, `${count} soal berhasil diimpor`);
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

module.exports.destroy = async (req, res) => {
  try {
    const data = await SoalItem.findOne({
      where: {
        id: req.params.id,
        soalId: req.params.soalid
      }
    });
    if (data) {
      const removedBytes = calculateRemovedAssetsBytes(data.assets, []);
      deleteAssets([], data.assets);
      if (removedBytes > 0) {
        await applySekolahStorageDelta(req.user.sekolahId, -removedBytes);
      }
    }
    await SoalItem.destroy({
      where: {
        id: req.params.id,
        soalId: req.params.soalid
      }
    });
    return sendStatus(res, 202, 'Data berhasil dihapus');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus');
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}