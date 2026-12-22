//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
)

func fatal(err error) {
	if err == nil {
		return
	}
	if guiMode {
		messageBox(appDisplayName, err.Error(), mbOK|mbIconError|mbTopmost)
		os.Exit(1)
	}
	fmt.Fprintln(os.Stderr, "Error:", err)
	os.Exit(1)
}

func showResult(msg string) {
	if guiMode {
		messageBox(appDisplayName, msg, mbOK|mbIconInformation|mbTopmost)
		return
	}
	fmt.Println(msg)
}

func usage() {
	text := strings.Join([]string{
		appDisplayName + " " + version + " - Kelola layanan UjianQ",
		"",
		"Penggunaan:",
		"  UjianQ.exe                       Tampilkan ikon tray (klik dua kali untuk membuka halaman admin)",
		"  " + cliExeName + " start|stop|restart    Jalankan / hentikan / restart layanan",
		"  " + cliExeName + " status                Lihat status layanan",
		"  " + cliExeName + " open                  Buka halaman admin di browser",
		"  " + cliExeName + " set-port [port]      Ubah port layanan (dialog bila tanpa argumen)",
		"  " + cliExeName + " setup [opsi]         Siapkan folder data, database, dan konfigurasi",
		"        --app-dir <dir> --data-dir <dir> --port <n> --mode portable|service --service",
		"  " + cliExeName + " service <aksi>       install|uninstall|start|stop|restart|status",
		"  " + cliExeName + " version               Tampilkan versi",
		"",
		"Mode portable : data tersimpan di <folder UjianQ>\\data",
		"Mode installer: data tersimpan di %LocalAppData%\\UjianQ",
		"Halaman admin  : http://localhost:8123/ (default)",
		"Superadmin awal : superadmin@ujianq.local / Admin123!",
	}, "\r\n")
	if guiMode {
		messageBox(appDisplayName, text, mbOK|mbIconInformation|mbTopmost)
		return
	}
	fmt.Println(text)
}

func main() {
	args := os.Args[1:]
	if len(args) == 0 {
		if guiMode {
			fatal(runTray())
			return
		}
		usage()
		return
	}

	var err error
	switch cmd := strings.ToLower(args[0]); cmd {
	case "tray":
		err = runTray()
	case "start":
		err = cmdStart()
	case "stop":
		err = cmdStop()
	case "restart":
		err = cmdRestart()
	case "status":
		err = cmdStatus()
	case "open":
		err = cmdOpen()
	case "set-port", "setport":
		err = cmdSetPort(args[1:])
	case "setup", "install":
		err = cmdSetup(args[1:])
	case "service":
		err = cmdService(args[1:])
	case "run":
		err = cmdRun(args[1:])
	case "run-service":
		err = cmdRunService(args[1:])
	case "version", "-v", "--version":
		fmt.Println(appDisplayName + " " + version)
	case "help", "-h", "--help", "/?":
		usage()
	default:
		err = fmt.Errorf("perintah tidak dikenal: %s (gunakan 'help')", args[0])
	}
	fatal(err)
}

func cmdStart() error {
	m, err := openOrInitManager()
	if err != nil {
		return err
	}
	if m.needsElevation() {
		if !guiMode {
			return errNeedAdmin
		}
		return m.elevateSelf("start")
	}
	if err := m.startAll(); err != nil {
		return err
	}
	showResult(fmt.Sprintf("Layanan UjianQ berhasil dijalankan.\nHalaman admin: %s", m.adminURL()))
	return nil
}

func cmdStop() error {
	m, err := openOrInitManager()
	if err != nil {
		return err
	}
	if m.needsElevation() {
		if !guiMode {
			return errNeedAdmin
		}
		return m.elevateSelf("stop")
	}
	if err := m.stopAll(); err != nil {
		return err
	}
	showResult("Layanan UjianQ berhasil dihentikan.")
	return nil
}

