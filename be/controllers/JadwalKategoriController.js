const { Op, literal } = require("sequelize");
const db = require("../configs/Database.js");
const JadwalKategori = require("../models/JadwalKategoriModel.js");
const Jadwal = require("../models/JadwalModel.js");
const SoalKategori = require("../models/SoalKategoriModel.js");
const { getPagination, getPagingData } = require("../utils/Pagination.js");

exports.getJadwalKategoris = async (req, res) => {
  const { page, size, search } = req.query;
  const safeSearch = String(search || '');
  const { limit, offset } = getPagination(page, size);

  try {
    const datas = await JadwalKategori.findAndCountAll({
      where: {
        [Op.or]: [
          {
            name: {
              [Op.substring]: safeSearch
            }
          },
          {
            desc: {
              [Op.substring]: safeSearch
            }
          }
        ],
        sekolahId: req.user.sekolahId
      },
      include: [
        {
          model: Jadwal,
          required: false,
          attributes: ['id']
        },
        {
          model: SoalKategori,
          as: 'soal_kategories',
          attributes: [
            'id',
            [
              literal(
                "CASE WHEN soal_kategories.desc IS NULL OR soal_kategories.desc = '' THEN soal_kategories.name ELSE concat(soal_kategories.name, ' (', soal_kategories.desc, ')') END"
              ),
              'name'
            ]
          ],
          through: {
            attributes: []
          }
        }
      ],
      order: [
        ['createdAt', 'desc']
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

exports.getJadwalKategori = async (req, res) => {
  try {
    const data = await JadwalKategori.findOne({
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

exports.store = async (req, res) => {
  const { name, desc, soal_kategories } = req.body;
  if (!name) {
    return sendStatus(res, 406, 'Data yang dikirim tidak lengkap');
  }

  const safeSoalKategories = Array.isArray(soal_kategories) ? soal_kategories : [];
  const sk = [...(safeSoalKategories.map(v => v.id))];

  const tr = await db.transaction();
  try {
    if (req.params?.id) {
      await JadwalKategori.update({ name, desc }, {
        where: {
          id: req.params.id,
          sekolahId: req.user.sekolahId
        },
        transaction: tr
      });
      const jk = await JadwalKategori.findOne({
        where: {
          id: req.params.id,
          sekolahId: req.user.sekolahId
        }
      });
      if (!jk) {
        await tr.rollback();
        return sendStatus(res, 404, 'Data tidak ditemukan');
      }
      await jk.setSoal_kategories(sk, { transaction: tr });
    } else {
      const jk = await JadwalKategori.create({ name, desc, sekolahId: req.user.sekolahId }, { transaction: tr });
      await jk.addSoal_kategories(sk, { transaction: tr });
    }

    await tr.commit();
    return sendStatus(res, 201, 'Data berhasil disimpan');
  } catch (error) {
    await tr.rollback();
    return sendStatus(res, 500, 'Data gagal disimpan: ' + error.message);
  }
}

exports.destroy = async (req, res) => {
  try {
    await JadwalKategori.destroy({
      where: {
        id: req.params.id,
        sekolahId: req.user.sekolahId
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