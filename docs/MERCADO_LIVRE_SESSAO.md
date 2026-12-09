# Mercado Livre por sessão

O Vorka aceita a captura do gerador de links do Mercado Livre como cURL (bash), sem criar aplicação de desenvolvedor. Esta integração usa a sessão autenticada do portal web; não é a API pública oficial. A API com token existente continua opcional e separada.

## Conectar

1. Entre na sua própria conta de afiliado do Mercado Livre e copie o link completo de um produto.
2. Abra `https://www.mercadolivre.com.br/afiliados/linkbuilder`, cole o produto e escolha sua etiqueta.
3. Aperte F12, abra **Rede / Network** e clique em **Gerar** no portal.
4. Na requisição **createLink**, escolha **Copiar → Copiar como cURL (bash)**.
5. No Vorka, abra **Afiliados → Mercado Livre**, cole em **Sessão ou cURL do Mercado Livre**, confirme que a conta é sua e clique em **Salvar sessão**. A etiqueta e o produto são extraídos da captura; se informar a etiqueta manualmente, ela deve ser a mesma.
6. Clique em **Testar e gerar link**. A sessão só aparece validada depois de o Mercado Livre confirmar o produto e a atribuição à sua etiqueta. Esse teste não publica mensagens.

O cURL contém dados que dão acesso à conta. Cole somente no campo protegido do seu Vorka, nunca em chats, issues, logs ou arquivos versionados. O parser apenas lê texto e extrai Cookie, CSRF, etiqueta e produto; não executa o comando, não lê arquivos mencionados nele e não aceita outros destinos HTTP.

A leitura aceita aspas simples, duplas e ANSI-C (`$'...'`) do Bash, continuações de linha LF/CRLF e opções no formato `--header=...` ou `--data-raw=...`. Flags de rede do comando não são aplicadas. Se a captura for recusada, a mensagem contém apenas um código seguro, como `ML_CAPTURE_QUOTING`, `ML_CAPTURE_ENDPOINT`, `ML_CAPTURE_BODY` ou `ML_CAPTURE_COOKIE`. Para pedir ajuda, informe somente esse código, sem enviar a captura. Formatos de PowerShell/cmd e pedidos fora dos endpoints reconhecidos continuam sendo recusados.

Como alternativa opcional para cookies em JSON, existe uma extensão local em `integrations/mercado-livre-session-extension/`, distribuída em `/downloads/vorka-mercado-livre-session.zip`. Ela copia a sessão apenas ao clicar; não faz requisições de rede. Não precisa instalar extensão para o fluxo por cURL. Para reconstruir o ZIP público a partir dos quatro arquivos de origem, use `node scripts/build-ml-extension.mjs` (Python padrão é usado somente no empacotamento, nunca na aplicação).

## Usar nas ofertas

Em **Nova oferta**, cole uma URL completa de produto e clique em **Gerar link com minha sessão**. O link retornado é preenchido no formulário. O botão **Importar**, quando há sessão salva, também tenta ler os dados públicos estruturados do produto e gerar o link. Se a página bloquear a coleta ou não fornecer preço estruturado, preencha os campos manualmente e gere apenas o link. Não são inventados preço anterior, estoque, avaliações ou desconto.

URLs encurtadas de entrada e perfis sociais não são expandidos nesta versão. Use a URL completa em `www.mercadolivre.com.br` ou `produto.mercadolivre.com.br`. Links retornados pelo Mercado Livre em `meli.la` ou `/sec/` são aceitos somente após validação do produto e da etiqueta na resposta. Uma resposta sem atribuição verificável é recusada.

## Armazenamento, expiração e interrupção

As sessões ficam cifradas com AES-256-GCM no volume local `vorka-state`, em `/app/state/mercado-livre-session-<administrador>.enc`, vinculadas ao administrador e à `CREDENTIALS_ENCRYPTION_KEY`. O Supabase não recebe cookies. Reconstruir o container preserva o volume; apagar o volume remove as sessões. Em execução sem Docker é usado `VORKA_STATE_DIR` ou `.vorka-state/`. **Não é necessário SQL adicional.** Não há retorno de cookies, CSRF ou captura original pela API.

O Vorka conserva uma sessão por até 30 dias, ou até a expiração conhecida do cookie de autenticação, o que ocorrer primeiro. O Mercado Livre pode invalidá-la antes. Pedidos de login, 401/403, 429, CAPTCHA, robots.txt contrário ou contrato de resposta incompatível interrompem a operação. Não há troca de proxy, disfarce de navegador, resolução de CAPTCHA, alteração automática do endpoint ou tentativa de contorno. Reconecte com uma captura nova quando necessário ou use o link gerado manualmente no portal.

O botão **Desconectar sessão** remove a credencial do servidor. Operações em andamento não podem restaurá-la. Um link confirmado pode ser reutilizado em cache de memória por até cinco minutos, sem acesso a cookies pelo cliente.

## Publicação e limites reais

Esta entrega implementa conexão, geração de link e importação assistida. **Não implementa busca autônoma no Hub do afiliado, leitura de comissões ou publicação automática por sessão.** O fluxo continua passando pela revisão da oferta e pelo botão de publicação existente. A regra de publicação automática somente por API oficial permanece. Nenhuma integração é ativada só por salvar a sessão.

Os endpoints internos do portal podem mudar. A captura identifica apenas os contratos fixos `affiliates/linkbuilder/createLink`, `affiliates/createLink` e `stripe/user/links`; não é promessa de estabilidade ou autorização oficial de integração. A rota `linkbuilder` foi confirmada no formato da captura fornecida pelo administrador em 9/12/2026; a captura original e seus valores não fazem parte do código nem dos testes. O operador deve usar sua própria conta e respeitar os termos do programa e os limites de acesso. Os testes automatizados usam somente fixtures, sem gerar links ou mensagens em nome de uma conta real. A validação com conta real exige uma sessão fornecida pelo administrador.

Em 9/12/2026, a validação pontual com a sessão fornecida pelo administrador retornou HTTP 200 na rota `linkbuilder/createLink`, com produto e etiqueta confirmados. A sessão foi armazenada criptografada no volume local e nenhuma publicação foi executada. Esse resultado comprova a geração naquela conta e naquele momento, sem garantir permanência da sessão ou estabilidade futura do contrato.

Referências consultadas em 8/12/2026: [primeiros passos oficiais](https://www.mercadolivre.com.br/l/afiliados-primeiros-passos), [robots.txt](https://www.mercadolivre.com.br/robots.txt) e [descrição pública do uso de sessão pelo Piloto](https://pilotodeofertas.com.br/privacidade.html). O fluxo de captura também foi conferido no vídeo enviado pelo administrador.
