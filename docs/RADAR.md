# VORKA RADAR

Na V1.0, aplique também a migration 004. O envio depende de diagnóstico, teste sem publicação e autorização central, além das permissões deste módulo. Consulte [o guia da V1](V1.md).

O módulo reutiliza ofertas descobertas, configurações das lojas, coletores, credenciais e fila. As páginas anteriores continuam disponíveis. Não há dados de demonstração em produção nem dependência de IA paga.

## Instalar

1. Faça backup do banco e execute **somente** `supabase/migrations/202612060003_radar.sql` se 001 e 002 já estiverem aplicadas. Em uma instalação nova, aplique 001 → 002 → 003. Não reaplique migrations antigas.
2. Execute `npm ci` e reinicie o servidor com `npm run dev`, ou reconstrua o Compose.
3. Configure Supabase e administradores conforme o README. Preserve a chave de criptografia existente: as credenciais já salvas dependem dela.
4. Em **Lojas e automação**, habilite apenas fontes autorizadas. Coleta e publicação têm permissões separadas. Criar um monitor não concede autorização de acesso à loja.
5. Abra **Radar de Preços** (`/#radar`) e cadastre nome, palavras-chave, especificações, exclusões, condição, lojas e alvo. Intervalo inicial: 30 minutos.
6. **Verificar agora** inicia uma execução no servidor, com resposta HTTP 202. Atualize o painel para acompanhar. O navegador pode ser fechado. Monitor pausado não executa buscas.
7. Para execução contínua, configure `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAILS` e `RADAR_WORKER_ENABLED=true`. Reinicie o servidor. O status do painel indica habilitação do worker, não comprova sucesso nas lojas.

```powershell
docker compose --env-file .env config --quiet
docker compose up --build -d
docker compose logs -f api
```

O painel usa `http://localhost:8080` no Compose ou `http://localhost:5173` em desenvolvimento. `RADAR_BATCH_SIZE=2` define monitores por rodada de um minuto (máximo 4). A rede compartilha limite global de duas consultas, serialização por host e cache. Concessões no banco impedem execução simultânea do mesmo monitor; uma concessão interrompida expira em 15 minutos.

O intervalo efetivo é o maior entre monitor e loja. Cada loja mantém sua janela; uma fonte lenta não adia as demais. Execução manual também respeita janela, cooldown e permissão. Resultados reutilizados preservam o timestamp original. A rodada avalia até 250 anúncios recentes por loja. Há no máximo 100 monitores por usuário.

`DISCOVERY_WORKER_ENABLED` continua independente, atendendo às buscas genéricas anteriores. Pode ficar desligado quando apenas o Radar é necessário. O Radar processa sua própria fila automática; nenhum worker depende do painel aberto.

## Integrações e limites reais

| Fonte | Adaptador implementado | Dependências e limites |
| --- | --- | --- |
| Amazon Brasil | Creators API: busca, OAuth e revalidação por ASIN; preço, condição, estoque e link retornados pela API | Credenciais elegíveis e acesso autorizado ao marketplace BR. Dados ausentes não são inventados. Imagens seguem condições da Amazon; download não habilitado. |
| Shopee | Affiliate Open API: `productOfferV2` assinada e consulta por IDs | Aplicativo afiliado aprovado. O contrato atual não comprova estoque nem condição. Monitores novo/usado recusam resultados sem condição confirmada; envio automático exige estoque validado. |
| Mercado Livre | API oficial para vendedor autorizado e anúncio específico; atributos e condição reais | Token e vendedor configurados. Não há busca global irrestrita nem geração implementada de afiliado. Link manual não vira link validado para envio automático. |
| Pichau, KaBuM!, Terabyte | Axios/Cheerio ou Playwright, JSON-LD Product e links públicos reconhecidos | Autorização registrada, robots permissivo e dados estruturados suficientes. CAPTCHA, bloqueio ou robots indisponível interrompem a coleta. Sem seletores inventados ou acesso privado. Condição só quando explícita. |
| Feed | Importador JSON autorizado existente, incluindo metadados do Radar | Host HTTPS em `FEED_ALLOWED_HOSTS`, autorização e contrato compatível. Sempre divulgação manual. |
| Manual | Formulário em Explorar Ofertas e JSON em lote | Administrador verifica dados, condição e pagamento. Alternativa para lojas sem coleta permitida. Sempre divulgação manual. |
| WhatsApp | Adaptador opcional Evolution existente para canal `@newsletter` | Suporte real da release/conta/canal, atestação e permissões. Aceite não comprova entrega. Pareamento ocorre no provedor. |
| Telegram | Bot API `sendMessage` e outbox com concessão | Token/chat no servidor, opção individual e worker ativos. Opcional. |

