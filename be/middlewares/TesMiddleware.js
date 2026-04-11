const { Op } = require("sequelize");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");
const examStore = require("../utils/ExamRedisStore");
const { isRedisReady } = require("../configs/Redis");

module.exports.tesMiddleware = async (req, res, next) => {
  try {
    const { loginId } = req.params;
    const reqPath = String(req.path || '');
    const isLateSubmit = reqPath.endsWith('/late-submit') || reqPath.endsWith('/force-stop');

    // 1. Try Redis first
    if (isRedisReady()) {
      const session = await examStore.getExamSession(loginId);
      if (session && String(session.pesertaId) === String(req.user.id)) {
        const hasEnded = !!session.end;

        // For non-late-submit, only accept active (unfinished) exams
        if (!isLateSubmit && hasEnded) {
          return res.status(406).json({ message: 'Ujian telah selesai' });
        }

        const start = new Date(session.start);
        const total = start.getTime() + (session.duration * 60 * 1000);
        const now = Date.now();

        if (total < now) {
          if (isLateSubmit) {
            // Build a login-like object compatible with saveJawaban
            req.login = {
              id: loginId,
              start: session.start,
              end: session.end,
              total_bobot: session.totalBobot,
              partial_scoring: session.partialScoring,
              jadwalId: session.jadwalId,
              jadwal: {
                name: session.jadwalName,
                duration: session.duration,
                show_score: session.showScore,
              },
              _fromRedis: true,
            };
            req.autoClose = true;
            return next();
          }
          // Time expired and not late-submit: close exam
          const [affectedRows] = await PesertaLogin.update({ end: new Date() }, { where: { id: loginId, pesertaId: req.user.id, end: null } });
          if (affectedRows > 0) {
            await examStore.markExamEnded(loginId, req.user.id, session.jadwalId, session.ruang || null);
          }
          return res.status(406).json({ message: 'Ujian telah selesai' });
        }

        req.login = {
          id: loginId,
          start: session.start,
          end: session.end,
          total_bobot: session.totalBobot,
          partial_scoring: session.partialScoring,
          jadwalId: session.jadwalId,
          jadwal: {
            name: session.jadwalName,
            duration: session.duration,
            show_score: session.showScore,
          },
          _fromRedis: true,
        };
        return next();
      }
    }

    // 2. Fallback: DB query (original logic)
    const loginWhere = {
      id: loginId,
      pesertaId: req.user.id
    };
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
