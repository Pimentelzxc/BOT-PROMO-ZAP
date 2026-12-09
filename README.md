# VORKA PROMO BOT

Central de ofertas e marketing de afiliados com React, Vite, TypeScript, Tailwind, Lucide, Express e Supabase. Identidade escura em roxo, com a logo fornecida, navegação responsiva e PWA.

**Lojas disponíveis: Mercado Livre, Shopee, Amazon, Magalu e AliExpress.** Magalu mantém o programa [Influenciador Magalu](https://www.magazinevoce.com.br/); neste app, Magalu e AliExpress usam links manuais ou feeds autorizados, sem API de coleta integrada. Pichau, KaBuM! e Terabyte foram retiradas das opções e das novas coletas. Seus registros históricos permanecem disponíveis.

**Mercado Livre sem aplicação:** conecte sua própria sessão pelo cURL do gerador de links em **Afiliados → Mercado Livre**. O Vorka gera e valida links no cadastro de ofertas e na Caixa de entrada. A sessão fica criptografada no Docker local e é usada para preparar anúncios específicos. Consulte [o passo a passo e os limites](docs/MERCADO_LIVRE_SESSAO.md).

**Operação diária:** em **Caixa de entrada**, crie um grupo privado do WhatsApp para preparar ofertas encaminhadas. **Canal de publicação** e **Horário e limites** controlam a automação, **Métricas** reúne cliques, postagens e relatórios de vendas, e **Site de ofertas** configura a vitrine pública. Consulte [o guia do painel](docs/PAINEL.md).

**Arquitetura atual: coleta e publicação independentes.** O cadastro manual e os fluxos do MVP foram preservados. “Explorar Ofertas”, configuração individual de lojas, histórico, classificação e worker opcional permanecem disponíveis. Consulte [o guia de automação](docs/AUTOMACAO.md) para ativação e limites reais de cada integração.

## O que está disponível

- **Publicação por clique:** ofertas cadastradas podem ser enviadas com foto e texto na legenda pela Evolution após configurar o canal e autorizar o modo supervisionado. Inclui prévia, escolha de somente texto, simulação, proteção contra duplicatas e parada de emergência. Requer a migration `202612070005_manual_publish.sql`; o suporte a foto não exige outro SQL. [Instalação e limitações](docs/PUBLICAR_NO_CANAL.md).

- **Front preparado para Vercel:** pastas `front/` e `back/`, URL externa da API, CORS por origem e configuração de build. O backend e a Evolution continuam no Docker. [Passo a passo de publicação](docs/VERCEL.md).

- **Integração Docker com Evolution existente:** instância exclusiva, conexão de rede, credencial privada no backend e inicialização idempotente. [Endereços, QR Code e comandos](docs/DOCKER_EVOLUTION.md).

- **V1.0 local:** um administrador, uma conta e um canal, modo de teste sem envio, diagnóstico das integrações, autorização central e parada de emergência persistente. [Guia de configuração e ativação](docs/V1.md). Nenhum plano ou sistema de pagamentos.

- **VORKA RADAR**: monitores por especificação, comparador, histórico Recharts de 7/15/30/90 dias, pontuação personalizável, alertas internos e Telegram opcional. Worker contínuo e scraping sempre manual. [Instalação, uso e limites](docs/RADAR.md).

- Login com e-mail e senha pelo Supabase Auth, acesso administrativo limitado por `ADMIN_EMAILS` no backend.
- Dashboard com contagens reais, gráfico de sete dias no fuso de São Paulo, produtos e atividades recentes.
- Cadastro, edição, exclusão e busca paginada de ofertas; prevenção de duplicidade e validação de valores.
- Importação de **anúncios específicos do Mercado Livre**, pela API oficial e com token autorizado. Catálogos, links curtos, acessos recusados ou dados indisponíveis exigem preenchimento manual.
- Links de afiliado manuais para Mercado Livre, Shopee, Amazon, AliExpress e Magalu. Na Caixa de entrada, o ID da Amazon gera o link do produto com a tag cadastrada.
- Templates editáveis, modelo padrão, prévia do rascunho, omissão de campos opcionais e aviso obrigatório de comissão.
- Fila com aprovação, cancelamento, edição, reagendamento, liberação para agora e preparação da publicação manual.
- Mensagem com link rastreável, cópia do conteúdo e abertura da imagem para salvar. Registro da publicação somente após confirmação explícita do administrador.
- Credencial do Mercado Livre protegida com AES-256-GCM; chaves e tokens privados ficam no servidor.
- Migrations para as 12 tabelas solicitadas, RLS por usuário, relacionamentos e operações transacionais.
- Docker, Compose, scripts Windows/Linux e manutenção periódica com Node Cron.

**O fluxo de cadastro manual continua manual.** Horários desse fluxo organizam a fila. O envio automático pertence exclusivamente a descobertas de API oficial elegíveis, com permissão da loja, revalidação e provedor habilitado. Scraping, feeds e importações manuais nunca são publicados automaticamente. O sistema não gera QR Code; o pareamento é feito no provedor opcional. Registro manual, aceite do provedor e entrega final são conceitos distintos.

Na **V1.0**, configurar as integrações não ativa o envio real: a instalação inicia em teste. Execute os diagnósticos e um teste completo sem envio, depois autorize explicitamente no menu **Diagnóstico**. A parada de emergência fica disponível na barra superior. [Procedimento completo](docs/V1.md).

## Requisitos

- Node.js **24 LTS** (mínimo 22.12) e npm.
- Um projeto Supabase e acesso ao SQL Editor e à área Authentication.
- Para containers: Docker Desktop com engine Linux ativo, ou Docker Engine + Compose no Linux.

O plano gratuito do Supabase pode atender a uma operação inicial, sujeito aos limites e à política vigente do serviço. O banco guarda URLs de imagens, não cópias dos arquivos. Não é necessário cadastrar cartão ou contratar API de mensagens para usar este MVP.

## Instalação no Windows

No PowerShell, dentro da pasta do projeto:

```powershell
.\scripts\install.ps1
```

Ou execute os passos manualmente, caso sua política de execução bloqueie scripts:

```powershell
Copy-Item .env.example .env
npm.cmd ci
```

Não substitua um `.env` já configurado. Edite-o e siga a configuração do Supabase abaixo. Depois:

```powershell
npm.cmd run dev
```

Abra **http://localhost:5173**. A API usa **http://localhost:3001** e é acessada pelo proxy do Vite. Use `Ctrl+C` no terminal para encerrar os dois processos.

## Instalação no Linux

```bash
sh scripts/install.sh
# Edite o .env e configure o Supabase conforme a próxima seção.
npm run dev
```

O painel também funciona antes da configuração, exibindo orientações e métricas indisponíveis como `—`. Você pode preparar um rascunho, mas ele não será salvo enquanto não houver autenticação.

## Configurar o Supabase

1. Crie um projeto no Supabase.
2. No **SQL Editor**, execute as migrations da pasta `supabase/migrations` em ordem: `202612060001_initial.sql` → `202612060002_discovery.sql` → `202612060003_radar.sql` → `202612060004_v1_operations.sql` → `202612070005_manual_publish.sql`. Em instalações existentes, execute **somente as ainda não aplicadas**. A atualização preserva ofertas, templates, filas e contas existentes.
3. Em **Authentication → Users**, crie o administrador com e-mail confirmado e senha forte. Desative novos cadastros públicos em Authentication para esta instalação administrativa. A interface não fornece cadastro aberto.
4. Copie a URL e a chave **pública anon ou publishable** para o `.env`. Nunca use a chave `service_role` ou `sb_secret_...` em `SUPABASE_ANON_KEY`.
5. Informe **exatamente um e-mail** em `ADMIN_EMAILS`. A V1.0 rejeita múltiplos administradores. O primeiro acesso aos controles vincula esse administrador à instalação.
6. Gere a chave de criptografia e coloque-a em `CREDENTIALS_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Exemplo de configuração local (substitua os valores):

```dotenv
APP_ORIGIN=http://localhost:5173
PUBLIC_BASE_URL=http://localhost:5173
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_ANON_KEY=SUA_CHAVE_PUBLICA
ADMIN_EMAILS=seu-email@exemplo.com
CREDENTIALS_ENCRYPTION_KEY=SUA_CHAVE_HEXADECIMAL_DE_64_CARACTERES
```

Reinicie a API após editar `.env`. Entre pelo botão **Entrar** e cadastre a primeira oferta.

Em desenvolvimento, `npm run dev` também observa o `.env` e reinicia a API quando ele é salvo. Depois, recarregue o painel ou clique em **Verificar configuração** para abrir o login com os novos dados. No Docker, recrie o serviço após mudar as variáveis do ambiente.

O `.env` é lido somente pelo backend. O navegador recebe a URL e a chave pública por `/api/config`; as políticas RLS são a proteção dos dados no Supabase. O backend verifica a sessão com `auth.getUser()` e aplica a lista de administradores. A lista não substitui RLS nem gerencia usuários no Supabase: remover alguém de `ADMIN_EMAILS` bloqueia a API, e o administrador também deve revogar ou excluir essa conta no Supabase para encerrar seu acesso direto aos próprios dados.

Não altere ou perca a chave de criptografia depois de cadastrar tokens. Para rotacioná-la neste MVP, troque a chave e recadastre os tokens; não há recriptografia automática.

## Primeira oferta e publicação

1. Em **Afiliados**, cadastre seu identificador. Opcionalmente, salve um access token do Mercado Livre autorizado para consultar anúncios.
2. Em **Nova oferta**, cole o link completo e use **Importar**, ou preencha manualmente. Adicione seu link de afiliado oficial.
3. Informe somente os preços, cupom e imagem que você verificou. O desconto é calculado dos preços informados, sem supor um preço original ausente.
4. Revise a prévia, confirme a verificação e salve. O item entra em **Aguardando aprovação**.
5. Na **Fila**, aprove a oferta. Se houver um horário futuro, aguarde ou use **Liberar agora** na preparação da publicação.
6. Use **Preparar publicação**, copie o texto, abra e salve a imagem quando houver. Publique no **canal da aba Atualizações**, administrado pela sua conta.
7. Confirme que revisou novamente o preço e já publicou. O registro manual respeita a janela de funcionamento, intervalo e limite diário configurados.

As datas do formulário são interpretadas explicitamente em `America/Sao_Paulo` (UTC−03:00), independentemente do fuso do computador. No cadastro manual, atingir um horário não inicia envio automático.

O histórico guarda a mensagem exata preparada. A prévia de publicação expira em 30 minutos e após reinício do servidor; prepare novamente se necessário. Uma oferta editada depois da preparação exige uma nova prévia. A confirmação é transacional: abas simultâneas não devem gerar dois registros para o mesmo item.

Para repetir uma divulgação de um produto, edite a oferta ainda não publicada ou organize uma nova campanha em uma evolução futura: o MVP mantém uma única oferta por produto e usuário e preserva itens já publicados.

## Mercado Livre e demais integrações

A análise inicial está em [docs/VIABILIDADE.md](docs/VIABILIDADE.md); a avaliação atualizada das duas modalidades, APIs e restrições está em [docs/AUTOMACAO.md](docs/AUTOMACAO.md).

A importação de anúncio do Mercado Livre continua usando `GET https://api.mercadolibre.com/items/{ITEM_ID}`, com Bearer token no backend. A busca por vendedor autorizado, Shopee e Amazon ficam nos novos adaptadores em `back/src/discovery/official.ts`. A coleta de páginas públicas é separada, limitada a lojas autorizadas, verifica robots.txt e não segue redirects nem contorna proteções.

Links de catálogo `/p/MLB...` não são tratados como anúncios. Use o anúncio específico ou cadastro manual. A API pode recusar acesso por permissões, políticas ou token expirado; nenhuma informação ausente é inventada. O MVP não implementa o fluxo OAuth ou renovação de tokens. Não promete avaliação, estoque exato, frete ou cupons quando esses dados não estão disponíveis na resposta oficial.

Amazon usa Creators API e links retornados para o Partner Tag autorizado. Shopee usa a consulta de ofertas da Open API, sem presumir estoque ausente. Mercado Livre não presume um gerador público de links de afiliado. Pichau, KaBuM! e Terabyte estão desativadas nesta instalação; os adaptadores antigos são mantidos para compatibilidade, sem novas coletas. AliExpress e Magalu mantêm cadastro manual ou feed autorizado.

## Execução com Docker

Ative o Docker Desktop no Windows. No `.env`, ajuste os endereços para a porta do Compose:

```dotenv
APP_ORIGIN=http://localhost:8080
PUBLIC_BASE_URL=http://localhost:8080
```

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api
```

Abra **http://localhost:8080**. O frontend é servido pelo nginx e a API permanece apenas na rede interna dos containers. O Supabase fica no projeto configurado, sem container local de banco neste Compose. `docker compose down` interrompe os serviços e não apaga os dados no Supabase.

Os serviços usam `restart: unless-stopped`. O backend, o worker opcional e a retenção independem de o navegador estar aberto, desde que o computador e o Docker continuem ligados. Para ativar o worker, configure `DISCOVERY_WORKER_ENABLED=true` e `SUPABASE_SERVICE_ROLE_KEY`, depois habilite fontes e permissões na página “Lojas e automação”. Todos esses controles começam desativados.

### Produção

Use um domínio HTTPS com proxy reverso confiável e mantenha a porta 8080 vinculada a `127.0.0.1`, como no Compose. Configure `APP_ORIGIN` e `PUBLIC_BASE_URL` com o domínio público HTTPS, sem caminho. O link rastreável precisa estar acessível aos leitores: um endereço `localhost` não funciona fora do seu computador.

O nginx do Compose sobrescreve `X-Forwarded-For`, e `TRUST_PROXY=true` aplica apenas a esse proxy. Se alterar a topologia, ajuste o número de proxies confiáveis. Não exponha a porta 3001 diretamente à internet com essa confiança ativada.

Faça backup das configurações e do banco, use senhas fortes e mantenha Node/Docker/dependências atualizados. As imagens Docker usam tags de versão principal; fixe digests na sua política de produção se precisar de builds imutáveis.

## Links e retenção

Os links `/r/:token` usam UUID aleatório, consultam um RPC limitado e redirecionam somente para HTTPS. Guardam contagens agregadas por oferta e dia, sem IP, user agent ou cookies de rastreio. São **acessos ao redirecionador**, não compradores ou visitantes únicos; verificadores de links também podem contar. O aviso de afiliado acompanha a mensagem.

Para limpeza diária às **03:15 de São Paulo**, configure `SUPABASE_SERVICE_ROLE_KEY` somente no backend. O job Node Cron chama `prune_old_records()` e remove atividades, contagens diárias e histórico de publicação fora da retenção de cada usuário. Ofertas e estado publicado da fila são preservados para manter a deduplicação. Não são criadas imagens temporárias no Supabase.

Alternativa sem chave de serviço no processo: habilite `pg_cron` no Supabase e agende pelo SQL Editor, com um papel autorizado:

```sql
-- 06:15 UTC = 03:15 de São Paulo. Habilite pg_cron antes de executar.
select cron.schedule('vorka-retencao', '15 6 * * *', 'select public.prune_old_records();');
```

Para incluir as novas descobertas, agende também `public.prune_discovery_records()` na alternativa SQL. No processo Node, as duas limpezas já são executadas pelo job diário. Escolha apenas uma estratégia. Sem chave de serviço ou agendamento SQL, **a limpeza não roda automaticamente**. O dashboard informa que os cliques correspondem ao período retido; após a limpeza, os dados removidos deixam de compor os relatórios.

## Validação e testes

```bash
npm run check
npx playwright install chromium
npm run test:e2e
npm run test:pwa
```

- TypeScript e build de produção nos dois aplicativos.
- Testes de preços, entradas, URLs, mensagens, criptografia e endpoints protegidos.
- Execução da migration num PostgreSQL embarcado com PGlite, com RLS entre dois usuários, rollback de duplicatas, confirmação manual e tracking. O schema `auth` é mínimo e exclusivo do teste; não é um serviço Supabase de produção.
- Playwright em desktop e celular, cobrindo instalação sem configuração, rascunho, guia e transparência do modo WhatsApp. Esses testes não simulam uma conexão real com serviços externos.
- Teste da PWA de produção com ícones válidos e abertura offline. O service worker guarda somente os arquivos públicos da interface; dados autenticados e links rastreáveis ficam fora do cache.

Os testes não exigem suas chaves. A verificação real de login, API do Mercado Livre e banco remoto depende do projeto e das autorizações configuradas por você. Os screenshots ficam em `artifacts/`.

Consulte [docs/VALIDACAO.md](docs/VALIDACAO.md) para o resultado da execução nesta entrega.

## Estrutura

```text
front/       React, Tailwind, PWA, nginx e Dockerfile
back/       Express, validações, credenciais, adaptadores e testes
supabase/      migration SQL com tabelas, RLS, índices e RPCs
scripts/       instalação Windows/Linux
tests/         testes de navegador
docs/          viabilidade e validação
docker-compose.yml
.env.example
```

## Recursos ainda fora desta entrega

2. Pareamento WhatsApp dentro do Vorka, gerenciamento de sessão própria, confirmação final por webhook e editor Sharp com marca d'água.
3. Novos adaptadores quando as plataformas disponibilizarem oficialmente as permissões e campos necessários. O estado das APIs não é tratado como garantia de funcionamento de uma conta específica.
4. Evolução para SaaS: provisionamento de administradores, papéis, múltiplos canais, planos, cobrança e operação de infraestrutura. O isolamento por usuário atual não equivale a um SaaS pronto para comercialização.

Nenhuma dessas integrações é exibida como conectada antes de ser implementada e validada.
