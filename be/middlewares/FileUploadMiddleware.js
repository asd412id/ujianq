/**
 * File upload validation middleware.
 * Validates file extensions and MIME types against a safe whitelist.
 */

const SAFE_EXTENSIONS = new Set([
  // Images
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg',
  // Documents
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  // Archives (for backup restore only)
  'zip',
]);

const SAFE_MIMES = new Set([
  // Images
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Archives
  'application/zip', 'application/x-zip-compressed',
]);

/**
 * Validate uploaded files against extension and MIME type whitelists.
 * Rejects files with dangerous extensions (.php, .js, .exe, etc.) or mismatched MIME types.
 *
 * Usage: router.post('/upload', validateUpload, handler);
 *
 * @param {string[]} allowedExtensions - Optional subset of SAFE_EXTENSIONS to allow
 */
const validateUpload = (allowedExtensions) => {
  const allowed = allowedExtensions
    ? new Set(allowedExtensions.map((e) => e.toLowerCase().replace(/^\./, '')))
    : SAFE_EXTENSIONS;

  return (req, res, next) => {
    const files = req.files;
    if (!files) return next();

    const entries = Array.isArray(files) ? files : Object.values(files);

    for (const file of entries.flat()) {
      if (!file || !file.name) continue;

      // Check extension
      const ext = file.name.split('.').pop().toLowerCase();
      if (!allowed.has(ext)) {
        return res.status(400).json({
          message: `Tipe file ".${ext}" tidak diizinkan`,
        });
      }

      // Check MIME type (if detected)
      if (file.mimetype && !SAFE_MIMES.has(file.mimetype.toLowerCase())) {
        return res.status(400).json({
          message: `Tipe file "${file.mimetype}" tidak diizinkan`,
        });
      }
    }

    next();
  };
};

module.exports = { validateUpload, SAFE_EXTENSIONS, SAFE_MIMES };
