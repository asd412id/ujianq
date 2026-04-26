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
const { connectRedis, closeRedis } = require('./configs/Redis');
const { closeQueues } = require('./queues');

// ── Startup validation ──
const appEnv = (process.env.APP_ENV || 'development').toLowerCase();
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  if (appEnv === 'production') {
    throw new Error('JWT_SECRET environment variable is required (min 16 chars) in production');
  }
  console.warn('[App] WARNING: JWT_SECRET is missing or too short (< 16 chars). Set a strong secret before deploying.');
}
if (appEnv === 'production') {
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY environment variable is required in production');
  }
}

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
  origin: allowedOrigins.length ? allowedOrigins : (appEnv === 'production' ? false : true)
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
const importBodyLimit = process.env.IMPORT_BODY_LIMIT || '50mb';
const uploadMaxBytes = Number(process.env.UPLOAD_MAX_BYTES || 10 * 1024 * 1024);

const isSoalItemWriteRequest = (req) => (
  ['POST', 'PUT'].includes(req.method)
  && /^\/api\/v1\/soal-items\/[^/]+(?:\/import|\/[^/]+)?\/?$/.test(req.path)
);

app.use((req, res, next) => {
  const limit = isSoalItemWriteRequest(req) ? importBodyLimit : bodyLimit;
  return bodyParser.json({ limit })(req, res, next);
});
app.use((req, res, next) => {
  const limit = isSoalItemWriteRequest(req) ? importBodyLimit : bodyLimit;
  return bodyParser.urlencoded({ extended: true, limit, parameterLimit: 1000 })(req, res, next);
});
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

// Global error handler
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({ message: 'File import terlalu besar. Kecilkan ukuran gambar atau pisah file Excel.' });
  }
  console.error('[Unhandled]', err);
  if (!res.headersSent) {
    res.status(500).json({ message: 'Terjadi kesalahan pada server' });
  }
});

let server;

(async () => {
  try {
    if (appEnv !== 'production' && process.env.DB_SYNC === 'true') {
      console.log('[App] Running db.sync({ alter: true }) because DB_SYNC=true');
      await db.sync({ alter: true });
    } else if (appEnv === 'production') {
      const autoMigrate = require('./migrations/autoMigrate');
      await autoMigrate(db);
    }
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
      } else if (appEnv !== 'production') {
        console.log("Skipping superadmin creation: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD required");
      }
    }
  } catch (error) {
    console.error('[DB init]', error);
    if (appEnv === 'production') {
      console.error('[App] Database initialization failed in production, exiting.');
      process.exit(1);
    }
  }

  // Connect to Redis (non-blocking — app works without it)
  await connectRedis();

  server = app.listen(PORT, () => {
    if (appEnv !== 'production') {
      console.log(`Listening Port ` + PORT);
    }
  });
})();

// ── Graceful shutdown ──
let shuttingDown = false;
const SHUTDOWN_TIMEOUT_MS = 15000;

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[App] ${signal} received, shutting down...`);

  // Force exit after timeout
  const forceTimer = setTimeout(() => {
    console.error('[App] Forced shutdown after timeout');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceTimer.unref();

  // Stop accepting new connections and drain existing ones
  if (server) {
    await new Promise((resolve) => {
      server.close(() => {
        console.log('[App] HTTP server closed');
        resolve();
      });
    });
  }

  try {
    // Flush all dirty exam data to DB before shutting down
    const examStore = require('./utils/ExamRedisStore');
    const { flushExamToDb } = require('./services/UjianService');
    const dirtyLoginIds = await examStore.getAllDirtyLoginIds();
    if (dirtyLoginIds.length) {
      console.log(`[App] Flushing ${dirtyLoginIds.length} dirty exam(s) to DB...`);
      await Promise.allSettled(dirtyLoginIds.map(id => flushExamToDb(id)));
      console.log('[App] Exam flush complete');
    }

    await closeQueues();
    await closeRedis();
    await db.close();
  } catch (err) {
    console.error('[App] Shutdown error:', err.message);
  }

  console.log('[App] Shutdown complete');
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[App] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[App] Uncaught exception:', err);
  gracefulShutdown('uncaughtException');
});