import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock3,
  FlaskConical,
  LoaderCircle,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  TriangleAlert,
} from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, stores } from '../lib';
import { Badge, Empty, Loading, Modal } from '../components';
import { Heading, ErrorNotice } from './page-ui';
import type { RadarMonitor } from '../radar';
const names: Record<string, string> = {
  ready: 'Verificado',
  blocked: 'Bloqueado',
  error: 'Falha',
  not_configured: 'Não configurado',
  not_checked: 'Não verificado',
  changed: 'Revalidar',
  running: 'Em execução',
  passed: 'Aprovado sem envio',
  failed: 'Falhou',
  interrupted: 'Interrompido',
  skipped: 'Não executado',
};
const services = [
  'supabase',
  'whatsapp',
  'telegram',
  'mercado-livre',
  'shopee',
  'amazon',
  'pichau',
  'kabum',
  'terabyte',
];
export function DiagnosticsPage(props: PageProps) {
  const [data, setData] = useState<any>(null);
  const [monitors, setMonitors] = useState<RadarMonitor[]>([]);
  const [monitor, setMonitor] = useState('');
  const [store, setStore] = useState('amazon');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [tick, setTick] = useState(0);
  const [authorize, setAuthorize] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [ack, setAck] = useState([false, false, false]);
  useEffect(() => {
    if (!props.authenticated) {
      setData(null);
      setMonitors([]);
      return;
    }
    let active = true;
    setError('');
    if (!data) setLoading(true);
    Promise.all([api('/operations/status'), api('/radar/monitors?page_size=100')])
      .then(([state, list]) => {
        if (active) {
          setData(state);
          setMonitors(list.items);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [props.authenticated, props.refresh, tick]);
  const running =
    data?.tests?.some((test: any) => test.status === 'running') ||
    data?.services?.some((service: any) => service.status === 'running');
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setTick((value) => value + 1), 10000);
    return () => clearTimeout(timer);
  }, [running, tick, data]);
  const rows = data?.services?.length
    ? data.services
    : services.map((key) => ({
        key,
        name:
          stores[key] ||
          ({ supabase: 'Supabase', whatsapp: 'WhatsApp', telegram: 'Telegram' } as any)[key],
        status: 'not_checked',
        detail: 'Entre e configure a instalação para verificar este serviço.',
        last_execution: null,
        response_ms: null,
      }));
  const available = props.authenticated && data?.available;
  async function action(path: string, body: object = {}, message?: string) {
    setBusy(path);
    setError('');
    try {
      const result = await api(`/operations/${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      props.notify(message || result.message);
      setTick((value) => value + 1);
      return true;
    } catch (e) {
      setError((e as Error).message);
      props.notify((e as Error).message, true);
      return false;
    } finally {
      setBusy('');
    }
  }
  const activeMonitor = monitors.find((item) => item.id === monitor);
  return (
    <>
      <Heading
        eyebrow="VORKA V1.0 · CONTROLE DA INSTALAÇÃO"
        title="Diagnóstico das integrações"
        description="Um administrador, uma conta e um canal. Valide cada etapa antes de autorizar o envio real."
        action={
          <button
            className="button"
            onClick={() => setTick((value) => value + 1)}
            disabled={!props.authenticated || loading}
          >
            <RefreshCw size={16} />
            Atualizar diagnóstico
          </button>
        }
      />
      <ErrorNotice message={error} />
      <section className={`panel operations-control ${data?.live ? 'is-live' : ''}`}>
        <div className="operations-status-icon">
          {data?.live ? (
            <CheckCircle2 size={27} />
          ) : data?.local_stopped || data?.control?.emergency_stopped ? (
            <Square size={26} />
          ) : (
            <FlaskConical size={28} />
          )}
        </div>
        <div className="operations-state">
          <Badge
            tone={
              data?.live
                ? 'green'
                : data?.local_stopped || data?.control?.emergency_stopped
                  ? 'orange'
                  : 'purple'
            }
          >
            {data?.live
              ? 'Envio real autorizado'
              : data?.local_stopped || data?.control?.emergency_stopped
                ? 'Parada de emergência ativa'
                : 'Modo de teste · sem envio real'}
          </Badge>
          <h2>
            {data?.live
              ? 'Cada publicação continua sujeita às validações.'
              : 'Publicação automática desativada.'}
          </h2>
          <p>
            {data?.message ||
              'Conecte o Supabase e entre com o administrador para diagnosticar as integrações e executar testes.'}
          </p>
          {data?.target && (
            <small>
              Conta: {data.target.instance || 'não configurada'} · Canal:{' '}
              {data.target.channel || 'não configurado'}
            </small>
          )}
        </div>
        <div className="operations-control-actions">
          <button
            className="button"
            disabled={!available || Boolean(busy)}
            onClick={() => action('test-mode')}
          >
            <FlaskConical size={15} />
            Ativar modo de teste
          </button>
          <button
            className="button primary"
            disabled={!available || Boolean(busy) || Boolean(running)}
            onClick={() => {
              setSelected([]);
              setAck([false, false, false]);
              setAuthorize(true);
            }}
          >
            <ShieldCheck size={15} />
            Autorizar envio real
          </button>
          <button
            className="button operations-stop"
            disabled={!props.authenticated || Boolean(busy)}
            onClick={() => action('emergency-stop')}
          >
            <Square size={15} />
            Interromper publicações
          </button>
        </div>
      </section>
      <div className="notice">
        <TriangleAlert size={18} />
        <span>
          A parada bloqueia novos envios e interrompe requisições em andamento neste servidor.
          Pedidos já aceitos pelo provedor podem concluir. Itens pendentes voltam para revisão
          manual. Scraping permanece exclusivamente manual.
        </span>
      </div>
      {loading ? (
        <Loading />
      ) : (
        <div className="operations-service-grid">
          {rows.map((service: any) => (
            <article className="panel operations-service" key={service.key}>
              <div className="operations-service-top">
                <span className="operations-service-icon">
                  <Activity size={18} />
                </span>
                <h3>{service.name}</h3>
                <Badge
                  tone={
                    service.status === 'ready'
                      ? 'green'
                      : ['error', 'blocked', 'changed'].includes(service.status)
                        ? 'orange'
                        : service.status === 'running'
                          ? 'purple'
                          : 'neutral'
                  }
                >
                  {names[service.status] || service.status}
                </Badge>
              </div>
              <p>{service.detail}</p>
              <dl>
                <div>
                  <dt>Última execução</dt>
                  <dd>
                    {service.last_execution ? dateTime(service.last_execution) : 'Não executado'}
                  </dd>
                </div>
                <div>
                  <dt>Tempo de resposta</dt>
                  <dd>
                    {service.response_ms != null
                      ? `${Number(service.response_ms).toLocaleString('pt-BR')} ms`
                      : 'Não medido'}
                  </dd>
                </div>
              </dl>
              {service.last_error && (
                <p className="operations-service-error">{service.last_error}</p>
              )}
              {!service.key.startsWith('worker_') && (
                <button
                  className="button small"
                  disabled={!available || Boolean(busy) || service.status === 'running'}
                  onClick={() => action(`diagnostics/${service.key}`)}
                >
                  {service.status === 'running' ? (
                    <LoaderCircle size={14} className="spin" />
                  ) : (
                    <Play size={14} />
                  )}
                  Verificar {service.name}
                </button>
              )}
              {['pichau', 'kabum', 'terabyte'].includes(service.key) && (
                <small>Coleta somente se autorizada · divulgação manual</small>
              )}
              {service.key === 'telegram' && (
                <small>Opcional · getMe não comprova entrega ao chat</small>
              )}
            </article>
          ))}
        </div>
      )}
      <section className="panel operations-test-panel">
        <div className="panel-heading">
          <div>
            <h2>Teste completo da automação</h2>
            <p>
              Busca, correspondência, preço, afiliado, mensagem e fila simulada. Nenhuma chamada de
              envio.
            </p>
          </div>
          <FlaskConical size={23} className="purple-text" />
        </div>
        <div className="operations-test-form">
          <label>
            Monitor para o teste
            <select
              value={monitor}
              onChange={(e) => {
                setMonitor(e.target.value);
                const row = monitors.find((item) => item.id === e.target.value);
                if (row?.stores[0]) setStore(row.stores[0]);
              }}
            >
              <option value="">Selecione um monitor ativo</option>
              {monitors
                .filter((item) => item.active)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Loja do teste
            <select value={store} onChange={(e) => setStore(e.target.value)}>
              {(
                activeMonitor?.stores || [
                  'amazon',
                  'mercado-livre',
                  'shopee',
                  'pichau',
                  'kabum',
                  'terabyte',
                ]
              ).map((slug) => (
                <option key={slug} value={slug}>
                  {stores[slug]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button primary"
            disabled={!available || !monitor || Boolean(busy) || Boolean(running)}
            onClick={() => action('tests', { monitor_id: monitor, store })}
          >
            <FlaskConical size={16} />
            Executar teste sem envio
          </button>
        </div>
        <p className="radar-table-note">
          Iniciar um teste revoga o envio real. A coleta usa dados reais e pode atualizar o
          histórico e os alertas internos. Nada é marcado como publicado. Para ativar, cada API
          selecionada precisa de diagnóstico e teste aprovados na configuração atual nas últimas 24
          horas.
        </p>
      </section>
      <section className="panel operations-test-history">
        <div className="panel-heading">
          <div>
            <h2>Resultados dos testes</h2>
            <p>
              {running
                ? 'Execução no servidor · atualização a cada 10 segundos'
                : 'Últimas 12 execuções · retenção de até 14 dias'}
            </p>
          </div>
          <Clock3 size={18} />
        </div>
        {data?.tests?.length ? (
          data.tests.map((test: any) => (
            <details
              className="operations-test-result"
              key={test.id}
              open={test.status === 'running' || undefined}
            >
              <summary>
                <FlaskConical size={17} />
                <strong>{stores[test.store_slug] || 'Teste da instalação'}</strong>
                <time>{dateTime(test.started_at)}</time>
                <Badge
                  tone={
                    test.status === 'passed'
                      ? 'green'
                      : test.status === 'running'
                        ? 'purple'
                        : 'orange'
                  }
                >
                  {names[test.status] || test.status}
                </Badge>
              </summary>
              <ol>
                {test.steps.map((step: any, index: number) => (
                  <li key={step.key} className={`step-${step.status}`}>
                    <span>{index + 1}</span>
                    <div>
                      <strong>{step.label}</strong>
                      <p>{step.detail}</p>
                    </div>
                    <small>
                      {names[step.status]}
                      {step.response_ms != null ? ` · ${step.response_ms} ms` : ''}
                    </small>
                  </li>
                ))}
              </ol>
              {test.preview && <pre className="message-output">{test.preview}</pre>}
            </details>
          ))
        ) : (
          <Empty
            title="Ainda não há testes executados"
            description="Selecione um monitor e uma loja autorizada. Etapas sem dados ou permissão serão bloqueadas, sem simular sucesso."
          />
        )}
      </section>
      {authorize && (
        <Modal title="Autorizar publicação real" onClose={() => setAuthorize(false)}>
          <p>
            Destino único: <strong>{data?.target?.instance || 'Conta ausente'}</strong> →{' '}
            <strong>{data?.target?.channel || 'Canal ausente'}</strong>.
          </p>
          <p className="muted">
            Revise os diagnósticos e os resultados dos testes. As permissões e os limites das lojas
            e do Radar continuam obrigatórios.
          </p>
          <div className="form-stack">
            <fieldset className="category-checks">
              <legend>APIs autorizadas para envio</legend>
              {rows
                .filter((row: any) => ['amazon', 'shopee', 'mercado-livre'].includes(row.key))
                .map((row: any) => (
                  <label className="checkbox-label" key={row.key}>
                    <input
                      type="checkbox"
                      checked={selected.includes(row.key)}
                      disabled={!row.automatic || row.status !== 'ready'}
                      onChange={(e) =>
                        setSelected((current) =>
                          e.target.checked
                            ? [...current, row.key]
                            : current.filter((value) => value !== row.key),
                        )
                      }
                    />
                    {row.name}
                    {!row.automatic
                      ? ' · permissão de envio da loja desativada'
                      : row.status !== 'ready'
                        ? ' · diagnóstico pendente'
                        : ''}
                  </label>
                ))}
            </fieldset>
            {[
              'Revisei as integrações e os testes completos aprovados para as APIs selecionadas.',
              'Validei a conta, o canal de transmissão e o suporte de envio nesta versão do provedor.',
              'Autorizo publicações reais no único canal configurado, dentro dos limites definidos.',
            ].map((label, index) => (
              <label className="checkbox-label" key={label}>
                <input
                  type="checkbox"
                  checked={ack[index]}
                  onChange={(e) =>
                    setAck((current) =>
                      current.map((value, position) =>
                        position === index ? e.target.checked : value,
                      ),
                    )
                  }
                />
                {label}
              </label>
            ))}
            <button
              className="button primary"
              disabled={Boolean(busy) || !ack.every(Boolean) || !selected.length}
              onClick={async () => {
                if (
                  await action('authorize', {
                    confirmed_integrations: true,
                    confirmed_channel: true,
                    confirmed_live: true,
                    revision: data.control.revision,
                    stores: selected,
                  })
                )
                  setAuthorize(false);
              }}
            >
              Confirmar autorização de envio real
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
