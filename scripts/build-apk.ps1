# One-click Release APK build script for Layered Avatar Studio (Android)
$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$studioDir = Split-Path -Parent $scriptDir
$workspaceDir = Split-Path -Parent $studioDir

$env:JAVA_HOME = 'D:\android-toolchain\jdk21'
$env:ANDROID_HOME = 'D:\android-toolchain\sdk'
$env:ANDROID_SDK_ROOT = 'D:\android-toolchain\sdk'
$env:PATH = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:PATH"

Set-Location $studioDir
Write-Host "[1/3] Building web bundle & syncing Capacitor Android assets..."
npm run build:android-assets
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/3] Compiling signed Release APK with Gradle..."
Set-Location (Join-Path $studioDir 'android')
& .\gradlew.bat assembleRelease --no-daemon
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkSrc = Join-Path $studioDir 'android\app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path $apkSrc)) {
  throw "APK not found at $apkSrc"
}

Write-Host "[3/3] Copying signed APK to release/..."
$pkgJson = Get-Content (Join-Path $studioDir 'package.json') -Raw | ConvertFrom-Json
$pkgVer = if ($pkgJson.version) { $pkgJson.version } else { '1.1.2' }
$releaseDir = Join-Path $studioDir 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$out1 = Join-Path $releaseDir "LayeredAvatarStudio-v$pkgVer-release.apk"
Copy-Item -Force $apkSrc $out1

Get-Item $out1 | Select-Object FullName, @{N='SizeMB';E={[math]::Round($_.Length/1MB,2)}}
Write-Host "Done! Ready to install on Android 8.0+ (API 26+)."
