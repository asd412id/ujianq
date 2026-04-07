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
  if (soalItemIdCacheByJadwal.size > 200) {
    const firstKey = soalItemIdCacheByJadwal.keys().next().value;
    if (firstKey) soalItemIdCacheByJadwal.delete(firstKey);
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
  return new Promise(resolve => {
    const items = [];
    const loop = (i) => {
      const v = data[i];
      if (v.shuffle) {
        v.options = [...(shuffle(v.options))];
        v.relations = [...(shuffle(v.relations))];
      }
      const itemdata = {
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
      };
      items.push(itemdata);

      if (i < data.length - 1) {
        setTimeout(() => {
          loop(i + 1);
        }, 0);
      } else {
        resolve(items);
        return;
      }
    }
    setTimeout(() => {
      loop(0);
    }, 0);
  });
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

const saveJawabanProc = async (data, loginId, pesertaId) => {
  const payload = data && typeof data === 'object' ? data : {};
  const keys = Object.keys(payload);
  if (!keys.length) {
    return;
  }

  const tr = await db.transaction();
  try {
    const login = await PesertaLogin.findOne({
      where: {
        id: loginId,
        pesertaId: pesertaId,
        end: {
          [Op.eq]: null
        }
      },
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
      await PesertaLogin.update({ current_number: literal(`GREATEST(current_number, ${maxTouchedNum})`) }, {
        where: {
          id: loginId,
          pesertaId: pesertaId,
          end: {
            [Op.eq]: null
          }
        },
        transaction: tr
      });
    }

    await tr.commit();
  } catch (error) {
    await tr.rollback();
    throw error;
  }
};

module.exports.saveJawaban = (req, res) => {
  const data = req.body;
  const loginId = req.login?.id ?? req.params.loginId;
  saveJawabanProc(data, loginId, req.user.id)
    .then(() => {
      return sendStatus(res, 202, 'Data berhasil disimpan');
    })
    .catch(error => {
      return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
    })
}

module.exports.stopUjian = async (req, res) => {
  const loginId = req.login?.id ?? req.params.loginId;
  await PesertaLogin.update({ end: new Date() }, {
    where: {
      id: loginId,
      pesertaId: req.user.id
    }
  });
  return sendStatus(res, 202, 'Ujian berhasil dihentikan');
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