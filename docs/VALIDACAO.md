# Validação da entrega

Executada em **6 de dezembro de 2026**, no Windows, com Node.js **24.15.0** e npm **11.12.1**.

| Verificação | Resultado |
| --- | --- |
| TypeScript do frontend e backend | Aprovado |
| Build de produção React/Vite e Express | Aprovado |
| Testes do backend/domínio/banco | 51 aprovados |
| Playwright desktop e celular | 30 aprovados |
| Front compilado para Vercel com API HTTPS externa simulada | 2 aprovados |
| PWA de produção, ícones e abertura sem rede | 1 aprovado |
| Auditoria npm completa e somente produção | 0 vulnerabilidades reportadas |
| `docker compose --env-file .env config --quiet` | Aprovado |
| Execução dos containers Docker | API e web construídos e saudáveis; nginx e Supabase configurado verificados; Evolution consultada pela rede Docker com HTTP 200 |
| Supabase remoto e login | Backend consultou o banco remoto; configuração pública válida e formulário de login abertos no Docker. Entrada com senha é feita pelo administrador |
| Consulta real do Mercado Livre | Pendente: token autorizado não fornecido |
| Publicação automática no WhatsApp | Adaptador implementado e testado com contratos simulados; nenhum envio real realizado |

Na integração Docker posterior, a Evolution existente em 8081 foi reutilizada, com seus PostgreSQL/Redis e volumes. Foi criada a instância exclusiva `vorka-promo` e publicada a interface Vorka em 8082, porque 8080 estava ocupada. O administrador realizou o pareamento pelo celular, e a consulta de `connectionState` feita de dentro do backend retornou HTTP 200 e estado `open`. O login do Vorka foi aberto no navegador, e o teste da PWA passou contra o nginx real do Docker. O controle central foi consultado: envio real desativado e modo de teste ativo. Validação do canal e publicação continuam pendentes. Consulte [DOCKER_EVOLUTION.md](DOCKER_EVOLUTION.md).

## O que os testes cobrem

Os testes de domínio validam preços, desconto sem preço inventado, confirmação de verificação, HTTPS, hosts autorizados, rejeição de IDs de catálogo, campos opcionais de mensagem e criptografia com detecção de adulteração e vínculo ao usuário.

O teste de banco executa a migration integral num PostgreSQL real embarcado em WASM (PGlite). Cria dois usuários de teste, aplica RLS, verifica isolamento, duplicidade com rollback, restrições de transição, aprovação, reagendamento, publicação manual única, rejeição de prévia antiga, intervalo, limite diário, histórico, tracking, exclusão e retenção. O schema Auth utilizado é mínimo e exclusivo do teste.

A atualização também aplica as duas migrations em sequência e verifica procedência imutável, bloqueio de scraping na fila automática, permissões separadas, referência histórica sem confiar no preço riscado, gravação somente em alterações relevantes, concessão exclusiva do worker, compatibilidade com edição pelo fluxo antigo e retorno manual após resultado de envio incerto.

Os testes HTTP exercitam endpoints sem configuração, autenticação obrigatória, bloqueio de chave privada no campo público, conta fora da lista, preservação da mensagem preparada, recusa de confirmação adulterada e proteção de credenciais. Os testes autenticados substituem **somente no processo de teste** as respostas HTTP de Auth/Data API/Mercado Livre; isso não demonstra uma conexão real com essas contas.

Os testes de navegador exercitam a instalação local sem credenciais, as mensagens de configuração, o preenchimento do rascunho, a ausência de métricas fictícias e as orientações de WhatsApp manual. Foram geradas capturas em `artifacts/dashboard-desktop.png` e `artifacts/dashboard-mobile.png` para inspeção visual.

As páginas “Explorar Ofertas” e “Lojas e automação” foram verificadas em desktop e celular, incluindo filtros, favorito, edição de divulgação, consulta de histórico e impossibilidade de habilitar envio para scraping. O caso autenticado da central usa fixture explicitamente identificada, exclusiva do processo de teste; ela não é inserida no banco nem distribuída como dados de produção. Há capturas adicionais em `artifacts/explorar-*.png` e `artifacts/lojas-*.png`.

O teste de produção verifica dimensões reais dos ícones, instalação do service worker, arquivos públicos no cache, ausência de `/api/` e `/r/` no cache e abertura da interface com rede desligada. Offline não permite sincronizar nem salvar ofertas.

