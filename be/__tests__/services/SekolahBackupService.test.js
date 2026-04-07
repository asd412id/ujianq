// Unit tests for SekolahBackupService

// ─── mocks ───────────────────────────────────────────────────────────
jest.mock('../../repositories/SekolahBackupRepository', () => {
  const mocks = {
    findSekolahByPk: jest.fn(),
    updateSekolah: jest.fn(),
    fetchUsersBySekolah: jest.fn(),
    fetchMapelsBySekolah: jest.fn(),
    fetchPesertasBySekolah: jest.fn(),
    fetchSoalKategoriesBySekolah: jest.fn(),
    fetchSoalsBySekolah: jest.fn(),
    fetchSoalItemsBySoalIds: jest.fn(),
    fetchJadwalKategoriesBySekolah: jest.fn(),
    fetchJadwalsByKategoriIds: jest.fn(),
    fetchPesertaLoginsByPesertaIds: jest.fn(),
    fetchPesertaTestsByLoginIds: jest.fn(),
    fetchUserMapel: jest.fn(),
    fetchUserJadwal: jest.fn(),
    fetchJadwalKategoriSoalKategori: jest.fn(),
    fetchJadwalSoal: jest.fn(),
    fetchJadwalPeserta: jest.fn(),
    fetchExistingIds: jest.fn(),
    fetchExistingEmails: jest.fn(),
    fetchExistingUsernames: jest.fn(),
    fetchSoalIdsBySekolah: jest.fn(),
    deleteExistingSchoolData: jest.fn(),
    bulkInsertRaw: jest.fn(),
    beginTransaction: jest.fn()
  };
  return jest.fn(() => mocks);
});
jest.mock('../../configs/Database.js', () => ({}));
jest.mock('../../models/SekolahModel.js', () => ({}));

jest.mock('../../utils/StorageUsage.js', () => ({
  assertSekolahStorageQuota: jest.fn(),
  getDirSizeSafe: jest.fn(() => 0),
  getFileSizeSafe: jest.fn(() => 0),
  getSekolahStorageUsedBytes: jest.fn(() => ({ usedBytes: 0 })),
  isWithin: jest.fn(() => true),
  syncSekolahStorageUsedBytes: jest.fn()
}));

jest.mock('archiver', () => {
  return jest.fn(() => ({
    append: jest.fn(),
    file: jest.fn(),
    directory: jest.fn(),
    finalize: jest.fn(),
    pipe: jest.fn(),
    on: jest.fn()
  }));
});

jest.mock('unzipper', () => ({
  Parse: jest.fn()
}));

const SekolahBackupService = require('../../services/SekolahBackupService');
const SekolahBackupRepository = require('../../repositories/SekolahBackupRepository');
const repo = new SekolahBackupRepository();

beforeEach(() => {
  jest.clearAllMocks();
  // default transaction mock
  repo.beginTransaction.mockResolvedValue({
    commit: jest.fn(),
    rollback: jest.fn()
  });
});

// ═══════════════════════════════════════════════════════════════
// HELPER TESTS
// ═══════════════════════════════════════════════════════════════

