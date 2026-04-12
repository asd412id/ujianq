const express = require('express');
const { getUjians, getTes, saveJawaban, stopUjian, getSelesai, lateSubmitJawaban } = require('../controllers/UjianController.js');
const auth = require('../middlewares/AuthMiddleware.js');
const { tesMiddleware } = require('../middlewares/TesMiddleware.js');
const { ujianMiddleware } = require('../middlewares/UjianMiddleware.js');

const router = express.Router();

const pesertaOnly = (req, res, next) => {
  if (!req.user?.dataValues?.isPeserta) {
    return res.status(403).json({ message: 'Akses hanya untuk peserta ujian' });
  }
  next();
};

router.get('/', auth, pesertaOnly, ujianMiddleware, getUjians);
router.get('/selesai', auth, pesertaOnly, getSelesai);
router.post('/tes', auth, pesertaOnly, ujianMiddleware, getTes);
router.put('/:loginId', auth, pesertaOnly, tesMiddleware, saveJawaban);
router.patch('/:loginId', auth, pesertaOnly, tesMiddleware, stopUjian);
router.post('/:loginId/force-stop', auth, pesertaOnly, tesMiddleware, stopUjian);
router.post('/:loginId/late-submit', auth, pesertaOnly, tesMiddleware, lateSubmitJawaban);

module.exports = router;
