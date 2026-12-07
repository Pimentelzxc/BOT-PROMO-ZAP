# Backend Vorka

API Express, coletores autorizados, Radar, diagnóstico, publicação e manutenção. Os comandos abaixo partem da **raiz do projeto**:

```powershell
npm ci
npm run dev:back
npm run build:back
npm start -w back
```

As credenciais continuam no `.env` privado **da raiz**. O caminho funciona tanto em `src/` quanto no código compilado em `dist/`. Não é necessário duplicar ou mover esse arquivo.

O Dockerfile precisa do contexto da raiz, pois utiliza o lockfile e os manifests dos workspaces. Use o Compose da raiz ou `node scripts/docker-local.mjs up` para reutilizar a Evolution existente.

O processo inclui workers contínuos e tarefas em segundo plano. Nesta versão ele deve permanecer no Docker, com o volume `vorka-state` persistente. O [guia Vercel](../docs/VERCEL.md) descreve como conectar o frontend publicado ao backend HTTPS. O [guia Docker/Evolution](../docs/DOCKER_EVOLUTION.md) documenta a instalação local e as limitações do canal.
