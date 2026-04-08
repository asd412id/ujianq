const { Op } = require("sequelize");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");

module.exports.tesMiddleware = async (req, res, next) => {
  try {
    const { loginId } = req.params;
    const login = await PesertaLogin.findOne({
      where: {
        id: loginId,
        pesertaId: req.user.id,
        end: {
          [Op.eq]: null
        }
      },
      include: [
        {
          model: Jadwal,
          required: true,
          attributes: [
            'name',
            'start',
            'end',
            'duration',
            'show_score',
          ],
          where: {
            active: true
          }
        }
      ]
    });
    if (!login) {
      return res.status(406).json({ message: 'Ujian telah selesai' });
    }

    const start = new Date(login.start);
    const duration = login.jadwal.duration;
    const total = new Date(start.getTime() + (duration * 60 * 1000));
    const now = new Date();

    if (total.getTime() < now.getTime()) {
      // On PUT (save jawaban), let the request proceed so answers are saved before auto-close
      if (req.method === 'PUT') {
        req.login = login;
        req.autoClose = true;
        return next();
      }
      // On PATCH (stop ujian), also allow through - exam is already expired, just close it
      if (req.method === 'PATCH') {
        req.login = login;
        req.autoClose = true;
        return next();
      }
      await login.update({ end: now });
      return res.status(406).json({ message: 'Ujian telah selesai' });
    }

    req.login = login;
    next();
  } catch (error) {
    console.error('[TesMiddleware]', error);
    return res.status(500).json({ message: 'Tidak dapat memuat data' });
  }
}