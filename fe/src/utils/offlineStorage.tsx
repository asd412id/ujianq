import db from './examDB';

const LS_PREFIX = 'ujian:';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function lsGet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function lsRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch { /* noop */ }
}

async function isDexieAvailable() {
  try {
    await db.meta.put({ key: '_ping', ts: Date.now() });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Jawaban  (key = examId, value = { [ptId]: { num, type, jawaban, sent } })
// ---------------------------------------------------------------------------

export async function saveJawaban(examId, data) {
  if (!examId) return;
  try {
    await db.jawaban.put({ examId, data, updatedAt: Date.now() });
  } catch {
    lsSet(`${LS_PREFIX}${examId}:jawaban`, data);
  }
}

export async function loadJawaban(examId) {
  if (!examId) return null;
  try {
    const row = await db.jawaban.get(examId);
    if (row?.data) return row.data;
  } catch { /* fall through */ }
  return lsGet(`${LS_PREFIX}${examId}:jawaban`);
}

// ---------------------------------------------------------------------------
// Progress (key = examId, value = { number })
// ---------------------------------------------------------------------------

export async function saveProgress(examId, data) {
  if (!examId) return;
  try {
    await db.progress.put({ examId, data, updatedAt: Date.now() });
  } catch {
    lsSet(`${LS_PREFIX}${examId}:progress`, data);
  }
}

export async function loadProgress(examId) {
  if (!examId) return null;
  try {
    const row = await db.progress.get(examId);
    if (row?.data) return row.data;
  } catch { /* fall through */ }
  return lsGet(`${LS_PREFIX}${examId}:progress`);
}

// ---------------------------------------------------------------------------
// Exam Snapshot (full exam JSON for offline hydration)
// ---------------------------------------------------------------------------

export async function saveExamSnapshot(examId, ujian) {
  if (!examId || !ujian) return;
  try {
    await db.examSnapshot.put({ examId, data: ujian, updatedAt: Date.now() });
    await db.meta.put({ key: 'activeExamId', value: String(examId) });
  } catch {
    lsSet('ujian:activeExamId', String(examId));
    lsSet('ujian:activeExamData', ujian);
  }
}

export async function loadExamSnapshot() {
  try {
    const activeMeta = await db.meta.get('activeExamId');
    const activeId = activeMeta?.value;
    if (!activeId) throw new Error('no active');
    const row = await db.examSnapshot.get(activeId);
    if (row?.data) return row.data;
  } catch { /* fall through */ }

  // Fallback: read from localStorage
  const id = lsGet('ujian:activeExamId');
  if (!id) return null;
  return lsGet('ujian:activeExamData');
}

// ---------------------------------------------------------------------------
// Clear exam cache
// ---------------------------------------------------------------------------

export async function clearExamCache(examId) {
  if (!examId) return;

  // Dexie
  try {
    await db.jawaban.delete(examId);
    await db.progress.delete(examId);
    await db.pendingFinish.delete(examId);
    const activeMeta = await db.meta.get('activeExamId');
    if (String(activeMeta?.value || '') === String(examId)) {
      await db.examSnapshot.delete(examId);
      await db.meta.delete('activeExamId');
    }
  } catch { /* noop */ }

  // localStorage legacy
  lsRemove(`${LS_PREFIX}${examId}:jawaban`);
  lsRemove(`${LS_PREFIX}${examId}:progress`);
  lsRemove(`${LS_PREFIX}${examId}:pendingFinish`);
  try {
    const activeId = lsGet('ujian:activeExamId');
    if (String(activeId || '') === String(examId)) {
      lsRemove('ujian:activeExamId');
      lsRemove('ujian:activeExamData');
    }
  } catch { /* noop */ }
}

// ---------------------------------------------------------------------------
// Cleanup old exams (> maxAgeMs, default 24h)
// ---------------------------------------------------------------------------

export async function cleanupOldExams(maxAgeMs = 24 * 60 * 60 * 1000) {
  const cutoff = Date.now() - maxAgeMs;
  let activeExamId = '';
  let dexieAvailable = false;
  try {
    const activeMeta = await db.meta.get('activeExamId');
    activeExamId = String(activeMeta?.value ?? '');
    dexieAvailable = true;
  } catch { /* noop */ }

  try {
    const isExpired = (r) => (r.updatedAt || 0) < cutoff && String(r.examId) !== activeExamId;
    const oldJawaban = await db.jawaban.filter(isExpired).toArray();
    const oldProgress = await db.progress.filter(isExpired).toArray();
    const oldSnapshots = await db.examSnapshot.filter(isExpired).toArray();

    const ids = new Set([
      ...oldJawaban.map(r => r.examId),
      ...oldProgress.map(r => r.examId),
      ...oldSnapshots.map(r => r.examId)
    ]);

    if (ids.size > 0) {
      await db.jawaban.bulkDelete([...ids]);
      await db.progress.bulkDelete([...ids]);
      await db.examSnapshot.bulkDelete([...ids]);
    }
  } catch { /* noop */ }

  // Legacy localStorage keys are the fallback store when IndexedDB is
  // unavailable; only clean them once Dexie is actually usable.
  if (!dexieAvailable) return;

  // Also clean migrated legacy localStorage ujian keys (best-effort), never the active exam.
  try {
    const legacyActiveId = activeExamId || String(lsGet('ujian:activeExamId') || '');
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('ujian:')) continue;
      if (!k.endsWith(':jawaban') && !k.endsWith(':progress') && !k.endsWith(':pendingFinish')) continue;
      if (legacyActiveId && (
        k === `${LS_PREFIX}${legacyActiveId}:jawaban` ||
        k === `${LS_PREFIX}${legacyActiveId}:progress` ||
        k === `${LS_PREFIX}${legacyActiveId}:pendingFinish`
      )) continue;
      keys.push(k);
    }
    keys.forEach(k => lsRemove(k));
  } catch { /* noop */ }
}

