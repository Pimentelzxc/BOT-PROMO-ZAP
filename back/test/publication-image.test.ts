import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { normalizePublicationImage } from '../src/publication-image.js';

test('foto é decodificada em memória e convertida para JPEG limitado sem metadados', async () => {
  const png = await sharp({ create: { width: 2400, height: 1200, channels: 4, background: '#a870ef' } })
    .withMetadata().png().toBuffer();
  const result = await normalizePublicationImage(png, 'image/png');
  const metadata = await sharp(Buffer.from(result.base64, 'base64')).metadata();
  assert.equal(result.mimeType, 'image/jpeg');
  assert.equal(metadata.format, 'jpeg');
  assert.equal(metadata.width, 1600);
  assert.equal(metadata.height, 800);
  assert.equal(metadata.exif, undefined);
});

test('arquivo corrupto, SVG disfarçado e excesso de bytes são recusados antes do envio', async () => {
  await assert.rejects(normalizePublicationImage(Buffer.from('not an image'), 'image/jpeg'), /inválida/);
  await assert.rejects(normalizePublicationImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'), 'image/png'), /inválida/);
  await assert.rejects(normalizePublicationImage(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/jpeg'), /5 MB/);
  await assert.rejects(normalizePublicationImage(Buffer.from('<html>blocked</html>'), 'text/html'), /imagem/);
});
