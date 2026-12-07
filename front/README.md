# Frontend Vorka

Painel React, Vite, TypeScript e PWA. Os comandos abaixo partem da **raiz do projeto**:

```powershell
npm ci
npm run dev:front
npm run build:front
```

Localmente, `/api` e `/r` usam o proxy para `http://127.0.0.1:3001`. Inicie também `npm run dev:back`, ou use `npm run dev` para os dois.

Para a Vercel, importe o repositório completo com **Root Directory = `front`** e configure `VITE_API_ORIGIN` com a origem HTTPS pública do backend. Veja [o procedimento completo](../docs/VERCEL.md). Nenhuma chave privada deve ser configurada no front.

O arquivo `.env.example` desta pasta contém somente a variável pública do frontend. Não mova o `.env` privado da raiz para esta pasta.
