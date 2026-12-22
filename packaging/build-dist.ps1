<#
.SYNOPSIS
  Membangun artefak distribusi UjianQ:
    1. dist\UjianQ-Portable-<versi>.zip   (Windows portable, satu folder)
    2. dist\UjianQ-Setup-<versi>.exe      (Windows installer, Inno Setup)
    3. dist\UjianQ-Hosting-<versi>.zip    (source + binary Linux + FE build, siap deploy)

.DESCRIPTION
  Prasyarat di mesin build:
    - Go 1.27+ (dengan GOPATH\bin\rsrc.exe, atau `go install github.com/akavel/rsrc@latest`)
    - Node.js + npm (hanya bila -SkipFrontend tidak dipakai)
    - Inno Setup 6/7 (ISCC.exe)
    - Sumber runtime PostgreSQL Windows (bin, lib, share) dan Redis Windows (redis-server.exe + DLL)
      Default: instalasi scoop di %USERPROFILE%\scoop\apps

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File packaging\build-dist.ps1
#>

[CmdletBinding()]
param(
    [string]$Version = "",
    [string]$DistDir = "",
    [string]$PgSource = "",
    [string]$RedisSource = "",
    [string]$InnoCompiler = "",
    [switch]$SkipFrontend,
    [switch]$SkipInstaller,
    [switch]$KeepStaging
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "=== $Message ===" -ForegroundColor Cyan
}

function Fail([string]$Message) {
    Write-Host "ERROR: $Message" -ForegroundColor Red
    exit 1
}

function Ensure-Dir([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) {
        New-Item -ItemType Directory -Force -Path $Path | Out-Null
    }
}

function New-Zip([string]$SourceDir, [string]$ZipPath) {
    if (Test-Path -LiteralPath $ZipPath) { Remove-Item -LiteralPath $ZipPath -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $SourceDir,
        $ZipPath,
        [System.IO.Compression.CompressionLevel]::Optimal,
        $true
    )
}

function Copy-PostgresRuntime([string] $Source, [string] $Dest) {
    $binSrc = Join-Path $Source "bin"
    $binDst = Join-Path $Dest "bin"
    Ensure-Dir $binDst

    $exes = @(
        "postgres.exe", "initdb.exe", "pg_ctl.exe", "psql.exe", "pg_isready.exe",
        "pg_dump.exe", "pg_dumpall.exe", "pg_restore.exe", "createdb.exe", "dropdb.exe"
    )
    foreach ($exe in $exes) {
        $src = Join-Path $binSrc $exe
        if (Test-Path -LiteralPath $src) {
            Copy-Item -LiteralPath $src -Destination (Join-Path $binDst $exe) -Force
        }
    }
    # Semua DLL runtime, kecuali wxWidgets (hanya dipakai StackBuilder GUI).
    Get-ChildItem -LiteralPath $binSrc -Filter "*.dll" -File |
        Where-Object { $_.Name -notlike "wx*" } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $binDst $_.Name) -Force }

    # lib: hanya DLL (modul ekstensi seperti pg_trgm), tanpakan library statis .a/.lib.
    $libSrc = Join-Path $Source "lib"
    $libDst = Join-Path $Dest "lib"
    Ensure-Dir $libDst
    Get-ChildItem -LiteralPath $libSrc -Filter "*.dll" -File |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $libDst $_.Name) -Force }

    # share: semua kecuali folder locale (terjemahan pesan, tidak dipakai dengan --locale=C).
    $shareSrc = Join-Path $Source "share"
    $shareDst = Join-Path $Dest "share"
    Ensure-Dir $shareDst
    Get-ChildItem -LiteralPath $shareSrc -File |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $shareDst $_.Name) -Force }
    Get-ChildItem -LiteralPath $shareSrc -Directory |
        Where-Object { $_.Name -ne "locale" } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $shareDst $_.Name) -Recurse -Force }
}

function Copy-RedisRuntime([string] $Source, [string] $Dest) {
    Ensure-Dir $Dest
    Get-ChildItem -Path (Join-Path $Source "*") -Include *.exe, *.dll -File |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $Dest $_.Name) -Force }
    foreach ($required in @("redis-server.exe", "redis-cli.exe")) {
        if (-not (Test-Path -LiteralPath (Join-Path $Dest $required))) {
            Fail "Redis tidak lengkap: $required tidak ditemukan di $Source"
        }
    }
}