func cmdRestart() error {
	m, err := openOrInitManager()
	if err != nil {
		return err
	}
	if m.needsElevation() {
		if !guiMode {
			return errNeedAdmin
		}
		return m.elevateSelf("restart")
	}
	if err := m.restartAll(); err != nil {
		return err
	}
	showResult(fmt.Sprintf("Layanan UjianQ berhasil di-restart.\nHalaman admin: %s", m.adminURL()))
	return nil
}

func cmdStatus() error {
	m, err := openManager()
	if err != nil {
		if errors.Is(err, errNotInitialized) {
			showResult("UjianQ belum dikonfigurasi.\nJalankan setup terlebih dahulu.")
			return nil
		}
		return err
	}
	showResult(m.statusText())
	return nil
}

func cmdOpen() error {
	m, err := openOrInitManager()
	if err != nil {
		return err
	}
	if err := openBrowser(m.Settings.Port); err != nil {
		return err
	}
	if !guiMode {
		fmt.Println("Membuka " + m.adminURL())
	}
	return nil
}

func cmdSetPort(rest []string) error {
	m, err := openManager()
	if err != nil {
		return err
	}
	if len(rest) == 0 {
		if !guiMode {
			return fmt.Errorf("gunakan: %s set-port <port>", cliExeName)
		}
		text, ok := promptPortDialog(m.Settings.Port)
		if !ok {
			return nil
		}
		rest = []string{text}
	}
	port, err := strconv.Atoi(strings.TrimSpace(rest[0]))
	if err != nil || port < 1 || port > 65535 {
		return fmt.Errorf("port tidak valid: %q (gunakan angka 1-65535)", rest[0])
	}
	if m.needsElevation() {
		if !guiMode {
			return errNeedAdmin
		}
		return m.elevateSelf("set-port", strconv.Itoa(port))
	}
	if err := m.setPort(port); err != nil {
		return err
	}
	showResult(fmt.Sprintf("Port layanan UjianQ berhasil diubah menjadi %d.\nHalaman admin: %s", port, m.adminURL()))
	return nil
}

func parseSetupArgs(args []string) (setupOptions, error) {
	var opts setupOptions
	for i := 0; i < len(args); i++ {
		arg := args[i]
		key, val, hasVal := strings.Cut(arg, "=")
		key = strings.ToLower(strings.TrimLeft(key, "-"))
		next := func() (string, error) {
			if hasVal {
				return val, nil
			}
			if i+1 >= len(args) {
				return "", fmt.Errorf("flag %s membutuhkan nilai", arg)
			}
			i++
			return args[i], nil
		}
		switch key {
		case "app-dir":
			v, err := next()
			if err != nil {
				return opts, err
			}
			opts.AppDir = v
		case "data-dir":
			v, err := next()
			if err != nil {
				return opts, err
			}
			opts.DataDir = v
		case "port":
			v, err := next()
			if err != nil {
				return opts, err
			}
			port, err := strconv.Atoi(strings.TrimSpace(v))
			if err != nil || port < 1 || port > 65535 {
				return opts, fmt.Errorf("port tidak valid: %q", v)
			}
			opts.Port = port
		case "mode":
			v, err := next()
			if err != nil {
				return opts, err
			}
			v = strings.ToLower(strings.TrimSpace(v))
			if v != "service" && v != "portable" {
				return opts, fmt.Errorf("mode tidak valid: %q (gunakan portable atau service)", v)
			}
			opts.Mode = v
			opts.ModeSet = true
		case "service":
			opts.Service = true
			if !opts.ModeSet {
				opts.Mode = "service"
				opts.ModeSet = true
			}
		case "":
			// abaikan argumen kosong
		default:
			return opts, fmt.Errorf("flag tidak dikenal: %s", arg)
		}
	}
	return opts, nil
}

func cmdSetup(rest []string) error {
	opts, err := parseSetupArgs(rest)
	if err != nil {
		return err
	}
	if err := runSetup(opts); err != nil {
		return err
	}
	showResult("Setup UjianQ selesai.\nHalaman admin: " + fmt.Sprintf("http://localhost:%d/", func() int {
		if m, err := openManager(); err == nil {
			return m.Settings.Port
		}
		return defaultAppPort
	}()))
	return nil
}
