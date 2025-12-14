const express = require('express');
const auth = require('../middlewares/AuthMiddleware.js');
const { role } = require('../middlewares/RoleMiddleware.js');
const { destroy, getSekolah, getSekolahs, store, getStats, selectSekolahs } = require('../controllers/SuperadminSekolahController.js');

const router = express.Router();

router.get('/', auth, role(['SUPERADMIN']), getSekolahs);
router.get('/select', auth, role(['SUPERADMIN']), selectSekolahs);
router.get('/stats', auth, role(['SUPERADMIN']), getStats);
router.get('/:id', auth, role(['SUPERADMIN']), getSekolah);
router.post('/', auth, role(['SUPERADMIN']), store);
router.put('/:id', auth, role(['SUPERADMIN']), store);
router.delete('/:id', auth, role(['SUPERADMIN']), destroy);

module.exports = router;
