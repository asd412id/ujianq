const { cacheGet, cacheSet, cacheDel } = require('../../utils/RedisCache');

// Mock the Redis config module
jest.mock('../../configs/Redis', () => {
  const store = new Map();
  const ttls = new Map();

  return {
    redis: {
      get: jest.fn(async (key) => store.get(key) || null),
      set: jest.fn(async (key, value, ...args) => {
        store.set(key, value);
        if (args[0] === 'EX' && args[1]) {
          ttls.set(key, args[1]);
        }
      }),
      del: jest.fn(async (key) => {
        store.delete(key);
        ttls.delete(key);
      }),
      status: 'ready'
    },
    isRedisReady: jest.fn(() => true),
    _store: store,
    _ttls: ttls
  };
});

const { redis, isRedisReady, _store, _ttls } = require('../../configs/Redis');

beforeEach(() => {
  _store.clear();
  _ttls.clear();
  jest.clearAllMocks();
  // Restore default: Redis is ready
  isRedisReady.mockReturnValue(true);
});

describe('RedisCache', () => {
  describe('cacheGet', () => {
    it('returns null when key does not exist', async () => {
      const result = await cacheGet('missing-key');
      expect(result).toBeNull();
    });

    it('returns parsed JSON when key exists', async () => {
      const data = { ids: [1, 2, 3] };
      _store.set('test-key', JSON.stringify(data));

      const result = await cacheGet('test-key');
      expect(result).toEqual(data);
    });

    it('returns null when Redis is not ready', async () => {
      isRedisReady.mockReturnValue(false);
      _store.set('test-key', JSON.stringify({ a: 1 }));

      const result = await cacheGet('test-key');
      expect(result).toBeNull();
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('returns null on Redis error', async () => {
      redis.get.mockRejectedValueOnce(new Error('connection lost'));

      const result = await cacheGet('error-key');
      expect(result).toBeNull();
    });
  });

  describe('cacheSet', () => {
    it('sets value with TTL', async () => {
      await cacheSet('my-key', { foo: 'bar' }, 300);

      expect(redis.set).toHaveBeenCalledWith('my-key', '{"foo":"bar"}', 'EX', 300);
    });

    it('sets value without TTL', async () => {
      await cacheSet('my-key', [1, 2, 3]);

      expect(redis.set).toHaveBeenCalledWith('my-key', '[1,2,3]');
    });

    it('does nothing when Redis is not ready', async () => {
      isRedisReady.mockReturnValue(false);

      await cacheSet('my-key', 'value', 60);
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('silently fails on Redis error', async () => {
      redis.set.mockRejectedValueOnce(new Error('READONLY'));

      await expect(cacheSet('key', 'val', 60)).resolves.toBeUndefined();
    });
  });

  describe('cacheDel', () => {
    it('deletes key from Redis', async () => {
      await cacheDel('my-key');

      expect(redis.del).toHaveBeenCalledWith('my-key');
    });

    it('does nothing when Redis is not ready', async () => {
      isRedisReady.mockReturnValue(false);

      await cacheDel('my-key');
      expect(redis.del).not.toHaveBeenCalled();
    });
  });
});
