const { Op } = require("sequelize");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");

module.exports.tesMiddleware = async (req, res, next) => {
  try {
    const { loginId } = req.params;
    const reqPath = String(req.path || '');
    const isLateSubmit = req.method === 'PUT' || req.method === 'PATCH' || reqPath.endsWith('/late-submit') || reqPath.endsWith('/force-stop');

    const loginWhere = {
      id: loginId,
      pesertaId: req.user.id
    };
    // For GET requests (loading exam), only find active (unfinished) logins.
    // For PUT/PATCH (save jawaban / stop ujian), allow ended logins so late
    // submissions and explicit stop requests can still proceed.
    if (!isLateSubmit) {
      loginWhere.end = { [Op.eq]: null };
    }

    const login = await PesertaLogin.findOne({
      where: loginWhere,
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
      if (isLateSubmit) {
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