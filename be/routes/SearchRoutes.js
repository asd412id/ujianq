const express = require('express');
const { soal, ruang, mapel, penilai, soalKategori, soalByJadwal } = require('../controllers/SearchController.js');
const auth = require('../middlewares/AuthMiddleware.js');
const { role } = require('../middlewares/RoleMiddleware.js');

const router = express.Router();

router.get('/soal', auth, role(['OPERATOR', 'ADMIN', 'PENILAI']), soal);
router.get('/soal/:jid', auth, role(['OPERATOR', 'ADMIN', 'PENILAI']), soalByJadwal);
router.get('/ruang', auth, role(['OPERATOR', 'ADMIN']), ruang);
router.get('/mapel', auth, role(['OPERATOR', 'ADMIN', 'PENILAI']), mapel);
router.get('/penilai', auth, role(['OPERATOR', 'ADMIN']), penilai);
router.get('/soal-kategori', auth, role(['OPERATOR', 'ADMIN', 'PENILAI']), soalKategori);

module.exports = router;