//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"

	"ujianq/backend/internal/app"
	"ujianq/backend/internal/runner"
)

const (
	svcPostgres = "UjianQPostgres"
	svcRedis    = "UjianQRedis"
	svcServer   = "UjianQServer"
	svcWorker   = "UjianQWorker"

	stateRunning = "Berjalan"
	stateStopped = "Berhenti"
	stateMissing = "Tidak terpasang"

	errnoServiceAlreadyRunning = syscall.Errno(1056) // ERROR_SERVICE_ALREADY_RUNNING
	errnoServiceNotActive      = syscall.Errno(1062) // ERROR_SERVICE_NOT_ACTIVE
)

type serviceDef struct {
	Name        string
	DisplayName string
	Description string
	Args        []string
	Deps        []string
}

func serviceDefs() []serviceDef {
	return []serviceDef{
		{
			Name:        svcRedis,
			DisplayName: "UjianQ Redis",
			Description: "Layanan cache Redis untuk UjianQ",
			Args:        []string{"run-service", "redis"},
		},
		{
			Name:        svcServer,
			DisplayName: "UjianQ Server",
			Description: "Layanan API dan halaman admin UjianQ",
			Args:        []string{"run-service", "server"},
			Deps:        []string{svcPostgres, svcRedis},
		},
		{
			Name:        svcWorker,
			DisplayName: "UjianQ Worker",
			Description: "Layanan worker latar belakang UjianQ",
			Args:        []string{"run-service", "worker"},
			Deps:        []string{svcPostgres, svcRedis},
		},
	}
}

func serviceBinPath(exe string, args []string) string {
	s := syscall.EscapeArg(exe)
	for _, a := range args {
		s += " " + syscall.EscapeArg(a)
	}
	return s
}

// installServices mendaftarkan 4 Windows Service: PostgreSQL, Redis, Server, Worker.
func installServices(p Paths) error {
	m, err := mgr.Connect()
	if err != nil {
		return fmt.Errorf("tidak dapat mengakses Service Control Manager (jalankan sebagai Administrator): %w", err)
	}
	defer m.Disconnect()

	// PostgreSQL didaftarkan lewat pg_ctl agar entry point service-nya benar.
	if _, err := m.OpenService(svcPostgres); err != nil {
		pgCtl := pgCtlPath(p)
		if !fileExists(pgCtl) {
			return fmt.Errorf("pg_ctl.exe tidak ditemukan di %s", pgCtl)
		}
		cmd := exec.Command(pgCtl, "register", "-N", svcPostgres, "-D", p.PGData, "-S", "auto", "-e", svcPostgres)
		cmd.SysProcAttr = hiddenProcAttr()
		out, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("gagal mendaftarkan layanan %s: %v: %s", svcPostgres, err, strings.TrimSpace(string(out)))
		}
	}
	if s, err := m.OpenService(svcPostgres); err == nil {
		if cfg, cfgErr := s.Config(); cfgErr == nil {
			cfg.DisplayName = "UjianQ PostgreSQL"
			cfg.Description = "Layanan database PostgreSQL untuk UjianQ"
			_ = s.UpdateConfig(cfg)
		}
		_ = s.Close()
	}

	for _, d := range serviceDefs() {
		if s, err := m.OpenService(d.Name); err == nil {
			cfg, cfgErr := s.Config()
			if cfgErr != nil {
				_ = s.Close()
				return fmt.Errorf("gagal membaca konfigurasi layanan %s: %w", d.Name, cfgErr)
			}
			cfg.BinaryPathName = serviceBinPath(p.ExePath, d.Args)
			cfg.StartType = mgr.StartAutomatic
			cfg.DisplayName = d.DisplayName
			cfg.Description = d.Description
			cfg.Dependencies = d.Deps
			if err := s.UpdateConfig(cfg); err != nil {
				_ = s.Close()
				return fmt.Errorf("gagal memperbarui layanan %s: %w", d.Name, err)
			}
			_ = s.Close()
			continue
		}
		s, err := m.CreateService(d.Name, p.ExePath, mgr.Config{
			DisplayName:  d.DisplayName,
			Description:  d.Description,
			StartType:    mgr.StartAutomatic,
			ServiceType:  windows.SERVICE_WIN32_OWN_PROCESS,
			ErrorControl: mgr.ErrorNormal,
			Dependencies: d.Deps,
		}, d.Args...)
		if err != nil {
			return fmt.Errorf("gagal membuat layanan %s: %w", d.Name, err)
		}
		_ = s.Close()
	}
	return nil
}

