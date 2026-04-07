/**
 * Send a JSON status response.
 * Extracted from 14 controllers that duplicated this pattern.
 */
function sendStatus(res, status, message) {
  return res.status(status).json({ message });
}

/**
 * Check if user has operator-like privileges.
 * SUPERADMIN always has operator access.
 */
function isOperatorLike(user) {
  return user?.role === 'OPERATOR' || user?.role === 'SUPERADMIN';
}

module.exports = { sendStatus, isOperatorLike };
