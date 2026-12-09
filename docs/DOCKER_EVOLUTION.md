# Vorka e Evolution no Docker local

A integração reutiliza a Evolution que já estava instalada no Docker, com seus PostgreSQL, Redis e volumes. O Vorka usa a instância exclusiva `vorka-promo`. Na configuração inicial, a instância anterior ADEGA AUTOMATICA foi preservada; quando sua exclusão foi solicitada posteriormente, ela já estava ausente tanto na API quanto no banco. A consulta atual contém apenas `vorka-promo`.

Para habilitar publicação por clique, foi aplicado o adaptador de canal sobre a mesma versão 2.3.7, com fonte e imagem fixadas, sem migração do banco Evolution. O banco e sua configuração foram copiados para backup privado antes da ativação. O WhatsApp confirmou o destino VORKA PROMO e a função OWNER da conta. Consulte [PUBLICAR_NO_CANAL.md](PUBLICAR_NO_CANAL.md).

## Endereços desta instalação

| Serviço | Endereço |
| --- | --- |
| Vorka | http://localhost:8082 |
| Diagnóstico Vorka | http://localhost:8082/#diagnostics |
| Evolution Manager integrado | http://localhost:8081/manager/ |
| API Evolution pelo host | http://127.0.0.1:8081 |
| Evolution pelo backend Docker | http://vorka-evolution:8080 |

A porta 8080 já pertence a outro serviço desta máquina. Por isso, o script selecionou 8082 para o Vorka, sem interromper esse serviço. A API do Vorka não publica sua porta 3001 no host: o navegador a acessa pelo nginx do próprio painel.

O frontend separado `evolution_frontend` estava reiniciando com falha e foi parado. O Manager servido pela própria API em `/manager/` foi verificado e é o endereço usado nesta integração. A API, o PostgreSQL e o Redis continuaram rodando.

## Subir ou atualizar

Na pasta do Vorka, com Docker Desktop e o container da Evolution ligados:

```powershell
.\scripts\docker-up.ps1
```

Ou, se a execução de scripts PowerShell estiver desabilitada:

```powershell
node scripts/docker-local.mjs up
```

O comando verifica a Evolution existente, prepara a configuração, preserva ou cria a instância exclusiva, constrói frontend/backend, espera os healthchecks, conecta a rede e consulta a conexão da instância. É idempotente: não apaga sessões, bancos ou volumes, nem cria novamente uma instância já existente.

O script lê a chave da Evolution pelo Docker e grava o campo correspondente no `.env` do Vorka, sem exibi-la no terminal. Não envia credenciais do Supabase para a Evolution. As variáveis Supabase e a chave de criptografia existentes são preservadas.

## Conectar o WhatsApp

1. Abra http://localhost:8081/manager/.
2. Em **Server URL**, use `http://localhost:8081`.
3. Em **API Key Global**, copie apenas o valor de `EVOLUTION_API_KEY` do `.env` do Vorka, sem as aspas.
4. Clique em **Login**, abra a instância **vorka-promo** e solicite a conexão/QR Code.
5. No celular, abra **WhatsApp → Aparelhos conectados → Conectar um aparelho** e escaneie o QR Code.
6. Consulte o estado pelo comando abaixo. `open` comprova a conexão da conta; não comprova autorização ou entrega em um canal.

```powershell
node scripts/docker-local.mjs status
```

Para verificar a PWA servida pelo nginx real do Docker, incluindo abertura offline e exclusão de APIs do cache:

```powershell
npm run test:docker
```

O Vorka não escaneia nem confirma o QR Code pelo usuário. A chave não faz parte dos links do Manager nem é publicada no frontend do Vorka.

O administrador concluiu o pareamento durante esta integração, e o backend Docker confirmou `open` para `vorka-promo`. Nenhuma publicação foi feita para validar essa conexão.

## Canal e publicação

A integração Docker conecta o backend ao provedor. O administrador configura `WHATSAPP_CHANNEL_VERIFIED` e `WHATSAPP_CHANNEL_MEDIA_VERIFIED` após validar o canal. Para testar sem enviar mensagens, use o modo de teste no painel.

Após conectar a conta, informe o JID do único canal administrado em `WHATSAPP_CHANNEL_JID`. Confirme o suporte da release instalada a `@newsletter` e as permissões reais antes de marcar a validação. O endpoint raiz da Evolution desta instalação informa versão **2.3.7**; isso foi observado no serviço em execução, não inferido da tag `latest`. Suporte a canal, mídia e entrega continuam sujeitos à implementação efetiva da release e ao protocolo.

