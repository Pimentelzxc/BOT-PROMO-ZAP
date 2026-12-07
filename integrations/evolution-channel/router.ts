import { Router, type RequestHandler } from 'express';

interface ChannelSocket {
  newsletterMetadata(type: 'invite', key: string): Promise<any>;
  sendMessage(jid: string, message: { text: string; linkPreview: null }): Promise<any>;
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
  async function resolve(instance: string) {
    if (instance !== settings.instance || !/^[a-zA-Z0-9]{10,80}$/.test(settings.invite))
      throw new Error('Canal ou instância não configurados para este adaptador.');
    const socket = socketFor(instance);
    if (!socket?.newsletterMetadata) throw new Error('Instância sem suporte a metadados de canal.');
    let timer: ReturnType<typeof setTimeout>;
    const metadata: any = await Promise.race([
      socket.newsletterMetadata('invite', settings.invite),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tempo de consulta excedido.')), 10000); }),
    ]).finally(() => clearTimeout(timer));
    const rawId = String(metadata?.id || '');
    const id = /^\d+@newsletter$/.test(rawId) ? rawId : /^\d+$/.test(rawId) ? `${rawId}@newsletter` : '';
    const role = String(metadata?.viewer_metadata?.role || '').toUpperCase();
    if (!id || !['OWNER', 'ADMIN'].includes(role)) throw new Error('O WhatsApp não confirmou um canal administrado pela conta conectada.');
    const rawName = metadata?.thread_metadata?.name?.text || metadata?.name;
    return { socket, id, role, name: typeof rawName === 'string' ? rawName.slice(0,200) : null };
  }
  router.post('/resolve/:instanceName', ...guards, async (req, res) => {
    try {
      const { id, name, role } = await resolve(String(req.params.instanceName));
      return res.json({ id, name, role, adapter: 'vorka-channel-v1', media: false });
    } catch { return res.status(422).json({ error: 'Não foi possível confirmar o canal e a permissão de administrador. Nenhuma mensagem enviada.' }); }
  });
  router.post('/sendText/:instanceName', ...guards, async (req, res) => {
    const { number, text } = req.body || {};
    if (typeof number !== 'string' || typeof text !== 'string' || !text.trim() || text.length > 15000)
      return res.status(422).json({ error: 'Mensagem inválida.' });
    let target: Awaited<ReturnType<typeof resolve>>;
    try { target = await resolve(String(req.params.instanceName)); }
    catch { return res.status(422).json({ error: 'Canal não validado ou conta sem permissão. Nenhuma mensagem enviada.' }); }
    if (number !== target.id) return res.status(422).json({ error: 'Destino diferente do único canal configurado.' });
    try {
      const result = await target.socket.sendMessage(target.id, { text, linkPreview: null });
      if (!result?.key?.id || result.key.remoteJid !== target.id)
        return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' });
      return res.status(201).json({ key: { id: result.key.id, remoteJid: target.id }, status: 'provider_accepted' });
    } catch { return res.status(502).json({ error: 'Resultado incerto. Verifique o canal antes de tentar novamente.' }); }
  });
  return router;
}
