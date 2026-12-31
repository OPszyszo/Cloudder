param([string]$Generator = '', [switch]$Installer)
$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$sdk = Join-Path $project 'sdk'
New-Item -ItemType Directory -Path $sdk -Force | Out-Null
$archive = Join-Path $sdk 'webview2.zip'
if (-not (Test-Path -LiteralPath (Join-Path $sdk 'webview2/build/native/include/WebView2.h'))) {
    Invoke-WebRequest -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4443.33/microsoft.web.webview2.1.0.4443.33.nupkg' -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive).Hash -ne 'A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B') { throw 'WebView2 package checksum mismatch.' }
    Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $sdk 'webview2') -Force
}
$jsonHeader = Join-Path $sdk 'json.hpp'
if (-not (Test-Path -LiteralPath $jsonHeader)) {
    Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/nlohmann/json/v3.12.0/single_include/nlohmann/json.hpp' -OutFile $jsonHeader
}
if ((Get-FileHash -LiteralPath $jsonHeader).Hash -ne 'AAF127C04CB31C406E5B04A63F1AE89369FCCDE6D8FA7CDDA1ED4F32DFC5DE63') { throw 'JSON header checksum mismatch.' }
$cmake = (Get-Command cmake -ErrorAction SilentlyContinue).Source
if (-not $cmake) {
    $vswhere = Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'Microsoft Visual Studio/Installer/vswhere.exe'
    $visualStudio = & $vswhere -latest -products * -property installationPath
    $cmake = Join-Path $visualStudio 'Common7/IDE/CommonExtensions/Microsoft/CMake/CMake/bin/cmake.exe'
}
$parameters = @('-S', $project, '-B', (Join-Path $project 'build'), '-A', 'x64')
if ($Generator) { $parameters += @('-G', $Generator) }
& $cmake @parameters
if ($LASTEXITCODE -ne 0) { throw 'CMake configuration failed.' }
& $cmake --build (Join-Path $project 'build') --config Release
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed.' }
Write-Output (Join-Path $project 'build/Release/Cloudder.exe')
if ($Installer) {
    $compiler = (Get-Command ISCC -ErrorAction SilentlyContinue).Source
    if (-not $compiler) {
        $locations = @((Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe'), (Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Inno Setup 6/ISCC.exe'))
        $compiler = $locations | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    }
    if (-not $compiler) { throw 'Install Inno Setup 6 from jrsoftware.org to build the installer.' }
    & $compiler /Qp (Join-Path $project 'installer.iss')
    if ($LASTEXITCODE -ne 0) { throw 'Installer build failed.' }
    Write-Output (Join-Path $project 'build/installer/Cloudder-Setup-x64.exe')
}
