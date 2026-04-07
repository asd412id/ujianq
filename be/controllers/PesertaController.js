const { Op } = require("sequelize");
const Peserta = require("../models/PesertaModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");
const Sekolah = require("../models/SekolahModel.js");

module.exports.getPesertas = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await Peserta.scope('hidePassword').findAndCountAll({
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          },
          {
            username: {
              [Op.substring]: safeSearch
            }
          },
          {
            ruang: {
              [Op.substring]: safeSearch
            }
          }
        ],
        sekolahId: req.user.sekolahId
      },
      order: [
        ['username', 'asc'],
        ['name', 'asc']
      ],
      limit: limit,
      offset: offset,
    });
    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
}

module.exports.getPeserta = async (req, res) => {
  try {
    const data = await Peserta.scope('hidePassword').findOne({
      where: {
        id: req.params.id,
        sekolahId: req.user.sekolahId
      }
    });
    return res.status(200).json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data');
  }
}

module.exports.store = async (req, res) => {
  const { name, jk, username, password, ruang } = req.body;

  const data = {};

  try {
    const checkUsername = await Peserta.findOne({
      where: {
        username,
        sekolahId: req.user.sekolahId,
        id: {
          [Op.ne]: req.params?.id
        }
      }
    });
    if (checkUsername) {
      return sendStatus(res, 406, `Email "${username}" sudah digunakan`);
    }
  } catch (error) {
    return sendStatus(res, 500, `Error: ${error.message}`);
  }

  try {
    if (req.params?.id) {
      if (!name || !username) {
        return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
      }

      data.name = name;
      data.username = username;
      data.ruang = ruang;

      if (password) {
        data.password = password;
        data.password_plain = password;
      }

      await Peserta.update(data, {
        where: {
          id: req.params.id,
          sekolahId: req.user.sekolahId
        },
        individualHooks: true
      });
    } else {
      if (!name || !username || !password) {
        return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
      }

      data.name = name;
      data.jk = jk;
      data.username = username;
      data.password = password;
      data.password_plain = password;
      data.ruang = ruang;
      data.sekolahId = req.user.sekolahId;

      await Peserta.create(data);
    }

    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

module.exports.destroy = async (req, res) => {
  try {
    let destroy = null;
    if (req.params.id === 'all') {
      const ruang = req.query?.ruang;
      if (ruang) {
        destroy = await Peserta.destroy({
          where: {
            ruang: ruang,
            sekolahId: req.user.sekolahId
          }
        });
      } else {
        destroy = await Peserta.destroy({ where: { sekolahId: req.user.sekolahId } });
      }
    } else {
      destroy = await Peserta.destroy({
        where: {
          id: req.params.id,
          sekolahId: req.user.sekolahId
        }
      });
    }
    if (destroy) {
      return sendStatus(res, 202, 'Data berhasil dihapus');
    }
    return sendStatus(res, 500, 'Data gagal dihapus');
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus: ' + error.message);
  }
}

const importProcess = async (data, req) => {
  let count = 0;
  for (const v of data) {
    if (v.username != '' && v.name != '' && v.password != '') {
      const { username, name, jk, password, ruang } = v;
      const checkUsername = await Peserta.findOne({
        where: {
          username: {
            [Op.eq]: username
          }
        }
      });
      if (checkUsername) {
        if (checkUsername.sekolahId === req.user.sekolahId) {
          await Peserta.update({ username, name, jk, password, password_plain: password, ruang, token: null }, { where: { id: checkUsername.id }, individualHooks: true });
        }
      } else {
        await Peserta.create({ username, name, jk, password, password_plain: password, ruang, sekolahId: req.user.sekolahId }, {
          include: [Sekolah]
        });
      }
      count++;
    }
  }
  return count;
};

module.exports.importExcel = async (req, res) => {
  const arr = Array.isArray(req.body) ? req.body : [];
  if (arr.length) {
    importProcess(arr, req)
      .then(c => {
        return sendStatus(res, 201, c + ' data berhasil diimpor');
      })
      .catch(error => {
        return sendStatus(res, 500, 'Data gagal diimpor: ' + error);
      });
  } else {
    return sendStatus(res, 200, 'Tidak ada data yang diimpor');
  }
}

module.exports.getRuangs = async (req, res) => {
  try {
    const ruangs = [...(await Peserta.findAll({
      where: {
        sekolahId: req.user.sekolahId
      },
      attributes: ['ruang'],
      group: ['ruang'],
      order: [
        ['ruang', 'asc']
      ],
      raw: true
    }))].map(e => e.ruang);
    return res.json(ruangs);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
}

module.exports.getPesertasByRuang = async (req, res) => {
  const { ruang } = req.params;
  try {
    const data = await Peserta.findAll({
      attributes: { exclude: ['password'] },
      where: {
        ruang: {
          [Op.eq]: ruang
        },
        sekolahId: req.user.sekolahId
      },
      order: [
        ['username', 'asc'],
        ['name', 'asc'],
      ]
    });
    return res.json(data);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data');
  }
}

module.exports.resetLogin = async (req, res) => {
  try {
    const peserta = await Peserta.findByPk(req.params.id);
    if (!peserta) {
      return sendStatus(res, 404, 'Data peserta tidak ditemukan');
    }
    if (String(peserta.sekolahId) !== String(req.user.sekolahId)) {
      return sendStatus(res, 406, 'Anda tidak memiliki akses');
    }
    await peserta.update({ token: null });
    return sendStatus(res, 202, 'Data login ' + peserta.name + ' berhasil direset');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mengambil data: ' + error.message);
  }
}

module.exports.resetAll = async (req, res) => {
  try {
    await Peserta.update({ token: null }, {
      where: {
        sekolahId: req.user.sekolahId
      }
    });
    return sendStatus(res, 202, 'Semua data login berhasil direset');
  } catch (error) {
    return sendStatus(res, 500, 'Gagal mereset data: ' + error.message);
  }
}

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
}