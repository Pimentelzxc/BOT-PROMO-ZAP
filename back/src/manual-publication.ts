import { createClient } from '@supabase/supabase-js';
import type { Config } from './config.js';
import { AppError } from './domain.js';
import { dbCheck } from './db.js';
import { createPublisher } from './discovery/publisher.js';
import { preparePublicationImage } from './publication-image.js';
import {
  currentStopEpoch, locallyStopped, publicationSignal, releaseLocalStop, runtimeHash,
} from './operations/guard.js';

export function manualPublication(config: Config, dependencies = { prepareImage: preparePublicationImage }) {
  const db = config.serviceRoleKey && config.supabaseUrl
    ? createClient(config.supabaseUrl, config.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  const channel = config.discovery?.channelJid || '';
  const context = () => runtimeHash(config);
  const publisher = createPublisher(config);
  async function ready(owner: string) {
    if (!db) throw new AppError(503, 'Configure a chave de serviço no backend para enviar pelo botão.');
    dbCheck(await db.rpc('bind_v1_owner', { p_owner: owner }));
    const recovered = await db.rpc('recover_manual_publications', { p_owner: owner });
    if (recovered.error?.code === 'PGRST202')
      throw new AppError(503, 'Execute 202612070005_manual_publish.sql no Supabase para habilitar o envio por clique.');
    dbCheck(recovered);
    return db;
  }
  async function policy(owner: string) {
    const service = await ready(owner);
    return dbCheck(await service.rpc('manual_publication_policy', {
      p_owner: owner, p_context: context(), p_channel: channel,
    })) as { live: boolean; test_mode: boolean; emergency_stopped: boolean; revision: number };
  }
  return {
    async status(owner: string) {
      try {
        const state = await policy(owner);
        return { available: true, ...state, live: state.live && !locallyStopped(config),
          configured: publisher.enabled, channel: channel || null,
          instance: config.discovery?.evolutionInstance || null,
          local_stopped: locallyStopped(config), media_supported: Boolean(config.discovery?.mediaVerified && config.discovery?.channelAdapter === 'vorka-v1') };
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 503) throw error;
        return { available: false, live: false, test_mode: true, configured: publisher.enabled,
          channel: channel || null, instance: config.discovery?.evolutionInstance || null,
          revision: 0, message: error.message, media_supported: false };
      }
    },
    async authorize(owner: string, revision: number) {
      const service = await ready(owner);
      if (!publisher.enabled) throw new AppError(422, 'Configure e valide o único canal no servidor antes de ativar o envio.');
      const epoch = currentStopEpoch();
      dbCheck(await service.rpc('authorize_manual_publication', {
        p_owner: owner, p_context: context(), p_channel: channel, p_revision: revision, p_confirmed: true,
      }));
      try { releaseLocalStop(config, epoch); }
      catch {
        await service.rpc('v1_control', { p_owner: owner, p_action: 'stop' });
        throw new AppError(409, 'Parada de emergência durante a ativação. Atualize e revise novamente.');
      }
      return { message: 'Envio por clique autorizado. A automação não foi ativada.' };
    },
    async send(owner: string, queueId: string, snapshot: { offerId: string; updatedAt: string; message: string; context: string; channel: string; imageUrl?: string | null }, dryRun: boolean, includeImage = true) {
      const service = await ready(owner);
      if (snapshot.channel !== channel || snapshot.context !== context())
        throw new AppError(422, 'O canal ou a configuração mudou. Prepare a publicação novamente.');
      const queue = dbCheck(await service.from('publication_queue')
        .select('id,offer_id,status,scheduled_at,publication_mode,manual_outcome,offers(id,updated_at,discovery_id,image_url)')
        .eq('id', queueId).eq('user_id', owner).maybeSingle()) as any;
      const offer = Array.isArray(queue?.offers) ? queue.offers[0] : queue?.offers;
      if (!queue || !offer || offer.id !== snapshot.offerId) throw new AppError(404, 'Oferta não encontrada.');
      if (offer.discovery_id || queue.publication_mode !== 'manual')
        throw new AppError(422, 'Este botão é exclusivo das ofertas cadastradas manualmente.');
      if (Date.parse(offer.updated_at) !== Date.parse(snapshot.updatedAt))
        throw new AppError(409, 'Oferta alterada. Prepare a publicação novamente.');
      if ((offer.image_url || null) !== (snapshot.imageUrl || null))
        throw new AppError(409, 'A foto mudou. Prepare a publicação novamente.');
      if (!['awaiting_approval', 'pending', 'scheduled', 'failed'].includes(queue.status) || queue.manual_outcome === 'uncertain')
        throw new AppError(409, 'Publicação concluída, em andamento ou com resultado incerto. Confira o canal.');
      if (queue.scheduled_at && Date.parse(queue.scheduled_at) > Date.now())
        throw new AppError(422, 'Horário futuro. Libere a oferta antes de publicar agora.');
      const state = await policy(owner);
      const wantsImage = Boolean(includeImage && offer.image_url);
      if (wantsImage && (!config.discovery?.mediaVerified || config.discovery?.channelAdapter !== 'vorka-v1'))
        throw new AppError(422, 'Envio de foto ainda não habilitado. Configure o adaptador ou selecione enviar somente texto.');
      let image;
      if (wantsImage) {
        try { image = await dependencies.prepareImage(offer.image_url); }
        catch { throw new AppError(422, 'Não foi possível baixar ou validar a foto. Nenhuma mensagem enviada. Corrija a URL da imagem ou selecione enviar somente texto.'); }
      }
      if (dryRun || state.test_mode) return {
        kind: 'simulated', channel: channel || null, image_included: Boolean(image),
        message: image ? 'Foto e legenda validadas em simulação. Nenhuma mensagem enviada; a oferta continua na fila.' : 'Simulação concluída. Nenhuma mensagem enviada; a oferta continua na fila.',
      };
      if (!state.live || locallyStopped(config) || !publisher.enabled)
        throw new AppError(409, 'Envio por clique bloqueado. Confira WhatsApp, modo de teste e parada de emergência.');
      const claim = dbCheck(await service.rpc('claim_manual_publication', {
        p_owner: owner, p_id: queueId, p_context: context(), p_channel: channel, p_updated_at: snapshot.updatedAt,
      }));
      const sending = publicationSignal();
      const result = await publisher.send(snapshot.message, null, {
        image,
        signal: sending.signal,
        beforeSend: async () => !locallyStopped(config) && Boolean((await policy(owner)).live),
      }).finally(sending.release);
      try {
        dbCheck(await service.rpc('finish_manual_publication', {
          p_owner: owner, p_id: queueId, p_claim: claim, p_message: snapshot.message,
          p_provider_id: result.kind === 'accepted' ? result.messageId : null,
          p_error: result.kind === 'accepted' ? null : result.error, p_uncertain: result.kind === 'uncertain',
        }));
      } catch {
        throw new AppError(503, 'Não foi possível registrar o resultado. O provedor pode ter aceitado: confira o canal antes de tentar novamente.');
      }
      if (result.kind === 'rejected') throw new AppError(422, result.error);
      return result.kind === 'accepted'
        ? { kind: 'accepted', image_included: Boolean(image), message: image ? 'A Evolution aceitou a foto com a legenda para o canal configurado. Confira a publicação no WhatsApp.' : 'A Evolution aceitou o texto para o canal configurado. Confira a publicação no WhatsApp.' }
        : { kind: 'uncertain', message: result.error };
    },
  };
}
