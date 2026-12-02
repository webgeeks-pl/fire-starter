@echo off
rem Windows twin of ./geek: runs the pinned geek version, downloading it once into a per-user cache.
setlocal
set "GEEK_ROOT=%~dp0"
set "GEEK_ROOT=%GEEK_ROOT:~0,-1%"
for /f "tokens=2 delims=:, " %%V in ('findstr /c:"\"version\"" "%GEEK_ROOT%\geek.json"') do set "GEEK_VERSION=%%~V"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command ^
	"$ErrorActionPreference = 'Stop';" ^
	"$config = Get-Content -Raw (Join-Path $env:GEEK_ROOT 'geek.json') | ConvertFrom-Json;" ^
	"$version = $config.version; $repo = $config.release;" ^
	"$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' };" ^
	"$dir = Join-Path $env:LOCALAPPDATA \"webgeeks\geek\$version\";" ^
	"$bin = Join-Path $dir 'geek.exe';" ^
	"if (-not (Test-Path $bin)) {" ^
	"  [Console]::Error.WriteLine(\"geek: downloading version $version (once per machine)...\");" ^
	"  $tmp = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid()));" ^
	"  $archive = \"geek_${version}_windows_$arch.zip\";" ^
	"  $base = \"https://github.com/$repo/releases/download/geek-v$version\";" ^
	"  Invoke-WebRequest \"$base/$archive\" -OutFile (Join-Path $tmp $archive) -UseBasicParsing;" ^
	"  Invoke-WebRequest \"$base/checksums.txt\" -OutFile (Join-Path $tmp 'checksums.txt') -UseBasicParsing;" ^
	"  $expected = (Select-String -Path (Join-Path $tmp 'checksums.txt') -Pattern \" $archive$\").Line.Split(' ')[0];" ^
	"  $actual = (Get-FileHash (Join-Path $tmp $archive) -Algorithm SHA256).Hash.ToLower();" ^
	"  if ($expected -ne $actual) { throw 'geek: the download does not match its checksum; not running it.' }" ^
	"  Expand-Archive (Join-Path $tmp $archive) -DestinationPath $tmp;" ^
	"  New-Item -ItemType Directory -Force -Path $dir | Out-Null;" ^
	"  Move-Item (Join-Path $tmp 'geek.exe') $bin;" ^
	"  Remove-Item -Recurse -Force $tmp;" ^
	"}"
if errorlevel 1 exit /b 1
"%LOCALAPPDATA%\webgeeks\geek\%GEEK_VERSION%\geek.exe" %*
