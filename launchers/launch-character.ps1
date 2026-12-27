param(
    [string]$Character = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RepoRoot

if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
    Write-Host '[首次运行] 正在安装依赖 npm install ...' -ForegroundColor Cyan
    npm install
}

if (-not (Test-Path (Join-Path $RepoRoot '.venv-voice\Scripts\python.exe'))) {
    Write-Host '[首次运行] 正在初始化语音环境 npm run setup ...' -ForegroundColor Cyan
    npm run setup
}

if ($Character) {
    node (Join-Path $RepoRoot 'scripts\launch.mjs') $Character
} else {
    node (Join-Path $RepoRoot 'scripts\launch.mjs')
}
