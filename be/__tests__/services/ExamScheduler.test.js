'use strict';

const closeAbandonedExams = require('../../services/ExamScheduler').closeAbandonedExams;

const mockCacheSetNX = jest.fn();
const mockCacheDel = jest.fn();
const mockFlushExamToDb = jest.fn();
const mockFindExpiredLogins = jest.fn();
const mockCloseExpiredLogins = jest.fn();
const mockIsRedisReady = jest.fn();

jest.mock('../../utils/RedisCache', () => ({
  cacheSetNX: (...args) => mockCacheSetNX(...args),
  cacheDel: (...args) => mockCacheDel(...args),
}));

jest.mock('../../configs/Redis', () => ({
  isRedisReady: () => mockIsRedisReady(),
}));

// Mock the repository
jest.mock('../../repositories/ExamSchedulerRepository', () => {
  return jest.fn().mockImplementation(() => ({
    findExpiredLogins: (...args) => mockFindExpiredLogins(...args),
    closeExpiredLogins: (...args) => mockCloseExpiredLogins(...args),
  }));
});

jest.mock('../../models/PesertaLoginModel', () => ({}));
jest.mock('../../models/JadwalModel', () => ({}));

jest.mock('../../services/UjianService', () => ({
  flushExamToDb: (...args) => mockFlushExamToDb(...args),
}));

beforeEach(() => jest.clearAllMocks());

describe('ExamScheduler.closeAbandonedExams', () => {
  test('acquires lock and processes expired logins', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(true);
    mockFindExpiredLogins.mockResolvedValue([{ id: 'login-1', start: new Date() }]);
    mockFlushExamToDb.mockResolvedValue(undefined);
    mockCloseExpiredLogins.mockResolvedValue([1]);

    await closeAbandonedExams();

    expect(mockCacheSetNX).toHaveBeenCalled();
    expect(mockFindExpiredLogins).toHaveBeenCalled();
    expect(mockFlushExamToDb).toHaveBeenCalledWith('login-1');
    expect(mockCloseExpiredLogins).toHaveBeenCalled();
    expect(mockCacheDel).toHaveBeenCalled();
  });

  test('does nothing when lock cannot be acquired', async () => {
    mockCacheSetNX.mockResolvedValue(false);

    await closeAbandonedExams();

    expect(mockFindExpiredLogins).not.toHaveBeenCalled();
    expect(mockCloseExpiredLogins).not.toHaveBeenCalled();
  });

  test('returns early when no expired logins found', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(true);
    mockFindExpiredLogins.mockResolvedValue([]);

    await closeAbandonedExams();

    expect(mockFlushExamToDb).not.toHaveBeenCalled();
    expect(mockCloseExpiredLogins).not.toHaveBeenCalled();
  });

  test('flushes all expired logins before closing', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(true);
    mockFindExpiredLogins.mockResolvedValue([
      { id: 'login-1', start: new Date() },
      { id: 'login-2', start: new Date() },
      { id: 'login-3', start: new Date() },
    ]);
    mockFlushExamToDb.mockResolvedValue(undefined);
    mockCloseExpiredLogins.mockResolvedValue([3]);

    await closeAbandonedExams();

    expect(mockFlushExamToDb).toHaveBeenCalledTimes(3);
    expect(mockFlushExamToDb).toHaveBeenCalledWith('login-1');
    expect(mockFlushExamToDb).toHaveBeenCalledWith('login-2');
    expect(mockFlushExamToDb).toHaveBeenCalledWith('login-3');
  });

  test('continues closing even if flush fails for one login', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(true);
    mockFindExpiredLogins.mockResolvedValue([
      { id: 'login-1', start: new Date() },
      { id: 'login-2', start: new Date() },
    ]);
    mockFlushExamToDb
      .mockRejectedValueOnce(new Error('Redis error'))
      .mockResolvedValueOnce(undefined);
    mockCloseExpiredLogins.mockResolvedValue([2]);

    await closeAbandonedExams();

    expect(mockFlushExamToDb).toHaveBeenCalledTimes(2);
    expect(mockCloseExpiredLogins).toHaveBeenCalled();
  });

  test('skips flush when Redis is not ready', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(false);
    mockFindExpiredLogins.mockResolvedValue([{ id: 'login-1', start: new Date() }]);
    mockCloseExpiredLogins.mockResolvedValue([1]);

    await closeAbandonedExams();

    expect(mockFlushExamToDb).not.toHaveBeenCalled();
    expect(mockCloseExpiredLogins).toHaveBeenCalled();
  });

  test('releases lock and logs error on DB failure', async () => {
    mockCacheSetNX.mockResolvedValue(true);
    mockIsRedisReady.mockReturnValue(true);
    mockFindExpiredLogins.mockRejectedValue(new Error('DB error'));
    mockCacheDel.mockResolvedValue(true);

    // closeAbandonedExams catches errors internally — does not re-throw
    await expect(closeAbandonedExams()).resolves.toBeUndefined();

    expect(mockCacheDel).toHaveBeenCalled();
  });
});