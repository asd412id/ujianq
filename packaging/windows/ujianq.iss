; UjianQ Windows Installer (Inno Setup 6/7) — instalasi per pengguna (tanpa Administrator)
; Di-compile oleh packaging/build-dist.ps1:
;   iscc /DAppVersion=2.0.0 /DStageDir=<folder staging> /O<dist> packaging\windows\ujianq.iss
;
; Lokasi:
;   Program : %LOCALAPPDATA%\Programs\UjianQ
;   Data     : %LOCALAPPDATA%\UjianQ

#define AppName "UjianQ"
#ifndef AppVersion
  #define AppVersion "2.0.0"
#endif
#ifndef StageDir
  #define StageDir "..\..\dist\staging\UjianQ-Installer"
#endif

[Setup]
AppId={{9E7F3E2A-5C41-4B7E-9D1E-6A0B2C3D4E5F}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=asd412id a.k.a ASDAR BIN SYAM
AppPublisherURL=http://localhost:8123/
DefaultDirName={localappdata}\Programs\UjianQ
UsePreviousAppDir=no
DefaultGroupName=UjianQ
DisableProgramGroupPage=yes
; Instalasi per pengguna: tidak memerlukan hak Administrator.
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputDir=..\..\dist
OutputBaseFilename=UjianQ-Setup-{#AppVersion}
SetupIconFile=..\..\be\cmd\ujianq\assets\ujianq.ico
UninstallDisplayIcon={app}\UjianQ.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
AllowNoIcons=no
SetupLogging=yes
ChangesAssociations=no
; Halaman perkenalan (sebelum instalasi) dan perjanjian penggunaan (harus disetujui).
InfoBeforeFile=PERKENALAN.txt
LicenseFile=PERJANJIAN.txt

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "autostart"; Description: "Jalankan ikon tray UjianQ saat pengguna logon"; GroupDescription: "Pengaturan:"; Flags: checkedonce
Name: "deletedata"; Description: "Hapus database dan data UjianQ saat uninstall"; GroupDescription: "Pengaturan:"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\UjianQ"; Filename: "{app}\UjianQ.exe"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Buka Halaman Admin"; Filename: "{app}\UjianQ.exe"; Parameters: "open"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Mulai Layanan UjianQ"; Filename: "{app}\UjianQ.exe"; Parameters: "start"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Hentikan Layanan UjianQ"; Filename: "{app}\UjianQ.exe"; Parameters: "stop"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Restart Layanan UjianQ"; Filename: "{app}\UjianQ.exe"; Parameters: "restart"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Set Port UjianQ"; Filename: "{app}\UjianQ.exe"; Parameters: "set-port"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Status Layanan UjianQ"; Filename: "{app}\UjianQ.exe"; Parameters: "status"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"
Name: "{group}\Panduan UjianQ"; Filename: "{app}\PANDUAN.txt"
Name: "{group}\Uninstall UjianQ"; Filename: "{uninstallexe}"
Name: "{autodesktop}\UjianQ"; Filename: "{app}\UjianQ.exe"; WorkingDir: "{app}"; IconFilename: "{app}\UjianQ.exe"

[Registry]
; Per-user autostart (tanpa hak Administrator).
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "UjianQ Tray"; ValueData: """{app}\UjianQ.exe"" tray"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\UjianQ.exe"; Parameters: "tray"; Description: "Tampilkan ikon tray UjianQ"; Flags: postinstall nowait skipifsilent
Filename: "{app}\ujianq-cli.exe"; Parameters: "open"; Description: "Buka halaman admin UjianQ"; Flags: postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\ujianq-cli.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopUjianQ"
Filename: "taskkill.exe"; Parameters: "/IM UjianQ.exe /F"; Flags: runhidden waituntilterminated; RunOnceId: "KillUjianQTray"

[UninstallDelete]
; data.path dibuat oleh setup (bukan bagian [Files]) agar lokasi data instalasi dikenali.
Type: files; Name: "{app}\data.path"
Type: dirifempty; Name: "{app}"

[Code]
function ExecQuiet(const Filename, Params: string): Integer;
var
  ResultCode: Integer;
begin
  if not Exec(Filename, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    ResultCode := -1;
  Result := ResultCode;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Args: String;
  ResultCode: Integer;
begin
  if CurStep = ssInstall then
  begin
    { Hentikan instalasi lama terlebih dahulu agar file tidak terkunci. }
    ExecQuiet('taskkill.exe', '/IM UjianQ.exe /F');
    if FileExists(ExpandConstant('{app}\ujianq-cli.exe')) then
      ExecQuiet(ExpandConstant('{app}\ujianq-cli.exe'), 'stop');
  end;

  if CurStep = ssPostInstall then
  begin
    if WizardIsTaskSelected('deletedata') then
      RegWriteDWordValue(HKCU, 'Software\UjianQ', 'DeleteDataOnUninstall', 1)
    else
      RegDeleteValue(HKCU, 'Software\UjianQ', 'DeleteDataOnUninstall');

    { Mode proses pengguna (tanpa Windows Service) agar tidak butuh Administrator. }
    Args := 'setup --app-dir "' + ExpandConstant('{app}') + '" --data-dir "' +
      ExpandConstant('{localappdata}\UjianQ') + '" --port 8123 --mode portable';
    if not Exec(ExpandConstant('{app}\ujianq-cli.exe'), Args, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      ResultCode := -1;
    if ResultCode <> 0 then
      RaiseException('Setup UjianQ gagal (kode ' + IntToStr(ResultCode) +
        '). Periksa %LocalAppData%\UjianQ\logs lalu jalankan ulang installer.');

    if not Exec(ExpandConstant('{app}\ujianq-cli.exe'), 'start', '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      ResultCode := -1;
    if ResultCode <> 0 then
      RaiseException('UjianQ gagal dijalankan (kode ' + IntToStr(ResultCode) +
        '). Periksa %LocalAppData%\UjianQ\logs.');
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DeleteData: DWORD;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    if RegQueryDWordValue(HKCU, 'Software\UjianQ', 'DeleteDataOnUninstall', DeleteData) and (DeleteData = 1) then
      DelTree(ExpandConstant('{localappdata}\UjianQ'), True, True, True);
    RegDeleteValue(HKCU, 'Software\UjianQ', 'DeleteDataOnUninstall');
    RegDeleteKeyIfEmpty(HKCU, 'Software\UjianQ');
  end;
end;