func uninstallServices(p Paths) error {
	m, err := mgr.Connect()
	if err != nil {
		return fmt.Errorf("tidak dapat mengakses Service Control Manager (jalankan sebagai Administrator): %w", err)
	}
	defer m.Disconnect()

	for _, name := range []string{svcWorker, svcServer, svcRedis} {
		if s, err := m.OpenService(name); err == nil {
			_, _ = s.Control(svc.Stop)
			_ = s.Delete()
			_ = s.Close()
		}
	}
	pgCtl := pgCtlPath(p)
	if fileExists(pgCtl) {
		cmd := exec.Command(pgCtl, "unregister", "-N", svcPostgres)
		cmd.SysProcAttr = hiddenProcAttr()
		_, _ = cmd.CombinedOutput()
	}
	return nil
}

// serviceState membaca status layanan tanpa memerlukan hak Administrator.
func serviceState(name string) (string, bool) {
	scm, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return "", false
	}
	defer windows.CloseServiceHandle(scm)
	namePtr, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return "", false
	}
	h, err := windows.OpenService(scm, namePtr, windows.SERVICE_QUERY_STATUS)
	if err != nil {
		return "", false
	}
	defer windows.CloseServiceHandle(h)

	var ssp windows.SERVICE_STATUS_PROCESS
	var needed uint32
	if err := windows.QueryServiceStatusEx(h, windows.SC_STATUS_PROCESS_INFO, (*byte)(unsafe.Pointer(&ssp)), uint32(unsafe.Sizeof(ssp)), &needed); err != nil {
		return "", false
	}
	switch ssp.CurrentState {
	case windows.SERVICE_RUNNING:
		return stateRunning, true
	case windows.SERVICE_STOPPED:
		return stateStopped, true
	case windows.SERVICE_START_PENDING:
		return "Sedang dimulai", true
	case windows.SERVICE_STOP_PENDING:
		return "Sedang dihentikan", true
	default:
		return fmt.Sprintf("Status %d", ssp.CurrentState), true
	}
}

