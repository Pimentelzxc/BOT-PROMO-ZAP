import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createServer } from 'node:net';
import { parse } from 'dotenv';

const root = fileURLToPath(new URL('../', import.meta.url));
const envFile = resolve(root, '.env');
const base = resolve(root, 'docker-compose.yml');
const overlay = resolve(root, 'docker-compose.evolution.yml');
const docker = (args, inherit = false) => {
  if (inherit) {
    const result = spawnSync('docker', args, { cwd: root, stdio: 'inherit', windowsHide: true });
    if (result.status !== 0)
      throw new Error('O comando Docker não concluiu. Confira a saída acima.');
    return '';
  }
  try {
    return execFileSync('docker', args, {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error(
      'Docker indisponível ou recurso não encontrado. Confira o Docker Desktop e a instalação da Evolution.',
    );
  }
};
const compose = ['compose', '--env-file', envFile, '-f', base, '-f', overlay];
const inspect = (name) => JSON.parse(docker(['inspect', name]))[0];
const config = () => parse(readFileSync(envFile, 'utf8'));
function setVariables(patch) {
  let text = readFileSync(envFile, 'utf8');
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  for (const [key, value] of Object.entries(patch)) {
    const line = `${key}=${JSON.stringify(String(value))}`;
    const expression = new RegExp(`^${key}=.*$`, 'm');
    if (expression.test(text)) text = text.replace(expression, () => line);
    else text += (text.endsWith('\n') ? '' : newline) + line + newline;
  }
  writeFileSync(envFile, text, { mode: 0o600 });
}
function containerEnvironment(container) {
  return Object.fromEntries(
    (container.Config.Env || []).map((item) => {
      const index = item.indexOf('=');
      return [item.slice(0, index), item.slice(index + 1)];
    }),
  );
}
async function request(url, key, method = 'GET', payload) {
  const response = await fetch(url, {
    method,
    headers: { apikey: key, 'Content-Type': 'application/json' },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  if (!response.ok)
    throw new Error(
      `A Evolution recusou a operação: HTTP ${response.status}. Nenhuma mensagem foi enviada.`,
    );
  return response.json();
}
const portFree = (port) =>
  new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
async function prepare() {
  docker(['info', '--format', '{{.ServerVersion}}']);
  const current = config();
  const containerName = current.EVOLUTION_DOCKER_CONTAINER || 'evolution_api';
  if (!/^[a-zA-Z0-9_.-]+$/.test(containerName)) throw new Error('Nome de container inválido.');
  const container = inspect(containerName);
  if (container.State.Status !== 'running')
    throw new Error('Inicie o container da Evolution antes de preparar o Vorka.');
  const source = containerEnvironment(container);
  if (!source.AUTHENTICATION_API_KEY)
    throw new Error('A Evolution não tem AUTHENTICATION_API_KEY configurada.');
  const binding = container.HostConfig.PortBindings?.['8080/tcp']?.[0];
  const hostPort = Number(current.EVOLUTION_HOST_PORT || binding?.HostPort || 8081);
  const hostUrl = `http://127.0.0.1:${hostPort}`;
  const instance = current.EVOLUTION_INSTANCE || 'vorka-promo';
  if (!/^[\w-]+$/.test(instance))
    throw new Error('Use um nome exclusivo de instância sem espaços para o Vorka.');
  const rows = await request(`${hostUrl}/instance/fetchInstances`, source.AUTHENTICATION_API_KEY);
  if (!Array.isArray(rows))
    throw new Error('A Evolution retornou um contrato de instâncias desconhecido.');
  if (!rows.some((row) => (row.name || row.instance?.instanceName) === instance)) {
    await request(`${hostUrl}/instance/create`, source.AUTHENTICATION_API_KEY, 'POST', {
      instanceName: instance,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: false,
    });
    console.log('Instância exclusiva do Vorka criada. O pareamento será feito pelo administrador.');
  } else console.log('Instância do Vorka encontrada; sessão preservada.');
  let port = Number(current.VORKA_WEB_PORT || 8080);
  if (!current.VORKA_WEB_PORT && !(await portFree(port))) {
    port = 8082;
    while (port < 8090 && !(await portFree(port))) port++;
    if (port >= 8090) throw new Error('Nenhuma porta local livre entre 8082 e 8089.');
  }
  const address = `http://localhost:${port}`;
  setVariables({
    EVOLUTION_API_URL: hostUrl,
    EVOLUTION_API_KEY: source.AUTHENTICATION_API_KEY,
    EVOLUTION_INSTANCE: instance,
    EVOLUTION_DOCKER_CONTAINER: containerName,
    EVOLUTION_DOCKER_URL: 'http://vorka-evolution:8080',
    VORKA_DOCKER_NETWORK: current.VORKA_DOCKER_NETWORK || 'vorka-local',
    VORKA_WEB_PORT: port,
    DOCKER_APP_ORIGIN: current.DOCKER_APP_ORIGIN || address,
    DOCKER_PUBLIC_BASE_URL: current.DOCKER_PUBLIC_BASE_URL || address,
  });
  console.log('Configuração local integrada. Chaves privadas não são exibidas.');
  console.log(`Vorka: ${address} | Manager Evolution: http://localhost:${hostPort}/manager/`);
}
function connectNetwork() {
  const current = config();
  const containerName = current.EVOLUTION_DOCKER_CONTAINER || 'evolution_api';
  const network = current.VORKA_DOCKER_NETWORK || 'vorka-local';
  const container = inspect(containerName);
  if (!container.NetworkSettings.Networks[network])
    docker(['network', 'connect', '--alias', 'vorka-evolution', network, containerName]);
  else if (!container.NetworkSettings.Networks[network].Aliases?.includes('vorka-evolution'))
    throw new Error(
      'A rede já existe sem o alias esperado. Confira a conexão antes de recriar qualquer recurso.',
    );
}
async function status() {
  docker([...compose, 'ps'], true);
  const current = config();
  const response = await fetch(`http://127.0.0.1:${current.VORKA_WEB_PORT || 8080}/api/health`, {
    signal: AbortSignal.timeout(10000),
  });
  const health = await response.json();
  console.log(
    JSON.stringify({
      vorka_status: response.status,
      supabase_configurado: health.configured,
      whatsapp: health.whatsapp,
    }),
  );
  docker(
    [
      ...compose,
      'exec',
      '-T',
      'api',
      'node',
      '-e',
      "fetch(process.env.EVOLUTION_API_URL+'/instance/connectionState/'+encodeURIComponent(process.env.EVOLUTION_INSTANCE),{headers:{apikey:process.env.EVOLUTION_API_KEY},signal:AbortSignal.timeout(10000)}).then(async r=>{const d=await r.json();console.log(JSON.stringify({evolution_http:r.status,estado:d.instance?.state||'nao_confirmado'}));if(!r.ok)process.exitCode=1;}).catch(()=>{console.log('Falha ao consultar Evolution pela rede Docker');process.exitCode=1;})",
    ],
    true,
  );
}
try {
  const command = process.argv[2] || 'up';
  if (command === 'prepare') await prepare();
  else if (command === 'up') {
    await prepare();
    docker([...compose, 'config', '--quiet']);
    docker([...compose, 'up', '-d', '--build', '--wait', '--wait-timeout', '180'], true);
    connectNetwork();
    await status();
  } else if (command === 'status') await status();
  else if (command === 'stop') docker([...compose, 'stop'], true);
  else throw new Error('Use up, prepare, status ou stop.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Falha na integração Docker.');
  process.exitCode = 1;
}
