#define AppVersion "1.1.4"
[Setup]
AppId={{5BF246F8-A29A-4C4A-AC82-6236AB76CCDC}
AppName=Cloudder
AppVersion={#AppVersion}
AppPublisher=Cloudder
AppPublisherURL=https://cloudder.vercel.app
DefaultDirName={localappdata}\Programs\Cloudder
DefaultGroupName=Cloudder
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\Cloudder.exe
OutputDir=build\installer
OutputBaseFilename=Cloudder-Setup-x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
ChangesAssociations=yes
DisableProgramGroupPage=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "polish"; MessagesFile: "compiler:Languages\Polish.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: unchecked

[Files]
Source: "build\Release\Cloudder.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "build\Release\discord_partner_sdk.dll"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "THIRD-PARTY-NOTICES.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Cloudder"; Filename: "{app}\Cloudder.exe"; AppUserModelID: "app.cloudder.windows"; AppUserModelToastActivatorCLSID: "751F174C-4822-49D0-A9D4-BC5F3A70EA14"
Name: "{autodesktop}\Cloudder"; Filename: "{app}\Cloudder.exe"; Tasks: desktopicon; AppUserModelID: "app.cloudder.windows"; AppUserModelToastActivatorCLSID: "751F174C-4822-49D0-A9D4-BC5F3A70EA14"

[Registry]
Root: HKCU; Subkey: "Software\Classes\cloudder"; ValueType: string; ValueData: "URL:Cloudder"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\cloudder"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\cloudder\DefaultIcon"; ValueType: string; ValueData: "{app}\Cloudder.exe,0"
Root: HKCU; Subkey: "Software\Classes\cloudder\shell\open\command"; ValueType: string; ValueData: """{app}\Cloudder.exe"" ""%1"""

[Run]
Filename: "{app}\Cloudder.exe"; Description: "Open Cloudder"; Flags: nowait postinstall skipifsilent
