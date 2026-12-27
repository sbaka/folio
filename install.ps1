# Installs Folio for the current user and reports where it went.
$setup = Join-Path $PSScriptRoot "release\Folio_0.1.0_x64-setup.exe"
$p = Start-Process $setup -ArgumentList "/S" -PassThru -Wait
"Installer exit code: $($p.ExitCode)"
$exe = Join-Path $env:LOCALAPPDATA "Folio\folio.exe"
"Installed exe: $exe -> exists: $(Test-Path $exe)"
$assoc = Get-ItemProperty "HKCU:\Software\Classes\.md" -ErrorAction SilentlyContinue
".md registered to: $($assoc.'(default)')"
$lnk = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\Folio.lnk"
"Start menu shortcut: $(Test-Path $lnk)"
