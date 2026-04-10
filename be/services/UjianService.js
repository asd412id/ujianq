const db = require('../configs/Database');
const stripTags = require('striptags');
const stringSimilarity = require('string-similarity');
const { shuffle, shuffleSeeded } = require('../utils/Helpers');
const { sanitizePlainText } = require('../utils/SanitizeHtml');
const UjianRepository = require('../repositories/UjianRepository');
const { cacheGet, cacheSet } = require('../utils/RedisCache');
const Jadwal = require('../models/JadwalModel');
const Peserta = require('../models/PesertaModel');
const PesertaLogin = require('../models/PesertaLoginModel');
const PesertaTest = require('../models/PesertaTestModel');
const SoalItem = require('../models/SoalItemModel');
const Soal = require('../models/SoalModel');
const JadwalKategori = require('../models/JadwalKategoriModel');
const JadwalSoal = require('../models/JadwalSoalModel');

const repo = new UjianRepository(Jadwal, Peserta, PesertaLogin, PesertaTest, SoalItem, Soal, JadwalKategori, JadwalSoal);

const getCachedSoalItemIdsForJadwal = async (jadwalId, jadwalEnd) => {
  const cacheKey = `soal:jadwal:${jadwalId}:itemIds`;

  const cached = await cacheGet(cacheKey);
  if (Array.isArray(cached) && cached.length) {
    return cached;
  }

  const ids = await repo.findSoalItemIdsByJadwal(jadwalId);
  if (!ids.length) return [];

  const now = Date.now();
  const endTs = jadwalEnd ? new Date(jadwalEnd).getTime() : NaN;
  const ttlMs = Number.isFinite(endTs) ? Math.max(endTs - now, 60000) : (10 * 60 * 1000);
  await cacheSet(cacheKey, ids, Math.ceil(ttlMs / 1000));

  return ids;
};

const populateSoal = (data) => {
  if (!Array.isArray(data) || !data.length) {
    return Promise.resolve([]);
  }
  const items = [];
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v.shuffle) {
      v.options = [...(shuffle(v.options || []))];
      v.relations = [...(shuffle(v.relations || []))];
    }
    items.push({
      type: v.type,
      num: i,
      text: v.text,
      options: v.options,
      labels: v.labels,
      corrects: v.corrects,
      relations: v.relations,
      answer: v.answer,
      bobot: v.bobot,
      jawaban: null,
      soalItemId: v.id
    });
  }
  return Promise.resolve(items);
};

// Small tolerance (ms) for client-server clock skew on answeredAt validation
const CLOCK_SKEW_TOLERANCE_MS = 5000;

// Window (ms) after exam close during which late submissions are accepted.
// Client may have been offline when cron auto-closed the exam.
const LATE_SUBMIT_WINDOW_MS = parseInt(process.env.LATE_SUBMIT_WINDOW_MS, 10) || 30 * 60 * 1000;

