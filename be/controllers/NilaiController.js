const { col, fn } = require("sequelize");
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

const setNilaiProcess = (data, loginId, sekolahId) => {
  return new Promise(resolve => {
    const loop = (i) => {
      const testId = Object.keys(data)[i];
      PesertaTest.findOne({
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
      }).then(ptest => {
        if (!ptest) {
          return;
        }
        return ptest.update({ nilai: parseFloat(data[testId]).toFixed(2) });
      })

      if (i < Object.keys(data).length - 1) {
        setTimeout(() => {
          loop(i + 1);
        }, 0)
      } else {
        resolve();
        return;
      }
    }
    setTimeout(() => {
      loop(0);
    }, 0);
  });
}

module.exports.setNilai = (req, res) => {
  const data = req.body;
  try {
    if (Object.keys(data).length) {
      PesertaLogin.findOne({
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
      }).then(login => {
        if (!login) {
          return res.status(404).json({ message: 'Data tidak ditemukan' });
        }
        setNilaiProcess(data, req.params.loginId, req.user.sekolahId).then(() => {
          login.update({ checked: true });
          return res.json({ message: 'Nilai berhasil diupdate' });
        });
      });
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