// ---------------------------------------------------------------------------
// Migrate legacy localStorage data into IndexedDB (run once)
// ---------------------------------------------------------------------------

export async function migrateLegacyData() {
  try {
    const migrated = await db.meta.get('_migrated_ls');
    if (migrated) return;

    const available = await isDexieAvailable();
    if (!available) return;

    // Find all ujian:*:jawaban and ujian:*:progress keys
    const jawabanKeys = [];
    const progressKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.endsWith(':jawaban') && k.startsWith('ujian:')) jawabanKeys.push(k);
      if (k.endsWith(':progress') && k.startsWith('ujian:')) progressKeys.push(k);
    }

    for (const k of jawabanKeys) {
      const parts = k.split(':');
      const examId = parts.length >= 3 ? parts.slice(1, -1).join(':') : null;
      const data = lsGet(k);
      if (data && examId) {
        await db.jawaban.put({ examId, data, updatedAt: Date.now() });
        lsRemove(k);
      }
    }

    for (const k of progressKeys) {
      const parts = k.split(':');
      const examId = parts.length >= 3 ? parts.slice(1, -1).join(':') : null;
      const data = lsGet(k);
      if (data && examId) {
        await db.progress.put({ examId, data, updatedAt: Date.now() });
        lsRemove(k);
      }
    }

    // Migrate active exam snapshot
    const activeId = lsGet('ujian:activeExamId');
    const activeData = lsGet('ujian:activeExamData');
    if (activeId && activeData) {
      await db.examSnapshot.put({ examId: activeId, data: activeData, updatedAt: Date.now() });
      await db.meta.put({ key: 'activeExamId', value: String(activeId) });
      lsRemove('ujian:activeExamId');
      lsRemove('ujian:activeExamData');
    }

    await db.meta.put({ key: '_migrated_ls', ts: Date.now() });
  } catch {
    // Migration is best-effort; if it fails, localStorage fallback still works
  }
}

// ---------------------------------------------------------------------------
// Storage estimate
// ---------------------------------------------------------------------------

export async function getStorageEstimate() {
  try {
    if (navigator?.storage?.estimate) {
      const { usage, quota } = await navigator.storage.estimate();
      const pct = quota > 0 ? Math.round((usage / quota) * 100) : 0;
      return { usage, quota, pct };
    }
  } catch { /* noop */ }
  return { usage: 0, quota: 0, pct: 0 };
}

// ---------------------------------------------------------------------------
// Pending Finish (queued when user finishes exam while offline)
// ---------------------------------------------------------------------------

export async function savePendingFinish(examId) {
  if (!examId) return;
  try {
    await db.pendingFinish.put({ examId, createdAt: Date.now() });
  } catch {
    lsSet(`${LS_PREFIX}${examId}:pendingFinish`, { examId, createdAt: Date.now() });
  }
}

export async function loadPendingFinish(examId) {
  if (!examId) return null;
  try {
    const row = await db.pendingFinish.get(examId);
    if (row) return row;
  } catch { /* fall through */ }
  return lsGet(`${LS_PREFIX}${examId}:pendingFinish`);
}

export async function clearPendingFinish(examId) {
  if (!examId) return;
  try {
    await db.pendingFinish.delete(examId);
  } catch { /* noop */ }
  lsRemove(`${LS_PREFIX}${examId}:pendingFinish`);
}

// ---------------------------------------------------------------------------
// Init: call once on app startup
// ---------------------------------------------------------------------------

export async function initOfflineStorage() {
  await migrateLegacyData();
  await cleanupOldExams();
}
