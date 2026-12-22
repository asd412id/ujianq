//go:build windows

package main

import (
	_ "embed"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gogpu/systray"

	"golang.org/x/sys/windows"
)

//go:embed assets/ujianq.png
var trayIconPNG []byte

//go:embed assets/ujianq-gray.png
var trayIconGrayPNG []byte

var trayMutex windows.Handle

// trayMenuView adalah tampilan menu tray untuk satu state.
type trayMenuView struct {
	Ready       bool
	Running     bool
	Port        int
	StatusLabel string
	ToggleLabel string
	Tooltip     string
}

// buildTrayView menentukan label menu & tooltip berdasarkan status server.
// Pilihan start/stop selalu satu item yang berganti label (tidak tampil bersamaan).
func buildTrayView(ready, running bool, port int) trayMenuView {
	if !ready {
		return trayMenuView{
			Ready:       false,
			Running:     false,
			Port:        0,
			StatusLabel: "○ UjianQ: belum siap",
			ToggleLabel: "Mulai Server",
			Tooltip:     "UjianQ - belum siap",
		}
	}
	if running {
		return trayMenuView{
			Ready:       true,
			Running:     true,
			Port:        port,
			StatusLabel: fmt.Sprintf("● Server Berjalan (port %d)", port),
			ToggleLabel: "Hentikan Server",
			Tooltip:     fmt.Sprintf("UjianQ - Server Berjalan (port %d)", port),
		}
	}
	return trayMenuView{
		Ready:       true,
		Running:     false,
		Port:        port,
		StatusLabel: fmt.Sprintf("○ Server Berhenti (port %d)", port),
		ToggleLabel: "Mulai Server",
		Tooltip:     fmt.Sprintf("UjianQ - Server Berhenti (port %d)", port),
	}
}

func trayIconFor(running bool) []byte {
	if running {
		return trayIconPNG
	}
	return trayIconGrayPNG
}

// acquireTrayMutex memastikan hanya ada satu ikon tray per sesi user.
func acquireTrayMutex() bool {
	name, err := windows.UTF16PtrFromString(`Local\UjianQ-Tray`)
	if err != nil {
		return false
	}
	if h, err := windows.OpenMutex(windows.SYNCHRONIZE, false, name); err == nil {
		_ = windows.CloseHandle(h)
		return false
	}
	h, err := windows.CreateMutex(nil, false, name)
	if err != nil {
		return false
	}
	trayMutex = h
	return true
}

func promptPortDialog(current int) (string, bool) {
	return promptText("UjianQ - Set Port", "Masukkan port layanan UjianQ (1-65535):", strconv.Itoa(current))
}

type trayUI struct {
	t          *systray.SystemTray
	statusItem *systray.MenuItem
	toggleItem *systray.MenuItem

	mu          sync.Mutex
	initialized bool
	lastReady   bool
	lastRunning bool
	lastPort    int
	lastStatus  string
	lastToggle  string
	lastTip     string
}

func (u *trayUI) refresh() {
	m, err := openManager()
	if err != nil {
		u.apply(buildTrayView(false, false, 0))
		return
	}
	u.apply(buildTrayView(true, m.isRunning(), m.Settings.Port))
}

func (u *trayUI) apply(v trayMenuView) {
	u.mu.Lock()
	defer u.mu.Unlock()

	if !u.initialized || u.lastStatus != v.StatusLabel {
		u.statusItem.SetLabel(v.StatusLabel)
		u.lastStatus = v.StatusLabel
	}
	if !u.initialized || u.lastToggle != v.ToggleLabel {
		u.toggleItem.SetLabel(v.ToggleLabel)
		u.lastToggle = v.ToggleLabel
	}
	if !u.initialized || u.lastTip != v.Tooltip {
		u.t.SetTooltip(v.Tooltip)
		u.lastTip = v.Tooltip
	}
	if !u.initialized || u.lastReady != v.Ready || u.lastRunning != v.Running || u.lastPort != v.Port {
		_ = u.t.SetIcon(trayIconFor(v.Running))
		u.lastReady = v.Ready
		u.lastRunning = v.Running
		u.lastPort = v.Port
		u.initialized = true
	}
}

func runTray() error {
	if !acquireTrayMutex() {
		return nil // tray sudah berjalan
	}
	t, err := systray.New(&systray.Options{ID: "UjianQ"})
	if err != nil {
		return fmt.Errorf("gagal membuat tray icon: %w", err)
	}

	ui := &trayUI{t: t}
	menu := systray.NewMenu()
	ui.statusItem = menu.Add("UjianQ: memeriksa...", func() {})
	menu.AddSeparator()
	menu.Add("Buka Halaman Admin", func() { go trayOpen() })
	menu.AddSeparator()
	ui.toggleItem = menu.Add("Mulai Server", func() { go trayToggle(ui) })
	menu.Add("Restart Server", func() { go trayRestart(ui) })
	menu.AddSeparator()
	menu.Add("Set Port...", func() { go traySetPort(ui) })
	menu.Add("Status Layanan", func() { go trayShowStatus() })
	menu.AddSeparator()
	menu.Add("Keluar", func() { go trayExit(ui) })

	t.SetIcon(trayIconGrayPNG).
		SetTooltip("UjianQ").
		SetMenu(menu).
		OnDoubleClick(func() { go trayOpen() })
	t.Show()

	go trayMaintain(ui)
	return t.Run()
}

