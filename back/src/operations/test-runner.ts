import type { SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import { AppError } from '../domain.js';
import { dbCheck } from '../db.js';
import { autoBlockReasons, promotionalDescription } from '../discovery/domain.js';
import { credentialsFor, ingest } from '../discovery/service.js';
import { revalidateOfficial } from '../discovery/official.js';
import { defaultRadarSettings, matchProduct, paymentKey } from '../radar/domain.js';
import { hydrateMonitor, radarMessageFor } from '../radar/evaluate.js';
import { runRadarMonitor } from '../radar/worker.js';
import { runtimeHash } from './guard.js';
import { checkWhatsApp, storeContexts } from './diagnostics.js';
export async function runAutomationTest(
  db: SupabaseClient,
  config: Config,
  owner: string,
  run: any,
) {
  const steps: any[] = [];
  let preview: string | null = null;
  let status = 'passed';
  async function step(
    key: string,
    label: string,
    execute: () => Promise<{ detail: string; [key: string]: any }>,
  ) {
    const start = performance.now();
    try {
      const value = await execute();
      steps.push({
        key,
        label,
        status: 'passed',
        response_ms: Math.round(performance.now() - start),
        ...value,
      });
    } catch (error) {
      steps.push({
        key,
        label,
        status: 'blocked',
        response_ms: Math.round(performance.now() - start),
        detail:
          error instanceof AppError
            ? error.message
            : 'A etapa não concluiu. Confira conexão, contrato e permissões.',
      });
      throw error;
    }
    dbCheck(
      await db
        .from('automation_test_runs')
        .update({ steps })
        .eq('id', run.id)
        .eq('run_token', run.run_token)
        .eq('status', 'running'),
    );
  }
  try {
    const context = (await storeContexts(db, owner)).find(
      (row) => row.store_slug === run.store_slug,
    );
    const row = dbCheck(
      await db
        .from('radar_monitors')
        .select('*,radar_keywords(kind,term)')
        .eq('id', run.monitor_id)
        .eq('user_id', owner)
        .maybeSingle(),
    );
    if (!row) throw new AppError(404, 'Monitor não encontrado.');
    const monitor = hydrateMonitor(row);
    const source = dbCheck(
      await db
        .from('store_settings')
        .select('*')
        .eq('user_id', owner)
        .eq('store_slug', run.store_slug)
        .maybeSingle(),
    );
    await step('configuration', 'Configuração e autorização de coleta', async () => {
      if (
        !source?.collection_enabled ||
        !source.collection_authorized ||
        !monitor.active ||
        !monitor.stores.includes(run.store_slug) ||
        ['disabled', 'manual'].includes(source.mode)
      )
        throw new AppError(422, 'Selecione monitor ativo e uma fonte com coleta autorizada.');
      return {
        detail: 'Modo de teste: o controle de envio real permanece desativado.',
        context_hash: runtimeHash(config),
        store_hash: context?.context_hash,
        store: run.store_slug,
      };
    });
    await step('collection', 'Busca e coleta', async () => {
      const result = await runRadarMonitor(db, { ...monitor, stores: [run.store_slug] }, config, {
        dryRun: true,
      });
      if (!result.compatible_count)
        throw new AppError(
          422,
          'A coleta não produziu correspondências. Consulte as execuções do monitor e o diagnóstico da loja.',
        );
      return {
        detail: `${result.compatible_count} correspondências no lote local; janelas e cache respeitados. Os dados reais de preços e alertas internos são atualizados.`,
      };
    });
    let candidate: any;
    let match: any;
    await step('matching', 'Produto, variante e condição', async () => {
      const results = dbCheck(
        await db
          .from('radar_results')
          .select('*')
          .eq('monitor_id', monitor.id)
          .eq('store_slug', run.store_slug)
          .eq('current_match', true)
          .eq('discarded', false)
          .order('current_score', { ascending: false })
          .limit(1),
      );
      match = results?.[0];
      candidate = match?.offer;
      if (!candidate || !matchProduct(monitor, candidate).compatible)
        throw new AppError(
          422,
          'Nenhum produto atual compatível. Confira especificações, condição e resultados da fonte.',
        );
      return { detail: `Correspondência confirmada: ${candidate.title}` };
    });
    await step('price', 'Preço e disponibilidade', async () => {
      if (
        candidate.available !== true ||
        Date.now() - Date.parse(candidate.last_checked_at) > 600000
      )
        throw new AppError(422, 'Estoque ou preço recente não confirmado.');
      if (candidate.source_kind === 'official_api') {
        const fresh = await revalidateOfficial(candidate, source, credentialsFor(source, config));
        if (
          fresh.current_price !== Number(candidate.current_price) ||
          fresh.available !== true ||
          paymentKey(fresh) !== paymentKey(candidate) ||
          !matchProduct(monitor, fresh).compatible
        )
          throw new AppError(
            422,
            'Dados mudaram na revalidação oficial. Revise o monitor e execute novamente.',
          );
        const items = await ingest(db, source, 'official_api', [fresh], owner, {
          radarManaged: true,
          enqueueRadar: false,
        });
        candidate = items.find((item) => item.id === candidate.id) || candidate;
        match = dbCheck(await db.from('radar_results').select('*').eq('id', match.id).single());
      }
      return {
        detail:
          'Preço exato, modalidade, condição e estoque conferidos; nenhuma referência riscada foi usada como histórico.',
      };
    });
    await step('affiliate', 'Link de afiliado', async () => {
      if (candidate.source_kind !== 'official_api')
        return {
          detail: candidate.affiliate_url
            ? 'Link manual disponível para divulgação revisada; não habilita envio automático.'
            : 'Sem afiliado. A divulgação manual utilizará o link original.',
        };
      if (!candidate.affiliate_url || !candidate.affiliate_verified)
        throw new AppError(
          422,
          'Não há afiliado validado pela API. Link manual serve para divulgação manual, não para ativar envio automático.',
        );
      return { detail: 'Link de afiliado retornado e validado pelo adaptador oficial.' };
    });
    await step('message', 'Gerar divulgação', async () => {
      const rendered = await radarMessageFor(db, match.id, owner);
      preview = rendered?.message || promotionalDescription(candidate);
      return {
        detail: 'Mensagem gerada com dados reais, condições de pagamento e aviso de afiliado.',
      };
    });
    await step('queue', 'Validar e simular fila', async () => {
      const reasons = autoBlockReasons(candidate, source, Date.now(), false, true);
      if (reasons.length) throw new AppError(422, reasons.join(' '));
      const settings = {
        ...defaultRadarSettings,
        ...(dbCheck(
          await db.from('radar_settings').select('*').eq('user_id', owner).maybeSingle(),
        ) || {}),
      };
      if (
        match.current_score < settings.min_publication_score ||
        (monitor.min_discount > 0 &&
          (match.verified_discount === null || match.verified_discount < monitor.min_discount))
      )
        throw new AppError(422, 'Pontuação ou desconto abaixo do mínimo configurado.');
      if (!dbCheck(await db.rpc('auto_window_open', { p_owner: owner })))
        throw new AppError(422, 'Fora da janela, intervalo ou limite diário de publicação.');
      const settingsRow = dbCheck(
        await db
          .from('radar_settings')
          .select('daily_publication_limit,publication_interval_minutes')
          .eq('user_id', owner)
          .maybeSingle(),
      );
      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const pubs =
        dbCheck(
          await db
            .from('all_publications')
            .select('published_at')
            .eq('user_id', owner)
            .gte('published_at', new Date(`${today}T00:00:00-03:00`).toISOString())
            .order('published_at', { ascending: false })
            .limit(101),
        ) || [];
      if (
        pubs.length >= (settingsRow?.daily_publication_limit || 10) ||
        (pubs[0] &&
          Date.parse(pubs[0].published_at) >
            Date.now() - (settingsRow?.publication_interval_minutes || 30) * 60000)
      )
        throw new AppError(422, 'Intervalo ou limite diário do Radar atingido.');
      return {
        detail:
          'Candidato elegível para a fila simulada. Nenhum item foi criado na fila real nem marcado como publicado.',
      };
    });
    await step('whatsapp', 'Preparar WhatsApp sem enviar', async () => ({
      detail: await checkWhatsApp(config),
    }));
    steps.push({
      key: 'send',
      label: 'Simulação do envio',
      status: 'passed',
      response_ms: 0,
      detail: 'Nenhuma chamada a sendText/sendMedia. Nenhum aceite ou entrega foi registrado.',
    });
  } catch (error) {
    status = error instanceof AppError ? 'blocked' : 'failed';
    if (!steps.length)
      steps.push({
        key: 'configuration',
        label: 'Preparação',
        status: 'blocked',
        detail: error instanceof AppError ? error.message : 'Não foi possível preparar o teste.',
      });
  }
  const order = [
    'configuration',
    'collection',
    'matching',
    'price',
    'affiliate',
    'message',
    'queue',
    'whatsapp',
    'send',
  ];
  const labels: Record<string, string> = {
    configuration: 'Configuração',
    collection: 'Busca e coleta',
    matching: 'Produto e variante',
    price: 'Preço e disponibilidade',
    affiliate: 'Link de afiliado',
    message: 'Gerar divulgação',
    queue: 'Fila simulada',
    whatsapp: 'Verificar WhatsApp',
    send: 'Simulação do envio',
  };
  for (const key of order)
    if (!steps.some((step) => step.key === key))
      steps.push({
        key,
        label: labels[key],
        status: 'skipped',
        detail: 'Etapa anterior não validada; esta etapa não foi executada.',
      });
  dbCheck(
    await db
      .from('automation_test_runs')
      .update({ status, steps, preview, finished_at: new Date().toISOString() })
      .eq('id', run.id)
      .eq('run_token', run.run_token)
      .eq('status', 'running'),
  );
}
