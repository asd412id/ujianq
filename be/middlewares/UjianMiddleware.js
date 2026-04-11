const { Op } = require("sequelize");
const Jadwal = require("../models/JadwalModel");
const PesertaLogin = require("../models/PesertaLoginModel");
const PesertaTest = require("../models/PesertaTestModel");
const Peserta = require("../models/PesertaModel");
const examStore = require("../utils/ExamRedisStore");
const { isRedisReady } = require("../configs/Redis");

module.exports.ujianMiddleware = async (req, res, next) => {
  try {
    // 1. Try Redis first for active exam
    if (isRedisReady()) {
      const loginId = await examStore.getActiveLoginId(req.user.id);
      if (loginId) {
        const session = await examStore.getExamSession(loginId);
        if (session && !session.end) {
          const tests = await examStore.getExamTests(loginId);
          if (tests && Object.keys(tests).length) {
            const start = new Date(session.start);
            const total = start.getTime() + (session.duration * 60 * 1000);
            const now = Date.now();
            const expired = total < now;

            // Build response matching the DB shape for frontend compat
            const pesertaTests = Object.entries(tests)
              .map(([id, t]) => ({
                id,
                type: t.type,
                num: t.num,
                text: t.text,
                options: t.options,
                labels: t.labels,
                relations: t.relations,
                jawaban: t.jawaban,
              }))
              .sort((a, b) => (a.num - b.num) || String(a.id).localeCompare(String(b.id)));

            const result = {
              id: loginId,
              pesertaId: session.pesertaId,
              jadwalId: session.jadwalId,
              start: session.start,
              end: session.end,
              current_number: session.currentNumber,
              total_bobot: session.totalBobot,
              partial_scoring: session.partialScoring,
              jadwal: {
                name: session.jadwalName,
                start: session.start,
                end: session.jadwalEnd,
                duration: session.duration,
                show_score: session.showScore,
                strict_page: session.strictPage,
              },
              peserta_tests: pesertaTests,
              server_time: Date.now(),
            };

            if (expired) result.expired = true;
            return res.json(result);
          }
        }
      }
    }

    // 2. Fallback: DB query (original logic)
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
            'jawaban',
            'corrects',
            'answer',
            'bobot',
            'nilai'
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

      // Lazy warm-up: populate Redis for subsequent requests
      const pesertaRow = { name: req.user.name, username: req.user.username, ruang: req.user.ruang };
      examStore.warmUpExam({
        loginId: login.id,
        pesertaId: req.user.id,
        jadwalId: login.jadwalId,
        start: login.start,
        duration,
        totalBobot: parseFloat(login.total_bobot) || 0,
        partialScoring: login.partial_scoring !== false,
        showScore: !!login.jadwal.show_score,
        strictPage: !!login.jadwal.strict_page,
        jadwalName: login.jadwal.name,
        jadwalEnd: login.jadwal.end,
        ruang: pesertaRow?.ruang || '',
        pesertaName: pesertaRow?.name || '',
        pesertaUsername: pesertaRow?.username || '',
        tests: login.peserta_tests || [],
      }).catch(err => console.warn('[UjianMiddleware] Redis warmup failed:', err.message));

      // Strip scoring fields before sending to client (they were needed for warmUp above)
      const loginJson = login.toJSON();
      if (Array.isArray(loginJson.peserta_tests)) {
        loginJson.peserta_tests = loginJson.peserta_tests.map(({ corrects, answer, bobot, nilai, ...safe }) => safe);
      }

      if (total.getTime() < now.getTime()) {
        return res.json({ ...loginJson, server_time: Date.now(), expired: true });
      }
      return res.json({ ...loginJson, server_time: Date.now() });
    }
    next();
  } catch (error) {
    console.error('[UjianMiddleware] Error:', error.message);
    return res.status(500).json({ message: 'Tidak dapat memuat data' });
  }
}