Coletores começam desativados. Adaptador disponível não significa conta conectada. Não foram fornecidas credenciais para validar consultas reais nesta entrega. A captura depende dos dados e permissões da fonte; não cobre necessariamente todo catálogo. Para credenciais, imagens e contratos, veja [AUTOMACAO.md](AUTOMACAO.md).

Referências oficiais: [Amazon SearchItems](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/operations/search-items), [condição Amazon](https://affiliate-program.amazon.com/creatorsapi/docs/en-us/api-reference/resources/offersV2), [Telegram sendMessage](https://core.telegram.org/bots/api#sendmessage), [Recharts LineChart](https://recharts.github.io/en-US/api/LineChart/).

## Correspondência e comparação

Todas as palavras-chave e especificações precisam estar comprovadas. A normalização considera acentos, espaços e unidades. Termos negativos, capacidade incompatível, variante GPU diferente, preço mínimo de variações e condição desconhecida impedem correspondência. Novo e usado não se misturam. Um nome amigável não vira exigência adicional quando há modelo/GTIN/MPN explícito.

A equivalência usa GTIN válido, marca + MPN ou marca + modelo + conjunto completo de especificações estruturadas. O fallback de modelo exige especificações comprovadas e indica confiança limitada. SKU e ID de anúncio são locais à loja. Ambiguidade mantém grupos separados. Confiança de identidade e de histórico são informações distintas.

PIX, à vista, parcelamento com quantidade de parcelas, condição do produto e cupom obrigatório têm chaves separadas. Cupom opcional não altera o preço principal; não se presume que foi aplicado. Modalidade desconhecida e parcelamento sem quantidade conhecida não recebem destaque comparativo. O mínimo considera todo grupo atual no banco, inclusive outras páginas, com estoque e verificação recente. Frete desconhecido não equivale a frete grátis.

O histórico tem uma assinatura dos identificadores e especificações observados. Reutilizar uma URL de produto 8 GB para 16 GB mantém séries distintas, mesmo após editar o monitor. Selecionar uma versão antiga desativa a comparação com variantes atuais de outras lojas.

Os identificadores visuais das lojas usam o favicon público, com monograma de fallback quando indisponível. O nome da loja permanece visível. Em cada monitor, **Ver execuções** mostra fonte, horário, resultado e motivo de bloqueio ou falha.

## Histórico e classificação

Recharts oferece 7/15/30/90 dias, tooltip, seleção de pagamento/versão e séries equivalentes. O gráfico usa o último preço verificado de cada dia. Dias sem coleta não recebem preços artificiais. A tabela mostra mínimo, máximo, estoque e contagem. A média pondera todas as verificações reais.

Detalhamento bruto registra mudança de pelo menos 0,5% ou alteração de estoque por padrão. O resumo diário contabiliza novas verificações, ignorando timestamp repetido. O limiar é configurável. Preço riscado não cria histórico nem desconto verificado.

Pesos iniciais: histórico 20, comparação 15, alvo 20, estoque 10, atualidade 10, compatibilidade 20, avaliação 5. Podem ser editados e precisam somar 100. Dados ausentes contribuem com zero; não se inflam os demais pesos. A atualidade cai ao longo de 24 horas mesmo sem coleta. Classificações seguem os limites 90/75/60/40.

Desconto verificado usa a média observada da mesma condição, com ao menos duas verificações anteriores distribuídas por um dia. Antes disso, a confiança é limitada e o desconto fica indisponível. Novo mínimo e preço anterior usam observações, nunca valor riscado.

## Alertas e divulgação

Os alertas surgem por transição: alvo, novo mínimo, queda significativa, retorno ao estoque, novo cupom, expiração com timestamp confirmado e episódio de falha. Condição mantida não repete notificação. Novo mínimo mais baixo ou novo cupom pode gerar outro evento. A primeira observação disponível não é retorno ao estoque. Dados antigos reutilizados não disparam oportunidades.

Em **Alertas**, marque como lido, arquive, restaure ou abra a oferta exata. Se a correspondência deixou de valer ou foi descartada, a central mostra ausência de resultado atual.

Cards oferecem cópia de divulgação/link, edição, afiliado manual, favorito, histórico, descarte, registro de publicação e download permitido. Sem afiliado, copiar divulgação abre o editor para cadastrar o link ou continuar com o original. Template personalizável omite campos ausentes, informa PIX/cupom obrigatório e inclui aviso de comissão. Registrar como publicado exige confirmação e não envia mensagens.

Publicação automática exige API elegível, permissões da loja, monitor e opção global, pontuação/desconto mínimos, afiliado validado, estoque/preço atuais, limite diário, intervalo e provedor habilitado. O worker revalida produto, pagamento e correspondência antes do envio; o banco repete as travas ao conceder a publicação. Alterações manuais exigem revisão. **Scraping, feed e cadastro manual nunca entram na publicação automática**, inclusive por chamada direta ao backend. Resultado incerto não é reenviado automaticamente.

### Telegram opcional

Preencha `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`, habilite `TELEGRAM_NOTIFICATIONS_ENABLED=true` e o worker. Reinicie e ative a opção do usuário em Configurar Radar. Inicie a conversa com o bot ou conceda acesso ao chat. O token permanece no servidor. A instalação usa um destino; cada administrador precisa aderir individualmente.

Apenas novos alertas criados com a opção ativa entram no outbox. Eventos com mais de 24 horas não são enviados. A concessão é atômica; timeout/interrupção/resposta ambígua permanecem incertos, sem repetição. Desligar Telegram não afeta alertas internos.

## Banco e consumo

Nove tabelas adicionais: `radar_monitors`, `radar_keywords`, `radar_matches`, `price_history`, `price_daily_summary`, `product_matches`, `radar_alerts`, `radar_settings`, `collector_logs`. `store_collectors` é uma **view security_invoker** sobre o cadastro de lojas existente; preserva RLS e evita duplicar credenciais/permissões. Relacionamentos compostos isolam donos. Manutenção e concessão de envio são restritas ao serviço.

Páginas paginadas, consultas em lote e histórico agregado. Retenções iniciais: bruto 30 dias, diário 90, alertas 30, logs 14. A limpeza roda às 03:15 de São Paulo com chave de serviço. Correspondências antigas sem histórico, favorito ou referência na fila também são limpas. Favoritos e referências de publicação são preservados. Reduzir retenção elimina dados antigos na próxima limpeza.

**Configurar Radar → Consultar consumo** mostra contagens do usuário e estimativa dos bytes das linhas de histórico bruto/diário. Não inclui índices, outros dados/usuários nem cota contratada. Para consumo total, consulte Supabase. Imagens permanecem URLs; downloads autorizados são temporários e não usam Storage.

## Verificação

Execute `npm run check`, `npm run test:e2e` e `npm run test:pwa`. Banco é testado com migrations reais em PGlite, RLS e usuários separados. HTTP/navegador usam fixtures identificadas, sem inserir demonstrações em produção, consultar lojas ou enviar mensagens. Após configurar contas, faça uma verificação permitida com produto real e confira variante, pagamento, timestamp e logs antes de habilitar publicação.