func startService(name string, timeout time.Duration) error {
	m, err := mgr.Connect()
	if err != nil {
		return fmt.Errorf("perlu hak Administrator untuk memulai layanan: %w", err)
	}
	defer m.Disconnect()
	s, err := m.OpenService(name)
	if err != nil {
		return fmt.Errorf("layanan %s belum terpasang: %w", name, err)
	}
	defer s.Close()

	if st, err := s.Query(); err == nil && st.State == svc.Running {
		return nil
	}
	if err := s.Start(); err != nil && !errors.Is(err, errnoServiceAlreadyRunning) {
		return fmt.Errorf("gagal memulai layanan %s: %w", name, err)
	}
	deadline := time.Now().Add(timeout)
	for {
		st, qErr := s.Query()
		if qErr == nil && st.State == svc.Running {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("layanan %s tidak siap dalam %s", name, timeout)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func stopService(name string, timeout time.Duration) error {
	m, err := mgr.Connect()
	if err != nil {
		return fmt.Errorf("perlu hak Administrator untuk menghentikan layanan: %w", err)
	}
	defer m.Disconnect()
	s, err := m.OpenService(name)
	if err != nil {
		return nil // belum terpasang
	}
	defer s.Close()

	if st, err := s.Query(); err == nil && st.State == svc.Stopped {
		return nil
	}
	if _, err := s.Control(svc.Stop); err != nil && !errors.Is(err, errnoServiceNotActive) {
		return fmt.Errorf("gagal menghentikan layanan %s: %w", name, err)
	}
	deadline := time.Now().Add(timeout)
	for {
		st, qErr := s.Query()
		if qErr == nil && st.State == svc.Stopped {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("layanan %s tidak berhenti dalam %s", name, timeout)
		}
		time.Sleep(200 * time.Millisecond)
	}
}

func startServices(m *manager) error {
	if err := m.requireEnv(); err != nil {
		return err
	}
	if err := m.syncEnv(); err != nil {
		return err
	}
	if err := startService(svcPostgres, 60*time.Second); err != nil {
		return err
	}
	if err := waitTCP(m.Settings.PostgresPort, 60*time.Second); err != nil {
		return fmt.Errorf("PostgreSQL tidak siap: %w", err)
	}
	if err := ensureDatabase(m.Env, 60*time.Second); err != nil {
		return err
	}
	if err := startService(svcRedis, 30*time.Second); err != nil {
		return err
	}
	if err := waitTCP(m.Settings.RedisPort, 15*time.Second); err != nil {
		return fmt.Errorf("Redis tidak siap: %w", err)
	}
	if err := startService(svcServer, 60*time.Second); err != nil {
		return err
	}
	if err := waitHealth(m.Settings.Port, 90*time.Second); err != nil {
		return fmt.Errorf("server UjianQ tidak siap: %w", err)
	}
	if err := startService(svcWorker, 30*time.Second); err != nil {
		return err
	}
	return nil
}

func stopServices() error {
	var errs []string
	for _, name := range []string{svcWorker, svcServer, svcRedis, svcPostgres} {
		if err := stopService(name, 60*time.Second); err != nil {
			errs = append(errs, err.Error())
		}
	}
	if len(errs) > 0 {
		return errors.New(strings.Join(errs, "; "))
	}
	return nil
}

// ---------------------------------------------------------------------------
// Windows Service host: ujianq-cli.exe run-service <redis|server|worker>
// ---------------------------------------------------------------------------

type ujianqService struct {
	role string
}

func (s *ujianqService) Execute(args []string, r <-chan svc.ChangeRequest, changes chan<- svc.Status) (bool, uint32) {
	const accepted = svc.AcceptStop | svc.AcceptShutdown
	changes <- svc.Status{State: svc.StartPending}

	p := resolvePaths()
	_ = p.ensureDirs()
	if f, err := os.OpenFile(filepath.Join(p.LogsDir, "service-"+s.role+".log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		log.SetOutput(f)
		defer f.Close()
	}
	log.Printf("[service] %s starting", s.role)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runServiceRole(ctx, s.role) }()
	changes <- svc.Status{State: svc.Running, Accepts: accepted}

	for {
		select {
		case err := <-done:
			if err != nil {
				log.Printf("[service] %s berhenti dengan error: %v", s.role, err)
				return false, 1
			}
			log.Printf("[service] %s selesai", s.role)
			return false, 0
		case c := <-r:
			switch c.Cmd {
			case svc.Interrogate:
				changes <- c.CurrentStatus
			case svc.Stop, svc.Shutdown:
				log.Printf("[service] %s: permintaan berhenti", s.role)
				changes <- svc.Status{State: svc.StopPending}
				cancel()
				select {
				case err := <-done:
					if err != nil {
						log.Printf("[service] %s berhenti dengan error: %v", s.role, err)
						return false, 1
					}
				case <-time.After(25 * time.Second):
					log.Printf("[service] %s: timeout saat berhenti", s.role)
				}
				return false, 0
			}
		}
	}
}

func runServiceRole(ctx context.Context, role string) error {
	p := resolvePaths()
	if err := os.Chdir(p.ConfigDir); err != nil {
		return err
	}
	env, err := parseEnvFile(p.EnvFile)
	if err != nil {
		return fmt.Errorf("tidak dapat membaca %s: %w", p.EnvFile, err)
	}
	if role == roleRedis {
		return runRedisProcess(ctx, p, env, os.Stdout)
	}
	cfg, err := app.LoadConfig()
	if err != nil {
		return err
	}
	switch role {
	case roleServer:
		return runner.RunServer(ctx, cfg)
	case roleWorker:
		return runner.RunWorker(ctx, cfg)
	}
	return fmt.Errorf("role tidak dikenal: %s", role)
}

func cmdRunService(rest []string) error {
	if len(rest) != 1 {
		return fmt.Errorf("gunakan: %s run-service <redis|server|worker>", cliExeName)
	}
	role := strings.ToLower(rest[0])
	var name string
	switch role {
	case roleRedis:
		name = svcRedis
	case roleServer:
		name = svcServer
	case roleWorker:
		name = svcWorker
	default:
		return fmt.Errorf("role tidak dikenal: %s", rest[0])
	}
	if err := svc.Run(name, &ujianqService{role: role}); err != nil {
		return fmt.Errorf("gagal menjalankan layanan %s: %w", name, err)
	}
	return nil
}

// cmdService menangani: ujianq-cli.exe service install|uninstall|start|stop|restart|status
func cmdService(rest []string) error {
	if len(rest) == 0 {
		return fmt.Errorf("gunakan: %s service <install|uninstall|start|stop|restart|status>", cliExeName)
	}
	action := strings.ToLower(rest[0])

	if action == "status" {
		for _, name := range []string{svcPostgres, svcRedis, svcServer, svcWorker} {
			st, ok := serviceState(name)
			if !ok {
				st = stateMissing
			}
			fmt.Printf("%-16s : %s\n", name, st)
		}
		return nil
	}

	p := resolvePaths()
	if action == "install" {
		if !isElevated() {
			return errNeedAdmin
		}
		return installServices(p)
	}
	if action == "uninstall" {
		if !isElevated() {
			return errNeedAdmin
		}
		if err := stopServices(); err != nil {
			log.Printf("stopServices: %v", err)
		}
		return uninstallServices(p)
	}

	if _, err := openManager(); err != nil {
		return err
	}
	switch action {
	case "start":
		return cmdStart()
	case "stop":
		return cmdStop()
	case "restart":
		return cmdRestart()
	default:
		return fmt.Errorf("perintah service tidak dikenal: %s", rest[0])
	}
}
