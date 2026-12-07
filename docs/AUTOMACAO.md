# Coleta e publicação em dois modos

## Escopo atual das lojas — 7 de dezembro de 2026

Somente Mercado Livre, Shopee, Amazon, Magalu e AliExpress aparecem nas configurações e nos novos cadastros. Magalu participa do [Influenciador Magalu](https://www.magazinevoce.com.br/). Magalu e AliExpress usam links manuais ou feed JSON autorizado; não há API de coleta integrada para essas duas lojas. O Radar permite novas buscas em Mercado Livre, Shopee e Amazon, conforme credenciais e autorização.

Pichau, KaBuM! e Terabyte foram retiradas das opções e bloqueadas para novas coletas, inclusive por workers com configurações antigas. Configurações locais existentes dessas lojas ficam desativadas; monitores existentes passam a consultar somente as lojas mantidas. Ofertas, histórico de preços, publicações e registros antigos não são apagados. Não é necessário SQL adicional para esta mudança.

As seções sobre scraping abaixo documentam os adaptadores legados, preservados no código para compatibilidade; não habilitam essas lojas no catálogo atual.

A [V1.0](V1.md) acrescenta modo de teste, diagnóstico e controle central. O envio real permanece bloqueado até a validação e autorização explícita do único administrador, mesmo com todas as variáveis do provedor configuradas.

O [VORKA RADAR](RADAR.md) reutiliza estes coletores e adiciona monitores, comparação, histórico por pagamento, classificação e alertas. Aplique também a migration 003, sem reaplicar as anteriores. Consulte o guia do Radar para seus novos campos e limites de integração.

Atualização de **6 de dezembro de 2026**. Integra o projeto existente; não exige apagar banco, ofertas, filas, templates ou credenciais anteriores.

## Aplicar a atualização

1. Instalação existente: execute **somente** `supabase/migrations/202612060002_discovery.sql` no SQL Editor. Instalação nova: aplique `202612060001_initial.sql` e depois `202612060002_discovery.sql`.
2. Execute `npm ci` e reinicie `npm run dev`, ou use `docker compose up -d --build`.
3. Abra **Explorar Ofertas** para a central e **Lojas e automação** para configurações por loja.
4. Para execução independente do navegador, configure no `.env`:

```dotenv
DISCOVERY_WORKER_ENABLED=true
SUPABASE_SERVICE_ROLE_KEY=SUA_CHAVE_PRIVADA_APENAS_NO_SERVIDOR
```

5. Configure credenciais de cada API na página da loja, registre a referência da autorização e habilite **Permitir coleta**. A publicação automática é uma permissão separada e começa desativada.

As credenciais do cadastro antigo de Afiliados continuam disponíveis para a importação antiga. Os novos adaptadores têm credenciais próprias por loja, salvas como JSON criptografado no backend, sem devolução do segredo ao navegador. Não há migração automática nem exibição de tokens antigos: recadastre a credencial no novo painel para usar o coletor correspondente.

## Capacidades e limites atuais

| Loja | Coletor | Link de afiliado | Envio automático |
| --- | --- | --- | --- |
| Amazon | Creators API, operações SearchItems/GetItems | URL retornada para o Partner Tag autorizado | Elegível se todos os dados e permissões forem válidos |
| Shopee | Open API GraphQL de afiliados, productOfferV2 | offerLink retornado pela API | Bloqueado: esta consulta não comprova estoque/variante disponível |
| Mercado Livre | Itens de vendedor autorizado e consulta individual | Cadastro manual; nenhum gerador público presumido | Bloqueado sem geração/validação oficial do link |
| Pichau | Página autorizada com dados estruturados | Opcional, manual | Sempre proibido |
| KaBuM! | Página autorizada com dados estruturados | Opcional, manual | Sempre proibido |
| Terabyte | Mesmo coletor, condicionado a acesso autorizado | Opcional, manual | Sempre proibido |
| AliExpress / Magalu | Feed autorizado ou cadastro manual | Opcional, manual | Sempre proibido |

Amazon requer aprovação da conta para a Creators API, credenciais **NA versão 3.1** e Partner Tag do Brasil. O adaptador usa autenticação LwA com cache do token e o endpoint regional documentado; não usa PA-API 5 antiga nem adaptações arbitrárias de URL. Recursos inexistentes ou erros da API impedem o processamento. A presença do adaptador não significa que a conta do usuário foi aprovada.

Shopee requer App ID e App Secret aprovados no portal de afiliados. O corpo GraphQL é assinado com SHA-256. O contrato deve ser conferido na documentação liberada para a conta. A implementação não assume que uma oferta retornada significa estoque disponível e não transforma preço mínimo entre variantes em preço exato.

Mercado Livre requer token e ID de vendedor cuja consulta foi autorizada. Não é prometida uma busca irrestrita no catálogo nem um gerador público de links de afiliado. O cadastro manual permanece disponível se as políticas da API recusarem acesso.

## Scraping autorizado

O administrador informa até cinco páginas HTTPS dentro dos hosts conhecidos de cada loja. O coletor:

- Verifica `robots.txt` para `VorkaPromoBot/2.0`, inclusive o caminho e a query string.
- Interrompe em caso de robots inacessível, 401/403/429, redirects ou desafio de acesso.
- Não troca proxy, disfarça agente, usa login, resolve CAPTCHA ou tenta outro mecanismo para contornar uma recusa.
- Usa Axios/Cheerio para JSON-LD Product/Offer; listas sem dados completos podem levar a até dez páginas de produto autorizadas identificadas por links públicos. Não adivinha seletores de preço nem extrai números isolados de texto promocional.
- Pode usar Playwright quando a renderização é autorizada e o primeiro acesso não está bloqueado. Todas as requisições GET continuam passando pelo verificador de hosts, DNS público, robots e orçamento de rede. WebSockets, service workers, downloads e recursos desnecessários são bloqueados.
- Mantém o sandbox do Chromium. Se o ambiente não permitir o sandbox, a coleta falha e exige ajuste legítimo da infraestrutura ou importação manual; não o desativa para tentar acessar a loja.

Na consulta inicial desta atualização, Pichau e KaBuM! expuseram regras de robots, incluindo restrições a algumas consultas. A Terabyte retornou HTTP 403 com desafio ao consultar robots: **isso bloqueia a coleta nessa condição**, sem tentativa de contorno. As regras são consultadas novamente em execução; a existência de um adaptador não autoriza coleta por si só.

Para usar Chromium localmente:

```bash
npx playwright install chromium
```

No Docker, defina `INSTALL_CHROMIUM=true` antes de reconstruir a imagem. A imagem usa Debian e instala dependências de sistema e navegador somente quando solicitado. O modo Axios não precisa do navegador. O provedor opcional de WhatsApp não é iniciado nem conectado pelo Compose.

## Central de ofertas

Os cards apresentam somente campos disponíveis: origem, imagem autorizada, preço anterior **observado**, preço atual, condição de pagamento, parcelas/total quando informados, disponibilidade, avaliação, relevância e horário da verificação.

Use os filtros por loja, origem, categoria, preço, desconto, disponibilidade, período, histórico, publicação, favorito e presença de afiliado. A opção **Respeitar os filtros de cada loja** começa ativa; desmarque para consultar observações que ficaram fora dos critérios. Os filtros não são publicados como fatos do produto. Quando há uma única categoria configurada e a fonte não informa categoria, ela é aplicada como categoria de monitoramento escolhida pelo administrador.

“Editar divulgação” permite cadastrar o link de afiliado e personalizar a abertura antes de copiar o texto. O aviso de comissão acompanha qualquer link de afiliado. Sem esse link, a descrição usa o link original e informa a ausência de afiliado na interface. Uma mudança na divulgação exige revisão manual da fila correspondente; favoritos não mudam a modalidade da fila.

Download de imagem exige autorização de uso **e** permissão de download da loja; o botão e o endpoint verificam essa permissão. O arquivo é limitado a 5 MB, formatos raster permitidos, hosts de CDN conhecidos e acesso autorizado. Ele passa temporariamente pela memória do servidor e não é salvo no Supabase. O adaptador Amazon não disponibiliza download de imagens.

“Marcar como publicada” exige confirmação explícita de que a oferta já foi divulgada manualmente. Não envia mensagens. Favoritar é reversível; descartar esconde a oferta e impede envio. Se uma oferta derivada for excluída pela tela antiga, a descoberta correspondente também fica descartada, para evitar reaparecimento automático na fila.

## Preços, histórico e relevância

Todo preço deste contrato é em **BRL**. Valores desconhecidos permanecem nulos. À vista, total parcelado e mínimo entre variantes são campos e condições diferentes. Não se presume parcelamento sem juros, preço à vista ou número de parcelas.

O histórico registra a primeira observação e novas alterações a partir de **0,5% do último valor registrado**, ou mudança de condição de pagamento. Pequenas variações acumuladas são comparadas com a última observação persistida, não só com a última consulta.

O desconto confiável utiliza a mediana de observações anteriores dos últimos 30 dias, na mesma condição, com ao menos duas observações e histórico iniciado há pelo menos 24 horas. O preço riscado da loja pode ser capturado como referência declarada, mas não é usado como prova de desconto. Sem histórico suficiente, o desconto aparece indisponível, e filtros de desconto mínimo positivo não são satisfeitos.

Comparações exigem **GTIN com dígito verificador válido**, outra loja, disponibilidade confirmada e verificação nas últimas 24 horas. Só são comparadas condições identificadas: à vista com à vista; parcelado com parcelado e mesmo número de parcelas. Preço de condição desconhecida ou mínimo de variantes não recebe pontuação de comparação. Não há aproximação por nome de produto.

Pontuação máxima de 100:

| Fator | Máximo | Critério |
| --- | ---: | --- |
| Histórico | 35 | Desconto observado, chegando ao teto em 40% |
| Outras lojas | 20 | Vantagem de preço comprovável, chegando ao teto em 20% |
| Avaliação | 10 | Avaliação real normalizada de 0 a 5 |
| Disponibilidade | 15 | Somente disponibilidade positiva explícita |
| Categoria | 10 | Correspondência com categoria monitorada |
| Atualidade | 10 | Decai ao longo de 48 horas desde a verificação |

Fatores desconhecidos recebem zero; não são substituídos por avaliações ou descontos fictícios. Os componentes ficam acessíveis em “Histórico e comparação”. A pontuação é um critério de priorização, não uma garantia de economia ou qualidade.

## Envio automático opcional para canais

Somente descobertas `official_api` de lojas elegíveis podem entrar no modo automático. A origem é imutável no banco e a fila possui uma segunda verificação da procedência. Feeds e importações manuais continuam manuais mesmo quando a loja também oferece API.

O worker aplica: autorização de coleta, permissão separada de publicação, filtros da loja, janela/intervalo/limite diário de São Paulo, link retornado e validado pela API, disponibilidade confirmada e preço exato. Antes de enviar, faz outra consulta oficial. Se o preço ou estoque mudarem, o item retorna para revisão manual. Nunca troca um link manual por um link de afiliado fabricado.

O adaptador opcional usa Evolution API com endpoints verificáveis no código do provedor. Para habilitar, o operador deve primeiro validar a **release instalada**, a conta administradora, o canal `@newsletter` e o envio de texto. Não configure grupo `@g.us`. Preencha no servidor:

```dotenv
EVOLUTION_API_URL=https://SEU-PROVEDOR
EVOLUTION_API_KEY=SUA_CHAVE_PRIVADA
EVOLUTION_INSTANCE=SUA_INSTANCIA
WHATSAPP_CHANNEL_JID=ID_DO_CANAL@newsletter
WHATSAPP_CHANNEL_VERIFIED=true
# Somente após validar também imagens nessa release/canal:
WHATSAPP_CHANNEL_MEDIA_VERIFIED=false
```

`WHATSAPP_CHANNEL_VERIFIED` é uma declaração de validação operacional do administrador, não uma descoberta automática de privilégios feita pelo sistema. A conexão é consultada antes do envio. O aplicativo não conecta contas nem publica mensagens de teste por conta própria.

O provedor é uma integração não oficial de WhatsApp Web. Pode sofrer mudanças de protocolo, limitações de canais e restrições à conta. Se não suportar o canal, mantenha `WHATSAPP_CHANNEL_VERIFIED=false` e use o modo manual. Imagens só são enviadas se a licença, o host da imagem e a validação específica de mídia permitirem; caso contrário, usa texto.

Aceite com ID e canal corretos é registrado como `provider_accepted`, sem afirmar entrega/leitura. Há até três tentativas para recusas explícitas; o intervalo cresce após falhas. Timeout, resposta ambígua, 429/5xx ou interrupção após início do envio voltam para **revisão manual**, sem repetição automática. Uma concessão transacional impede dois workers de enviar o mesmo item ao mesmo tempo. Não é possível prometer “exactly once” através de uma API externa sem idempotência: resultados incertos devem ser conferidos no canal pelo administrador.

## Feeds e importação manual

Feeds precisam de host HTTPS exato autorizado pelo operador no `.env`:

```dotenv
FEED_ALLOWED_HOSTS=feed-autorizado.exemplo.com
```

Contrato de feed JSON ou importação manual em lote (máximo de 50 produtos):

```json
[
  {
    "title": "Nome real do produto",
    "original_url": "https://www.pichau.com.br/link-real",
    "current_price": 199.9,
    "currency": "BRL",
    "price_basis": "cash",
    "cash_price": 199.9,
    "installment_total": null,
    "installment_count": null,
    "image_url": null,
    "available": null,
    "rating": null,
    "category": "Hardware",
    "affiliate_url": null
  }
]
```

O exemplo documenta o formato e não é importado como dado real. A origem é sempre definida pelo servidor: um lote manual não consegue se declarar API oficial, e `affiliate_verified` informado por um feed/importação é ignorado.

## Custos e operação

Há no máximo duas consultas externas gerenciadas concorrentes, serialização por host e intervalo mínimo de três segundos para páginas públicas, respeitando atrasos maiores do robots. São aplicados timeouts, limites de corpo, allowlists, resolução DNS pública e conexão ao IP validado para evitar acesso a redes privadas ou troca de DNS. APIs oficiais usam endpoints fixos e orçamento próprio com o mesmo limitador.

O worker verifica fontes vencidas a cada minuto e processa até quatro lojas por rodada. A execução usa concessão persistida por loja; não depende do painel aberto. Os limites por produto e frequência são administráveis. Robots e tokens são armazenados em caches limitados; o preço destinado à publicação é consultado novamente, sem reaproveitar página em cache como verificação recente.

O job diário limpa coletas após 14 dias, observações após 30 dias ou acima das últimas 120 por produto e descobertas antigas conforme a retenção da loja. Favoritos e descobertas vinculadas à fila não são apagados. Histórico e registros antigos de aceites seguem a retenção geral anterior. Para operação sem chave de serviço no processo, agende os RPCs de limpeza via SQL; a execução agendada dos coletores ainda requer o worker com credencial backend.

O rate limiter HTTP é local ao processo; para múltiplas réplicas, adicione armazenamento compartilhado de limites. As concessões do banco continuam evitando duplicidade de execução, mas a instalação inicial foi projetada para um servidor local.

## Fontes e limites da validação

- [Amazon Creators API: operações e pré-requisitos](https://affiliate-program.amazon.com/creatorsapi/docs/)
- [Amazon: autenticação LwA e chamadas HTTP](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/get-started/using-curl)
- [Amazon: SearchItems](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/search-items), [GetItems](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/get-items) e [OffersV2](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/resources/offersV2)
- [Portal oficial Shopee Open API](https://affiliate.shopee.com.br/open_api). O conteúdo específico exige acesso da conta; o contrato público usado deve ser conferido no portal autorizado. [Referência pública complementar de campos/assinatura](https://www.affiliateshopee.com.br/documentacao).
- [Mercado Livre: itens e buscas autorizados](https://developers.mercadolivre.com.br/pt_br/escolha-tipo-de-servico/itens-e-buscas)
- [Pichau robots](https://www.pichau.com.br/robots.txt), [KaBuM! robots](https://www.kabum.com.br/robots.txt), [Terabyte robots](https://www.terabyteshop.com.br/robots.txt)
- [Evolution: rotas de mensagem](https://github.com/EvolutionAPI/evolution-api/blob/main/src/api/routes/sendMessage.router.ts), [rotas de instância](https://github.com/EvolutionAPI/evolution-api/blob/main/src/api/routes/instance.router.ts) e [suporte e limitações de canais](https://github.com/evolution-foundation/evolution-api/pull/2296)

Testes locais executam o banco e usam fixtures identificadas para contratos externos e interfaces. **Não foram fornecidas credenciais de APIs nem conta/canal administrado para validar acesso e envio reais.** Nenhuma coleta de páginas de produtos ou publicação externa foi iniciada nesta entrega; a consulta de viabilidade limitou-se a documentação e robots.
