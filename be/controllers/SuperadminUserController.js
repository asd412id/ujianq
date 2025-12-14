const { Op } = require('sequelize');
const isEmail = require('is-email');
const User = require('../models/UserModel.js');
const Sekolah = require('../models/SekolahModel.js');
const { getPagination, getPagingData } = require('../utils/Pagination.js');

module.exports.getUsers = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await User.scope('hidePassword').findAndCountAll({
      subQuery: false,
      where: {
        role: {
          [Op.ne]: 'SUPERADMIN'
        },
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          },
          {
            email: {
              [Op.substring]: safeSearch
            }
          },
          {
            '$sekolah.name$': {
              [Op.substring]: safeSearch
            }
          },
          {
            role: {
              [Op.substring]: safeSearch
            }
          }
        ]
      },
      include: [
        {
          model: Sekolah,
          attributes: ['id', 'name'],
          required: false
        }
      ],
      distinct: true,
      order: [['name', 'asc']],
      limit,
      offset
    });

    return res.status(200).json(getPagingData(datas, page, size));
  } catch (error) {
    return sendStatus(res, 500, 'Tidak dapat mengambil data: ' + error.message);
  }
};

module.exports.createUser = async (req, res) => {
  const { name, email, role, sekolahId, password, confirm_password } = req.body;

  if (!name || !email || !role || !password || !confirm_password) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  if (!isEmail(email)) {
    return sendStatus(res, 406, 'Email tidak valid');
  }

  const allowedRoles = ['OPERATOR', 'PENILAI'];
  if (!allowedRoles.includes(role)) {
    return sendStatus(res, 406, 'Role tidak valid');
  }

  if (password !== confirm_password) {
    return sendStatus(res, 406, 'Perulangan password tidak benar');
  }

  try {
    const existing = await User.findOne({
      where: {
        email
      }
    });
    if (existing) {
      return sendStatus(res, 406, `Email "${email}" sudah digunakan`);
    }

    let nextSekolahId = null;
    const rawSekolahId = sekolahId == null ? null : String(sekolahId).trim();
    if (rawSekolahId) {
      const sekolah = await Sekolah.findByPk(rawSekolahId, { attributes: ['id'] });
      if (!sekolah) {
        return sendStatus(res, 406, 'Sekolah tidak valid');
      }
      nextSekolahId = sekolah.id;
    }

    const user = await User.create({
      name,
      email,
      role,
      sekolahId: nextSekolahId,
      password
    });

    const result = await User.scope('hidePassword').findByPk(user.id, {
      include: [Sekolah]
    });

    return res.status(201).json({
      message: 'Data berhasil disimpan',
      data: result
    });
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

module.exports.deleteUser = async (req, res) => {
  const { id } = req.params;

  if (!id) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  try {
    const user = await User.findByPk(id);
    if (!user) {
      return sendStatus(res, 404, 'Data tidak ditemukan');
    }

    if (user.role === 'SUPERADMIN') {
      return sendStatus(res, 406, 'Tidak dapat menghapus user superadmin');
    }

    await user.destroy();
    return res.status(201).json({ message: 'Data berhasil dihapus' });
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal dihapus: ' + error.message);
  }
};

module.exports.updateUser = async (req, res) => {
  const { id } = req.params;
  const { name, email, role, sekolahId, password, confirm_password } = req.body;

  if (!id) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  if (!name || !email || !role) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  if (!isEmail(email)) {
    return sendStatus(res, 406, 'Email tidak valid');
  }

  const allowedRoles = ['OPERATOR', 'PENILAI'];
  if (!allowedRoles.includes(role)) {
    return sendStatus(res, 406, 'Role tidak valid');
  }

  try {
    const user = await User.findByPk(id);
    if (!user) {
      return sendStatus(res, 404, 'Data tidak ditemukan');
    }

    if (user.role === 'SUPERADMIN') {
      return sendStatus(res, 406, 'Tidak dapat mengubah user superadmin');
    }

    const existing = await User.findOne({
      where: {
        email,
        id: {
          [Op.ne]: id
        }
      }
    });
    if (existing) {
      return sendStatus(res, 406, `Email "${email}" sudah digunakan`);
    }

    let nextSekolahId = null;
    const rawSekolahId = sekolahId == null ? null : String(sekolahId).trim();
    if (rawSekolahId) {
      const sekolah = await Sekolah.findByPk(rawSekolahId, { attributes: ['id'] });
      if (!sekolah) {
        return sendStatus(res, 406, 'Sekolah tidak valid');
      }
      nextSekolahId = sekolah.id;
    }

    const update = {
      name,
      email,
      role,
      sekolahId: nextSekolahId
    };

    if (password) {
      if (password !== confirm_password) {
        return sendStatus(res, 406, 'Perulangan password tidak benar');
      }
      update.password = password;
    }

    await user.update(update);

    const result = await User.scope('hidePassword').findByPk(user.id, {
      include: [Sekolah]
    });

    return res.status(201).json({
      message: 'Data berhasil disimpan',
      data: result
    });
  } catch (error) {
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
};

const sendStatus = (res, status, text) => {
  return res.status(status).json({ message: text });
};
