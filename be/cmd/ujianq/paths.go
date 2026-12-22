//go:build windows

package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	appDisplayName   = "UjianQ"
	cliExeName       = "ujianq-cli.exe"
	defaultAppPort   = 8123
	defaultPGPort    = 5432
	defaultRedisPort = 6379
	envFileName      = ".env"
	settingsFileName = "ujianq.json"
	// portableMarkerName menandai paket portable: data selalu di <appDir>\data
	// sehingga dapat dijalankan dari folder mana pun, termasuk perangkat eksternal.
	portableMarkerName = "portable.mode"
	// dataPathMarkerName menyimpan lokasi data untuk instalasi (mis. installer
	// yang diarahkan ke folder lain oleh pengguna).
	dataPathMarkerName = "data.path"
)

// version bisa dioverride saat build: -ldflags "-X main.version=2.0.0".
var version = "2.0.0"

// Settings adalah konfigurasi manager yang disimpan di <dataDir>/config/ujianq.json.
type Settings struct {
	Mode         string `json:"mode"` // "service" atau "portable"
	Port         int    `json:"port"`
	PostgresPort int    `json:"postgresPort"`
	RedisPort    int    `json:"redisPort"`
}

// Paths adalah seluruh lokasi berkas yang dipakai UjianQ.
type Paths struct {
	ExePath      string
	AppDir       string
	DataDir      string
	ConfigDir    string
	SettingsFile string
	EnvFile      string
	RedisConf    string
	PGDir        string
	PGData       string
	RedisAppDir  string
	RedisDir     string
	UploadsDir   string
	LogsDir      string
	RunDir       string
	FEDir        string
}

