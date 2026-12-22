package app

import (
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	AppPort       int
	AppEnv        string
	AppOrigins    []string
	AppAssetsPath string
	// AppFEPath adalah direktori hasil build frontend yang dilayani langsung
	// oleh server (opsional; kosong = backend hanya melayani API).
	AppFEPath string

	DBHost         string
	DBPort         int
	DBDatabase     string
	DBUsername     string
	DBPassword     string
	DBSSLMode      string
	DBPoolMax      int
	DBPoolMin      int
	DBPoolAcquire  time.Duration
	DBPoolIdle     time.Duration
	DBPoolLifetime time.Duration

	JWTSecret          string
	EncryptionKey      string
	SuperadminName     string
	SuperadminEmail    string
	SuperadminPassword string
	Timezone           string
	LoginTimeout       time.Duration
	CookieSecure       bool
	CookieSameSite     string

	RedisHost     string
	RedisPort     int
	RedisPassword string

	BodyLimit           string
	ImportBodyLimit     string
	UploadMaxBytes      int64
	AllowPublicRegister bool
	LoginRateWindow     time.Duration
	LoginRateMax        int

	ExamCleanupInterval  time.Duration
	ExamCleanupGrace     time.Duration
	ExamFlushDebounce    time.Duration
	ExamFlushConcurrency int

	AssetGCInterval time.Duration
	AssetGCGrace    time.Duration
}

func env(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

func atoi(key string, fallback int) int {
	v, err := strconv.Atoi(env(key, strconv.Itoa(fallback)))
	if err != nil {
		return fallback
	}
	return v
}

func LoadConfig() (*Config, error) {
	_ = godotenv.Load()
	appEnv := strings.ToLower(env("APP_ENV", "development"))
	jwtSecret := env("JWT_SECRET", "")
	if appEnv == "production" {
		if len(jwtSecret) < 16 {
			return nil, fmt.Errorf("JWT_SECRET environment variable is required (min 16 chars) in production")
		}
		if env("ENCRYPTION_KEY", "") == "" {
			return nil, fmt.Errorf("ENCRYPTION_KEY environment variable is required in production")
		}
	} else if len(jwtSecret) < 16 {
		log.Printf("[App] WARNING: JWT_SECRET is missing or too short (< 16 chars). Set a strong secret before deploying.")
	}

	loginMinutes, err := strconv.Atoi(env("LOGIN_TIMEOUT", "1440"))
	if err != nil || loginMinutes <= 0 {
		loginMinutes = 1440
	}

	windowMS := atoi("LOGIN_RATE_WINDOW_MS", 60000)
	idleMS := atoi("DB_POOL_IDLE", 300000)
	acquireMS := atoi("DB_POOL_ACQUIRE", 30000)
	lifetimeMS := atoi("DB_POOL_MAX_LIFETIME", 1800000)
	cleanupMS := atoi("EXAM_CLEANUP_INTERVAL_MS", 120000)
	graceSec := atoi("EXAM_CLEANUP_GRACE_SECONDS", 300)
	flushMS := atoi("EXAM_FLUSH_DEBOUNCE_MS", 3000)
	gcIntervalMS := atoi("ASSET_GC_INTERVAL_MS", defaultAssetGCIntervalMS)
	gcGraceMS := atoi("ASSET_GC_GRACE_MS", defaultAssetGCGraceMS)

	uploadMax := int64(atoi("UPLOAD_MAX_BYTES", 10*1024*1024))
	cookieSecure, _ := strconv.ParseBool(env("COOKIE_SECURE", "false"))
	allowRegister, _ := strconv.ParseBool(env("ALLOW_PUBLIC_REGISTER", "false"))

	cfg := &Config{
		AppPort: atoi("APP_PORT", 8000), AppEnv: appEnv,
		AppOrigins: splitCSV(env("APP_ORIGINS", "")), AppAssetsPath: env("APP_ASSETS_PATH", ""),
		AppFEPath: env("APP_FE_PATH", ""),
		DBHost:    env("DB_HOST", "localhost"), DBPort: atoi("DB_PORT", 5432),
		DBDatabase: env("DB_DATABASE", "ujianq"), DBUsername: env("DB_USERNAME", "postgres"),
		DBPassword: env("DB_PASSWORD", ""), DBSSLMode: env("DB_SSLMODE", "disable"),
		DBPoolMax: atoi("DB_POOL_MAX", 10), DBPoolMin: atoi("DB_POOL_MIN", 0),
		DBPoolAcquire: time.Duration(acquireMS) * time.Millisecond, DBPoolIdle: time.Duration(idleMS) * time.Millisecond,
		DBPoolLifetime: time.Duration(lifetimeMS) * time.Millisecond,
		JWTSecret:      jwtSecret, EncryptionKey: env("ENCRYPTION_KEY", ""),
		SuperadminName: env("SUPERADMIN_NAME", "Superadmin"), SuperadminEmail: env("SUPERADMIN_EMAIL", ""), SuperadminPassword: env("SUPERADMIN_PASSWORD", ""),
		Timezone: env("TIMEZONE", "+08:00"), LoginTimeout: time.Duration(loginMinutes) * time.Minute,
		CookieSecure: cookieSecure, CookieSameSite: env("COOKIE_SAMESITE", "lax"),
		RedisHost: env("REDIS_HOST", "localhost"), RedisPort: atoi("REDIS_PORT", 6379), RedisPassword: env("REDIS_PASSWORD", ""),
		BodyLimit: env("BODY_LIMIT", "10mb"), ImportBodyLimit: env("IMPORT_BODY_LIMIT", "50mb"), UploadMaxBytes: uploadMax,
		AllowPublicRegister: allowRegister, LoginRateWindow: time.Duration(windowMS) * time.Millisecond, LoginRateMax: atoi("LOGIN_RATE_MAX", 5),
		ExamCleanupInterval: time.Duration(cleanupMS) * time.Millisecond, ExamCleanupGrace: time.Duration(graceSec) * time.Second,
		ExamFlushDebounce: time.Duration(flushMS) * time.Millisecond, ExamFlushConcurrency: atoi("EXAM_FLUSH_CONCURRENCY", 5),
		AssetGCInterval: time.Duration(gcIntervalMS) * time.Millisecond, AssetGCGrace: time.Duration(gcGraceMS) * time.Millisecond,
	}
	if cfg.AppPort <= 0 {
		cfg.AppPort = 8000
	}
	if cfg.DBDatabase == "" || cfg.DBUsername == "" {
		return nil, fmt.Errorf("DB_DATABASE and DB_USERNAME are required")
	}
	if cfg.DBPoolMax <= 0 {
		cfg.DBPoolMax = 10
	}
	if cfg.DBPoolMin < 0 {
		cfg.DBPoolMin = 0
	}
	if cfg.DBPoolMin > cfg.DBPoolMax {
		cfg.DBPoolMin = cfg.DBPoolMax
	}
	if cfg.DBPoolAcquire <= 0 {
		cfg.DBPoolAcquire = 30 * time.Second
	}
	if cfg.DBPoolIdle <= 0 {
		cfg.DBPoolIdle = 5 * time.Minute
	}
	if cfg.DBPoolLifetime <= 0 {
		cfg.DBPoolLifetime = 30 * time.Minute
	}
	return cfg, nil
}

func splitCSV(s string) []string {
	var out []string
	for _, v := range strings.Split(s, ",") {
		if t := strings.TrimSpace(v); t != "" {
			out = append(out, t)
		}
	}
	return out
}