describe('SekolahBackupService helpers', () => {
  describe('_parseInclude', () => {
    test('returns all sections when null', () => {
      const result = SekolahBackupService._parseInclude(null);
      expect(result.size).toBe(8);
      expect(result.has('sekolah')).toBe(true);
      expect(result.has('users')).toBe(true);
      expect(result.has('assets')).toBe(true);
    });

    test('returns all sections when empty string', () => {
      const result = SekolahBackupService._parseInclude('');
      expect(result.size).toBe(8);
    });

    test('returns selected sections', () => {
      const result = SekolahBackupService._parseInclude('users,mapel,soal');
      expect(result.size).toBe(3);
      expect(result.has('users')).toBe(true);
      expect(result.has('mapel')).toBe(true);
      expect(result.has('soal')).toBe(true);
      expect(result.has('jadwal')).toBe(false);
    });

    test('ignores invalid section names', () => {
      const result = SekolahBackupService._parseInclude('users,invalid,mapel');
      expect(result.size).toBe(2);
      expect(result.has('users')).toBe(true);
      expect(result.has('mapel')).toBe(true);
    });

    test('returns all sections when all parts are invalid', () => {
      const result = SekolahBackupService._parseInclude('foo,bar');
      expect(result.size).toBe(8);
    });
  });

  describe('_parseBool', () => {
    test.each([
      [true, true],
      [false, false],
      ['1', true],
      ['true', true],
      ['yes', true],
      ['y', true],
      ['TRUE', true],
      ['YES', true],
      ['0', false],
      ['false', false],
      ['no', false],
      [null, false],
      [undefined, false]
    ])('parseBool(%j) => %j', (input, expected) => {
      expect(SekolahBackupService._parseBool(input)).toBe(expected);
    });
  });

  describe('_readIds', () => {
    test('extracts ids from rows', () => {
      const rows = [{ id: '1' }, { id: '2' }, { id: '' }, null];
      expect(SekolahBackupService._readIds(rows)).toEqual(['1', '2']);
    });

    test('returns empty array for non-array', () => {
      expect(SekolahBackupService._readIds(null)).toEqual([]);
    });

    test('uses custom key', () => {
      const rows = [{ uid: 'a' }, { uid: 'b' }];
      expect(SekolahBackupService._readIds(rows, 'uid')).toEqual(['a', 'b']);
    });
  });

  describe('_normalizeRowsDates', () => {
    test('converts date strings to Date objects', () => {
      const rows = [{ id: '1', createdAt: '2024-01-01T00:00:00.000Z', name: 'test' }];
      const result = SekolahBackupService._normalizeRowsDates(rows);
      expect(result[0].createdAt).toBeInstanceOf(Date);
      expect(result[0].name).toBe('test');
    });

    test('returns empty/falsy input as-is', () => {
      expect(SekolahBackupService._normalizeRowsDates([])).toEqual([]);
      expect(SekolahBackupService._normalizeRowsDates(null)).toBeNull();
      expect(SekolahBackupService._normalizeRowsDates(undefined)).toBeUndefined();
    });

    test('handles non-date strings', () => {
      const rows = [{ id: '1', createdAt: 'not-a-date' }];
      const result = SekolahBackupService._normalizeRowsDates(rows);
      expect(result[0].createdAt).toBe('not-a-date');
    });
  });

  describe('_resolveTargetSekolahId', () => {
    test('uses params.id when present', () => {
      const req = { params: { id: '42' }, user: { sekolahId: '99' } };
      expect(SekolahBackupService._resolveTargetSekolahId(req)).toBe('42');
    });

    test('falls back to user.sekolahId', () => {
      const req = { params: {}, user: { sekolahId: '99' } };
      expect(SekolahBackupService._resolveTargetSekolahId(req)).toBe('99');
    });
  });

  describe('_shouldIncludePivot', () => {
    test('returns true when both present', () => {
      const include = new Set(['users', 'mapel']);
      expect(SekolahBackupService._shouldIncludePivot(include, 'users', 'mapel')).toBe(true);
    });

    test('returns false when one missing', () => {
      const include = new Set(['users']);
      expect(SekolahBackupService._shouldIncludePivot(include, 'users', 'mapel')).toBe(false);
    });
  });

  describe('_rewriteSekolahIdInTables', () => {
    test('rewrites sekolahId in affected tables', () => {
      const backup = {
        meta: { sekolahId: 'old' },
        tables: {
          users: [{ id: '1', sekolahId: 'old', name: 'Test' }],
          mapels: [{ id: '2', sekolahId: 'old' }],
          pesertas: [{ id: '3', sekolahId: 'old' }],
          soal_kategories: [{ id: '4', sekolahId: 'old' }],
          jadwal_kategories: [{ id: '5', sekolahId: 'old' }]
        }
      };
      const include = new Set(['users', 'mapel', 'peserta', 'soal', 'jadwal']);
      const result = SekolahBackupService._rewriteSekolahIdInTables(backup, 'new', include);
      expect(result.tables.users[0].sekolahId).toBe('new');
      expect(result.tables.mapels[0].sekolahId).toBe('new');
      expect(result.tables.pesertas[0].sekolahId).toBe('new');
      expect(result.tables.soal_kategories[0].sekolahId).toBe('new');
      expect(result.tables.jadwal_kategories[0].sekolahId).toBe('new');
      expect(result.meta.sourceSekolahId).toBe('old');
      expect(result.meta.sekolahId).toBe('new');
    });

    test('returns backup as-is when null/no tables', () => {
      expect(SekolahBackupService._rewriteSekolahIdInTables(null, 'x', new Set())).toBeNull();
      const noTables = { meta: {} };
      expect(SekolahBackupService._rewriteSekolahIdInTables(noTables, 'x', new Set())).toBe(noTables);
    });

    test('skips rows without sekolahId property', () => {
      const backup = {
        meta: { sekolahId: 'old' },
        tables: {
          users: [{ id: '1', name: 'NoSekolah' }]
        }
      };
      const include = new Set(['users']);
      const result = SekolahBackupService._rewriteSekolahIdInTables(backup, 'new', include);
      expect(result.tables.users[0]).not.toHaveProperty('sekolahId');
    });
  });
});

// ═══════════════════════════════════════════════════════════════
// BACKUP TESTS
// ═══════════════════════════════════════════════════════════════

