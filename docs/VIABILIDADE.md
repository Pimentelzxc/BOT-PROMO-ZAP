# Viabilidade das integrações

Análise anterior à implementação do MVP, consultada em **6 de dezembro de 2026**. Os links abaixo são fontes externas de referência técnica; não concedem autorização de acesso às contas do usuário.

## Mercado Livre

A documentação oficial descreve a consulta individual de anúncio com `GET /items/{ITEM_ID}` e cabeçalho Bearer. A disponibilidade depende das permissões e das políticas da aplicação. O adaptador usa essa consulta individual e responde com uma orientação de preenchimento manual em caso de recusa, sem contornar bloqueios.

Não há garantia de preço original, avaliação, cupom ou quantidade exata na resposta. Campos ausentes permanecem ausentes. O cadastro exige que o administrador verifique preço e disponibilidade. A geração do link de afiliado é manual; consultar um produto não concede acesso ao programa de afiliados.

IDs de catálogo e IDs de anúncio não são intercambiáveis. Links curtos não são seguidos. Consultas múltiplas tiveram mudanças documentadas; o MVP não usa endpoints de busca ou multiget antigos.

Fontes:

- [Mercado Livre: detalhes de produto e consulta autenticada](https://developers.mercadolivre.com.br/devcenter/publicacao-de-produtos)
- [Mercado Livre: itens e buscas e mudanças em endpoints](https://developers.mercadolivre.com.br/pt_br/escolha-tipo-de-servico/itens-e-buscas)

## Canais do WhatsApp: Baileys e Evolution API

O destino solicitado é um canal `@newsletter` da aba Atualizações. Um grupo não atende ao requisito.

O repositório da Evolution API registra a incorporação do PR **#2296** no branch `develop` em 11/12/2025. Ele acrescenta suporte inicial a `@newsletter` e declara limitações de metadados, sincronização, exclusões e detecção de canais. Um merge em `develop` não demonstra que qualquer release instalada, conta ou tipo de mídia funcionará.

O projeto Baileys registra, por exemplo, a issue **#2345**, aberta em fevereiro de 2026, sobre falha no envio de imagens/vídeos para newsletters. Isso demonstra a necessidade de validar uma versão específica, a conta administradora e o envio de mídia antes de habilitar automação; não significa que todos os canais ou versões falham.

**Decisão da Etapa 1:** nenhuma biblioteca de WhatsApp foi instalada nem invocada. Publicação manual com texto, link rastreável e acesso à imagem. Não há QR Code falso, indicador de conexão fictício ou endpoint inventado.

Para a Etapa 2, fixe uma release/commit, valide leitura/seleção do canal administrado, texto e imagem, aceite/erro de envio, reconexão e limites. Só depois ative o worker. Não substitua canais por grupos. Mantenha a alternativa manual quando a capacidade não for confiável.

Baileys e a modalidade Baileys da Evolution são integrações não oficiais com o WhatsApp Web. Mudanças de protocolo podem interromper o serviço; uso e automação podem gerar restrições à conta. QR Code, credenciais de sessão e tokens devem permanecer protegidos, e nenhum envio pode iniciar sem autorização administrativa.

Fontes:

- [Evolution API: PR #2296, suporte e limitações de canais](https://github.com/evolution-foundation/evolution-api/pull/2296)
- [Baileys: issue #2345, falhas de mídia em newsletters](https://github.com/WhiskeySockets/Baileys/issues/2345)
- [Repositório oficial Baileys](https://github.com/WhiskeySockets/Baileys)

## Outros marketplaces

Shopee, Amazon, AliExpress, Magalu e KaBuM! estão disponíveis como origens de cadastro manual. A inclusão no catálogo não significa acesso à API ou aprovação de afiliado. Implementações futuras dependem das APIs e programas oficiais, permissões, condições de uso e cotas vigentes de cada plataforma. Não foram adicionados adaptadores que simulem respostas.

## Supabase e custos

O MVP usa Auth, PostgreSQL e Data API, com JWT do próprio usuário nas consultas para preservar RLS. A chave pública é exposta somente para o cliente Auth. Credenciais de marketplace são criptografadas no backend. O job opcional de retenção usa chave de serviço exclusivamente no servidor.

São armazenadas URLs de imagens; cliques são agregados por dia. A paginação limita listagens a 12 registros e o histórico recente a 10 atividades. A retenção elimina registros antigos; nenhuma regra presume que o plano gratuito será ilimitado ou sempre terá as mesmas cotas.

Fontes:

- [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase: chaves de API](https://supabase.com/docs/guides/api/api-keys)

## Limite do que foi comprovado

Documentação e testes locais sustentam a arquitetura e as regras do MVP. Não comprovam uma conta conectada ao Mercado Livre, execução em um projeto Supabase remoto ou publicação em um canal real. Essas verificações exigem credenciais e uma conta administrada pelo usuário. A interface informa a situação real da instalação.
