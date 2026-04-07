const { Op, literal, fn, col } = require("sequelize");
const stripTags = require('striptags');
const stringSimilarity = require('string-similarity');
const db = require('../configs/Database.js');
const JadwalKategori = require("../models/JadwalKategoriModel.js");
const Jadwal = require("../models/JadwalModel.js");
const PesertaLogin = require("../models/PesertaLoginModel.js");
const Peserta = require("../models/PesertaModel.js");
const PesertaTest = require("../models/PesertaTestModel.js");
const SoalItem = require("../models/SoalItemModel.js");
const Soal = require("../models/SoalModel.js");
const JadwalSoal = require("../models/JadwalSoalModel.js");
const { shuffle, shuffleSeeded } = require('../utils/Helpers.js');
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const { sanitizePlainText } = require('../utils/SanitizeHtml.js');

const soalItemIdCacheByJadwal = new Map();

const getCachedSoalItemIdsForJadwal = async (jadwalId, jadwalEnd) => {
  const key = String(jadwalId);
  const now = Date.now();
  const cached = soalItemIdCacheByJadwal.get(key);
  if (cached && cached.expiresAt > now && Array.isArray(cached.ids) && cached.ids.length) {
    return cached.ids;
  }

  const soalRows = await JadwalSoal.findAll({
    where: { jadwalId },
    attributes: ['soalId'],
    raw: true
  });
  const soalIds = soalRows.map(r => r.soalId).filter(Boolean);
  if (!soalIds.length) {
    return [];
  }

  const itemRows = await SoalItem.findAll({
    where: {
      soalId: {
        [Op.in]: soalIds
      }
    },
    attributes: ['id'],
    raw: true
  });
  const ids = itemRows.map(r => r.id).filter(Boolean);

  const endTs = jadwalEnd ? new Date(jadwalEnd).getTime() : NaN;
  const expiresAt = Number.isFinite(endTs) ? endTs : (now + 10 * 60 * 1000);
  soalItemIdCacheByJadwal.set(key, { expiresAt, ids });

  // Evict expired entries + cap at 200
  if (soalItemIdCacheByJadwal.size > 200) {
    for (const [k, v] of soalItemIdCacheByJadwal) {
      if (v.expiresAt <= now) soalItemIdCacheByJadwal.delete(k);
    }
    // If still over limit, remove oldest
    while (soalItemIdCacheByJadwal.size > 200) {
      const firstKey = soalItemIdCacheByJadwal.keys().next().value;
      if (firstKey) soalItemIdCacheByJadwal.delete(firstKey);
      else break;
    }
  }

  return ids;
};

