//go:build windows

package main

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	errNotInitialized = errors.New("UjianQ belum dikonfigurasi (jalankan setup terlebih dahulu)")
	errNeedAdmin      = errors.New("perintah ini memerlukan hak Administrator (klik kanan > Run as administrator)")
)

type manager struct {
	Paths    Paths
	Settings Settings
	Env      map[string]string
	envErr   error
}

type ComponentStatus struct {
	Name   string
	State  string
	Detail string
}

// openManager membaca konfigurasi. Env (.env) dimuat bila bisa dibaca; perintah
// yang membutuhkan secret memanggil requireEnv().
func openManager() (*manager, error) {
	p := resolvePaths()
	s, err := loadSettings(p)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, errNotInitialized
		}
		return nil, err
	}
	m := &manager{Paths: p, Settings: s}
	if env, err := parseEnvFile(p.EnvFile); err == nil {
		m.Env = env
	} else {
		m.envErr = err
	}
	return m, nil
}

func (m *manager) requireEnv() error {
	if m.Env != nil {
		return nil
	}
	if m.envErr != nil {
		return fmt.Errorf("konfigurasi %s tidak dapat dibaca: %w", m.Paths.EnvFile, m.envErr)
	}
	return errNotInitialized
}

// syncEnv menyelaraskan .env dengan lokasi/pengaturan saat ini lalu memuat ulang.
func (m *manager) syncEnv() error {
	if err := syncEnvPaths(m.Paths, m.Settings); err != nil {
		return err
	}
	env, err := parseEnvFile(m.Paths.EnvFile)
	if err != nil {
		return err
	}
	m.Env = env
	return nil
}

func (m *manager) isServiceMode() bool { return m.Settings.Mode == "service" }

func (m *manager) adminURL() string { return fmt.Sprintf("http://localhost:%d/", m.Settings.Port) }

func (m *manager) serverRunning() bool {
	if m.isServiceMode() {
		st, ok := serviceState(svcServer)
		return ok && st == stateRunning
	}
	if processAlive(readPIDFile(m.Paths, roleServer)) {
		return true
	}
	return checkHealth(m.Settings.Port, 1500*time.Millisecond)
}

func (m *manager) workerRunning() bool {
	if m.isServiceMode() {
		st, ok := serviceState(svcWorker)
		return ok && st == stateRunning
	}
	return processAlive(readPIDFile(m.Paths, roleWorker))
}

func (m *manager) isRunning() bool { return m.serverRunning() }

func (m *manager) needsElevation() bool { return m.isServiceMode() && !isElevated() }

func (m *manager) startAll() error {
	if m.isServiceMode() {
		if !isElevated() {
			return errNeedAdmin
		}
		return startServices(m)
	}
	return m.startPortable()
}

func (m *manager) stopAll() error {
	if m.isServiceMode() {
		if !isElevated() {
			return errNeedAdmin
		}
		return stopServices()
	}
	return m.stopPortable()
}

func (m *manager) restartAll() error {
	if err := m.stopAll(); err != nil {
		return err
	}
	return m.startAll()
}

func (m *manager) statusAll() []ComponentStatus {
	out := []ComponentStatus{
		{Name: "PostgreSQL", Detail: fmt.Sprintf("port %d", m.Settings.PostgresPort)},
		{Name: "Redis", Detail: fmt.Sprintf("port %d", m.Settings.RedisPort)},
		{Name: "Server", Detail: fmt.Sprintf("port %d", m.Settings.Port)},
		{Name: "Worker"},
	}
	if m.isServiceMode() {
		for i, name := range []string{svcPostgres, svcRedis, svcServer, svcWorker} {
			if st, ok := serviceState(name); ok {
				out[i].State = st
			} else {
				out[i].State = stateMissing
			}
		}
		return out
	}
	if pgStatus(m.Paths) {
		out[0].State = stateRunning
	} else {
		out[0].State = stateStopped
	}
	if tcpOpen(m.Settings.RedisPort) {
		out[1].State = stateRunning
	} else {
		out[1].State = stateStopped
	}
	switch {
	case checkHealth(m.Settings.Port, 1500*time.Millisecond):
		out[2].State = stateRunning
	case processAlive(readPIDFile(m.Paths, roleServer)):
		out[2].State = "Menyiapkan"
	default:
		out[2].State = stateStopped
	}
	if processAlive(readPIDFile(m.Paths, roleWorker)) {
		out[3].State = stateRunning
	} else {
		out[3].State = stateStopped
	}
	return out
}

