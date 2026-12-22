//go:build windows

package main

import (
	"bytes"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVersionIs2(t *testing.T) {
	if version != "2.0.0" {
		t.Fatalf("version = %q, want 2.0.0", version)
	}
}

func TestBuildTrayViewToggleAndIndicator(t *testing.T) {
	running := buildTrayView(true, true, 8123)
	if !running.Running || running.ToggleLabel != "Hentikan Server" {
		t.Fatalf("running view = %+v", running)
	}
	if !strings.HasPrefix(running.StatusLabel, "●") || !strings.Contains(running.StatusLabel, "Berjalan") || !strings.Contains(running.StatusLabel, "8123") {
		t.Fatalf("status running = %q", running.StatusLabel)
	}
	if strings.Contains(running.StatusLabel, "Berhenti") {
		t.Fatalf("status running tidak boleh mengandung 'Berhenti': %q", running.StatusLabel)
	}

	stopped := buildTrayView(true, false, 8123)
	if stopped.Running || stopped.ToggleLabel != "Mulai Server" {
		t.Fatalf("stopped view = %+v", stopped)
	}
	if !strings.HasPrefix(stopped.StatusLabel, "○") || !strings.Contains(stopped.StatusLabel, "Berhenti") {
		t.Fatalf("status stopped = %q", stopped.StatusLabel)
	}

	notReady := buildTrayView(false, false, 8123)
	if notReady.Ready || notReady.ToggleLabel != "Mulai Server" || !strings.Contains(notReady.StatusLabel, "belum siap") {
		t.Fatalf("not ready view = %+v", notReady)
	}

	// Pilihan start/stop tidak boleh muncul bersamaan: hanya satu label toggle.
	if running.ToggleLabel == stopped.ToggleLabel {
		t.Fatal("label toggle start/stop harus berbeda")
	}
}

func TestTrayIconSwitchesColor(t *testing.T) {
	if bytes.Equal(trayIconPNG, trayIconGrayPNG) {
		t.Fatal("icon normal dan icon abu-abu harus berbeda")
	}
	if len(trayIconPNG) == 0 || len(trayIconGrayPNG) == 0 {
		t.Fatal("icon tidak boleh kosong")
	}
	normal, err := png.Decode(bytes.NewReader(trayIconPNG))
	if err != nil {
		t.Fatalf("decode icon normal: %v", err)
	}
	gray, err := png.Decode(bytes.NewReader(trayIconGrayPNG))
	if err != nil {
		t.Fatalf("decode icon abu-abu: %v", err)
	}
	if normal.Bounds() != gray.Bounds() {
		t.Fatalf("ukuran icon berbeda: %v vs %v", normal.Bounds(), gray.Bounds())
	}
	for y := gray.Bounds().Min.Y; y < gray.Bounds().Max.Y; y++ {
		for x := gray.Bounds().Min.X; x < gray.Bounds().Max.X; x++ {
			r, g, b, _ := gray.At(x, y).RGBA()
			if r != g || g != b {
				t.Fatalf("icon abu-abu tidak grayscale di (%d,%d): r=%d g=%d b=%d", x, y, r, g, b)
			}
		}
	}

	// Icon normal harus punya warna (bukan grayscale).
	hasColor := false
	for y := normal.Bounds().Min.Y; y < normal.Bounds().Max.Y && !hasColor; y++ {
		for x := normal.Bounds().Min.X; x < normal.Bounds().Max.X; x++ {
			r, g, b, _ := normal.At(x, y).RGBA()
			if r != g || g != b {
				hasColor = true
				break
			}
		}
	}
	if !hasColor {
		t.Fatal("icon normal seharusnya berwarna")
	}

	if !bytes.Equal(trayIconFor(true), trayIconPNG) {
		t.Fatal("trayIconFor(true) harus icon normal")
	}
	if !bytes.Equal(trayIconFor(false), trayIconGrayPNG) {
		t.Fatal("trayIconFor(false) harus icon abu-abu")
	}
}

func TestResolveDataDirPortableMarkerWins(t *testing.T) {
	base := t.TempDir()
	localAppData := filepath.Join(base, "LocalAppData")
	t.Setenv("LocalAppData", localAppData)
	t.Setenv("ProgramData", filepath.Join(base, "ProgramData"))
	t.Setenv("UJIANQ_DATA_DIR", "")

	// Konfigurasi installer per-user sudah ada di %LocalAppData%\UjianQ.
	installed := buildPaths(
		filepath.Join(localAppData, "Programs", "UjianQ"),
		filepath.Join(localAppData, "UjianQ"),
	)
	if err := installed.ensureDirs(); err != nil {
		t.Fatal(err)
	}
	if err := saveSettings(installed, Settings{Mode: "portable", Port: 8123}); err != nil {
		t.Fatal(err)
	}

	// Folder portable di perangkat eksternal (misal drive E:) dengan penanda.
	usbApp := filepath.Join(base, "E-Drive", "UjianQ Portable")
	if err := os.MkdirAll(usbApp, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(usbApp, portableMarkerName), []byte("portable"), 0o644); err != nil {
		t.Fatal(err)
	}
	got := resolveDataDir(usbApp)
	want := filepath.Join(usbApp, "data")
	if got != want {
		t.Fatalf("resolveDataDir(portable) = %q, want %q", got, want)
	}

	// Installer per-user tanpa penanda -> %LocalAppData%\UjianQ.
	gotInstalled := resolveDataDir(filepath.Join(localAppData, "Programs", "UjianQ"))
	if gotInstalled != filepath.Join(localAppData, "UjianQ") {
		t.Fatalf("resolveDataDir(installed) = %q", gotInstalled)
	}

	// Folder portable baru tanpa penanda di lokasi bebas -> <appDir>\data.
	fresh := filepath.Join(base, "bebas", "UjianQ")
	gotFresh := resolveDataDir(fresh)
	if gotFresh != filepath.Join(fresh, "data") {
		t.Fatalf("resolveDataDir(fresh) = %q", gotFresh)
	}
}

func TestSyncEnvPathsAfterMove(t *testing.T) {
	base := t.TempDir()
	oldApp := filepath.Join(base, "E-Bekas", "UjianQ")
	newApp := filepath.Join(base, "F-Baru", "UjianQ")
	p := buildPaths(newApp, filepath.Join(newApp, "data"))
	if err := p.ensureDirs(); err != nil {
		t.Fatal(err)
	}

	// .env lama masih menunjuk drive lama.
	oldEnv := strings.Join([]string{
		"APP_PORT=9000",
		"APP_FE_PATH=" + envPathValue(filepath.Join(oldApp, "fe")),
		"APP_ASSETS_PATH=" + envPathValue(filepath.Join(oldApp, "data", "uploads")),
		"DB_PORT=1111",
		"DB_PASSWORD=rahasia-tetap",
		"REDIS_PORT=2222",
		"JWT_SECRET=tetap",
		"",
	}, "\n")
	if err := os.WriteFile(p.EnvFile, []byte(oldEnv), 0o600); err != nil {
		t.Fatal(err)
	}

	s := Settings{Mode: "portable", Port: 8123, PostgresPort: 5433, RedisPort: 6379}
	if err := syncEnvPaths(p, s); err != nil {
		t.Fatal(err)
	}
	env, err := parseEnvFile(p.EnvFile)
	if err != nil {
		t.Fatal(err)
	}
	if env["APP_PORT"] != "8123" {
		t.Fatalf("APP_PORT = %q", env["APP_PORT"])
	}
	if env["APP_FE_PATH"] != filepath.ToSlash(p.FEDir) {
		t.Fatalf("APP_FE_PATH = %q, want %q", env["APP_FE_PATH"], filepath.ToSlash(p.FEDir))
	}
	if env["APP_ASSETS_PATH"] != filepath.ToSlash(p.UploadsDir) {
		t.Fatalf("APP_ASSETS_PATH = %q, want %q", env["APP_ASSETS_PATH"], filepath.ToSlash(p.UploadsDir))
	}
	if env["DB_PORT"] != "5433" || env["REDIS_PORT"] != "6379" {
		t.Fatalf("PORT env = %q/%q", env["DB_PORT"], env["REDIS_PORT"])
	}
	// Secret tidak boleh berubah.
	if env["DB_PASSWORD"] != "rahasia-tetap" || env["JWT_SECRET"] != "tetap" {
		t.Fatalf("secret berubah: %q / %q", env["DB_PASSWORD"], env["JWT_SECRET"])
	}
	if strings.Contains(env["APP_FE_PATH"], "E-Bekas") {
		t.Fatalf("path lama masih tersisa: %q", env["APP_FE_PATH"])
	}
}

func TestSetEnvValuePreservesOtherLines(t *testing.T) {
	path := filepath.Join(t.TempDir(), ".env")
	content := "A=1\nAPP_PORT=8123\n# komentar\nB=2\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := setEnvValue(path, "APP_PORT", "9000"); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(path)
	got := string(b)
	if !strings.Contains(got, "A=1\nAPP_PORT=9000\n# komentar\nB=2\n") {
		t.Fatalf("hasil = %q", got)
	}
}
