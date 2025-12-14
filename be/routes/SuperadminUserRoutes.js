const express = require('express');
const auth = require('../middlewares/AuthMiddleware.js');
const { role } = require('../middlewares/RoleMiddleware.js');
const { getUsers, createUser, updateUser, deleteUser } = require('../controllers/SuperadminUserController.js');

const router = express.Router();

router.get('/', auth, role(['SUPERADMIN']), getUsers);
router.post('/', auth, role(['SUPERADMIN']), createUser);
router.put('/:id', auth, role(['SUPERADMIN']), updateUser);
router.delete('/:id', auth, role(['SUPERADMIN']), deleteUser);

module.exports = router;
