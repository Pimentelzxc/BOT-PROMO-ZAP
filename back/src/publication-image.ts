import sharp from 'sharp';
import { AppError } from './domain.js';
import { BoundedCache, publicRequest } from './discovery/network.js';

export interface PublicationImage {
  base64: string;
  mimeType: 'image/jpeg';
}
const cache = new BoundedCache<PublicationImage>(4);
const MAX_BYTES = 5 * 1024 * 1024;
const types = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'application/octet-stream']);

export async function normalizePublicationImage(input: Buffer, contentType: string): Promise<PublicationImage> {
  if (!input.length || input.length > MAX_BYTES || !types.has(contentType.toLowerCase()))
    throw new AppError(422, 'A foto precisa ser uma imagem JPEG, PNG, WebP, AVIF ou GIF de até 5 MB.');
  try {
    const image = sharp(input, { limitInputPixels: 20000000, failOn: 'warning', animated: false });
    const metadata = await image.metadata();
    if (!['jpeg', 'png', 'webp', 'avif', 'heif', 'gif'].includes(metadata.format || '')) throw new Error();
    const jpeg = await image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer();
    if (jpeg.length > MAX_BYTES) throw new Error();
    return { base64: jpeg.toString('base64'), mimeType: 'image/jpeg' };
  } catch {
    throw new AppError(422, 'A foto está inválida, corrompida ou excede 20 megapixels. Corrija a imagem antes de publicar.');
  }
}

export async function preparePublicationImage(value: string): Promise<PublicationImage> {
  const found = cache.get(value);
  if (found) return found;
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError(422, 'URL da foto inválida.'); }
  // O download usa DNS validado e fixado, limite de bytes e nenhum redirect.
  const response = await publicRequest(url.toString(), [url.hostname], true, 0);
  const image = await normalizePublicationImage(response.body as Buffer, response.contentType);
  cache.set(value, image, 5 * 60000);
  return image;
}