func (m *manager) statusText() string {
	modeLabel := "portable"
	if m.isServiceMode() {
		modeLabel = "service"
	}
	state := stateStopped
	if m.isRunning() {
		state = stateRunning
	}
	var b strings.Builder
	fmt.Fprintf(&b, "UjianQ %s (%s) - %s\r\n", version, modeLabel, state)
	fmt.Fprintf(&b, "Port aplikasi : %d\r\n", m.Settings.Port)
	fmt.Fprintf(&b, "Halaman admin  : %s\r\n", m.adminURL())
	for _, st := range m.statusAll() {
		detail := ""
		if st.Detail != "" {
			detail = " (" + st.Detail + ")"
		}
		fmt.Fprintf(&b, "%-16s : %s%s\r\n", st.Name, st.State, detail)
	}
	fmt.Fprintf(&b, "Lokasi data    : %s", m.Paths.DataDir)
	return b.String()
}

// setPort mengubah port aplikasi, menulis ulang .env + ujianq.json, lalu
// me-restart server bila sedang berjalan.
func (m *manager) setPort(port int) error {
	if err := m.requireEnv(); err != nil {
		return err
	}
	if port < 1 || port > 65535 {
		return fmt.Errorf("port tidak valid: %d (gunakan 1-65535)", port)
	}
	if port == m.Settings.Port {
		return nil
	}
	if port == m.Settings.PostgresPort || port == m.Settings.RedisPort {
		return fmt.Errorf("port %d sudah dipakai oleh PostgreSQL/Redis UjianQ", port)
	}
	if portInUse(port) {
		return fmt.Errorf("port %d sudah digunakan aplikasi lain", port)
	}

	wasRunning := m.isRunning()
	if wasRunning {
		if m.isServiceMode() {
			if err := stopService(svcServer, 30*time.Second); err != nil {
				return err
			}
		} else if err := stopChildPortable(m.Paths, roleServer, 20*time.Second); err != nil {
			return err
		}
	}

	if err := setEnvValue(m.Paths.EnvFile, "APP_PORT", strconv.Itoa(port)); err != nil {
		return err
	}
	m.Settings.Port = port
	m.Env["APP_PORT"] = strconv.Itoa(port)
	if err := saveSettings(m.Paths, m.Settings); err != nil {
		return err
	}

	if !wasRunning {
		return nil
	}
	if m.isServiceMode() {
		if err := startService(svcServer, 60*time.Second); err != nil {
			return err
		}
	} else if err := startChildPortable(m, roleServer); err != nil {
		return err
	}
	if err := waitHealth(port, 90*time.Second); err != nil {
		return fmt.Errorf("server tidak siap pada port %d: %w", port, err)
	}
	return nil
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

type setupOptions struct {
	AppDir  string
	DataDir string
	Port    int
	Mode    string
	ModeSet bool
	Service bool
}

// runSetup membuat folder data, konfigurasi (.env + ujianq.json), inisialisasi
// cluster PostgreSQL, dan (bila mode service) mendaftarkan + menjalankan service.
func runSetup(opts setupOptions) error {
	appDir := opts.AppDir
	if appDir == "" {
		appDir = resolveAppDir()
	}
	dataDir := opts.DataDir
	if dataDir == "" {
		dataDir = resolveDataDir(appDir)
	}
	p := buildPaths(appDir, dataDir)
	if err := p.ensureDirs(); err != nil {
		return err
	}

	s, err := loadSettings(p)
	switch {
	case err == nil:
		if opts.ModeSet && opts.Mode != "" {
			s.Mode = opts.Mode
		}
		normalizeSettings(&s)
	case os.IsNotExist(err):
		mode := opts.Mode
		if mode != "service" && mode != "portable" {
			mode = "portable"
		}
		port := opts.Port
		if port <= 0 {
			port = defaultAppPort
		}
		if portInUse(port) {
			port = chooseFreePort(port)
		}
		s = Settings{
			Mode:         mode,
			Port:         port,
			PostgresPort: chooseFreePort(defaultPGPort),
			RedisPort:    chooseFreePort(defaultRedisPort),
		}
	default:
		return err
	}
	if err := saveSettings(p, s); err != nil {
		return err
	}
	if err := writeDataPathMarker(p.AppDir, p.DataDir); err != nil {
		return err
	}

	if !fileExists(p.EnvFile) {
		if err := os.WriteFile(p.EnvFile, []byte(generateEnvContent(p, s)), 0o600); err != nil {
			return err
		}
	}
	if err := syncEnvPaths(p, s); err != nil {
		return err
	}

	env, err := parseEnvFile(p.EnvFile)
	if err != nil {
		return err
	}
	if err := writeRedisConfig(p, env); err != nil {
		return err
	}
	if err := pgInit(p, env); err != nil {
		return err
	}

	m := &manager{Paths: p, Settings: s, Env: env}
	if s.Mode == "service" || opts.Service {
		if !isElevated() {
			return errNeedAdmin
		}
		if err := installServices(p); err != nil {
			return err
		}
		if err := startServices(m); err != nil {
			return err
		}
	}
	return nil
}

func openOrInitManager() (*manager, error) {
	m, err := openManager()
	if err == nil {
		// Mode service tanpa hak Administrator: jangan menyentuh .env dulu,
		// biarkan pemanggil meminta elevasi (UAC).
		if m.needsElevation() {
			return m, nil
		}
		if err := m.requireEnv(); err == nil {
			return m, nil
		}
		// settings ada tapi .env belum: buat ulang tanpa mengubah mode/port
		opts := setupOptions{Mode: m.Settings.Mode, ModeSet: true}
		if err := runSetup(opts); err != nil {
			return nil, err
		}
		return openManager()
	}
	if !errors.Is(err, errNotInitialized) {
		return nil, err
	}
	if err := runSetup(setupOptions{}); err != nil {
		return nil, err
	}
	return openManager()
}

// ---------------------------------------------------------------------------
// Network / process helpers
// ---------------------------------------------------------------------------

func tcpOpen(port int) bool {
	if port <= 0 {
		return false
	}
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 500*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func waitTCP(port int, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		if tcpOpen(port) {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("port %d tidak siap dalam %s", port, timeout)
		}
		time.Sleep(300 * time.Millisecond)
	}
}

func checkHealth(port int, timeout time.Duration) bool {
	client := &http.Client{Timeout: timeout}
	resp, err := client.Get(fmt.Sprintf("http://127.0.0.1:%d/api/v1/check", port))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func waitHealth(port int, timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		if checkHealth(port, 2*time.Second) {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("server pada port %d tidak merespons dalam %s", port, timeout)
		}
		time.Sleep(500 * time.Millisecond)
	}
}

// portInUse memeriksa 127.0.0.1 dan 0.0.0.0: di Windows, bind 0.0.0.0 tetap
// berhasil walau 127.0.0.1:port sudah dipakai proses lain, sehingga keduanya dicek.
func portInUse(port int) bool {
	for _, host := range []string{"127.0.0.1", "0.0.0.0"} {
		ln, err := net.Listen("tcp", fmt.Sprintf("%s:%d", host, port))
		if err != nil {
			return true
		}
		_ = ln.Close()
	}
	return false
}

func chooseFreePort(start int) int {
	for port := start; port < start+200 && port <= 65535; port++ {
		if !portInUse(port) {
			return port
		}
	}
	return start
}

func isElevated() bool {
	return windows.GetCurrentProcessToken().IsElevated()
}

func openBrowser(port int) error {
	target := fmt.Sprintf("http://localhost:%d/", port)
	cmd := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", target)
	cmd.SysProcAttr = hiddenProcAttr()
	return cmd.Start()
}

// shellExecuteRunAs menjalankan UjianQ.exe sendiri dengan hak Administrator (UAC).
func shellExecuteRunAs(exe, args string) error {
	shell32 := windows.NewLazySystemDLL("shell32.dll")
	procShellExecuteW := shell32.NewProc("ShellExecuteW")
	verb, _ := windows.UTF16PtrFromString("runas")
	exePtr, _ := windows.UTF16PtrFromString(exe)
	argsPtr, _ := windows.UTF16PtrFromString(args)
	r, _, _ := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(exePtr)),
		uintptr(unsafe.Pointer(argsPtr)),
		0,
		1, // SW_SHOWNORMAL
	)
	if r <= 32 {
		return fmt.Errorf("permintaan hak Administrator ditolak atau dibatalkan")
	}
	return nil
}

func joinCommandLine(args []string) string {
	parts := make([]string, 0, len(args))
	for _, a := range args {
		parts = append(parts, syscallEscapeArg(a))
	}
	return strings.Join(parts, " ")
}

func syscallEscapeArg(s string) string {
	if s == "" {
		return `""`
	}
	if !strings.ContainsAny(s, " \t\"") {
		return s
	}
	return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
}

func (m *manager) elevateSelf(args ...string) error {
	return shellExecuteRunAs(m.Paths.ExePath, joinCommandLine(args))
}
