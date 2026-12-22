//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"

	"ujianq/backend/internal/app"
	"ujianq/backend/internal/runner"
)

const (
	rolePostgres = "postgres"
	roleRedis    = "redis"
	roleServer   = "server"
	roleWorker   = "worker"

	processStillActive = 259
)

// hiddenProcAttr menjalankan utilitas bantuan tanpa memunculkan jendela konsol.
func hiddenProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}

func pidFile(p Paths, role string) string {
	return filepath.Join(p.RunDir, role+".pid")
}

func writePIDFile(p Paths, role string, pid int) {
	if err := os.MkdirAll(p.RunDir, 0o755); err != nil {
		return
	}
	_ = os.WriteFile(pidFile(p, role), []byte(strconv.Itoa(pid)), 0o644)
}

func readPIDFile(p Paths, role string) int {
	b, err := os.ReadFile(pidFile(p, role))
	if err != nil {
		return 0
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil || pid <= 0 {
		return 0
	}
	return pid
}

func removePIDFile(p Paths, role string) {
	_ = os.Remove(pidFile(p, role))
}

func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	var code uint32
	if err := windows.GetExitCodeProcess(h, &code); err != nil {
		return false
	}
	return code == processStillActive
}

// childEnv membuang variabel konfigurasi aplikasi dari environment induk agar
// .env di folder config menjadi satu-satunya sumber konfigurasi proses anak.
func childEnv(p Paths) []string {
	dropPrefixes := []string{
		"APP_", "DB_", "REDIS_", "SUPERADMIN_", "JWT_", "ENCRYPTION_", "EXAM_",
		"LOGIN_", "BODY_LIMIT", "IMPORT_BODY_LIMIT", "UPLOAD_MAX_BYTES", "ALLOW_",
		"COOKIE_", "TIMEZONE", "ASSET_GC_",
	}
	dropExact := map[string]bool{
		"PGDATA": true, "PGHOST": true, "PGPORT": true, "PGUSER": true,
		"PGPASSWORD": true, "PGDATABASE": true, "PGSSLMODE": true,
	}
	var out []string
	for _, kv := range os.Environ() {
		key, _, _ := strings.Cut(kv, "=")
		upper := strings.ToUpper(key)
		if dropExact[upper] {
			continue
		}
		drop := false
		for _, prefix := range dropPrefixes {
			if strings.HasPrefix(upper, prefix) {
				drop = true
				break
			}
		}
		if drop {
			continue
		}
		out = append(out, kv)
	}
	out = append(out, "UJIANQ_APP_DIR="+p.AppDir, "UJIANQ_DATA_DIR="+p.DataDir)
	return out
}

// spawnHidden menjalankan proses latar belakang tanpa jendela konsol dan tanpa
// menahan parent.
func spawnHidden(exe string, args []string, dir string, env []string, logPath string) (int, error) {
	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return 0, fmt.Errorf("tidak dapat menulis log %s: %w", logPath, err)
	}
	cmd := exec.Command(exe, args...)
	if dir != "" {
		cmd.Dir = dir
	}
	if env != nil {
		cmd.Env = env
	}
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS,
	}
	if err := cmd.Start(); err != nil {
		_ = logFile.Close()
		return 0, err
	}
	_ = logFile.Close()
	pid := cmd.Process.Pid
	_ = cmd.Process.Release()
	return pid, nil
}

func stopEventName(role string) string {
	switch role {
	case roleServer:
		return `Local\UjianQServerStop`
	case roleWorker:
		return `Local\UjianQWorkerStop`
	}
	return ""
}

func createStopEvent(role string) (windows.Handle, error) {
	name := stopEventName(role)
	if name == "" {
		return 0, errors.New("role tidak mendukung stop event")
	}
	ptr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return 0, err
	}
	h, err := windows.CreateEvent(nil, 1, 0, ptr)
	if err != nil {
		return 0, err
	}
	_ = windows.ResetEvent(h)
	return h, nil
}

func signalStopEvent(role string) {
	name := stopEventName(role)
	if name == "" {
		return
	}
	ptr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return
	}
	h, err := windows.OpenEvent(windows.EVENT_MODIFY_STATE, false, ptr)
	if err != nil {
		return
	}
	_ = windows.SetEvent(h)
	_ = windows.CloseHandle(h)
}