describe('SekolahBackupService.backup', () => {
  const makeReq = (overrides = {}) => ({
    params: { id: 's1' },
    user: { sekolahId: 's1' },
    query: {},
    ...overrides
  });

  beforeEach(() => {
    repo.findSekolahByPk.mockResolvedValue({
      id: 's1', name: 'Sekolah Test', opt: {}, maxStorageBytes: 1000000
    });
    repo.fetchUsersBySekolah.mockResolvedValue([]);
    repo.fetchMapelsBySekolah.mockResolvedValue([]);
    repo.fetchPesertasBySekolah.mockResolvedValue([]);
    repo.fetchSoalKategoriesBySekolah.mockResolvedValue([]);
    repo.fetchSoalsBySekolah.mockResolvedValue([]);
    repo.fetchSoalItemsBySoalIds.mockResolvedValue([]);
    repo.fetchJadwalKategoriesBySekolah.mockResolvedValue([]);
    repo.fetchJadwalsByKategoriIds.mockResolvedValue([]);
    repo.fetchPesertaLoginsByPesertaIds.mockResolvedValue([]);
    repo.fetchPesertaTestsByLoginIds.mockResolvedValue([]);
    repo.fetchUserMapel.mockResolvedValue([]);
    repo.fetchUserJadwal.mockResolvedValue([]);
    repo.fetchJadwalKategoriSoalKategori.mockResolvedValue([]);
    repo.fetchJadwalSoal.mockResolvedValue([]);
    repo.fetchJadwalPeserta.mockResolvedValue([]);
  });

  test('returns archive and filename', async () => {
    const req = makeReq();
    const result = await SekolahBackupService.backup(req);
    expect(result).toHaveProperty('archive');
    expect(result).toHaveProperty('filename');
    expect(result.filename).toMatch(/^backup-s1-\d+\.zip$/);
  });

  test('throws when sekolah not found', async () => {
    repo.findSekolahByPk.mockResolvedValue(null);
    const req = makeReq();
    await expect(SekolahBackupService.backup(req)).rejects.toThrow('Data sekolah tidak ditemukan');
  });

  test('queries all tables for default include', async () => {
    const req = makeReq();
    await SekolahBackupService.backup(req);
    expect(repo.fetchUsersBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.fetchMapelsBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.fetchPesertasBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.fetchSoalKategoriesBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.fetchSoalsBySekolah).toHaveBeenCalledWith('s1');
    expect(repo.fetchJadwalKategoriesBySekolah).toHaveBeenCalledWith('s1');
  });

  test('skips users table when not included', async () => {
    const req = makeReq({ query: { include: 'mapel' } });
    await SekolahBackupService.backup(req);
    expect(repo.fetchUsersBySekolah).not.toHaveBeenCalled();
    expect(repo.fetchMapelsBySekolah).toHaveBeenCalledWith('s1');
  });
});

// ═══════════════════════════════════════════════════════════════
// RESTORE TESTS
// ═══════════════════════════════════════════════════════════════

describe('SekolahBackupService.restore', () => {
  test('returns error when mode is invalid', async () => {
    const req = {
      params: { id: 's1' },
      user: { sekolahId: 's1' },
      body: { mode: 'invalid' },
      files: { backup: { data: Buffer.from('test') } }
    };
    const result = await SekolahBackupService.restore(req);
    expect(result).toEqual({ error: 'Mode restore tidak valid', status: 406 });
  });

  test('returns error when mode is empty', async () => {
    const req = {
      params: { id: 's1' },
      user: { sekolahId: 's1' },
      body: {},
      files: { backup: { data: Buffer.from('test') } }
    };
    const result = await SekolahBackupService.restore(req);
    expect(result).toEqual({ error: 'Mode restore tidak valid', status: 406 });
  });

  test('returns error when backup file is missing', async () => {
    const req = {
      params: { id: 's1' },
      user: { sekolahId: 's1' },
      body: { mode: 'replace' },
      files: null
    };
    const result = await SekolahBackupService.restore(req);
    expect(result).toEqual({ error: 'File backup tidak ditemukan', status: 406 });
  });

  test('returns error when files object has no backup', async () => {
    const req = {
      params: { id: 's1' },
      user: { sekolahId: 's1' },
      body: { mode: 'replace' },
      files: {}
    };
    const result = await SekolahBackupService.restore(req);
    expect(result).toEqual({ error: 'File backup tidak ditemukan', status: 406 });
  });
});

// ═══════════════════════════════════════════════════════════════
// ALL_SECTIONS constant
// ═══════════════════════════════════════════════════════════════

describe('ALL_SECTIONS', () => {
  test('contains expected sections', () => {
    expect(SekolahBackupService._ALL_SECTIONS).toEqual([
      'sekolah', 'users', 'mapel', 'peserta', 'soal', 'jadwal', 'history', 'assets'
    ]);
  });
});
