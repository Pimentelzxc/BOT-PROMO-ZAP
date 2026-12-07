$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectPath
node (Join-Path $PSScriptRoot 'docker-local.mjs') up
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível iniciar a integração. Confira as mensagens acima.' }
