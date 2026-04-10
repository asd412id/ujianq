const express = require('express');
const { getData, updateSekolah, getStatus } = require('../controllers/SekolahController.js');
const { backup, restore, getRestoreStatus } = require('../controllers/SekolahBackupController.js');
const auth = require('../middlewares/AuthMiddleware.js');
const { role } = require('../middlewares/RoleMiddleware.js');

const router = express.Router();

router.get('/', auth, role(['OPERATOR']), getData);
router.get('/status', auth, role(['OPERATOR', 'PENILAI']), getStatus);
router.post('/', auth, role(['OPERATOR']), updateSekolah);

router.get('/backup', auth, role(['OPERATOR']), backup);
router.post('/restore', auth, role(['OPERATOR']), restore);
router.get('/restore/:jobId', auth, role(['OPERATOR']), getRestoreStatus);

module.exports = router;