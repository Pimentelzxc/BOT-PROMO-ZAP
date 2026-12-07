# Publicar ofertas cadastradas pelo botão

O fluxo anterior preparava a mensagem e registrava uma confirmação manual. A atualização adiciona **envio supervisionado pela Evolution**, separado do worker automático.

## Preparar o banco

Em uma instalação que já aplicou as quatro migrations iniciais, execute **somente** `supabase/migrations/202612070005_manual_publish.sql` no SQL Editor do Supabase. Ela preserva os dados, cria a autorização de envio por clique, registra aceite do provedor e bloqueia envio duplicado, concorrente ou com resultado incerto. O backend retorna uma orientação se a migration ainda não estiver aplicada; o fluxo anterior de copiar e confirmar permanece disponível.

## Evolution e canal

Conectar o QR Code comprova a conexão da conta. Não configura o canal nem garante que os endpoints comuns da release aceitem `@newsletter`. As imagens examinadas 2.3.7 e 2.3.8 não continham o endpoint de canais nem a preservação desse destino no fluxo normal de envio.

Foi preparado um adaptador opcional em `integrations/evolution-channel/`. Ele recompila a mesma versão 2.3.7, com imagem e fonte fixadas por digest/commit, e acrescenta endpoints autenticados:

- `POST /vorka/channel/resolve/:instanceName`: consulta o convite configurado e exige que o WhatsApp confirme o JID do canal e a função OWNER ou ADMIN da conta. Quando o convite traz somente metadados públicos, consulta novamente o mesmo JID com a visão da conta. Não envia mensagens.
- `POST /vorka/channel/sendText/:instanceName`: revalida esse mesmo canal e a permissão, recusa outro destino e envia somente texto pelo socket Baileys já conectado.
- `POST /vorka/channel/sendImage/:instanceName`: recebe JPEG em base64, valida o arquivo e envia uma única mensagem de imagem com o texto na legenda. Não recebe URLs nem faz fallback para uma segunda mensagem de texto.
- `POST /vorka/channel/validateImage/:instanceName`: executa a mesma validação de imagem e destino, mas retorna antes do envio. Não chama `sendMessage`.

O adaptador não altera o schema do banco da Evolution, não faz login de outra conta e não converte canais em grupos ou telefones. Sua instalação reinicia o container Evolution; se ele for compartilhado com outras instâncias, revise e autorize essa alteração antes. Mantenha backup do banco e a imagem anterior para reversão. Backups locais ficam em `.vorka-state/`, fora do Git e do contexto Docker.

O Diagnóstico verifica também esse endpoint, o JID exato e a função da conta. Conexão aberta sozinha não aprova o adaptador. Erros da consulta retornam códigos seguros, sem expor chaves ou respostas privadas do WhatsApp.

Construa a imagem na raiz do Vorka:

```powershell
docker build -f integrations/evolution-channel/Dockerfile -t vorka-evolution-channel:2.3.7-v1 .
```

No `.env` privado do Vorka, configure `VORKA_CHANNEL_INVITE` com o código do único convite, sem a URL completa, e mantenha `EVOLUTION_INSTANCE` apontando para a instância exclusiva. Sobreponha `integrations/evolution-channel/docker-compose.override.yml` ao Compose **existente** da Evolution, usando o `.env` do Vorka para interpolar esses dois campos. Esse override usa o serviço `api`, como na instalação examinada. Não o aplique ao Compose da API Vorka.

Consulte primeiro o endpoint `resolve`, com a chave privada da Evolution no header `apikey`. Somente após confirmar o JID e a administração da conta, configure o backend Vorka:

```dotenv
EVOLUTION_CHANNEL_ADAPTER=vorka-v1
WHATSAPP_CHANNEL_JID=JID_REAL@newsletter
WHATSAPP_CHANNEL_VERIFIED=true
WHATSAPP_CHANNEL_MEDIA_VERIFIED=true
```

Use o JID retornado pelo WhatsApp. O código do convite não é um JID e não deve ser convertido por suposição. Habilite `WHATSAPP_CHANNEL_MEDIA_VERIFIED` somente depois de instalar o adaptador com mídia e validar uma foto com `validateImage`. O Diagnóstico recusa uma instalação que não declare essa capacidade.

A imagem cadastrada na oferta é baixada pelo backend com HTTPS, DNS validado e fixado, sem redirects e com limite de 5 MB. JPEG, PNG, WebP, GIF e AVIF são decodificados temporariamente em memória, limitados a 20 megapixels e convertidos em JPEG com até 1600 pixels por lado. SVG e arquivos inválidos são recusados. Há cache de até quatro imagens por cinco minutos. O Supabase continua guardando somente a URL.

## Usar o painel

1. Abra **Diagnóstico** e valide Supabase e WhatsApp, sem envio.
2. Em **WhatsApp → Publicação pelo botão**, confira o canal, marque sua autorização e clique em **Ativar envio por clique**. Essa autorização permite envio real supervisionado, sai do teste e não ativa a automação das lojas.
3. Em **Fila de publicações**, clique em **Publicar**, revise foto, texto, preço, disponibilidade, afiliado e destino e clique em **Publicar no canal**. Quando há foto cadastrada, a opção **Enviar foto junto, com o texto na legenda** inicia marcada. Você pode desmarcá-la para escolher somente texto.
4. A fila só registra **Aceita pelo provedor** depois de receber o ID da mensagem e o JID esperado. Esse aceite não comprova leitura ou entrega final.

O modo de teste simula o fluxo sem chamar o endpoint de mensagens nem marcar a oferta como publicada. A parada de emergência e a volta ao teste revogam também a autorização por clique. Se houver timeout ou falha ao registrar o resultado, confira o canal; não há repetição automática. O sistema bloqueia nova tentativa com resultado incerto, preservando o fluxo de revisão e confirmação manual.

Se a foto falhar no download ou na validação, o envio é interrompido antes de conceder a publicação. O sistema não publica apenas o texto silenciosamente. A prévia e a foto ficam vinculadas à versão assinada da oferta. Ofertas já publicadas não são reenviadas por esta atualização. Nenhuma migration adicional é necessária para o suporte a foto.

Este botão atende somente a ofertas cadastradas manualmente, sem vínculo com uma descoberta. Scraping, feeds e descobertas mantêm seus fluxos existentes. A automação via API oficial continua exigindo suas próprias permissões e validações.

Referências: [limitações e suporte upstream a canais](https://github.com/evolution-foundation/evolution-api/pull/2296) e [fonte base fixada](https://github.com/evolution-foundation/evolution-api/tree/cd800f2976e1e5b682fbf86a01ee4d85ae61f370).