function Copy-SourceTree([string] $Source, [string] $Dest) {
    Ensure-Dir $Dest
    $rcArgs = @(
        $Source, $Dest, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/NP", "/R:1", "/W:1",
        "/XD", ".git", ".codeq", ".playwright-mcp", "qa", "uploads", "dist", "node_modules", "build", ".tmp*", "*-test*",
        "/XF", ".env", "*.log", "*.syso"
    )
    & robocopy.exe @rcArgs | Out-Null
    if ($LASTEXITCODE -ge 8) {
        Fail "robocopy source gagal (exit code $LASTEXITCODE)"
    }
    $global:LASTEXITCODE = 0
}

# ---------------------------------------------------------------------------
# Lokasi & prasyarat
# ---------------------------------------------------------------------------
$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $Version) {
    $pkgPath = Join-Path $RepoRoot "fe\package.json"
    if (Test-Path -LiteralPath $pkgPath) {
        $Version = (Get-Content -LiteralPath $pkgPath -Raw | ConvertFrom-Json).version
    }
}
if (-not $Version) { $Version = "2.0.0" }
if (-not $DistDir) { $DistDir = Join-Path $RepoRoot "dist" }
$DistDir = [System.IO.Path]::GetFullPath($DistDir)
$StageRoot = Join-Path $DistDir "staging"
$PortableDir = Join-Path $StageRoot "UjianQ-Portable-$Version"
$InstallerDir = Join-Path $StageRoot "UjianQ-Installer"
$HostingDir = Join-Path $StageRoot "UjianQ-Hosting-$Version"

