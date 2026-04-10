jest.mock('../../configs/Redis', () => {
  const store = new Map();
  return {
    redis: {
      get: jest.fn(async (key) => store.get(key) || null),
      set: jest.fn(async (key, value) => { store.set(key, value); }),
      del: jest.fn(async (key) => { store.delete(key); }),
      status: 'ready'
    },
    isRedisReady: jest.fn(() => true),
    _store: store
  };
});

jest.mock('rate-limiter-flexible', () => {
  return {
    RateLimiterRedis: jest.fn().mockImplementation((opts) => ({
      consume: jest.fn().mockResolvedValue({ remainingPoints: opts.points - 1 }),
      _opts: opts
    })),
    RateLimiterMemory: jest.fn().mockImplementation((opts) => ({
      consume: jest.fn().mockResolvedValue({ remainingPoints: opts.points - 1 }),
      _opts: opts
    }))
  };
});

const {
  loginRateLimiter,
  registerRateLimiter,
  ujianTesRateLimiter,
  saveJawabanRateLimiter,
  apiGeneralRateLimiter
} = require('../../middlewares/RateLimitMiddleware');

describe('RateLimitMiddleware', () => {
  let req, res, next;

  beforeEach(() => {
    req = { ip: '127.0.0.1' };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    next = jest.fn();
  });

  it('exports all rate limiters as functions', () => {
    expect(typeof loginRateLimiter).toBe('function');
    expect(typeof registerRateLimiter).toBe('function');
    expect(typeof ujianTesRateLimiter).toBe('function');
    expect(typeof saveJawabanRateLimiter).toBe('function');
    expect(typeof apiGeneralRateLimiter).toBe('function');
  });

  it('loginRateLimiter calls next on success', async () => {
    await loginRateLimiter(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  it('ujianTesRateLimiter calls next on success', async () => {
    await ujianTesRateLimiter(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  it('saveJawabanRateLimiter calls next on success', async () => {
    await saveJawabanRateLimiter(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  it('apiGeneralRateLimiter calls next on success', async () => {
    await apiGeneralRateLimiter(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});
