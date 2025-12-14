const express = require('express');
const { checkLogin, getUsers, updateAccount, UserLogin, UserLogout, UserRegister } = require('../controllers/UserController.js');
const auth = require('../middlewares/AuthMiddleware.js');
const { loginRateLimiter, registerRateLimiter } = require('../middlewares/RateLimitMiddleware.js');
const { role } = require('../middlewares/RoleMiddleware.js');

const router = express.Router();

router.post('/login', loginRateLimiter, UserLogin);
router.get('/check', auth, checkLogin);
router.put('/account', auth, updateAccount);
router.get('/users', auth, role(['OPERATOR', 'SUPERADMIN']), getUsers);

const allowPublicRegister = String(process.env.ALLOW_PUBLIC_REGISTER || '').toLowerCase() === 'true';
if (allowPublicRegister) {
  router.post('/register', registerRateLimiter, UserRegister);
} else {
  router.post('/register', auth, role(['SUPERADMIN']), UserRegister);
}

router.post('/logout', auth, UserLogout);

module.exports = router;