A imagem em execução não disponibiliza `findChannels` no código instalado. Não foi implementada descoberta fictícia de canais: o JID deve ser configurado e conferido antes de qualquer autorização de publicação.

Depois, siga [V1.md](V1.md): diagnósticos, teste completo sem envio e autorização explícita no painel. As proteções de emergência, estoque, afiliado, pontuação e limites continuam obrigatórias. Ofertas de scraping permanecem manuais.

## Rede e persistência

`docker-compose.yml` continua atendendo ao Vorka independente. `docker-compose.evolution.yml` configura o endpoint interno e a rede dedicada. O script usa os dois arquivos e conecta o container Evolution existente a essa rede com o alias `vorka-evolution`, preservando suas redes anteriores. O PostgreSQL e o Redis permanecem no projeto Docker da Evolution.

Se a Evolution for **recriada** pelo Compose dela, a conexão adicional pode desaparecer. Execute novamente `node scripts/docker-local.mjs up` para restaurá-la. Reiniciar um container existente preserva sua conexão de rede.

O marcador de emergência do Vorka fica no volume `vorka-state`. As sessões, banco e cache da Evolution continuam nos volumes da instalação original. O Supabase guarda apenas os dados do Vorka; o banco da Evolution não consome a cota do Supabase.

A Caixa de entrada também usa `vorka-state` para registrar seu grupo dedicado. Mantenha `DATABASE_SAVE_DATA_NEW_MESSAGE=true` na Evolution para que os links encaminhados fiquem disponíveis ao Vorka. O painel consulta as mensagens do próprio número conectado nesse grupo.

Para parar somente o Vorka, mantendo a Evolution e seus dados:

```powershell
node scripts/docker-local.mjs stop
```

Prefira esse comando a remover a rede manualmente: a Evolution permanece conectada a ela. Não use `down -v` para manutenção comum.

## Variáveis relevantes

- `EVOLUTION_API_URL`: endereço acessível em desenvolvimento pelo host.
- `EVOLUTION_DOCKER_URL`: endereço interno usado pelo backend nos containers.
- `EVOLUTION_DOCKER_CONTAINER`: container existente a integrar; padrão `evolution_api`.
- `EVOLUTION_API_KEY`: credencial privada, somente no backend.
- `EVOLUTION_INSTANCE`: instância exclusiva usada pelo Vorka.
- `VORKA_DOCKER_NETWORK`: nome da rede dedicada.
- `VORKA_WEB_PORT`: porta do painel no host.
- `DOCKER_APP_ORIGIN` e `DOCKER_PUBLIC_BASE_URL`: URLs do Vorka nos containers, independentes do desenvolvimento em 5173.

Para coletores com navegador, configure `INSTALL_CHROMIUM=true` e reconstrua a imagem. A coleta com Axios não depende dessa instalação. Workers continuam no processo da API e dependem das opções e permissões descritas em [RADAR.md](RADAR.md) e [AUTOMACAO.md](AUTOMACAO.md).

Referências: [Compose oficial da Evolution](https://github.com/evolution-foundation/evolution-api/blob/main/docker-compose.yaml), [rotas de instância](https://github.com/evolution-foundation/evolution-api/blob/2.3.8/src/api/routes/instance.router.ts) e [suporte e limitações de canais](https://github.com/evolution-foundation/evolution-api/pull/2296). A configuração oficial foi consultada para confirmar os contratos; a instalação existente foi preservada.

## Recriar a Evolution com o adaptador

O container atual usa `vorka-evolution-channel:2.3.7-v1`. Reiniciar esse container preserva o adaptador. Para recriá-lo, use também o override do Vorka; executar somente o Compose original pode voltar à imagem sem suporte ao canal.

Nesta instalação, a partir da pasta Vorka:

```powershell
$taskVorkaEnv = Join-Path (Get-Location).Path '.env'
docker compose --project-directory C:\Users\Pimentel\evolution-api --env-file "$taskVorkaEnv" -p evolution-api -f C:\Users\Pimentel\evolution-api\docker-compose.yaml -f integrations/evolution-channel/docker-compose.override.yml up -d --no-deps api
node scripts/docker-local.mjs up
```

O segundo comando reconecta o alias privado `vorka-evolution` caso a recriação tenha removido a conexão adicional de rede. Nenhum desses comandos envia ofertas. O envio por clique e o modo automático possuem autorizações separadas.
