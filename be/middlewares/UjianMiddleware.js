const { Op } = require("sequelize");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");
const PesertaTest = require("../models/PesertaTestModel");

module.exports.ujianMiddleware = async (req, res, next) => {
  try {
    const login = await PesertaLogin.findOne({
      where: {
        pesertaId: req.user.id,
        end: {
          [Op.eq]: null
        }
      },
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
          ],
          where: {
            active: true
          }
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
    if (login) {
      const start = new Date(login.start);
      const duration = login.jadwal.duration;
      const total = new Date(start.getTime() + (duration * 60 * 1000));
      const now = new Date();

      if (total.getTime() < now.getTime()) {
        // Exam time expired but DON'T auto-close here.
        // Return the exam data with server_time so the client can:
        // 1. Detect the exam is expired (timeUp)
        // 2. Flush pending offline answers via PUT (TesMiddleware allows autoClose)
        // 3. Finalize via PATCH (TesMiddleware allows autoClose)
        // This prevents data loss when peserta reconnects after being offline.
        return res.json({ ...login.toJSON(), server_time: Date.now(), expired: true });
      }
      return res.json({ ...login.toJSON(), server_time: Date.now() });
    }
    next();
  } catch (error) {
    console.error('[UjianMiddleware] Error:', error.message);
    return res.status(500).json({ message: 'Tidak dapat memuat data' });
  }
}