module.exports.getUjians = async (req, res) => {
  const { page, size } = req.query;
  const { limit, offset } = getPagination(page, size);

  try {
    const check = [...(await Jadwal.findAll({
      subQuery: false,
      where: {
        '$pesertas.id$': {
          [Op.eq]: req.user.id
        },
        active: true,
        start: {
          [Op.lte]: new Date()
        },
        end: {
          [Op.gte]: new Date()
        }
      },
      attributes: ['id'],
      include: [
        {
          model: Peserta,
          attributes: []
        },
        {
          model: PesertaLogin,
          attributes: [],
          required: true,
          where: {
            pesertaId: req.user.id
          }
        }
      ],
      raw: true
    }))].map(v => v.id);

    const datas = await Jadwal.findAndCountAll({
      subQuery: false,
      where: {
        id: {
          [Op.notIn]: check
        },
        '$pesertas.id$': {
          [Op.eq]: req.user.id
        },
        active: true,
        start: {
          [Op.lte]: new Date()
        },
        end: {
          [Op.gte]: new Date()
        }
      },
      include: [
        {
          model: Peserta,
          attributes: []
        },
        {
          model: JadwalKategori,
          attributes: ['name', 'desc']
        }
      ],
      order: [
        ['start', 'asc']
      ],
      group: ['id'],
      limit: limit,
      offset: offset,
      distinct: true
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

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
}

module.exports.getTes = async (req, res) => {
  const { id } = req.body;
  try {
    const jadwal = await Jadwal.findOne({
      subQuery: false,
      where: {
        id: id,
        active: true,
        start: {
          [Op.lte]: new Date()
        },
        end: {
          [Op.gte]: new Date()
        },
        '$pesertas.id$': {
          [Op.eq]: req.user.id
        }
      },
      include: [
        {
          model: Peserta,
          required: true,
          attributes: []
        }
      ]
    });
    if (!jadwal) {
      return sendStatus(res, 404, 'Jadwal tidak ditemukan');
    }

    const login = await PesertaLogin.findOne({
      where: {
        jadwalId: id,
        pesertaId: req.user.id
      }
    });
    if (login) {
      return sendStatus(res, 406, 'Anda telah mengikuti ujian ini!');
    }

    const soalAttrs = [
      'id',
      'type',
      'num',
      'text',
      'bobot',
      'options',
      'labels',
      'corrects',
      'relations',
      'answer',
      'shuffle',
    ];

    let soals = [];

    if (jadwal.shuffle) {
      const ids = await getCachedSoalItemIdsForJadwal(jadwal.id, jadwal.end);
      if (!ids.length) {
        return sendStatus(res, 404, 'Soal tidak tersedia pada jadwal');
      }
      const seed = `${jadwal.id}:${req.user.id}`;
      const pickedCount = Math.min(jadwal.soal_count || 0, ids.length);
      const picked = shuffleSeeded([...ids], seed).slice(0, pickedCount);
      if (picked.length) {
        soals = await SoalItem.findAll({
          where: {
            id: {
              [Op.in]: picked
            }
          },
          attributes: soalAttrs
        });

        const idx = new Map(picked.map((v, i) => [String(v), i]));
        soals.sort((a, b) => {
          return (idx.get(String(a.id)) ?? 0) - (idx.get(String(b.id)) ?? 0);
        });
      }
    } else {
      soals = await SoalItem.findAll({
        subQuery: false,
        where: {
          '$soal.jadwals.id$': {
            [Op.eq]: jadwal.id
          }
        },
        attributes: soalAttrs,
        include: [
          {
            model: Soal,
            attributes: [],
            include: [
              {
                model: Jadwal,
                attributes: [],
                through: {
                  attributes: []
                }
              }
            ]
          }
        ],
        order: [
          ['num', 'asc'],
          ['id', 'asc']
        ],
        limit: jadwal.soal_count
      });
    }
    if (!soals.length) {
      return sendStatus(res, 404, 'Soal tidak tersedia pada jadwal');
    }

    const items = await populateSoal(soals);
    const tr = await db.transaction();
    try {
      const login = await PesertaLogin.create({
        start: new Date(),
        jadwalId: jadwal.id,
        pesertaId: req.user.id,
        peserta_tests: items
      }, {
        include: [PesertaTest],
        transaction: tr
      });
      await tr.commit();

      const plogin = await PesertaLogin.findByPk(login.id, {
        include: [
          {
            model: Jadwal,
            attributes: [
              'name',
              'start',
              'end',
              'duration',
              'show_score',
              'strict_page',
            ]
          },
          {
            model: PesertaTest,
            attributes: [
              'id',
              'type',
              'num',
              'text',
              'options',
              'labels',
              'relations',
              'jawaban'
            ]
          }
        ],
        order: [
          [PesertaTest, 'num', 'asc'],
          [PesertaTest, 'id', 'asc']
        ]
      });
      return res.json({ ...plogin.toJSON(), server_time: Date.now() });
    } catch (error) {
      await tr.rollback();
      if (error?.name === 'SequelizeUniqueConstraintError') {
        return sendStatus(res, 406, 'Anda telah mengikuti ujian ini!');
      }
      throw error;
    }
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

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
    const whereClause = { id: loginId, pesertaId: pesertaId };
    if (!opts.allowClosed) {
      whereClause.end = { [Op.eq]: null };
    }
    const login = await PesertaLogin.findOne({
      where: whereClause,
      attributes: ['id', 'current_number'],
      transaction: tr,
      lock: tr.LOCK.UPDATE
    });
    if (!login) {
      await tr.commit();
      return;
    }

    const tests = await PesertaTest.findAll({
      where: {
        id: {
          [Op.in]: keys
        },
        pesertaLoginId: loginId
      },
      attributes: ['id', 'num', 'type', 'corrects', 'relations', 'answer', 'bobot'],
      transaction: tr,
      lock: tr.LOCK.UPDATE
    });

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
        nilai = benar / denom * test.bobot;
        if (safeType === 'PG' && nilai != test.bobot) {
          nilai = 0;
        }
        if (safeType === 'PGK' && nilai != test.bobot) {
          const values = Object.keys(normalized).map(k => normalized[k]);
          const allTrue = values.length && values.every(x => x === true);
          const allFalse = values.length && values.every(x => x === false);
          if (allTrue || allFalse) {
            nilai = 0;
          }
        }

        newJawaban = { corrects: normalized };
      } else if (safeType === 'IS' || safeType === 'U') {
        const pesertaAnswer = sanitizePlainText(v?.jawaban?.answer ?? '');
        const kunciAnswer = sanitizePlainText(test.answer ?? '');
        const n = stringSimilarity.compareTwoStrings(stripTags(pesertaAnswer).toLowerCase(), stripTags(kunciAnswer).toLowerCase());
        nilai = n * test.bobot;
        newJawaban = { answer: pesertaAnswer };
      } else {
        continue;
      }

      const roundedNilai = Number(parseFloat(nilai).toFixed(2));
      await test.update({ nilai: roundedNilai, jawaban: newJawaban }, { transaction: tr });

      if (typeof test.num === 'number') {
        if (maxTouchedNum === null || test.num > maxTouchedNum) {
          maxTouchedNum = test.num;
        }
      }
    }

    if (maxTouchedNum !== null) {
      const safeNum = Number.isFinite(maxTouchedNum) ? maxTouchedNum : 0;
      const updateWhere = { id: loginId, pesertaId: pesertaId };
      if (!opts.allowClosed) {
        updateWhere.end = { [Op.eq]: null };
      }
      await PesertaLogin.update({ current_number: fn('GREATEST', col('current_number'), safeNum) }, {
        where: updateWhere,
        transaction: tr
      });
    }

    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
};

module.exports.saveJawaban = async (req, res) => {
  try {
    const data = req.body;
    const loginId = req.login?.id ?? req.params.loginId;

    // Compute exam end time for answeredAt validation
    let examEndMs = 0;
    if (req.login) {
      const start = new Date(req.login.start);
      const duration = req.login.jadwal?.duration ?? 0;
      examEndMs = start.getTime() + (duration * 60 * 1000);
    }

    await saveJawabanProc(data, loginId, req.user.id, examEndMs);
    // Auto-close expired exam after saving the final jawaban
    if (req.autoClose) {
      await PesertaLogin.update({ end: new Date() }, { where: { id: loginId } });
      return sendStatus(res, 202, 'Data disimpan, ujian ditutup otomatis (waktu habis)');
    }
    return sendStatus(res, 202, 'Data berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

module.exports.stopUjian = async (req, res) => {
  try {
    const loginId = req.login?.id ?? req.params.loginId;
    // No grace period needed — answeredAt validation in saveJawabanProc
    // handles per-answer timing. stopUjian simply closes the exam.
    await PesertaLogin.update({ end: new Date() }, {
      where: {
        id: loginId,
        pesertaId: req.user.id
      }
    });
    return sendStatus(res, 202, 'Ujian berhasil dihentikan');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menghentikan ujian: ' + error.message);
  }
}

// Late-submit: accepts answers for exams already closed by cron.
// Validates that the exam belongs to the user and was closed recently.
module.exports.lateSubmitJawaban = async (req, res) => {
  try {
    const { loginId } = req.params;
    const pesertaId = req.user.id;

    // Find the login even if end is set — it must belong to this user
    const login = await PesertaLogin.findOne({
      where: {
        id: loginId,
        pesertaId: pesertaId,
        end: { [Op.ne]: null }
      },
      include: [{
        model: Jadwal,
        required: true,
        attributes: ['duration']
      }],
      attributes: ['id', 'start', 'end']
    });

    if (!login) {
      return sendStatus(res, 404, 'Ujian tidak ditemukan');
    }

    // Check that the exam was closed recently (within late-submit window)
    const closedAt = new Date(login.end).getTime();
    const now = Date.now();
    if (now - closedAt > LATE_SUBMIT_WINDOW_MS) {
      return sendStatus(res, 410, 'Batas waktu pengiriman jawaban telah habis');
    }

    // Compute exam end time for answeredAt validation
    const start = new Date(login.start);
    const duration = login.jadwal?.duration ?? 0;
    const examEndMs = start.getTime() + (duration * 60 * 1000);

    const data = req.body;
    await saveJawabanProc(data, loginId, pesertaId, examEndMs, { allowClosed: true });

    return sendStatus(res, 202, 'Jawaban terlambat berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal menyimpan jawaban: ' + error.message);
  }
}

module.exports.getSelesai = async (req, res) => {
  const { page, size } = req.query;
  const { limit, offset } = getPagination(page, size);

  const dialect = typeof db.getDialect === 'function' ? db.getDialect() : null;
  const recentAttemptExpr = (dialect === 'postgres')
    ? literal('"peserta_logins"."start" > NOW() - ("jadwal"."duration" || \' minutes\')::interval')
    : literal('`peserta_logins`.`start` > DATE_SUB(NOW(), INTERVAL `jadwal`.`duration` MINUTE)');

  try {
    const datas = await PesertaLogin.findAndCountAll({
      subQuery: false,
      where: {
        pesertaId: req.user.id,
        [Op.or]: [
          {
            [Op.and]: [recentAttemptExpr]
          },
          {
            end: {
              [Op.ne]: null
            }
          }
        ]
      },
      attributes: {
        include: [
          [fn('sum', col('peserta_tests.nilai')), 'nilai']
        ]
      },
      include: [
        {
          model: Jadwal,
          attributes: ['name', 'desc', 'duration', 'show_score', 'soal_count'],
          include: [
            {
              model: JadwalKategori,
              attributes: ['name', 'desc']
            }
          ]
        },
        {
          model: PesertaTest,
          attributes: []
        }
      ],
      order: [
        ['end', 'desc'],
        ['start', 'desc'],
      ],
      group: ['id'],
      limit: limit,
      offset: offset,
      distinct: true
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}