O Radar aplica as três migrations em sequência e verifica correspondência de variante/capacidade/condição, separação entre PIX/à vista/cupom/parcelas, mudança de variante na mesma URL, agregação diária idempotente, mínimo comparável entre lojas, alertas sem duplicação, pesos válidos e isolamento por usuário. A fila legada não contorna o controle do Radar, e uma oferta de API só recebe modo automático quando está vinculada à correspondência. O teste também verifica bloqueio por pontuação, manutenção restrita ao serviço e remoção de histórico/logs/alertas vencidos.

As telas do Radar foram exercitadas em desktop e celular: rascunho sem autenticação, gravação dos filtros do monitor, abertura da oferta exata pelo alerta, marcação de leitura, comparação, download condicionado à permissão e seleção de período/pagamento no Recharts. Fixtures explicitamente identificadas ficam somente no processo de teste. Capturas: `artifacts/radar-*.png`. Telegram é testado com HTTP simulado, incluindo habilitação explícita, mensagem sem formatação interpretável e ausência de repetição após timeout. Nenhum envio externo foi feito.

A V1 aplica as quatro migrations, preserva os dados existentes e testa dono único da instalação, rejeição de dois administradores, modo de teste inicial, autorização restrita ao serviço, evidências atuais por configuração, fila bloqueada antes de autorizar, mudanças de credenciais/permissões, revisão após parada e isolamento dos novos registros. O teste do pipeline executa correspondência, revalidação do contrato oficial, geração da mensagem e simulação, verificando ausência de chamadas de mensagem e de inserção/concessão na fila real. Scraping produz texto manual e bloqueia a fila automática. O transporte também é testado com parada antes do POST e aborto durante a consulta de conexão; nenhum desses casos envia mensagem ou permite repetição automática.

Diagnóstico, modo de teste, consentimentos de ativação e emergência foram exercitados em desktop e celular com fixtures exclusivas do navegador. Capturas em `artifacts/diagnostico-*.png`. A presença de uma fixture aprovada não significa validação de uma conta externa. O Docker Compose inclui volume persistente para a parada; a disponibilidade da engine é registrada separadamente da validade do Compose.

## Reproduzir

```bash
npm ci
npm run check
npx playwright install chromium
npm run test:e2e
npm run test:pwa
npm audit
docker compose --env-file .env config --quiet
```

O servidor iniciado por `test:e2e` recebe variáveis vazias de Supabase/administrador e workers desativados, sem alterar o `.env` real. Ele pode ser executado mesmo depois de configurar o projeto. Os casos autenticados utilizam fixtures explícitas. Depois, valide o fluxo real descrito no README com seu administrador. Não é feita publicação externa por nenhum teste.

## Organização em back/front e preparação para Vercel

Foram executados novamente `npm run check` (TypeScript, 40 testes e build dos dois workspaces), `npm run test:e2e -- --workers=2` (26 casos), `npm run test:vercel` (2 casos) e `npm run test:docker` (1 caso). O teste Vercel utiliza um build de produção com `VERCEL=1` e URL externa HTTPS fictícia: verifica login via Auth simulado, Bearer nas solicitações, download autorizado no domínio externo e erro quando a API está indisponível. Não demonstra um deployment real na Vercel.

Também foi confirmada a recusa de build Vercel sem URL da API, com localhost, caminho `/api` ou credenciais na URL. O teste HTTP verifica CORS para origens local/Vercel e a ausência da permissão para origens desconhecidas.

As duas imagens Docker foram reconstruídas com `back/` e `front/` e os containers ficaram saudáveis. O arquivo privado da raiz e os volumes foram preservados. Para disponibilizar o painel na internet, ainda é necessário configurar um endereço HTTPS público do backend e a origem real do front, conforme [VERCEL.md](VERCEL.md).

## Túnel HTTPS de teste — 7 de dezembro de 2026

Com autorização do administrador, foi iniciado um Quick Tunnel opcional apontando diretamente para a API Docker, com cloudflared 2026.12.0 fixado por digest. A configuração Compose passou na validação, e API/web continuaram saudáveis. Nenhuma porta do Manager da Evolution foi encaminhada pelo túnel.

