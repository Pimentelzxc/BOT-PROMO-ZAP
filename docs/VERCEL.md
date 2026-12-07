# Publicar o painel na Vercel

O projeto foi organizado em `front/` (React/Vite/PWA) e `back/` (Express, integrações e workers). O banco continua no Supabase. As migrations já aplicadas não precisam ser executadas novamente por causa desta organização.

Nesta configuração, a Vercel serve o **front estático**. O **back, os workers e a Evolution continuam no Docker**, preservando as sessões do WhatsApp, o agendamento contínuo e o volume da parada de emergência. O código atual inicia tarefas contínuas e tarefas após responder HTTP 202; ele não foi convertido em funções serverless. Não importe `back/` como um segundo projeto Vercel esperando manter essas tarefas em execução.

## 1. Preparar o endereço do backend

O navegador do administrador precisa alcançar o backend em uma **origem HTTPS pública**, por exemplo `https://api.seudominio.com`. Ela deve encaminhar `/api/*` e `/r/*` para a API. Um proxy HTTPS no computador pode acessar o nginx do Vorka (`http://localhost:8082` nesta instalação); um túnel dentro da rede Docker pode acessar diretamente `http://api:3001`. Use um endereço estável para uso contínuo.

Não use `localhost`, IP privado, `http://vorka-evolution:8080` ou a URL do Manager como endereço de produção do front. O backend acessa a Evolution pela rede Docker; o navegador não acessa a Evolution diretamente. O computador e o Docker precisam permanecer ligados para que a API e as automações funcionem.

Criar DNS, certificados ou um túnel depende do domínio/provedor escolhido e não foi feito automaticamente. Esta preparação não tornou o computador acessível pela internet.

Se o backend ainda estiver apenas no Docker local, há uma configuração opcional de [túnel HTTPS temporário para testes](TUNEL_HTTPS.md). Ela só abre a conexão pública quando iniciada explicitamente.

## 2. Importar na Vercel

Envie o **repositório completo**, incluindo `package.json` e `package-lock.json` da raiz. Não envie `.env`, `node_modules`, volumes, relatórios ou `artifacts`. O front utiliza o lockfile do monorepo; enviar somente a pasta `front` não é o procedimento suportado.

Em **Add New → Project**, configure:

| Campo | Valor |
| --- | --- |
| Root Directory | `front` |
| Framework Preset | Vite |
| Node.js Version | 24.x |
| Install Command | `cd .. && npm ci --workspace front --include-workspace-root=false` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

Mantenha habilitado o acesso aos arquivos fora da Root Directory, se a Vercel mostrar essa opção. `front/vercel.json` já fornece os comandos, o fallback de navegação SPA, os cabeçalhos de segurança e a política de atualização do service worker.

Em **Settings → Environment Variables**, adicione somente:

```dotenv
VITE_API_ORIGIN=https://api.seudominio.com
```

Substitua pelo endereço real do backend, **sem `/api`**, credenciais, parâmetros ou barra final. Configure para os ambientes que usar, como Production e Preview. Essa variável é pública e incorporada no build. Alterá-la exige um novo deploy.

O build na Vercel falha com uma orientação se essa URL estiver ausente, usar localhost, HTTP ou incluir `/api`. Isso evita publicar um painel que tenta acessar uma API inexistente dentro da Vercel.

## 3. Autorizar a origem do painel no backend

Depois de obter a URL estável do front, ajuste estes campos no `.env` **da raiz, no computador que executa o Docker**. Preserve as outras variáveis:

```dotenv
DOCKER_APP_ORIGIN=http://localhost:8082,https://seu-painel.vercel.app
DOCKER_PUBLIC_BASE_URL=https://api.seudominio.com
```

`DOCKER_APP_ORIGIN` permite origens exatas separadas por vírgula, incluindo o painel local e o publicado. Uma origem não contém caminho ou barra final. Para previews, adicione somente as origens exatas que deseja autorizar; não há liberação automática de todos os domínios `vercel.app`.

`DOCKER_PUBLIC_BASE_URL` é a origem **do backend**, porque os links rastreáveis `/r/:token` são resolvidos por ele. Não aponte esse campo ao front estático da Vercel.

Reinicie a instalação com:

```powershell
node scripts/docker-local.mjs up
```

O script preserva os dois campos já configurados, as credenciais, a instância e os volumes. Se executar o back fora do Docker, use os equivalentes `APP_ORIGIN` e `PUBLIC_BASE_URL` no `.env` da raiz.

No Supabase, atualize **Authentication → URL Configuration → Site URL** para a origem pública do front e os Redirect URLs se utilizar fluxos de redirecionamento do Auth. O login atual com e-mail/senha mantém o mesmo administrador e o mesmo banco.

## 4. Conferir

1. Abra `https://api.seudominio.com/api/health`: deve retornar JSON com `status: "ok"`. Esse endpoint não comprova sozinho o funcionamento de cada integração.
2. Abra o painel publicado, entre com o administrador existente e acesse **Diagnóstico**.
3. Confira Supabase e WhatsApp pelo diagnóstico e rode o modo de teste sem envio. A conexão da conta não comprova suporte a publicação no canal.
4. Verifique uma imagem cujo download seja autorizado e a geração de uma divulgação; o link `/r/` deve usar o domínio público do backend.

Se houver erro de CORS, confira a origem exata em `DOCKER_APP_ORIGIN` e reinicie os containers. Se não conectar, confira HTTPS, o proxy/túnel e se o Docker está ligado. Alterar `.env` local não atualiza um front já compilado: a URL do front precisa ser alterada na Vercel e recompilada.

O envio automático permanece sujeito à validação e à autorização do administrador. Esta reorganização não o habilita. Ofertas de scraping continuam exclusivamente manuais.

## Validação local

```powershell
npm ci
npm run check
npm run test:vercel
npm run test:docker
```

`test:vercel` compila o front com a configuração de produção e testa em navegador uma API HTTPS externa simulada, incluindo sessão, download e falha de conexão. Não publica na Vercel nem envia mensagens. `test:docker` verifica a PWA no nginx do Docker já iniciado.

Referências: [Vite na Vercel e fallback SPA](https://vercel.com/docs/frameworks/frontend/vite), [monorepos](https://vercel.com/docs/monorepos), [variáveis de ambiente do Vite](https://vite.dev/guide/env-and-mode.html) e [limites de duração das Vercel Functions](https://vercel.com/docs/functions/limitations).
