# Builds Folio and copies the installer into .\release\
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not $env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR = Join-Path $env:TEMP "folio-target" }
if (-not (Test-Path node_modules)) { npm install }
npm run tauri build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
New-Item -ItemType Directory -Force release | Out-Null
Copy-Item (Join-Path $env:CARGO_TARGET_DIR "release\bundle\nsis\*.exe") release\ -Force
Get-ChildItem release\*.exe | ForEach-Object { "{0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB) }
