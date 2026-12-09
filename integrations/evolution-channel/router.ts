import { Router, type RequestHandler } from 'express';
import sharp from 'sharp';

interface ChannelSocket {
  newsletterMetadata(type: 'invite' | 'jid', key: string): Promise<any>;
  sendMessage(jid: string, message: { text: string; linkPreview: null } | { image: Buffer; caption: string; mimetype: 'image/jpeg' }): Promise<any>;
}
export function createVorkaChannelRouter(
  guards: RequestHandler[],
  socketFor: (instance: string) => ChannelSocket | undefined,
  settings = {
    instance: process.env.VORKA_CHANNEL_INSTANCE || 'vorka-promo',
    invite: process.env.VORKA_CHANNEL_INVITE || '',
  },
) {
  const router = Router();
  const failure = (code: string, details: Record<string, unknown> = {}) =>
    Object.assign(new Error('Channel resolution failed'), { channelCode: code, channelDetails: details });
  const channelJid = (value: unknown) => {
    const id = String(value || '');
    return /^\d+@newsletter$/.test(id) ? id : /^\d+$/.test(id) ? `${id}@newsletter` : '';
  };
  async function resolve(instance: string) {
    if (instance !== settings.instance || !/^[a-zA-Z0-9]{10,80}$/.test(settings.invite))
      throw failure('CHANNEL_NOT_CONFIGURED');
    const socket = socketFor(instance);
    if (!socket?.newsletterMetadata) throw failure('SOCKET_METADATA_UNAVAILABLE');
    let timer: ReturnType<typeof setTimeout>;
    const readMetadata = async () => {
      const initial = await socket.newsletterMetadata('invite', settings.invite);
      const id = channelJid(initial?.id);
      // O convite pode fornecer somente a visão pública. Consulte o mesmo JID
      // para obter os metadados da conta, sem alterar ou seguir o canal.
      if (id && !initial?.viewer_metadata?.role) {
        const accountView = await socket.newsletterMetadata('jid', id);
        if (channelJid(accountView?.id) !== id) throw failure('CHANNEL_ID_CHANGED');
        return accountView;
      }
      return initial;
    };
    const metadata: any = await Promise.race([
      readMetadata(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tempo de consulta excedido.')), 10000); }),
    ]).finally(() => clearTimeout(timer));
    const id = channelJid(metadata?.id);
    const role = String(metadata?.viewer_metadata?.role || '').toUpperCase();
    if (!id) throw failure('CHANNEL_ID_NOT_CONFIRMED', { metadata_keys: metadata && typeof metadata === 'object' ? Object.keys(metadata).slice(0,12) : [] });
    if (!['OWNER', 'ADMIN'].includes(role)) throw failure('CHANNEL_ADMIN_NOT_CONFIRMED', {
      role: /^[A-Z_]{1,30}$/.test(role) ? role : 'NOT_PROVIDED',
      metadata_keys: Object.keys(metadata).slice(0,12),
      viewer_metadata_keys: metadata.viewer_metadata && typeof metadata.viewer_metadata === 'object' ? Object.keys(metadata.viewer_metadata).slice(0,12) : [],
    });
    const rawName = metadata?.thread_metadata?.name?.text || metadata?.name;
    const rawFollowers = metadata?.thread_metadata?.subscribers_count ?? metadata?.subscribers;
    const parsed = typeof rawFollowers === 'number' || /^\d+$/.test(rawFollowers ?? '') ? Number(rawFollowers) : NaN;
    const followers = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    return { socket, id, role, name: typeof rawName === 'string' ? rawName.slice(0,200) : null, followers };
  }
  router.post('/resolve/:instanceName', ...guards, async (req, res) => {
    try {
      const { id, name, role, followers } = await resolve(String(req.params.instanceName));
      return res.json({ id, name, role, followers, adapter: 'vorka-channel-v1', media: true, media_types: ['image/jpeg'] });
    } catch (error: any) { return res.status(422).json({
      error: 'Não foi possível confirmar o canal e a permissão de administrador. Nenhuma mensagem enviada.',
      code: error?.channelCode || 'WHATSAPP_METADATA_QUERY_FAILED',
      ...(error?.channelDetails || {}),
    }); }
  });
  router.post('/sendText/:instanceName', ...guards, async (req, res) => {
    const { number, text } = req.body || {};
    if (typeof number !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 15000)
      return res.status(422).json({ error: 'Mensagem inválida.' });
    let target: Awaited<ReturnType<typeof resolve>>;
    try { target = await resolve(String(req.params.instanceName)); }
    catch { return res.status(422).json({ error: 'Canal não validado ou conta sem permissão. Nenhuma mensagem enviada.' }); }
    if (number !== target.id) return res.status(422).json({ error: 'Destino diferente do único canal configurado.' });
    if (req.aborted || res.destroyed) return;
    try {
      const result = await target.socket.sendMessage(target.id, { text, linkPreview: null });
      if (!result?.key?.id || result.key.remoteJid !== target.id)
        return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' });
      return res.status(201).json({ key: { id: result.key.id, remoteJid: target.id }, status: 'provider_accepted' });
    } catch { return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' }); }
  });
  router.post(['/sendImage/:instanceName', '/validateImage/:instanceName'], ...guards, async (req, res) => {
    const { number, imageBase64 } = req.body || {};
    const validateOnly = req.path.startsWith('/validateImage/');
    const caption = req.body?.caption ?? '';
    const maxBytes = 5 * 1024 * 1024;
    if (typeof number !== 'string' || typeof imageBase64 !== 'string' || !imageBase64 ||
      imageBase64.length > Math.ceil(maxBytes / 3) * 4 || typeof caption !== 'string' ||
      caption.length > 15000 || (!validateOnly && !caption.trim()))
      return res.status(422).json({ error: 'Foto ou legenda inválida. Nenhuma mensagem enviada.' });
    let image: Buffer;
    try {
      const bytes = Buffer.from(imageBase64, 'base64');
      if (!bytes.length || bytes.length > maxBytes || bytes.toString('base64') !== imageBase64 ||
        bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error();
      image = await sharp(bytes, { limitInputPixels: 20000000, failOn: 'warning' }).rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 }).toBuffer();
      if (image.length > maxBytes) throw new Error();
    } catch { return res.status(422).json({ error: 'A foto está inválida ou excede os limites. Nenhuma mensagem enviada.' }); }
    let target: Awaited<ReturnType<typeof resolve>>;
    try { target = await resolve(String(req.params.instanceName)); }
    catch { return res.status(422).json({ error: 'Canal não validado ou conta sem permissão. Nenhuma mensagem enviada.' }); }
    if (number !== target.id) return res.status(422).json({ error: 'Destino diferente do único canal configurado.' });
    if (req.aborted || res.destroyed) return;
    if (validateOnly) return res.json({ valid: true, bytes: image.length, mime_type: 'image/jpeg', channel: target.id, sent: false });
    try {
      const result = await target.socket.sendMessage(target.id, { image, caption, mimetype: 'image/jpeg' });
      if (!result?.key?.id || result.key.remoteJid !== target.id)
        return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' });
      return res.status(201).json({ key: { id: result.key.id, remoteJid: target.id }, status: 'provider_accepted', image: true });
    } catch { return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' }); }
  });
  return router;
}
