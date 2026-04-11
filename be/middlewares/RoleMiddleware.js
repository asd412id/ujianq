module.exports.role = (role = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (req.user.role === 'SUPERADMIN') {
      // SUPERADMIN can only access non-sekolah-scoped routes without x-sekolah-id;
      // AuthMiddleware already validates sekolahId header when needed.
      return next();
    }
    if (!role.includes(req.user.role)) {
      return res.status(403).json({
        message: 'Anda tidak memiliki akses'
      });
    }
    // Ensure sekolahId is always set for non-SUPERADMIN roles
    if (!req.user.sekolahId) {
      return res.status(403).json({ message: 'Sekolah tidak terkait dengan akun Anda' });
    }
    next();
  }
}