const express = require('express');
const cors = require('cors');
const UserRoutes = require('./routes/UserRoutes.js');
const SekolahRoutes = require('./routes/SekolahRoutes.js');
const MapelRoutes = require('./routes/MapelRoutes.js');
const PenilaiRoutes = require('./routes/PenilaiRoutes.js');
const PesertaRoutes = require('./routes/PesertaRoutes.js');
const SoalKategoriRoutes = require('./routes/SoalKategoriRoutes.js');
const SoalRoutes = require('./routes/SoalRoutes.js');
const SoalItemRoutes = require('./routes/SoalItemRoutes.js');
const JadwalKategoriRoutes = require('./routes/JadwalKategoriRoutes.js');
const SearchRoutes = require('./routes/SearchRoutes.js');
const JadwalRoutes = require('./routes/JadwalRoutes.js');
const NilaiRoutes = require('./routes/NilaiRoutes.js');
const UjianRoutes = require('./routes/UjianRoutes.js');
const bodyParser = require('body-parser');
const cookie = require('cookie-parser');
require('dotenv').config();
const fileUpload = require('express-fileupload');
const path = require('path');
const db = require('./configs/Database.js');
const User = require('./models/UserModel.js');
const SuperadminSekolahRoutes = require('./routes/SuperadminSekolahRoutes.js');
const SuperadminUserRoutes = require('./routes/SuperadminUserRoutes.js');
const { startExamScheduler } = require('./services/ExamScheduler.js');

const PORT = process.env.APP_PORT || 8000;

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

const allowedOrigins = (process.env.APP_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({
  credentials: true,
  origin: allowedOrigins.length ? allowedOrigins : (process.env.APP_ENV === 'production' ? false : true)
}));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  next();
});
app.use(cookie());

const bodyLimit = process.env.BODY_LIMIT || '10mb';
const uploadMaxBytes = Number(process.env.UPLOAD_MAX_BYTES || 10 * 1024 * 1024);

app.use(bodyParser.json({ limit: bodyLimit }));
app.use(bodyParser.urlencoded({ extended: true, limit: bodyLimit, parameterLimit: 5000 }));
app.use(fileUpload({
  limits: { fileSize: uploadMaxBytes },
  abortOnLimit: true
}));

const assetsBasePath = process.env.APP_ASSETS_PATH ? path.resolve(process.env.APP_ASSETS_PATH) : null;
if (assetsBasePath) {
  app.use('/assets', express.static(path.join(assetsBasePath, 'assets')));
}

const _API = '/api/v1';

app.use(_API, UserRoutes);
app.use(`${_API}/sekolah`, SekolahRoutes);
app.use(`${_API}/mapels`, MapelRoutes);
app.use(`${_API}/penilais`, PenilaiRoutes);
app.use(`${_API}/pesertas`, PesertaRoutes);
app.use(`${_API}/soal-kategories`, SoalKategoriRoutes);
app.use(`${_API}/soals`, SoalRoutes);
app.use(`${_API}/soal-items`, SoalItemRoutes);
app.use(`${_API}/jadwal-kategories`, JadwalKategoriRoutes);
app.use(`${_API}/jadwals`, JadwalRoutes);
app.use(`${_API}/nilais`, NilaiRoutes);
app.use(`${_API}/ujian`, UjianRoutes);
app.use(`${_API}/search`, SearchRoutes);
app.use(`${_API}/superadmin/sekolahs`, SuperadminSekolahRoutes);
app.use(`${_API}/superadmin/users`, SuperadminUserRoutes);

(async () => {
  try {
    await db.sync();
    const userCount = await User.count();
    if (!userCount) {
      const email = process.env.SUPERADMIN_EMAIL;
      const password = process.env.SUPERADMIN_PASSWORD;
      const name = process.env.SUPERADMIN_NAME || 'Superadmin';

      if (email && password) {
        await User.create({
          name,
          email,
          password,
          role: 'SUPERADMIN'
        });
        console.log("Superadmin created");
      } else if (process.env.APP_ENV !== 'production') {
        await User.create({
          name: 'Superadmin',
          email: 'superadmin@ujianq.local',
          password: 'password',
          role: 'SUPERADMIN'
        });
        console.log("Superadmin created");
      }
    }
  } catch (error) {
    console.log(error);
  }
})();

app.listen(PORT, () => {
  if (process.env.APP_ENV !== 'production') {
    console.log(`Listening Port ` + PORT);
  }
  startExamScheduler();
});