const saveJawabanProc = async (data, loginId, pesertaId, examEndMs, opts = {}) => {
  const payload = data && typeof data === 'object' ? data : {};
  const keys = Object.keys(payload);
  if (!keys.length) {
    return;
  }

  const tr = await db.transaction();
  try {
    // opts.allowClosed: skip end-null check (for late submissions after cron cleanup)
    const login = await repo.findPesertaLoginForSave(loginId, pesertaId, opts, tr);
    if (!login) {
      await tr.commit();
      return;
    }

    const tests = await repo.findPesertaTestsByIds(keys, loginId, tr);

    // Weighted scoring: normalize to 100 when total_bobot > 0 (new exams)
    // Backward compat: total_bobot = 0 means legacy exam, use old absolute formula
    const totalBobot = parseFloat(login.total_bobot) || 0;
    const partialScoring = login.partial_scoring !== false;

    let maxTouchedNum = null;

    for (const test of tests) {
      const v = payload[String(test.id)];
      if (!v || typeof v !== 'object') {
        continue;
      }

      // Validate answeredAt: skip answers given after exam timer expired
      if (typeof examEndMs === 'number' && examEndMs > 0) {
        const answeredAt = typeof v.answeredAt === 'number' ? v.answeredAt : 0;
        if (answeredAt > examEndMs + CLOCK_SKEW_TOLERANCE_MS) {
          continue; // Answer was given after timer expired — reject silently
        }
      }

      const safeType = test.type;
      let nilai = 0;
      let benar = 0;
      let newJawaban = null;
      const maxNilai = totalBobot > 0 ? (test.bobot / totalBobot) * 100 : test.bobot;

      if (safeType === 'PG' || safeType === 'PGK' || safeType === 'BS' || safeType === 'JD') {
        const corrects = test.corrects || {};
        const allowedKeys = Object.keys(corrects);
        const incomingCorrects = (v?.jawaban && typeof v.jawaban === 'object' && v.jawaban.corrects && typeof v.jawaban.corrects === 'object') ? v.jawaban.corrects : {};
        const normalized = {};

        if (safeType === 'PG') {
          let chosenKey = null;
          for (const k of allowedKeys) {
            if (incomingCorrects[k] === true) {
              chosenKey = k;
              break;
            }
          }
          for (const k of allowedKeys) {
            normalized[k] = chosenKey !== null && k === chosenKey;
          }
        } else if (safeType === 'PGK') {
          for (const k of allowedKeys) {
            normalized[k] = incomingCorrects[k] === true;
          }
        } else if (safeType === 'BS') {
          for (const k of allowedKeys) {
            const val = incomingCorrects[k];
            normalized[k] = (val === true || val === false) ? val : null;
          }
        } else if (safeType === 'JD') {
          const relationKeys = Array.isArray(test.relations) ? test.relations.map(r => r?.key).filter(Boolean) : [];
          for (const k of allowedKeys) {
            const val = incomingCorrects[k];
            normalized[k] = relationKeys.includes(val) ? val : null;
          }
        }

        Object.keys(corrects).forEach(k => {
          if (corrects[k] === normalized[k]) {
            benar++;
          }
        });

        const denom = Object.keys(corrects).length || 1;
        nilai = benar / denom * maxNilai;
        if (safeType === 'PG' && Math.abs(nilai - maxNilai) > 0.001) {
          nilai = 0;
        }
        if (safeType === 'PGK') {
          const selectedCount = Object.values(normalized).filter(v => v === true).length;
          const correctCount = Object.values(corrects).filter(v => v === true).length;
          if (selectedCount === 0 || selectedCount > correctCount) {
            nilai = 0;
          }
        }
        // All-or-nothing mode: partial_scoring=false means no partial credit for PGK/BS/JD
        if (!partialScoring && (safeType === 'PGK' || safeType === 'BS' || safeType === 'JD')) {
          if (benar < denom) {
            nilai = 0;
          }
        }

        newJawaban = { corrects: normalized };
      } else if (safeType === 'IS' || safeType === 'U') {
        const pesertaAnswer = sanitizePlainText(v?.jawaban?.answer ?? '');
        const kunciAnswer = sanitizePlainText(test.answer ?? '');
        const n = stringSimilarity.compareTwoStrings(stripTags(pesertaAnswer).toLowerCase(), stripTags(kunciAnswer).toLowerCase());
        nilai = n * maxNilai;
        newJawaban = { answer: pesertaAnswer };
      } else {
        continue;
      }

      const roundedNilai = Number(parseFloat(nilai).toFixed(2));
      await repo.updatePesertaTest(test, { nilai: roundedNilai, jawaban: newJawaban }, { transaction: tr });

      if (typeof test.num === 'number') {
        if (maxTouchedNum === null || test.num > maxTouchedNum) {
          maxTouchedNum = test.num;
        }
      }
    }

    if (maxTouchedNum !== null) {
      const safeNum = Number.isFinite(maxTouchedNum) ? maxTouchedNum : 0;
      await repo.updatePesertaLoginCurrentNumber(loginId, pesertaId, safeNum, opts, tr);
    }

    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
};

async function listUjians({ pesertaId, page, size }) {
  const excludeIds = await repo.findAlreadyTakenJadwalIds(pesertaId);
  return repo.findAvailableUjians({ pesertaId, excludeIds, page, size });
}

async function getTes({ jadwalId, pesertaId }) {
  const jadwal = await repo.findActiveJadwalForPeserta(jadwalId, pesertaId);
  if (!jadwal) {
    return { error: 'Jadwal tidak ditemukan', status: 404 };
  }

  const existingLogin = await repo.findPesertaLogin(jadwalId, pesertaId);
  if (existingLogin) {
    return { error: 'Anda telah mengikuti ujian ini!', status: 406 };
  }

  const soalAttrs = [
    'id', 'type', 'num', 'text', 'bobot', 'options', 'labels',
    'corrects', 'relations', 'answer', 'shuffle',
  ];

  let soals = [];

  if (jadwal.shuffle) {
    const ids = await getCachedSoalItemIdsForJadwal(jadwal.id, jadwal.end);
    if (!ids.length) {
      return { error: 'Soal tidak tersedia pada jadwal', status: 404 };
    }
    const seed = `${jadwal.id}:${pesertaId}`;
    const pickedCount = Math.min(jadwal.soal_count || 0, ids.length);
    const picked = shuffleSeeded([...ids], seed).slice(0, pickedCount);
    if (picked.length) {
      soals = await repo.findSoalItemsByIds(picked, soalAttrs);
      const idx = new Map(picked.map((v, i) => [String(v), i]));
      soals.sort((a, b) => {
        return (idx.get(String(a.id)) ?? 0) - (idx.get(String(b.id)) ?? 0);
      });
    }
  } else {
    soals = await repo.findSoalItemsOrdered(jadwal.id, soalAttrs, jadwal.soal_count);
  }

  if (!soals.length) {
    return { error: 'Soal tidak tersedia pada jadwal', status: 404 };
  }

  const items = await populateSoal(soals);
  const totalBobot = items.reduce((sum, item) => sum + (parseFloat(item.bobot) || 0), 0);
  const tr = await db.transaction();
  try {
    const login = await repo.createPesertaLoginWithTests({
      start: new Date(),
      jadwalId: jadwal.id,
      pesertaId,
      total_bobot: totalBobot,
      partial_scoring: jadwal.partial_scoring !== false,
      peserta_tests: items
    }, [PesertaTest], tr);
    await tr.commit();

    const plogin = await repo.findPesertaLoginByPk(login.id, {
      include: [
        {
          model: Jadwal,
          attributes: ['name', 'start', 'end', 'duration', 'show_score', 'strict_page']
        },
        {
          model: PesertaTest,
          attributes: ['id', 'type', 'num', 'text', 'options', 'labels', 'relations', 'jawaban']
        }
      ],
      order: [
        [PesertaTest, 'num', 'asc'],
        [PesertaTest, 'id', 'asc']
      ]
    });
    return { data: { ...plogin.toJSON(), server_time: Date.now() } };
  } catch (error) {
    await tr.rollback();
    if (error?.name === 'SequelizeUniqueConstraintError') {
      return { error: 'Anda telah mengikuti ujian ini!', status: 406 };
    }
    throw error;
  }
}

async function saveJawaban({ data, loginId, pesertaId, login, autoClose }) {
  let examEndMs = 0;
  if (login) {
    const start = new Date(login.start);
    const duration = login.jadwal?.duration ?? 0;
    examEndMs = start.getTime() + (duration * 60 * 1000);
  }

  await saveJawabanProc(data, loginId, pesertaId, examEndMs);

  if (autoClose) {
    await repo.closePesertaLogin(loginId, pesertaId);
    return { message: 'Data disimpan, ujian ditutup otomatis (waktu habis)', status: 202 };
  }
  return { message: 'Data berhasil disimpan', status: 202 };
}

async function stopUjian(loginId, pesertaId) {
  await repo.stopPesertaLogin(loginId, pesertaId);
  return { message: 'Ujian berhasil dihentikan', status: 202 };
}

async function lateSubmitJawaban({ loginId, pesertaId, data }) {
  const login = await repo.findPesertaLoginForLateSubmit(loginId, pesertaId);
  if (!login) {
    return { error: 'Ujian tidak ditemukan', status: 404 };
  }

  const closedAt = new Date(login.end).getTime();
  const now = Date.now();
  if (now - closedAt > LATE_SUBMIT_WINDOW_MS) {
    return { error: 'Batas waktu pengiriman jawaban telah habis', status: 410 };
  }

  const start = new Date(login.start);
  const duration = login.jadwal?.duration ?? 0;
  const examEndMs = start.getTime() + (duration * 60 * 1000);

  await saveJawabanProc(data, loginId, pesertaId, examEndMs, { allowClosed: true });

  return { message: 'Jawaban terlambat berhasil disimpan', status: 202 };
}

async function getSelesai({ pesertaId, page, size }) {
  return repo.findSelesaiPaginated({ pesertaId, page, size });
}

// Expose for testing
module.exports = {
  listUjians,
  getTes,
  saveJawaban,
  stopUjian,
  lateSubmitJawaban,
  getSelesai,
  _saveJawabanProc: saveJawabanProc,
  _LATE_SUBMIT_WINDOW_MS: LATE_SUBMIT_WINDOW_MS,
  _CLOCK_SKEW_TOLERANCE_MS: CLOCK_SKEW_TOLERANCE_MS
};
