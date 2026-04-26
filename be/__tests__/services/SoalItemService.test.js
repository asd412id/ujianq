const path = require('path');

jest.mock('../../repositories/SoalItemRepository', () => {
  const mocks = {
    findAllPaginated: jest.fn(),
    findByIdAndSoal: jest.fn(),
    findAll: jest.fn(),
    updateByIdAndSoal: jest.fn(),
    createForSoal: jest.fn(),
    destroyByIdAndSoal: jest.fn(),
    destroyBySoal: jest.fn(),
  };
  return jest.fn(() => mocks);
});

jest.mock('../../models/SoalItemModel', () => ({}));
jest.mock('../../models/SoalModel', () => ({}));
jest.mock('../../models/SoalKategoriModel', () => ({}));

jest.mock('../../utils/SanitizeHtml', () => ({
  sanitizeRichHtml: jest.fn((v) => v),
  sanitizePlainText: jest.fn((v) => v),
}));

jest.mock('../../utils/StorageUsage', () => ({
  assertSekolahStorageQuota: jest.fn().mockResolvedValue(undefined),
  applySekolahStorageDelta: jest.fn().mockResolvedValue(undefined),
  syncSekolahStorageUsedBytes: jest.fn().mockResolvedValue(undefined),
  getFileSizeSafe: jest.fn().mockResolvedValue(0),
  getDirSizeSafe: jest.fn().mockResolvedValue(0),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn(),
  mkdirSync: jest.fn(),
  renameSync: jest.fn(),
  rmSync: jest.fn(),
  statSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

const SoalItemService = require('../../services/SoalItemService');
const SoalItemRepository = require('../../repositories/SoalItemRepository');
const { syncSekolahStorageUsedBytes } = require('../../utils/StorageUsage');
const { existsSync, renameSync, rmSync, statSync, writeFileSync } = require('fs');

const repo = new SoalItemRepository();
const mockTransaction = { commit: jest.fn(), rollback: jest.fn() };
repo.model = {
  sequelize: {
    transaction: jest.fn().mockResolvedValue(mockTransaction),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTransaction.commit.mockResolvedValue(undefined);
  mockTransaction.rollback.mockResolvedValue(undefined);
  repo.model.sequelize.transaction.mockResolvedValue(mockTransaction);
  process.env.APP_ASSETS_PATH = path.resolve('D:/PROJECTS/ujianq/tmp-assets-test');
  existsSync.mockReturnValue(false);
  statSync.mockReturnValue({ size: 0 });
  repo.findAll.mockResolvedValue([]);
});

describe('SoalItemService.save', () => {
  test('saves soal with external image URL in HTML text', async () => {
    const payload = {
      soalId: 'soal-9',
      sekolahId: 's1',
      type: 'PG',
      num: 1,
      text: '<p><img src="https://cdn.example.com/img.png" alt="x" /></p>',
      bobot: 1,
      options: [{ key: 'A', text: 'Opsi A' }],
      corrects: { A: true },
      relations: [],
      labels: [],
      assets: [],
      shuffle: false,
      answer: ''
    };

    const result = await SoalItemService.save(payload);

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
    expect(repo.createForSoal).toHaveBeenCalled();
    expect(repo.createForSoal.mock.calls[0][0]).toEqual(expect.objectContaining({
      text: '<p><img src="https://cdn.example.com/img.png" alt="x" /></p>',
      assets: []
    }));
  });

  test('ignores external URL assets while saving item', async () => {
    const payload = {
      soalId: 'soal-10',
      sekolahId: 's1',
      type: 'PG',
      num: 1,
      text: '<p><img src="https://example.com/image.png" /></p>',
      bobot: 1,
      options: [{ key: 'A', text: 'Opsi A' }],
      corrects: { A: true },
      relations: [],
      labels: [],
      assets: [
        { filename: 'https://example.com/image.png' },
        { filename: '/assets/soal-10/already.png' }
      ],
      shuffle: false,
      answer: ''
    };

    const result = await SoalItemService.save(payload);

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
    expect(repo.createForSoal).toHaveBeenCalledWith(expect.objectContaining({
      assets: [{ filename: '/assets/soal-10/already.png' }]
    }));
    expect(writeFileSync).not.toHaveBeenCalled();
  });

  test('rejects base64 asset when filename is outside soal directory', async () => {
    await expect(SoalItemService.save({
      soalId: 'soal-11',
      sekolahId: 's1',
      type: 'PG',
      num: 1,
      text: '<p>Q</p>',
      bobot: 1,
      options: [{ key: 'A', text: 'Opsi A' }],
      corrects: { A: true },
      relations: [],
      labels: [],
      assets: [{ filename: '/assets/other-dir/hack.png', base64Data: 'ZmFrZQ==' }],
      shuffle: false,
      answer: ''
    })).rejects.toThrow('Asset harus berada di direktori yang benar');

    expect(repo.createForSoal).not.toHaveBeenCalled();
  });

  test('rejects invalid soalId segment', async () => {
    const result = await SoalItemService.save({
      soalId: '../evil',
      sekolahId: 's1',
      type: 'PG',
      num: 1,
      text: '<p>x</p>',
      bobot: 1,
      options: [{ key: 'A', text: 'Opsi A' }],
      corrects: { A: true },
      relations: [],
      labels: [],
      assets: [],
      shuffle: false,
      answer: ''
    });

    expect(result).toEqual({ error: 'Direktori asset tidak valid', status: 406 });
    expect(repo.createForSoal).not.toHaveBeenCalled();
  });

  test('prunes orphan managed files after update save', async () => {
    const soalId = 'soal-12';
    const targetDir = path.resolve(process.env.APP_ASSETS_PATH, 'assets', soalId);
    const oldPath = path.resolve(targetDir, 'old.png');
    const keepPath = path.resolve(targetDir, 'keep.png');

    repo.findByIdAndSoal.mockResolvedValue({
      id: 'item-1',
      assets: [{ filename: `/assets/${soalId}/old.png` }, { filename: `/assets/${soalId}/keep.png` }]
    });
    repo.findAll.mockResolvedValue([{ assets: [{ filename: `/assets/${soalId}/keep.png` }] }]);

    existsSync.mockImplementation((p) => p === oldPath || p === keepPath);
    statSync.mockImplementation((filePath) => ({ size: filePath === oldPath ? 128 : 64 }));

    const result = await SoalItemService.save({
      id: 'item-1',
      soalId,
      sekolahId: 's1',
      type: 'PG',
      num: 1,
      text: '<p>updated</p>',
      bobot: 1,
      options: [{ key: 'A', text: 'Opsi A' }],
      corrects: { A: true },
      relations: [],
      labels: [],
      assets: [{ filename: `/assets/${soalId}/keep.png` }],
      shuffle: false,
      answer: ''
    });

    expect(result).toEqual({ message: 'Data berhasil disimpan', status: 201 });
    expect(rmSync).toHaveBeenCalledWith(oldPath, { force: true });
  });
});

describe('SoalItemService.importExcel', () => {
  test('stages assets then swaps directory on success', async () => {
    const soalId = 'soal-1';
    const targetDir = path.resolve(process.env.APP_ASSETS_PATH, 'assets', soalId);

    existsSync.mockImplementation((p) => p === targetDir);

    const result = await SoalItemService.importExcel({
      soalId,
      sekolahId: 's1',
      soals: [{
        type: 'PG',
        num: 1,
        text: 'Pertanyaan',
        bobot: 1,
        options: [{ key: 'A', text: 'Opsi A' }],
        corrects: { A: true },
        relations: [],
        labels: [],
        shuffle: false,
        answer: null,
        assets: [{
          filename: `/assets/${soalId}/img-1.png`,
          base64Data: 'ZmFrZS1pbWFnZQ=='
        }],
      }],
    });

    expect(result).toEqual({ message: '1 soal berhasil diimpor', status: 201 });
    expect(repo.destroyBySoal).toHaveBeenCalledWith(soalId, { transaction: mockTransaction });
    expect(repo.createForSoal).toHaveBeenCalledTimes(1);

    expect(writeFileSync).toHaveBeenCalledTimes(1);
    const stagedWritePath = writeFileSync.mock.calls[0][0];
    expect(stagedWritePath).toContain(`${path.sep}.tmp-soal-import-${soalId}-`);
    expect(stagedWritePath).toContain(`img-1.png`);

    expect(renameSync).toHaveBeenCalledTimes(2);
    const [firstFrom, firstTo] = renameSync.mock.calls[0];
    expect(firstFrom).toBe(targetDir);
    expect(firstTo).toContain(`${path.sep}.tmp-soal-import-${soalId}-backup-`);

    const [stagingDir, renameTarget] = renameSync.mock.calls[1];
    expect(stagingDir).toContain(`${path.sep}.tmp-soal-import-${soalId}-`);
    expect(renameTarget).toBe(targetDir);

    expect(rmSync).not.toHaveBeenCalledWith(targetDir, { recursive: true, force: true });
    expect(mockTransaction.commit).toHaveBeenCalled();
    expect(mockTransaction.rollback).not.toHaveBeenCalled();
  });

  test('returns controlled error for invalid soalId segment', async () => {
    const result = await SoalItemService.importExcel({
      soalId: '../bad',
      sekolahId: 's1',
      soals: []
    });

    expect(result).toEqual({ error: 'Direktori asset tidak valid', status: 406 });
  });

  test('imports data with external-url assets without staging rename error', async () => {
    const soalId = 'soal-3';
    const targetDir = path.resolve(process.env.APP_ASSETS_PATH, 'assets', soalId);

    existsSync.mockImplementation((p) => p === targetDir);

    const result = await SoalItemService.importExcel({
      soalId,
      sekolahId: 's1',
      soals: [{
        type: 'PG',
        num: 1,
        text: '<p><img src="https://cdn.example.com/x.png" /></p>',
        bobot: 1,
        options: [{ key: 'A', text: 'Opsi A' }],
        corrects: { A: true },
        relations: [],
        labels: [],
        shuffle: false,
        answer: null,
        assets: [{ filename: 'https://cdn.example.com/x.png' }],
      }],
    });

    expect(result).toEqual({ message: '1 soal berhasil diimpor', status: 201 });
    expect(writeFileSync).not.toHaveBeenCalled();
    expect(renameSync).toHaveBeenCalledTimes(1);
    expect(renameSync.mock.calls[0][0]).toBe(targetDir);
  });

  test('falls back to full storage sync when backup cleanup fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const soalId = 'soal-4';
    const targetDir = path.resolve(process.env.APP_ASSETS_PATH, 'assets', soalId);
    const backupDirPrefix = `${path.sep}.tmp-soal-import-${soalId}-backup-`;

    existsSync.mockImplementation((p) => (
      p === targetDir || String(p).includes(backupDirPrefix)
    ));
    rmSync.mockImplementation((target) => {
      if (String(target).includes(backupDirPrefix) && mockTransaction.commit.mock.calls.length > 0) {
        throw new Error('cannot delete backup');
      }
    });

    const result = await SoalItemService.importExcel({
      soalId,
      sekolahId: 's1',
      soals: [{
        type: 'PG',
        num: 1,
        text: '<p>x</p>',
        bobot: 1,
        options: [{ key: 'A', text: 'Opsi A' }],
        corrects: { A: true },
        relations: [],
        labels: [],
        shuffle: false,
        answer: null,
        assets: []
      }]
    });

    expect(result).toEqual({ message: '1 soal berhasil diimpor', status: 201 });
    expect(syncSekolahStorageUsedBytes).toHaveBeenCalledWith('s1');
    errorSpy.mockRestore();
  });

  test('keeps old assets directory when staging write fails', async () => {
    const soalId = 'soal-2';
    const targetDir = path.resolve(process.env.APP_ASSETS_PATH, 'assets', soalId);

    existsSync.mockImplementation((p) => (
      p === targetDir || String(p).includes(`.tmp-soal-import-${soalId}-`)
    ));
    writeFileSync.mockImplementation(() => {
      throw new Error('disk full');
    });

    await expect(SoalItemService.importExcel({
      soalId,
      sekolahId: 's1',
      soals: [{
        type: 'PG',
        num: 1,
        text: 'Pertanyaan',
        bobot: 1,
        options: [{ key: 'A', text: 'Opsi A' }],
        corrects: { A: true },
        relations: [],
        labels: [],
        shuffle: false,
        answer: null,
        assets: [{
          filename: `/assets/${soalId}/img-1.png`,
          base64Data: 'ZmFrZS1pbWFnZQ=='
        }],
      }],
    })).rejects.toThrow('disk full');

    expect(renameSync).not.toHaveBeenCalled();
    expect(rmSync).not.toHaveBeenCalledWith(targetDir, { recursive: true, force: true });
    expect(mockTransaction.commit).not.toHaveBeenCalled();
    expect(mockTransaction.rollback).toHaveBeenCalled();
  });
});
