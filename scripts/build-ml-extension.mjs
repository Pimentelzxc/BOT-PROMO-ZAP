import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// ZIP reproduzível apenas com os quatro arquivos públicos da extensão.
const root = fileURLToPath(new URL('../', import.meta.url));
execFileSync('python', ['-c', [
  'from pathlib import Path',
  'from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED',
  'root = Path.cwd()',
  'source = root / "integrations/mercado-livre-session-extension"',
  'target = root / "front/public/downloads/vorka-mercado-livre-session.zip"',
  'target.parent.mkdir(parents=True, exist_ok=True)',
  'with ZipFile(target, "w", ZIP_DEFLATED) as archive:',
  '    for name in ["manifest.json", "popup.html", "popup.css", "popup.js"]:',
  '        info = ZipInfo(name, (2026, 12, 8, 0, 0, 0))',
  '        info.compress_type = ZIP_DEFLATED',
  '        archive.writestr(info, (source / name).read_bytes())',
].join('\n')], { cwd: root, windowsHide: true, stdio: 'inherit' });
console.log('Extensão pública empacotada, sem credenciais.');
