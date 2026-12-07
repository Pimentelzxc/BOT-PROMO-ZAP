$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectPath
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Instale Node.js 24 LTS e abra um novo terminal.' }
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Falha na instalação das dependências.' }
Write-Host 'Instalado. Configure .env, execute a migration no Supabase e use npm run dev.'
