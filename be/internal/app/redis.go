package app

import (
	"context"
	"encoding/json"
	"log"
	"time"

	"github.com/redis/go-redis/v9"
)

func (a *App) connectRedis(ctx context.Context) {
	a.Redis = redis.NewClient(&redis.Options{
		Addr: netJoinHostPort(a.Cfg.RedisHost, a.Cfg.RedisPort), Password: a.Cfg.RedisPassword,
		DialTimeout: 10 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second,
		MaxRetries: 3,
	})
	if err := a.Redis.Ping(ctx).Err(); err != nil {
		log.Printf("[Redis] Initial connection failed: %v", err)
		return
	}
	a.redisReady = true
	log.Printf("[Redis] Connected")
}

func (a *App) isRedisReady() bool { return a.redisReady && a.Redis != nil }

// cacheGet returns raw JSON bytes. It is deliberately not parsed so callers can
// distinguish an absent key from JSON null while preserving Redis JSON parity.
func (a *App) cacheGet(ctx context.Context, key string) (json.RawMessage, bool) {
	if !a.isRedisReady() {
		return nil, false
	}
	b, err := a.Redis.Get(ctx, key).Bytes()
	if err != nil {
		return nil, false
	}
	var raw json.RawMessage = append(json.RawMessage(nil), b...)
	return raw, true
}

func (a *App) cacheSet(ctx context.Context, key string, value any, ttlSeconds int) {
	if !a.isRedisReady() {
		return
	}
	b, err := json.Marshal(value)
	if err != nil {
		return
	}
	d := time.Duration(0)
	if ttlSeconds > 0 {
		d = time.Duration(float64(ttlSeconds) * float64(time.Second))
	}
	_ = a.Redis.Set(ctx, key, b, d).Err()
}

func (a *App) cacheSetNX(ctx context.Context, key string, value any, ttlSeconds int) bool {
	if !a.isRedisReady() {
		return false
	}
	b, err := json.Marshal(value)
	if err != nil {
		return false
	}
	d := time.Duration(0)
	if ttlSeconds > 0 {
		d = time.Duration(float64(ttlSeconds) * float64(time.Second))
	}
	ok, err := a.Redis.SetNX(ctx, key, b, d).Result()
	return err == nil && ok
}

func (a *App) cacheDel(ctx context.Context, key string) {
	if a.isRedisReady() {
		_ = a.Redis.Del(ctx, key).Err()
	}
}
func (a *App) CloseRedis(ctx context.Context) error {
	if a.Redis == nil {
		return nil
	}
	return a.Redis.Close()
}

var loginRateScript = redis.NewScript(`
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local maxAttempts = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local ttl = redis.call("TTL", KEYS[1])
if current >= maxAttempts then
  if ttl < 0 then redis.call("EXPIRE", KEYS[1], window) end
  return -1
end
local nextCount = redis.call("INCR", KEYS[1])
if ttl < 0 then redis.call("EXPIRE", KEYS[1], window) end
return nextCount
`)

func (a *App) loginRateAllow(ctx context.Context, key string, maxAttempts, windowSeconds int) bool {
	if !a.isRedisReady() {
		return true
	}
	if maxAttempts <= 0 {
		maxAttempts = 5
	}
	if windowSeconds <= 0 {
		windowSeconds = 1
	}
	result, err := loginRateScript.Run(ctx, a.Redis, []string{key}, maxAttempts, windowSeconds).Int()
	if err != nil {
		return true
	}
	return result >= 0
}
