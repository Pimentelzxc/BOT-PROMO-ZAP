# Operação do Vorka Promo

O painel e a API são executados pelo Docker. As preferências deste guia, o grupo de entrada e os relatórios importados ficam no volume `vorka-state`. Inclua esse volume no seu backup. Use as migrations já existentes do Supabase para ofertas, histórico, cliques e publicação.

## Coleta e afiliação

- Em **Lojas e automação**, selecione **API oficial**, preencha as credenciais e clique em **Conectar e coletar**. A primeira coleta roda na hora. O backend agenda as próximas conforme o intervalo quando possui `SUPABASE_SERVICE_ROLE_KEY`. A autorização de envio continua no **Diagnóstico**.
- No Mercado Livre, a captura `createLink` de **Afiliados** usa sua própria sessão para gerar os links. Uma sessão válida permite preparar produtos específicos. Buscar o catálogo em segundo plano requer uma fonte autorizada, como a API de vendedor ou um feed autorizado.
- Na Amazon, salve o **ID de associado** em **Afiliados**. Ao selecionar um produto da Amazon Brasil na Caixa de entrada, o Vorka gera seu link com a tag. Para pesquisar o catálogo e consultar preço pela API, cadastre as credenciais da Creators API em **Lojas e automação**. Consulte a [documentação da Creators API](https://associados.amazon.com.br/creatorsapi/docs/en-us/get-started/using-curl).

## Caixa de entrada e postagem

1. Abra **Caixa de entrada → Criar grupo de entrada**. A Evolution precisa estar conectada e com persistência de mensagens ativa. Se preferir, cole diretamente um link de produto no mesmo painel.
2. No WhatsApp conectado, envie ou encaminhe um produto ao grupo de entrada. O painel lê os links das suas próprias mensagens desse grupo e mostra até 40 links recentes.
3. Clique em **Preparar oferta**. O Vorka abre seu editor com o produto e o link de afiliado quando a integração consegue gerá-lo. Se um link curto levar a uma página intermediária, abra o produto na loja e use seu endereço completo.
4. Confira título, preço, estoque, imagem e afiliação. Em **Salvar e conferir envio**, a fila abre a prévia. Revise o destino, escolha se vai enviar a foto e confirme. O modo de teste mostra a simulação sem enviar mensagem.

O copyright do material encaminhado e a permissão de uso das fotos continuam associados às fontes originais. O rascunho aproveita o link e usa seus próprios modelos. A foto do produto depende da fonte e das permissões configuradas.

**Canal de publicação** controla lojas, categorias, desconto mínimo baseado no histórico e preço máximo. **Horário e limites** controla dias, horas, intervalo e limite diário. O WhatsApp mostra a conexão, a última postagem, o total do dia e os seguidores do canal quando a Evolution informa esse dado. A V1 usa uma conta e um canal de saída.

## Métricas e site

- **Métricas** mostra publicações e cliques rastreados pelo Vorka. **Sincronizar vendas da Shopee** lê pedidos concluídos pela Open API para até 31 dias. As comissões nesse relatório são estimadas. Escolha períodos menores se a fonte exigir muitas páginas. Consulte a [plataforma de afiliados da Shopee](https://help.shopee.com.br/portal/10/article/127648-Conhe%C3%A7a-a-Plataforma-de-Criadores-e-Afiliados-da-Shopee).
- Para os demais programas, importe CSV separado por ponto e vírgula com o cabeçalho `data;loja;referencia;produto;valor;comissao`. Use data `AAAA-MM-DD`, referência única por venda e até 100 registros por arquivo. A reimportação da mesma referência atualiza os dados. A Shopee admite importação CSV para datas sem vendas sincronizadas.
- **Marca e mensagens** configura cor, nome, logo e modelos de divulgação. **Imagens** gera PNG quadrado para cupons, com processamento no navegador. Logos externos podem exigir liberação de CORS do servidor da imagem.
- **Site de ofertas** publica as últimas 60 ofertas que constam no histórico de publicações, com busca, filtros por loja e cupons. Ative a vitrine para usar o link `/#vitrine/<nome>`. Habilite imagens apenas quando as permissões permitem compartilhá-las no site. Se o frontend estiver na Vercel, a vitrine precisa alcançar a URL pública do backend configurada no deploy.