// trayMaintain menyiapkan konfigurasi bila perlu, auto-start mode portable,
// lalu memperbarui status menu tiap 2 detik.
func trayMaintain(ui *trayUI) {
	func() {
		defer func() {
			if r := recover(); r != nil {
				messageBox(appDisplayName, fmt.Sprintf("Terjadi kesalahan tray: %v", r), mbOK|mbIconError|mbTopmost)
			}
		}()
		p := resolvePaths()
		needSetup := false
		mode := ""
		if s, err := loadSettings(p); err != nil {
			needSetup = true
		} else {
			mode = s.Mode
			if !fileExists(p.EnvFile) {
				needSetup = true
			}
		}
		if needSetup {
			opts := setupOptions{}
			if mode != "" {
				opts.Mode = mode
				opts.ModeSet = true
			}
			if err := runSetup(opts); err != nil {
				messageBox(appDisplayName, "Gagal menyiapkan UjianQ:\n"+err.Error(), mbOK|mbIconError|mbTopmost)
				ui.refresh()
				return
			}
		}
		// Mode portable: jalankan otomatis saat tray dibuka.
		// Mode service dikelola Windows Service Manager (hindari UAC saat login).
		if m, err := openManager(); err == nil && !m.isServiceMode() && !m.isRunning() {
			if err := m.startAll(); err != nil {
				messageBox(appDisplayName, "Gagal menjalankan UjianQ:\n"+err.Error(), mbOK|mbIconError|mbTopmost)
			}
		}
	}()
	for {
		ui.refresh()
		time.Sleep(2 * time.Second)
	}
}

func trayToggle(ui *trayUI) {
	defer ui.refresh()
	m, err := openManager()
	if err != nil {
		showError(appDisplayName, err)
		return
	}
	if m.isRunning() {
		trayStopInternal(m, ui)
		return
	}
	trayStartInternal(m, ui)
}

func trayStartInternal(m *manager, ui *trayUI) {
	if m.needsElevation() {
		if err := m.elevateSelf("start"); err != nil {
			showError(appDisplayName, err)
		}
		return
	}
	if err := m.startAll(); err != nil {
		showError(appDisplayName, err)
	}
}

func trayStopInternal(m *manager, ui *trayUI) {
	if m.needsElevation() {
		if err := m.elevateSelf("stop"); err != nil {
			showError(appDisplayName, err)
		}
		return
	}
	if err := m.stopAll(); err != nil {
		showError(appDisplayName, err)
	}
}

func trayRestart(ui *trayUI) {
	defer ui.refresh()
	m, err := openManager()
	if err != nil {
		showError(appDisplayName, err)
		return
	}
	if m.needsElevation() {
		if err := m.elevateSelf("restart"); err != nil {
			showError(appDisplayName, err)
		}
		return
	}
	if err := m.restartAll(); err != nil {
		showError(appDisplayName, err)
	}
}

// stopForExit menghentikan seluruh komponen (worker, server, Redis, PostgreSQL)
// sebelum tray keluar. Mode service yang belum elevated meminta hak Administrator
// lewat UAC untuk menjalankan `stop`.
func stopForExit() error {
	m, err := openManager()
	if err != nil {
		if errors.Is(err, errNotInitialized) {
			return nil
		}
		return err
	}
	if m.needsElevation() {
		return m.elevateSelf("stop")
	}
	return m.stopAll()
}

// trayExit menghentikan server (dan database/cache) lalu menutup tray.
func trayExit(ui *trayUI) {
	if err := stopForExit(); err != nil {
		showError(appDisplayName, err)
	}
	ui.t.Remove()
	os.Exit(0)
}

func trayOpen() {
	m, err := openManager()
	if err != nil {
		showError(appDisplayName, err)
		return
	}
	if err := openBrowser(m.Settings.Port); err != nil {
		showError(appDisplayName, err)
	}
}

func traySetPort(ui *trayUI) {
	defer ui.refresh()
	m, err := openManager()
	if err != nil {
		showError(appDisplayName, err)
		return
	}
	text, ok := promptPortDialog(m.Settings.Port)
	if !ok {
		return
	}
	port, err := strconv.Atoi(strings.TrimSpace(text))
	if err != nil || port < 1 || port > 65535 {
		messageBox(appDisplayName, "Port tidak valid. Masukkan angka 1-65535.", mbOK|mbIconWarning|mbTopmost)
		return
	}
	if port == m.Settings.Port {
		messageBox(appDisplayName, fmt.Sprintf("Port layanan UjianQ sudah %d.", port), mbOK|mbIconInformation|mbTopmost)
		return
	}
	if m.needsElevation() {
		if err := m.elevateSelf("set-port", strconv.Itoa(port)); err != nil {
			showError(appDisplayName, err)
		}
		return
	}
	if err := m.setPort(port); err != nil {
		showError(appDisplayName, err)
		return
	}
	messageBox(appDisplayName,
		fmt.Sprintf("Port layanan UjianQ berhasil diubah menjadi %d.\nHalaman admin: %s", port, m.adminURL()),
		mbOK|mbIconInformation|mbTopmost)
}

func trayShowStatus() {
	m, err := openManager()
	if err != nil {
		showError(appDisplayName, err)
		return
	}
	messageBox(appDisplayName, m.statusText(), mbOK|mbIconInformation|mbTopmost)
}
