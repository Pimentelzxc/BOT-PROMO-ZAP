import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError } from './domain.js';
function key(value: string) {
  if (!/^[a-f\d]{64}$/i.test(value))
    throw new AppError(
      503,
      'Configure CREDENTIALS_ENCRYPTION_KEY no servidor (64 caracteres hexadecimais).',
    );
  return Buffer.from(value, 'hex');
}
export function seal(value: string, encryptionKey: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(encryptionKey), iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((v) => v.toString('base64url')).join('.');
}
export function unseal(value: string, encryptionKey: string, context: string) {
  const [iv, tag, encrypted] = value.split('.').map((v) => Buffer.from(v, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key(encryptionKey), iv);
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
