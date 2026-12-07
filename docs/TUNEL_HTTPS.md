# Testar o backend local com HTTPS

O front na Vercel exige `VITE_API_ORIGIN` com a origem HTTPS pública do backend. Se ele estiver somente no Docker local, é possível testar com um **Cloudflare Quick Tunnel**. O endereço temporário aponta diretamente para a API interna do Vorka em `http://api:3001`; o Manager da Evolution e suas portas não são encaminhados.

A configuração está em `docker-compose.tunnel.yml` e não é carregada pela inicialização normal. A imagem verificada é cloudflared 2026.12.0, fixada por digest. Iniciar esse serviço torna os endpoints da API acessíveis pela internet. As rotas administrativas continuam exigindo a sessão válida do único administrador; `/api/health`, `/api/config` público e `/r/:token` mantêm seus contratos anteriores. A publicação automática não é ativada por esse procedimento.

## Iniciar, quando desejar disponibilizar a API

Com a instalação local já funcionando:

```powershell
docker compose -f docker-compose.yml -f docker-compose.evolution.yml -f docker-compose.tunnel.yml --profile tunnel up -d tunnel
docker compose -f docker-compose.yml -f docker-compose.evolution.yml -f docker-compose.tunnel.yml logs --tail 60 tunnel
```

O log informa um endereço HTTPS terminado em `.trycloudflare.com`. Copie a origem completa, sem `/api`. Não confunda com endereços de documentação ou com `api.trycloudflare.com`.

Na Vercel, em **Settings → Environment Variables**, configure:

```dotenv
VITE_API_ORIGIN=https://ENDERECO-REAL.trycloudflare.com
```

Use o endereço efetivamente gerado pelo serviço e faça um novo deploy. Não use literalmente o exemplo acima.

No `.env` privado da raiz, preserve os outros campos e ajuste:

```dotenv
DOCKER_PUBLIC_BASE_URL=https://ENDERECO-REAL.trycloudflare.com
DOCKER_APP_ORIGIN=http://localhost:8082,https://SEU-PAINEL.vercel.app
```

A primeira variável é a origem real do túnel da API; a segunda inclui a origem exata do painel publicado. Reinicie somente a API para aplicar essas variáveis:

```powershell
docker compose -f docker-compose.yml -f docker-compose.evolution.yml up -d --no-deps api
```

Depois, confira `/api/health` no domínio do túnel, o login no painel e os diagnósticos, mantendo o modo de teste sem envio.

Se a Vercel apresentar outro domínio após o deploy, inclua essa origem exata em `DOCKER_APP_ORIGIN` e reinicie a API. Prefira o domínio estável de Production para evitar trocar o CORS a cada deployment. O domínio do front é diferente do domínio do túnel do backend.

## Parar

```powershell
docker compose -f docker-compose.yml -f docker-compose.evolution.yml -f docker-compose.tunnel.yml stop tunnel
```

Isso fecha a conexão pública do teste. O serviço não tem reinicialização automática configurada. O painel local e a Evolution continuam disponíveis localmente.

## Limitações

O computador, o Docker e o processo do túnel precisam permanecer ligados. O endereço temporário pode mudar quando o processo é iniciado novamente; nesse caso, atualize o `.env` local e a variável da Vercel, depois faça novo deploy do front. Links rastreáveis emitidos com um domínio antigo podem parar de funcionar.

Quick Tunnels são destinados a testes, não têm garantia de disponibilidade e possuem limites de requisições simultâneas. Para uso contínuo, configure uma origem HTTPS estável com um túnel gerenciado/domínio ou um servidor. Não foi criado DNS nem configurada uma conta Cloudflare por este arquivo.

Referências: [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) e [configuração do front na Vercel](VERCEL.md).
