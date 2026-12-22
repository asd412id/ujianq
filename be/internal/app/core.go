package app

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type Module func(a *App, mux *http.ServeMux)
type Worker interface {
	Start(ctx context.Context) error
	Close(ctx context.Context) error
}

var moduleMu sync.RWMutex
var modules []Module
var workerFactories []func(a *App) Worker
var shutdownHooks []func(ctx context.Context)

func registerModule(m Module) { moduleMu.Lock(); defer moduleMu.Unlock(); modules = append(modules, m) }
func registerWorker(f func(a *App) Worker) {
	moduleMu.Lock()
	defer moduleMu.Unlock()
	workerFactories = append(workerFactories, f)
}
func registerShutdownHook(f func(ctx context.Context)) {
	moduleMu.Lock()
	defer moduleMu.Unlock()
	shutdownHooks = append(shutdownHooks, f)
}

type App struct {
	Cfg        *Config
	DB         *pgxpool.Pool
	Redis      *redis.Client
	Storage    *Storage
	redisReady bool

	eventHubOnce     sync.Once
	eventHub         *examEventHub
	eventRelayMu     sync.Mutex
	eventRelayCancel context.CancelFunc
}

func New(ctx context.Context, cfg *Config) (*App, error) {
	db, err := OpenDB(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := RunMigrations(ctx, db); err != nil {
		db.Close()
		return nil, err
	}
	a := &App{Cfg: cfg, DB: db, Storage: &Storage{DB: db, AssetsPath: cfg.AppAssetsPath}}
	a.connectRedis(ctx)
	a.startExamEventRelay()
	if err := a.seedSuperadmin(ctx); err != nil {
		log.Printf("[DB init] %v", err)
		if cfg.AppEnv == "production" {
			_ = a.Close(ctx)
			return nil, err
		}
	}
	return a, nil
}

func netJoinHostPort(host string, port int) string { return net.JoinHostPort(host, strconv.Itoa(port)) }

func (a *App) BuildHandler() http.Handler {
	mux := http.NewServeMux()
	moduleMu.RLock()
	ms := append([]Module(nil), modules...)
	moduleMu.RUnlock()
	for _, m := range ms {
		m(a, mux)
	}
	if a.Cfg.AppAssetsPath != "" {
		assetsRoot := filepath.Join(a.Cfg.AppAssetsPath, "assets")
		mux.Handle("/assets/", assetFileHandler(assetsRoot))
	}
	if a.Cfg.AppFEPath != "" {
		if st, err := os.Stat(a.Cfg.AppFEPath); err == nil && st.IsDir() {
			mux.Handle("/", spaFileHandler(a.Cfg.AppFEPath))
			log.Printf("[App] Serving frontend from %s", a.Cfg.AppFEPath)
		} else {
			log.Printf("[App] Frontend path %q not found, static frontend disabled", a.Cfg.AppFEPath)
		}
	}
	var h http.Handler = mux
	h = corsMiddleware(a.Cfg, h)
	h = securityMiddleware(h)
	h = recoveryMiddleware(h)
	return h
}

func recoveryMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				log.Printf("[Unhandled] panic: %v", v)
				writeError(w, 500, "Terjadi kesalahan pada server")
			}
		}()
		next.ServeHTTP(w, r)
	})
}
func securityMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
		next.ServeHTTP(w, r)
	})
}
func corsMiddleware(cfg *Config, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		allowed := false
		if len(cfg.AppOrigins) > 0 {
			for _, o := range cfg.AppOrigins {
				if origin == o {
					allowed = true
					break
				}
			}
		} else {
			allowed = cfg.AppEnv != "production"
		}
		if allowed && origin != "" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Sekolah-ID")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) RunWorker(ctx context.Context) error {
	moduleMu.RLock()
	fs := append([]func(*App) Worker(nil), workerFactories...)
	hooks := make([]func(context.Context), len(shutdownHooks))
	copy(hooks, shutdownHooks)
	moduleMu.RUnlock()
	workers := make([]Worker, 0, len(fs))
	for _, f := range fs {
		w := f(a)
		workers = append(workers, w)
		if err := w.Start(ctx); err != nil {
			return err
		}
	}
	if len(workers) == 0 {
		log.Printf("[Worker] No workers registered yet")
	}
	<-ctx.Done()
	for i := len(workers) - 1; i >= 0; i-- {
		_ = workers[i].Close(context.Background())
	}
	for i := len(hooks) - 1; i >= 0; i-- {
		hooks[i](context.Background())
	}
	return nil
}

func (a *App) Close(ctx context.Context) error {
	var err error
	a.stopExamEventRelay()
	if a.Redis != nil {
		err = a.CloseRedis(ctx)
	}
	if a.DB != nil {
		a.DB.Close()
	}
	return err
}
func (a *App) seedSuperadmin(ctx context.Context) error { return seedSuperadmin(ctx, a) }
