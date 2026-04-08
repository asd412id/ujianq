const sekolahBackupService = require('../services/SekolahBackupService');
const { sendStatus } = require('../utils/ResponseHelper');

module.exports.backup = async (req, res) => {
  try {
    const { archive, filename } = await sekolahBackupService.backup({
      paramId: req.params?.id,
      sekolahId: req.user.sekolahId,
      queryInclude: req.query?.include
    });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    archive.on('error', (err) => {
      console.error('[Backup] Archive error:', err.message);
      try {
        res.status(500).end(err.message);
      } catch {
        void err;
      }
    });

    archive.pipe(res);
    await archive.finalize();
  } catch (error) {
    return sendStatus(res, 500, 'Gagal membuat backup: ' + error.message);
  }
};

module.exports.restore = async (req, res) => {
  try {
    const result = await sekolahBackupService.restore({
      paramId: req.params?.id,
      sekolahId: req.user.sekolahId,
      mode: req.body?.mode,
      include: req.body?.include,
      allowDifferentSchoolId: req.body?.allowDifferentSchoolId,
      backupFile: req.files?.backup
    });
    if (result.error) {
      if (result.fromSekolahId) {
        return res.status(result.status).json({
          message: result.error,
          fromSekolahId: result.fromSekolahId,
          toSekolahId: result.toSekolahId
        });
      }
      return sendStatus(res, result.status, result.error);
    }
    return sendStatus(res, result.status, result.message);
  } catch (error) {
    return sendStatus(res, 500, 'Gagal melakukan restore: ' + error.message);
  }
};