func exePath() string {
	exe, err := os.Executable()
	if err != nil {
		return filepath.Join(".", cliExeName)
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return exe
}

func defaultProgramDataDir() string {
	if v := strings.TrimSpace(os.Getenv("ProgramData")); v != "" {
		return v
	}
	return `C:\ProgramData`
}

func defaultLocalAppDataDir() string {
	if v := strings.TrimSpace(os.Getenv("LocalAppData")); v != "" {
		return v
	}
	if dir, err := os.UserCacheDir(); err == nil && strings.TrimSpace(dir) != "" {
		return dir
	}
	return defaultProgramDataDir()
}

// isUnderDir melaporkan apakah path berada di dalam parent (case-insensitive).
func isUnderDir(path, parent string) bool {
	if strings.TrimSpace(parent) == "" {
		return false
	}
	rel, err := filepath.Rel(strings.ToLower(filepath.Clean(parent)), strings.ToLower(filepath.Clean(path)))
	if err != nil {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// resolveDataDir menentukan lokasi data:
//  1. env UJIANQ_DATA_DIR
//  2. <appDir>\data bila ada penanda portable (`portable.mode`) atau config di
//     sana — berlaku di folder mana pun, termasuk perangkat eksternal
//  3. installer per-user (folder di bawah %LocalAppData%\Programs) -> %LocalAppData%\UjianQ
//  4. installer machine-wide (folder di bawah Program Files/ProgramData) -> %ProgramData%\UjianQ
//  5. folder lain tanpa penanda -> <appDir>\data (tidak tercampur data installer)
func resolveDataDir(appDir string) string {
	if v := strings.TrimSpace(os.Getenv("UJIANQ_DATA_DIR")); v != "" {
		return filepath.Clean(v)
	}
	appData := filepath.Join(appDir, "data")
	localBase := defaultLocalAppDataDir()
	localData := filepath.Join(localBase, "UjianQ")
	programBase := defaultProgramDataDir()
	programData := filepath.Join(programBase, "UjianQ")
	if fileExists(filepath.Join(appDir, portableMarkerName)) {
		return appData
	}
	if fileExists(filepath.Join(appData, "config", settingsFileName)) {
		return appData
	}
	if marker := readDataPathMarker(appDir); marker != "" {
		return marker
	}
	if isUnderDir(appDir, filepath.Join(localBase, "Programs")) {
		return localData
	}
	for _, root := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), programBase} {
		if isUnderDir(appDir, root) {
			return programData
		}
	}
	return appData
}

// writeDataPathMarker menyimpan lokasi data instalasi di <appDir>\data.path.
// Dipakai bila installer diarahkan ke folder lain selain lokasi default.
func writeDataPathMarker(appDir, dataDir string) error {
	if strings.TrimSpace(appDir) == "" || strings.TrimSpace(dataDir) == "" {
		return nil
	}
	return os.WriteFile(filepath.Join(appDir, dataPathMarkerName), []byte(filepath.Clean(dataDir)+"\n"), 0o644)
}

func readDataPathMarker(appDir string) string {
	b, err := os.ReadFile(filepath.Join(appDir, dataPathMarkerName))
	if err != nil {
		return ""
	}
	v := strings.TrimSpace(string(b))
	if v == "" {
		return ""
	}
	return filepath.Clean(v)
}

func resolveAppDir() string {
	if v := strings.TrimSpace(os.Getenv("UJIANQ_APP_DIR")); v != "" {
		return filepath.Clean(v)
	}
	return filepath.Dir(exePath())
}

func buildPaths(appDir, dataDir string) Paths {
	appDir = filepath.Clean(appDir)
	dataDir = filepath.Clean(dataDir)
	configDir := filepath.Join(dataDir, "config")
	return Paths{
		ExePath:      exePath(),
		AppDir:       appDir,
		DataDir:      dataDir,
		ConfigDir:    configDir,
		SettingsFile: filepath.Join(configDir, settingsFileName),
		EnvFile:      filepath.Join(configDir, envFileName),
		RedisConf:    filepath.Join(configDir, "redis.conf"),
		PGDir:        filepath.Join(appDir, "pgsql"),
		PGData:       filepath.Join(dataDir, "pgdata"),
		RedisAppDir:  filepath.Join(appDir, "redis"),
		RedisDir:     filepath.Join(dataDir, "redis"),
		UploadsDir:   filepath.Join(dataDir, "uploads"),
		LogsDir:      filepath.Join(dataDir, "logs"),
		RunDir:       filepath.Join(dataDir, "run"),
		FEDir:        filepath.Join(appDir, "fe"),
	}
}

func resolvePaths() Paths {
	appDir := resolveAppDir()
	return buildPaths(appDir, resolveDataDir(appDir))
}

func (p Paths) ensureDirs() error {
	dirs := []string{
		p.DataDir, p.ConfigDir, p.PGData, p.RedisDir, p.UploadsDir,
		filepath.Join(p.UploadsDir, "assets"), p.LogsDir, p.RunDir,
	}
	for _, d := range dirs {
		if err := os.MkdirAll(d, 0o755); err != nil {
			return fmt.Errorf("gagal membuat folder %s: %w", d, err)
		}
	}
	return nil
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// ---------------------------------------------------------------------------
// Settings (ujianq.json)
// ---------------------------------------------------------------------------

func loadSettings(p Paths) (Settings, error) {
	b, err := os.ReadFile(p.SettingsFile)
	if err != nil {
		return Settings{}, err
	}
	var s Settings
	if err := json.Unmarshal(b, &s); err != nil {
		return Settings{}, fmt.Errorf("konfigurasi %s rusak: %w", p.SettingsFile, err)
	}
	normalizeSettings(&s)
	return s, nil
}

func normalizeSettings(s *Settings) {
	if s.Mode != "service" && s.Mode != "portable" {
		s.Mode = "portable"
	}
	if s.Port <= 0 || s.Port > 65535 {
		s.Port = defaultAppPort
	}
	if s.PostgresPort <= 0 || s.PostgresPort > 65535 {
		s.PostgresPort = defaultPGPort
	}
	if s.RedisPort <= 0 || s.RedisPort > 65535 {
		s.RedisPort = defaultRedisPort
	}
}

func saveSettings(p Paths, s Settings) error {
	normalizeSettings(&s)
	if err := os.MkdirAll(p.ConfigDir, 0o755); err != nil {
		return err
	}
	b, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	b = append(b, '\n')
	return os.WriteFile(p.SettingsFile, b, 0o600)
}

// ---------------------------------------------------------------------------
// .env helpers
// ---------------------------------------------------------------------------

// parseEnvFile membaca format KEY=VALUE sederhana (cukup untuk membaca nilai
// yang ditulis sendiri oleh manager ini).
func parseEnvFile(path string) (map[string]string, error) {
	out := map[string]string{}
	b, err := os.ReadFile(path)
	if err != nil {
		return out, err
	}
	for _, line := range strings.Split(string(b), "\n") {
		line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(key)
		val = strings.TrimSpace(val)
		if len(val) >= 2 && val[0] == '"' && val[len(val)-1] == '"' {
			if unq, err := strconv.Unquote(val); err == nil {
				val = unq
			} else {
				val = val[1 : len(val)-1]
			}
		} else if len(val) >= 2 && val[0] == '\'' && val[len(val)-1] == '\'' {
			val = val[1 : len(val)-1]
		}
		out[key] = val
	}
	return out, nil
}

func envInt(m map[string]string, key string, fallback int) int {
	if v, ok := m[key]; ok {
		if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func envString(m map[string]string, key, fallback string) string {
	if v, ok := m[key]; ok && strings.TrimSpace(v) != "" {
		return v
	}
	return fallback
}

// setEnvValue mengganti/menambah satu baris KEY=VALUE tanpa mengubah baris lain.
func setEnvValue(path, key, value string) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	lines := strings.Split(string(b), "\n")
	found := false
	for i, line := range lines {
		trimmed := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if strings.HasPrefix(trimmed, key+"=") {
			lines[i] = key + "=" + value
			found = true
		}
	}
	if !found {
		lines = append(lines, key+"="+value)
	}
	return os.WriteFile(path, []byte(strings.Join(lines, "\n")), 0o600)
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func envPathValue(p string) string {
	return `"` + filepath.ToSlash(p) + `"`
}

// syncEnvPaths menyelaraskan path absolut & port di .env dengan lokasi dan
// pengaturan aplikasi saat ini. Penting untuk paket portable yang dipindahkan
// atau dijalankan dari perangkat eksternal (drive letter dapat berubah).
func syncEnvPaths(p Paths, s Settings) error {
	if !fileExists(p.EnvFile) {
		return errNotInitialized
	}
	normalizeSettings(&s)
	updates := [][2]string{
		{"APP_PORT", strconv.Itoa(s.Port)},
		{"APP_FE_PATH", envPathValue(p.FEDir)},
		{"APP_ASSETS_PATH", envPathValue(p.UploadsDir)},
		{"DB_PORT", strconv.Itoa(s.PostgresPort)},
		{"REDIS_PORT", strconv.Itoa(s.RedisPort)},
	}
	for _, kv := range updates {
		if err := setEnvValue(p.EnvFile, kv[0], kv[1]); err != nil {
			return err
		}
	}
	return nil
}

// generateEnvContent membuat isi .env lengkap dengan secret acak.
// Semua secret memakai karakter URL-safe (hex) agar aman di DSN/URL.
func generateEnvContent(p Paths, s Settings) string {
	dbPassword := randomHex(16)
	redisPassword := randomHex(16)
	jwtSecret := randomHex(32)
	encryptionKey := randomHex(32)

	lines := []string{
		"# Konfigurasi UjianQ (dihasilkan otomatis saat setup)",
		fmt.Sprintf("APP_PORT=%d", s.Port),
		"APP_ENV=production",
		"APP_ORIGINS=",
		"APP_FE_PATH=" + envPathValue(p.FEDir),
		"APP_ASSETS_PATH=" + envPathValue(p.UploadsDir),
		"",
		"DB_CONNECTION=postgres",
		"DB_HOST=127.0.0.1",
		fmt.Sprintf("DB_PORT=%d", s.PostgresPort),
		"DB_DATABASE=ujianq",
		"DB_USERNAME=postgres",
		"DB_PASSWORD=" + dbPassword,
		"DB_SSLMODE=disable",
		"DB_POOL_MAX=20",
		"DB_POOL_MIN=2",
		"DB_POOL_ACQUIRE=30000",
		"DB_POOL_IDLE=300000",
		"DB_POOL_MAX_LIFETIME=1800000",
		`TIMEZONE="+08:00"`,
		"",
		"LOGIN_TIMEOUT=1440",
		"JWT_SECRET=" + jwtSecret,
		"ENCRYPTION_KEY=" + encryptionKey,
		"SUPERADMIN_NAME=Superadmin",
		"SUPERADMIN_EMAIL=superadmin@ujianq.local",
		"SUPERADMIN_PASSWORD=Admin123!",
		"",
		"REDIS_HOST=127.0.0.1",
		fmt.Sprintf("REDIS_PORT=%d", s.RedisPort),
		"REDIS_PASSWORD=" + redisPassword,
		"",
		"BODY_LIMIT=10mb",
		"IMPORT_BODY_LIMIT=50mb",
		"UPLOAD_MAX_BYTES=10485760",
		"ALLOW_PUBLIC_REGISTER=false",
		"LOGIN_RATE_WINDOW_MS=60000",
		"LOGIN_RATE_MAX=500",
		"COOKIE_SECURE=false",
		"COOKIE_SAMESITE=lax",
		"",
		"EXAM_CLEANUP_INTERVAL_MS=120000",
		"EXAM_CLEANUP_GRACE_SECONDS=300",
		"EXAM_FLUSH_DEBOUNCE_MS=3000",
		"EXAM_FLUSH_CONCURRENCY=5",
		"",
	}
	return strings.Join(lines, "\n") + "\n"
}
