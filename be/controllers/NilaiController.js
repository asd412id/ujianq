const { col, fn } = require("sequelize");
const db = require("../configs/Database");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");
const Peserta = require("../models/PesertaModel");
const PesertaTest = require("../models/PesertaTestModel");
const SoalItem = require("../models/SoalItemModel");

module.exports.getNilais = async (req, res) => {
  try {
    const login = await PesertaLogin.findOne({
      where: {
        id: req.params.loginId
      },
      include: [
        {
          model: Peserta,
          required: true,
          where: {
            sekolahId: req.user.sekolahId
          },
          attributes: ['id', 'name', 'ruang']
        },
        {
          model: Jadwal,
          attributes: ['name']
        },
        {
          model: PesertaTest,
          separate: true,
          order: [
            ['num', 'asc']
          ],
          include: [SoalItem]
        }
      ]
    });
    if (!login) {
      return res.status(404).json({ message: 'Data tidak ditemukan' });
    }
    return res.json(login);
  } catch (error) {
    return res.status(500).json({ message: 'Tidak dapat memuat data: ' + error.message });
  }
}

const setNilaiProcess = async (data, loginId, sekolahId, transaction) => {
  const keys = Object.keys(data);
  for (const testId of keys) {
    const ptest = await PesertaTest.findOne({
      where: {
        id: testId
      },
      include: [
        {
          model: PesertaLogin,
          required: true,
          attributes: [],
          where: {
            id: loginId
          },
          include: [
            {
              model: Peserta,
              required: true,
              attributes: [],
              where: {
                sekolahId: sekolahId
              }
            }
          ]
        }
      ]
    });
    if (!ptest) {
      continue;
    }
    const rawVal = parseFloat(data[testId]);
    const nilai = Number.isFinite(rawVal) ? parseFloat(rawVal.toFixed(2)) : 0;
    await ptest.update({ nilai }, { transaction });
  }
};

module.exports.setNilai = async (req, res) => {
  const data = req.body;
  try {
    if (Object.keys(data).length) {
      const login = await PesertaLogin.findOne({
        where: {
          id: req.params.loginId
        },
        include: [
          {
            model: Peserta,
            required: true,
            attributes: [],
            where: {
              sekolahId: req.user.sekolahId
            }
          }
        ]
      });
      if (!login) {
        return res.status(404).json({ message: 'Data tidak ditemukan' });
      }
      const tr = await db.transaction();
      try {
        await setNilaiProcess(data, req.params.loginId, req.user.sekolahId, tr);
        await login.update({ checked: true }, { transaction: tr });
        await tr.commit();
      } catch (txErr) {
        await tr.rollback();
        throw txErr;
      }
      return res.json({ message: 'Nilai berhasil diupdate' });
    } else {
      return res.json({ message: 'Tidak ada perubahan nilai' });
    }
  } catch (error) {
    return res.status(500).json({ message: 'Tidak dapat memuat data: ' + error.message });
  }
}

module.exports.getNilaiByJadwal = async (req, res) => {
  const { jid, ruang } = req.params;
  try {
    const data = await Peserta.findAll({
      where: {
        ruang: ruang
      },
      include: [
        {
          model: Jadwal,
          required: true,
          where: {
            id: jid
          },
          attributes: []
        },
        {
          model: PesertaLogin,
          required: false,
          where: {
            jadwalId: jid
          },
          include: [
            {
              model: PesertaTest,
              attributes: [
                [fn('sum', col('nilai')), 'nilai']
              ]
            }
          ]
        }
      ],
      group: ['id'],
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ]
    });
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ message: 'Tidak dapat memuat data: ' + error.message });
  }
}