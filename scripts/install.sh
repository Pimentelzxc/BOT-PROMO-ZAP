#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
command -v node >/dev/null 2>&1 || { echo 'Instale Node.js 24 LTS.'; exit 1; }
if [ ! -f .env ]; then cp .env.example .env; fi
npm ci
echo 'Instalado. Configure .env, execute a migration no Supabase e use npm run dev.'