O endereço público respondeu HTTP 200 em `/api/health` e `/api/config`; a configuração pública informou Supabase configurado sem conter os valores das credenciais privadas. As rotas administrativas consultadas sem sessão responderam HTTP 401. O preflight CORS respondeu HTTP 204, permitiu a origem exata da Vercel fornecida pelo administrador e não concedeu acesso a uma origem desconhecida.

O front foi compilado com `VERCEL=1` e a origem HTTPS efetivamente gerada, sem reproduzir a falha de variável ausente. O endereço e as origens autorizadas ficam no `.env` privado; não são gravados como configuração permanente no repositório. Esta verificação ainda depende do cadastro da variável na Vercel e do redeploy do painel. O procedimento e as limitações do endereço temporário estão em [TUNEL_HTTPS.md](TUNEL_HTTPS.md).

## Publicação supervisionada por clique

Foram aprovados 45 testes de backend, 28 testes de navegador em desktop/celular e 2 testes de build Vercel. O novo teste PostgreSQL aplica as cinco migrations e verifica autorização sem habilitar a automação, falta de permissão dos papéis comuns, prévia alterada, concessão única, bloqueio de concorrência, histórico de aceite, resultado incerto, recuperação de concessão vencida e revogação por teste/emergência. O teste de interface simula publicação e aceite no canal, sem contato com o WhatsApp real.

O adaptador de canal foi construído com sucesso a partir da imagem 2.3.7 e da fonte fixada por commit, incluindo TypeScript do upstream. Testes do router usam sockets exclusivos de fixture: exigem autenticação, confirmam OWNER/ADMIN, recusam outra instância ou destino e não enviam quando a função da conta é insuficiente. As imagens oficiais examinadas 2.3.7 e 2.3.8 não possuíam os endpoints necessários; conectar a conta não foi tratado como comprovação do suporte a canal.

Foi salvo backup privado do banco Evolution e de sua configuração, fora do Git. O administrador aplicou a migration 005, cuja presença foi confirmada no Supabase, e autorizou a ativação do adaptador. A instância `vorka-promo` reconectou; o WhatsApp confirmou o canal VORKA PROMO e a função OWNER consultando a visão da conta pelo mesmo JID, pois a consulta pública do convite não informa a função.

O envio supervisionado por clique foi habilitado, com `manual_live=true`, `automatic_enabled=false` e emergência inativa. O diagnóstico atualizado confirmou o adaptador, o JID e a função da conta. Uma simulação com oferta cadastrada no banco real retornou `simulated`, preservando o status da fila e a quantidade de registros no histórico. Os 47 testes de backend passaram após a correção da consulta de função pela visão da conta.

A instância ADEGA AUTOMATICA já estava ausente na API e no schema `evolution_api` do PostgreSQL quando sua exclusão foi solicitada; nenhuma outra instância foi excluída. A consulta atual contém apenas `vorka-promo`. Nenhuma mensagem real foi enviada para validar esse desenvolvimento. O envio de mídia não está incluído no adaptador inicial. Consulte [PUBLICAR_NO_CANAL.md](PUBLICAR_NO_CANAL.md).

## Foto com legenda no envio supervisionado

O adaptador recebeu envio de imagem com legenda em uma única chamada ao socket. Foram aprovados 51 testes do backend, incluindo conversão para JPEG sem metadados, limites de bytes/pixels, rejeição de arquivo corrompido/SVG, autenticação e destino do envio de imagem, simulação sem mensagem, falha da foto antes da concessão e ausência de fallback para texto. As telas são verificadas com e sem foto em desktop e celular. A data da fixture do Radar foi fixada no relógio do navegador, pois ela havia ultrapassado a janela real de 24 horas do comparador; a regra de produção foi preservada.

A foto efetivamente cadastrada foi baixada e convertida com sucesso; o adaptador instalado respondeu HTTP 200 no endpoint `validateImage`, com `valid=true` e `sent=false`, após confirmar o canal e a função OWNER. Não foi usada uma publicação real para testar a foto. O controle de envio foi pausado durante a troca das imagens Docker e restaurado apenas se já estava ativo e sem nova parada/teste solicitado pelo administrador. `media_supported=true`, `manual_live=true` e `automatic_enabled=false` foram confirmados após a configuração. A correção não reenvia ofertas já publicadas e não exige nova migration.
