module.exports.role = (role = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (req.user.role === 'SUPERADMIN') {
      return next();
    }
    if (!role.includes(req.user.role)) {
      return res.status(403).json({
        message: 'Anda tidak memiliki akses'
      });
    }
    next();
  }
}