if (-not $PgSource) {
    $candidates = @(
        (Join-Path $env:USERPROFILE "scoop\apps\postgresql\current"),
        "C:\Program Files\PostgreSQL\19",
        "C:\Program Files\PostgreSQL\18",
        "C:\Program Files\PostgreSQL\17"
    )
    $PgSource = $candidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ "bin\postgres.exe") } | Select-Object -First 1
}
if (-not $PgSource -or -not (Test-Path -LiteralPath (Join-Path $PgSource "bin\postgres.exe"))) {
    Fail "Sumber PostgreSQL Windows tidak ditemukan. Isi parameter -PgSource (folder berisi bin\postgres.exe)."
}
if (-not $RedisSource) {
    $candidates = @(
        (Join-Path $env:USERPROFILE "scoop\apps\redis\current"),
        "C:\Program Files\Redis"
    )
    $RedisSource = $candidates | Where-Object { Test-Path -LiteralPath (Join-Path $_ "redis-server.exe") } | Select-Object -First 1
}
if (-not $RedisSource -or -not (Test-Path -LiteralPath (Join-Path $RedisSource "redis-server.exe"))) {
    Fail "Sumber Redis Windows tidak ditemukan. Isi parameter -RedisSource (folder berisi redis-server.exe)."
}
if (-not $InnoCompiler) {
    $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
    if ($cmd) { $InnoCompiler = $cmd.Source }
    if (-not $InnoCompiler) {
        $candidates = @(
            (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 7\ISCC.exe"),
            (Join-Path $env:LOCALAPPDATA "Programs\Inno Setup 6\ISCC.exe"),
            (Join-Path $env:USERPROFILE "scoop\apps\inno-setup\current\ISCC.exe"),
            "C:\Program Files (x86)\Inno Setup 7\ISCC.exe",
            "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
        )
        $InnoCompiler = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
}

Write-Host "Repo     : $RepoRoot"
Write-Host "Versi    : $Version"
Write-Host "Dist     : $DistDir"
Write-Host "PostgreSQL sumber: $PgSource"
Write-Host "Redis sumber     : $RedisSource"
if ($InnoCompiler) { Write-Host "ISCC              : $InnoCompiler" }

# ---------------------------------------------------------------------------
# 1. Build frontend (production)
# ---------------------------------------------------------------------------
Write-Step "Build frontend (React CRA)"
if (-not $SkipFrontend) {
    Push-Location (Join-Path $RepoRoot "fe")
    try {
        if (-not (Test-Path -LiteralPath "node_modules")) {
            & npm install
            if ($LASTEXITCODE -ne 0) { Fail "npm install gagal" }
        }
        $env:REACT_APP_APPNAME = "UjianQ"
        $env:REACT_APP_APPDESC = "Platform Ujian Online Modern dan Mudah"
        $env:REACT_APP_URL = "/"
        $env:REACT_APP_BACKEND_URL = "/api/v1"
        $env:GENERATE_SOURCEMAP = "false"
        $env:INLINE_RUNTIME_CHUNK = "false"
        $env:CI = "false"
        $env:NODE_OPTIONS = "--max-old-space-size=1536"
        & npm run build
        if ($LASTEXITCODE -ne 0) { Fail "npm run build gagal" }
    }
    finally {
        Pop-Location
    }
}
$feBuildDir = Join-Path $RepoRoot "fe\build"
if (-not (Test-Path -LiteralPath (Join-Path $feBuildDir "index.html"))) {
    Fail "fe\build\index.html tidak ditemukan. Jalankan tanpa -SkipFrontend."
}

# ---------------------------------------------------------------------------
# 2. Build binary Go (Windows GUI/CLI + Linux hosting)
# ---------------------------------------------------------------------------
Write-Step "Build binary Go"
$rsrc = Get-Command rsrc.exe -ErrorAction SilentlyContinue
if ($rsrc) { $rsrcPath = $rsrc.Source }
elseif (Test-Path -LiteralPath (Join-Path $env:USERPROFILE "go\bin\rsrc.exe")) { $rsrcPath = Join-Path $env:USERPROFILE "go\bin\rsrc.exe" }
elseif (Test-Path -LiteralPath (Join-Path $env:USERPROFILE "scoop\shims\rsrc.exe")) { $rsrcPath = Join-Path $env:USERPROFILE "scoop\shims\rsrc.exe" }
else {
    Write-Host "rsrc.exe belum ada, menjalankan: go install github.com/akavel/rsrc@latest"
    & go install github.com/akavel/rsrc@latest
    if ($LASTEXITCODE -ne 0) { Fail "gagal meng-install rsrc" }
    $rsrcPath = Join-Path $env:USERPROFILE "go\bin\rsrc.exe"
}

Push-Location (Join-Path $RepoRoot "be\cmd\ujianq")
try {
    & $rsrcPath -ico "assets\ujianq.ico" -o "rsrc_windows_amd64.syso"
    if ($LASTEXITCODE -ne 0) { Fail "gagal membuat resource icon (.syso)" }
}
finally {
    Pop-Location
}

if (Test-Path -LiteralPath $StageRoot) { Remove-Item -LiteralPath $StageRoot -Recurse -Force }
Ensure-Dir $PortableDir
Ensure-Dir $HostingDir
Ensure-Dir (Join-Path $HostingDir "built")

Push-Location (Join-Path $RepoRoot "be")
try {
    $env:CGO_ENABLED = "0"

    $env:GOOS = "windows"
    $env:GOARCH = "amd64"
    & go build -tags gui -trimpath -ldflags "-s -w -H=windowsgui -X main.version=$Version" -o (Join-Path $PortableDir "UjianQ.exe") ./cmd/ujianq
    if ($LASTEXITCODE -ne 0) { Fail "build UjianQ.exe gagal" }

    & go build -trimpath -ldflags "-s -w -X main.version=$Version" -o (Join-Path $PortableDir "ujianq-cli.exe") ./cmd/ujianq
    if ($LASTEXITCODE -ne 0) { Fail "build ujianq-cli.exe gagal" }

    $env:GOOS = "linux"
    $env:GOARCH = "amd64"
    & go build -trimpath -ldflags "-s -w" -o (Join-Path $HostingDir "built\server-linux-amd64") ./cmd/server
    if ($LASTEXITCODE -ne 0) { Fail "build server linux gagal" }
    & go build -trimpath -ldflags "-s -w" -o (Join-Path $HostingDir "built\worker-linux-amd64") ./cmd/worker
    if ($LASTEXITCODE -ne 0) { Fail "build worker linux gagal" }
    & go build -trimpath -ldflags "-s -w" -o (Join-Path $HostingDir "built\etl-linux-amd64") ./cmd/etl
    if ($LASTEXITCODE -ne 0) { Fail "build etl linux gagal" }
}
finally {
    Remove-Item Env:\GOOS -ErrorAction SilentlyContinue
    Remove-Item Env:\GOARCH -ErrorAction SilentlyContinue
    Pop-Location
}

# ---------------------------------------------------------------------------
# 3. Staging Windows (portable + installer share isi yang sama)
# ---------------------------------------------------------------------------
Write-Step "Staging runtime Windows (PostgreSQL, Redis, frontend)"
Copy-Item -LiteralPath (Join-Path $RepoRoot "be\cmd\ujianq\assets\ujianq.ico") -Destination (Join-Path $PortableDir "ujianq.ico") -Force
$panduanPortable = (Get-Content -LiteralPath (Join-Path $RepoRoot "packaging\PANDUAN-PORTABLE.txt") -Raw).Replace("@VERSION@", $Version)
[System.IO.File]::WriteAllText((Join-Path $PortableDir "PANDUAN.txt"), $panduanPortable, (New-Object System.Text.UTF8Encoding($false)))
# Penanda paket portable: data selalu di <folder>\data, dapat dijalankan di mana saja.
[System.IO.File]::WriteAllText((Join-Path $PortableDir "portable.mode"), "UjianQ portable edition: data tersimpan di folder data di samping aplikasi ini.`r`n", (New-Object System.Text.UTF8Encoding($false)))
Copy-Item -LiteralPath $feBuildDir -Destination (Join-Path $PortableDir "fe") -Recurse -Force
Copy-PostgresRuntime $PgSource (Join-Path $PortableDir "pgsql")
Copy-RedisRuntime $RedisSource (Join-Path $PortableDir "redis")

$PortableZip = Join-Path $DistDir "UjianQ-Portable-$Version.zip"
Write-Step "Membuat $PortableZip"
New-Zip $PortableDir $PortableZip

# ---------------------------------------------------------------------------
# 4. Staging & kompilasi installer Inno Setup
# ---------------------------------------------------------------------------
$SetupExe = Join-Path $DistDir "UjianQ-Setup-$Version.exe"
if (-not $SkipInstaller) {
    if (-not $InnoCompiler -or -not (Test-Path -LiteralPath $InnoCompiler)) {
        Fail "ISCC.exe (Inno Setup) tidak ditemukan. Isi parameter -InnoCompiler."
    }
    Write-Step "Staging installer"
    Copy-Item -LiteralPath $PortableDir -Destination $InstallerDir -Recurse -Force
    # Installer adalah edisi per pengguna (bukan portable): hapus penanda portable
    # dan ganti panduan dengan panduan installer.
    Remove-Item -LiteralPath (Join-Path $InstallerDir "portable.mode") -Force -ErrorAction SilentlyContinue
    $panduanInstaller = (Get-Content -LiteralPath (Join-Path $RepoRoot "packaging\PANDUAN-INSTALLER.txt") -Raw).Replace("@VERSION@", $Version)
    [System.IO.File]::WriteAllText((Join-Path $InstallerDir "PANDUAN.txt"), $panduanInstaller, (New-Object System.Text.UTF8Encoding($false)))

    Write-Step "Kompilasi installer Inno Setup"
    $issPath = Join-Path $RepoRoot "packaging\windows\ujianq.iss"
    & $InnoCompiler "/DAppVersion=$Version" "/DStageDir=$InstallerDir" "/O$DistDir" $issPath
    if ($LASTEXITCODE -ne 0) { Fail "ISCC gagal (exit code $LASTEXITCODE)" }
    if (-not (Test-Path -LiteralPath $SetupExe)) { Fail "Installer tidak dihasilkan: $SetupExe" }
}

# ---------------------------------------------------------------------------
# 5. Staging paket hosting (source + built)
# ---------------------------------------------------------------------------
Write-Step "Staging paket hosting (source + binary + FE build)"
Copy-SourceTree $RepoRoot (Join-Path $HostingDir "source")
Copy-Item -LiteralPath $feBuildDir -Destination (Join-Path $HostingDir "built\fe-build") -Recurse -Force

$deployDst = Join-Path $HostingDir "deploy"
Ensure-Dir $deployDst
foreach ($f in @("Dockerfile.server", "Dockerfile.fe", "compose.yaml", ".env.example")) {
    Copy-Item -LiteralPath (Join-Path $RepoRoot (Join-Path "packaging\deploy" $f)) -Destination (Join-Path $deployDst $f) -Force
}
Copy-Item -LiteralPath (Join-Path $RepoRoot "be\docker-entrypoint.sh") -Destination (Join-Path $deployDst "docker-entrypoint.sh") -Force
Copy-Item -LiteralPath (Join-Path $RepoRoot "nginx.conf") -Destination (Join-Path $deployDst "nginx.conf") -Force
Copy-Item -LiteralPath (Join-Path $RepoRoot "nginx-security-headers.conf") -Destination (Join-Path $deployDst "nginx-security-headers.conf") -Force
Copy-Item -LiteralPath (Join-Path $RepoRoot "packaging\deploy\README-DEPLOY.md") -Destination (Join-Path $HostingDir "README-DEPLOY.md") -Force

$HostingZip = Join-Path $DistDir "UjianQ-Hosting-$Version.zip"
Write-Step "Membuat $HostingZip"
New-Zip $HostingDir $HostingZip

if (-not $KeepStaging) {
    Remove-Item -LiteralPath $StageRoot -Recurse -Force
}

# ---------------------------------------------------------------------------
# Ringkasan
# ---------------------------------------------------------------------------
Write-Step "Selesai"
$outputs = @($PortableZip, $HostingZip)
if (-not $SkipInstaller) { $outputs += $SetupExe }
foreach ($f in $outputs) {
    $item = Get-Item -LiteralPath $f
    Write-Host ("{0,10:N2} MB  {1}" -f ($item.Length / 1MB), $item.FullName)
}
