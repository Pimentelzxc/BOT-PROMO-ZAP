import type { Config } from '../config.js';
export type SendResult =
  { kind: 'accepted'; messageId: string } | { kind: 'rejected' | 'uncertain'; error: string };
export interface ChannelPublisher {
  enabled: boolean;
  send(
    message: string,
    imageUrl?: string | null,
    permit?: { beforeSend: () => Promise<boolean>; signal?: AbortSignal },
  ): Promise<SendResult>;
}
export function createPublisher(config: Config): ChannelPublisher {
  const c = config.discovery;
  const enabled = Boolean(
    c?.channelVerified &&
    c?.evolutionUrl &&
    c?.evolutionKey &&
    /^[\w-]+$/.test(c?.evolutionInstance || '') &&
    /^\d+@newsletter$/.test(c?.channelJid || ''),
  );
  return {
    enabled,
    async send(message, imageUrl, permit) {
      if (!permit)
        return { kind: 'rejected', error: 'Envio exige autorização central da instalação.' };
      if (!enabled || !c)
        return {
          kind: 'rejected',
          error: 'Canal administrado não validado para envio. Modo manual disponível.',
        };
      const base = c.evolutionUrl.replace(/\/$/, '');
      try {
        const state = await fetch(
          `${base}/instance/connectionState/${encodeURIComponent(c.evolutionInstance)}`,
          {
            headers: { apikey: c.evolutionKey },
            signal: permit.signal
              ? AbortSignal.any([permit.signal, AbortSignal.timeout(10000)])
              : AbortSignal.timeout(10000),
            redirect: 'error',
          },
        );
        if (!state.ok || ((await state.json()) as any).instance?.state !== 'open')
          return { kind: 'rejected', error: 'Instância de WhatsApp não conectada.' };
      } catch {
        if (permit.signal?.aborted)
          return {
            kind: 'uncertain',
            error:
              'Publicação interrompida pelo controle central. Revise manualmente antes de tentar novamente.',
          };
        return { kind: 'rejected', error: 'Não foi possível verificar a conexão com o provedor.' };
      }
      const media = Boolean(
        c.channelAdapter !== 'vorka-v1' && imageUrl &&
        c.mediaVerified &&
        ['m.media-amazon.com', 'images-na.ssl-images-amazon.com'].includes(
          new URL(imageUrl!).hostname,
        ),
      );
      // Nunca usar endpoint de grupos ou trocar um canal por outro destino.
      try {
        if (permit.signal?.aborted || !(await permit.beforeSend()))
          return {
            kind: 'uncertain',
            error:
              'Publicação bloqueada pelo controle central. Revise a fila antes de tentar novamente.',
          };
        const response = await fetch(
          `${base}/${c.channelAdapter === 'vorka-v1' ? 'vorka/channel/sendText' : `message/${media ? 'sendMedia' : 'sendText'}`}/${encodeURIComponent(c.evolutionInstance)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: c.evolutionKey },
            signal: permit.signal
              ? AbortSignal.any([permit.signal, AbortSignal.timeout(20000)])
              : AbortSignal.timeout(20000),
            redirect: 'error',
            body: JSON.stringify(
              media
                ? { number: c.channelJid, mediatype: 'image', media: imageUrl, caption: message }
                : { number: c.channelJid, text: message, linkPreview: false },
            ),
          },
        );
        if (!response.ok)
          return {
            kind: response.status >= 500 || response.status === 429 ? 'uncertain' : 'rejected',
            error: `Provedor retornou HTTP ${response.status}.`,
          };
        const result = (await response.json()) as any;
        if (typeof result.key?.id !== 'string' || result.key.remoteJid !== c.channelJid)
          return {
            kind: 'uncertain',
            error: 'Provedor não confirmou ID e canal de destino. Verifique o canal manualmente.',
          };
        return { kind: 'accepted', messageId: result.key.id };
      } catch {
        return {
          kind: 'uncertain',
          error: 'Resultado do envio desconhecido. Verifique o canal antes de tentar novamente.',
        };
      }
    },
  };
}
