import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
const path = '/evolution/src/api/routes/index.router.ts';
const original = readFileSync(path, 'utf8');
const marker = "const guards = [instanceExistsGuard, instanceLoggedGuard, authGuard['apikey']];";
if (original.split(marker).length !== 2) throw new Error('Source contract changed; refusing to patch.');
const mount = "\nrouter.use('/vorka/channel', createVorkaChannelRouter(guards, (name) => (waMonitor.waInstances[name] as any)?.client));";
writeFileSync(path, "import { createVorkaChannelRouter } from './vorka-channel.router';\n" + original.replace(marker, marker + mount));
copyFileSync('/vorka-adapter/router.ts','/evolution/src/api/routes/vorka-channel.router.ts');