func waitProcessExit(pid int, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for {
		if !processAlive(pid) {
			return true
		}
		if time.Now().After(deadline) {
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func killProcess(pid int) error {
	if pid <= 0 {
		return nil
	}
	h, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	return windows.TerminateProcess(h, 1)
}

// ---------------------------------------------------------------------------
// Redis
// ---------------------------------------------------------------------------

func redisServerPath(p Paths) string { return filepath.Join(p.RedisAppDir, "redis-server.exe") }
func redisCliPath(p Paths) string    { return filepath.Join(p.RedisAppDir, "redis-cli.exe") }

func writeRedisConfig(p Paths, env map[string]string) error {
	port := envInt(env, "REDIS_PORT", defaultRedisPort)
	pass := envString(env, "REDIS_PASSWORD", "")
	lines := []string{
		"# Dihasilkan otomatis oleh UjianQ",
		fmt.Sprintf("port %d", port),
		"bind 127.0.0.1",
		"protected-mode yes",
	}
	if pass != "" {
		lines = append(lines, "requirepass "+pass)
	}
	// Nilai path dikutip agar folder berspasi (mis. "UjianQ Portable 2.0.0") valid.
	lines = append(lines,
		`dir "`+filepath.ToSlash(p.RedisDir)+`"`,
		`logfile "`+filepath.ToSlash(filepath.Join(p.LogsDir, "redis.log"))+`"`,
		"appendonly yes",
		`appendfilename "ujianq.aof"`,
		`save ""`,
		"",
	)
	return os.WriteFile(p.RedisConf, []byte(strings.Join(lines, "\n")), 0o600)
}

func stopRedisGraceful(p Paths, env map[string]string) {
	cli := redisCliPath(p)
	if !fileExists(cli) {
		return
	}
	port := envString(env, "REDIS_PORT", strconv.Itoa(defaultRedisPort))
	args := []string{"-h", "127.0.0.1", "-p", port, "--no-auth-warning"}
	if pass := envString(env, "REDIS_PASSWORD", ""); pass != "" {
		args = append(args, "-a", pass)
	}
	args = append(args, "shutdown")
	cmd := exec.Command(cli, args...)
	cmd.SysProcAttr = hiddenProcAttr()
	_ = cmd.Run()
}

// runRedisProcess menjalankan redis-server sebagai proses anak (dipakai oleh
// service UjianQRedis) dan menghentikannya dengan graceful saat ctx dibatalkan.
func runRedisProcess(ctx context.Context, p Paths, env map[string]string, out io.Writer) error {
	if !fileExists(redisServerPath(p)) {
		return fmt.Errorf("redis-server.exe tidak ditemukan di %s", p.RedisAppDir)
	}
	if !fileExists(p.RedisConf) {
		if err := writeRedisConfig(p, env); err != nil {
			return err
		}
	}
	cmd := exec.Command(redisServerPath(p), cygwinPath(p.RedisConf))
	cmd.Dir = p.RedisAppDir
	if out != nil {
		cmd.Stdout = out
		cmd.Stderr = out
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("gagal menjalankan Redis: %w", err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()

	select {
	case err := <-done:
		if err != nil {
			return fmt.Errorf("Redis berhenti: %w", err)
		}
		return nil
	case <-ctx.Done():
		stopRedisGraceful(p, env)
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			_ = cmd.Process.Kill()
			<-done
		}
		return nil
	}
}

// cygwinPath mengubah C:\a\b menjadi /cygdrive/c/a/b untuk binary Redis MSYS2.
func cygwinPath(p string) string {
	clean := filepath.Clean(p)
	if len(clean) >= 2 && clean[1] == ':' {
		drive := strings.ToLower(clean[:1])
		rest := strings.ReplaceAll(clean[2:], `\`, "/")
		if !strings.HasPrefix(rest, "/") {
			rest = "/" + rest
		}
		return "/cygdrive/" + drive + rest
	}
	return strings.ReplaceAll(clean, `\`, "/")
}

// ---------------------------------------------------------------------------
// Mode portable: proses langsung (tanpa Windows Service)
// ---------------------------------------------------------------------------

func (m *manager) startRedisPortable() error {
	if err := writeRedisConfig(m.Paths, m.Env); err != nil {
		return err
	}
	pid, err := spawnHidden(
		redisServerPath(m.Paths),
		[]string{cygwinPath(m.Paths.RedisConf)},
		m.Paths.RedisAppDir,
		childEnv(m.Paths),
		filepath.Join(m.Paths.LogsDir, "redis-stdout.log"),
	)
	if err != nil {
		return fmt.Errorf("gagal menjalankan Redis: %w", err)
	}
	writePIDFile(m.Paths, roleRedis, pid)
	return nil
}

func (m *manager) stopRedisPortable() error {
	if tcpOpen(m.Settings.RedisPort) || readPIDFile(m.Paths, roleRedis) > 0 {
		stopRedisGraceful(m.Paths, m.Env)
	}
	deadline := time.Now().Add(10 * time.Second)
	for tcpOpen(m.Settings.RedisPort) && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
	}
	pid := readPIDFile(m.Paths, roleRedis)
	if pid > 0 && processAlive(pid) {
		if err := killProcess(pid); err == nil {
			waitProcessExit(pid, 5*time.Second)
		}
	}
	removePIDFile(m.Paths, roleRedis)
	return nil
}

func startChildPortable(m *manager, role string) error {
	pid, err := spawnHidden(
		m.Paths.ExePath,
		[]string{"run", role},
		m.Paths.ConfigDir,
		childEnv(m.Paths),
		filepath.Join(m.Paths.LogsDir, role+".log"),
	)
	if err != nil {
		return fmt.Errorf("gagal menjalankan %s: %w", role, err)
	}
	writePIDFile(m.Paths, role, pid)
	return nil
}

func stopChildPortable(p Paths, role string, timeout time.Duration) error {
	pid := readPIDFile(p, role)
	if pid > 0 && processAlive(pid) {
		signalStopEvent(role)
		if !waitProcessExit(pid, timeout) {
			if err := killProcess(pid); err != nil {
				return fmt.Errorf("gagal menghentikan %s (PID %d): %w", role, pid, err)
			}
			if !waitProcessExit(pid, 5*time.Second) {
				return fmt.Errorf("proses %s (PID %d) masih berjalan", role, pid)
			}
		}
	}
	removePIDFile(p, role)
	return nil
}

func (m *manager) startPortable() error {
	if err := m.requireEnv(); err != nil {
		return err
	}
	if err := m.syncEnv(); err != nil {
		return err
	}
	if err := pgStart(m.Paths); err != nil {
		return err
	}
	if err := waitTCP(m.Settings.PostgresPort, 60*time.Second); err != nil {
		return fmt.Errorf("PostgreSQL tidak siap: %w", err)
	}
	if err := ensureDatabase(m.Env, 30*time.Second); err != nil {
		return err
	}
	if !tcpOpen(m.Settings.RedisPort) {
		if err := m.startRedisPortable(); err != nil {
			return err
		}
	}
	if err := waitTCP(m.Settings.RedisPort, 15*time.Second); err != nil {
		return fmt.Errorf("Redis tidak siap: %w", err)
	}
	if !m.serverRunning() {
		if err := startChildPortable(m, roleServer); err != nil {
			return err
		}
	}
	if err := waitHealth(m.Settings.Port, 90*time.Second); err != nil {
		return fmt.Errorf("server UjianQ tidak siap: %w", err)
	}
	if !m.workerRunning() {
		if err := startChildPortable(m, roleWorker); err != nil {
			return err
		}
	}
	return nil
}

func (m *manager) stopPortable() error {
	var errs []string
	if err := stopChildPortable(m.Paths, roleWorker, 20*time.Second); err != nil {
		errs = append(errs, err.Error())
	}
	if err := stopChildPortable(m.Paths, roleServer, 20*time.Second); err != nil {
		errs = append(errs, err.Error())
	}
	if err := m.stopRedisPortable(); err != nil {
		errs = append(errs, err.Error())
	}
	if err := pgStop(m.Paths); err != nil {
		errs = append(errs, err.Error())
	}
	if len(errs) > 0 {
		return errors.New(strings.Join(errs, "; "))
	}
	return nil
}

// cmdRun menjalankan komponen sebagai proses anak mode portable.
func cmdRun(rest []string) error {
	if len(rest) < 1 {
		return fmt.Errorf("gunakan: %s run <server|worker>", cliExeName)
	}
	role := strings.ToLower(rest[0])
	if role != roleServer && role != roleWorker {
		return fmt.Errorf("role tidak dikenal: %s", rest[0])
	}
	p := resolvePaths()
	if err := p.ensureDirs(); err != nil {
		return err
	}
	if err := os.Chdir(p.ConfigDir); err != nil {
		return err
	}

	ev, evErr := createStopEvent(role)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	if evErr == nil && ev != 0 {
		defer windows.CloseHandle(ev)
		go func() {
			_, _ = windows.WaitForSingleObject(ev, windows.INFINITE)
			cancel()
		}()
	}

	cfg, err := app.LoadConfig()
	if err != nil {
		return err
	}
	if role == roleServer {
		return runner.RunServer(ctx, cfg)
	}
	return runner.RunWorker(ctx, cfg)
}
