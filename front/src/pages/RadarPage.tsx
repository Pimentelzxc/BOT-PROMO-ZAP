import { useEffect, useState } from 'react';
import {
  BellRing,
  Clock3,
  Crosshair,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Target,
} from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, money, stores } from '../lib';
import { Badge, Empty, Loading, Pagination, Modal } from '../components';
import { intervalLabels, navigateRadar, radarParams, type RadarMonitor } from '../radar';
import { Heading, ErrorNotice } from './page-ui';
import { MonitorEditor } from './radar/MonitorEditor';
import { RadarSettings } from './radar/RadarSettings';
import { RadarResults } from './radar/RadarResults';
export function RadarPage(props: PageProps) {
  const [tab, setTab] = useState<'monitors' | 'results'>(
    radarParams().get('tab') === 'results' ? 'results' : 'monitors',
  );
  const [rows, setRows] = useState<RadarMonitor[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [editor, setEditor] = useState<RadarMonitor | null | undefined>();
  const [settings, setSettings] = useState(radarParams().get('settings') === '1');
  const [working, setWorking] = useState('');
  const [logMonitor, setLogMonitor] = useState<RadarMonitor | null>(null);
  const requestedTab = radarParams().get('tab');
  useEffect(() => {
    setTab(radarParams().get('tab') === 'results' ? 'results' : 'monitors');
  }, [requestedTab]);
  useEffect(() => {
    if (!props.authenticated) {
      setRows([]);
      setSummary(null);
      setTotal(0);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([api(`/radar/monitors?page=${page}`), api('/radar/summary'), api('/radar/status')])
      .then(([list, counts, state]) => {
        if (active) {
          setRows(list.items);
          setTotal(list.total);
          setSummary(counts);
          setStatus(state);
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
  }, [props.authenticated, props.refresh, page]);
  const value = (key: string) => (summary ? Number(summary[key]).toLocaleString('pt-BR') : '—');
  return (
    <>
      <Heading
        eyebrow="VORKA RADAR · CADA VARIANTE IMPORTA"
        title="Radar de Preços"
        description="Acompanhe o produto certo, no preço certo, com contexto e histórico."
        action={
          <div className="actions">
            <button className="button" onClick={() => setSettings(true)}>
              <Settings2 size={16} />
              Configurar Radar
            </button>
            <button className="button primary" onClick={() => setEditor(null)}>
              <Plus size={16} />
              Novo monitor
            </button>
          </div>
        }
      />
      <div className="radar-hero">
        <div className="radar-scope">
          <Radar size={30} />
          <span>
            VORKA
            <br />
            <strong>RADAR</strong>
          </span>
        </div>
        <div>
          <h2>Preço baixo só vale quando o produto é o mesmo.</h2>
          <p>
            Marca, modelo, capacidade e condição são conferidos antes da comparação. Pagamentos
            diferentes têm históricos separados.
          </p>
        </div>
        <Badge tone={status?.worker_enabled ? 'green' : 'neutral'}>
          {!props.authenticated
            ? 'Aguardando configuração'
            : status?.worker_enabled
              ? 'Worker habilitado'
              : 'Worker desativado'}
        </Badge>
      </div>
      <div className="stats-grid radar-stats">
        {[
          { key: 'active', label: 'Monitores ativos', icon: Crosshair, tone: 'purple' },
          { key: 'matches', label: 'Correspondências atuais', icon: Target, tone: 'blue' },
          { key: 'target_hits', label: 'No preço-alvo', icon: Target, tone: 'green' },
          { key: 'unread_alerts', label: 'Alertas não lidos', icon: BellRing, tone: 'orange' },
        ].map((item) => (
          <div className="stat-card" key={item.key}>
            <div className="stat-top">
              <span>{item.label}</span>
              <span className={`stat-icon ${item.tone}`}>
                <item.icon size={18} />
              </span>
            </div>
            <strong>{value(item.key)}</strong>
            <span className="stat-hint">Dados do seu monitoramento</span>
          </div>
        ))}
      </div>
      <div className="radar-toolbar">
        <div className="radar-tabs">
          <button className={tab === 'monitors' ? 'active' : ''} onClick={() => setTab('monitors')}>
            Meus monitores
          </button>
          <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>
            Ofertas encontradas
          </button>
        </div>
        <button className="icon-button" aria-label="Atualizar Radar" onClick={props.onChanged}>
          <RefreshCw size={17} />
        </button>
      </div>
      <ErrorNotice message={error} />
      {!props.authenticated && (
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            Prepare um monitor para conhecer os filtros. Para salvar e coletar dados reais, conecte
            o Supabase e entre com sua conta.
          </span>
        </div>
      )}
      {tab === 'results' ? (
        <RadarResults {...props} />
      ) : (
        <section className="panel">
          {loading ? (
            <Loading />
          ) : rows.length ? (
            <div className="radar-monitor-list">
              {rows.map((monitor) => {
                const running =
                  monitor.running_until && Date.parse(monitor.running_until) > Date.now();
                return (
                  <article className="radar-monitor" key={monitor.id}>
                    <div className="radar-monitor-main">
                      <span className="radar-monitor-icon">
                        <Crosshair size={23} />
                      </span>
                      <div>
                        <h3>{monitor.name}</h3>
                        <p>
                          {monitor.model || 'Modelo conferido pelas palavras-chave'} ·{' '}
                          {monitor.condition === 'new' ? 'Novo' : 'Usado'} · {monitor.category}
                        </p>
                        <div className="radar-monitor-stores">
                          {monitor.stores.map((slug) => (
                            <span key={slug}>{stores[slug]}</span>
                          ))}
                        </div>
                      </div>
                      <Badge tone={running ? 'purple' : monitor.active ? 'green' : 'neutral'}>
                        {running ? 'Verificando' : monitor.active ? 'Ativo' : 'Pausado'}
                      </Badge>
                    </div>
                    <div className="radar-monitor-metrics">
                      <span>
                        Preço-alvo
                        <strong>
                          {monitor.target_price ? money(monitor.target_price) : 'Não definido'}
                        </strong>
                      </span>
                      <span>
                        Intervalo desejado
                        <strong>{intervalLabels[monitor.frequency_minutes]}</strong>
                      </span>
                      <span>
                        Última execução
                        <strong>
                          {monitor.last_run_at
                            ? dateTime(monitor.last_run_at)
                            : 'Ainda não executado'}
                        </strong>
                      </span>
                      <span>
                        Prioridade
                        <strong>
                          {monitor.priority === 'high'
                            ? 'Alta'
                            : monitor.priority === 'low'
                              ? 'Baixa'
                              : 'Normal'}
                        </strong>
                      </span>
                    </div>
                    <div className="radar-monitor-terms">
                      <span>Obrigatórias</span>
                      {[...monitor.keywords, ...monitor.required_specs].map((term, index) => (
                        <Badge key={`${term}-${index}`} tone="purple">
                          {term}
                        </Badge>
                      ))}
                      {monitor.negative_keywords.length > 0 && (
                        <span>Excluir: {monitor.negative_keywords.join(' · ')}</span>
                      )}
                    </div>
                    <div className="radar-monitor-actions">
                      <button
                        className="button small primary"
                        onClick={() => {
                          navigateRadar('radar', { tab: 'results', monitor: monitor.id });
                          setTab('results');
                        }}
                      >
                        Ver ofertas
                      </button>
                      <button className="button small" onClick={() => setEditor(monitor)}>
                        <Pencil size={14} />
                        Editar
                      </button>
                      <button
                        className="button small"
                        disabled={Boolean(working) || Boolean(running) || !monitor.active}
                        onClick={async () => {
                          setWorking(monitor.id);
                          try {
                            const result = await api(`/radar/monitors/${monitor.id}/run`, {
                              method: 'POST',
                              body: '{}',
                            });
                            props.notify(result.message);
                            props.onChanged();
                          } catch (e) {
                            props.notify((e as Error).message, true);
                          } finally {
                            setWorking('');
                          }
                        }}
                      >
                        {working === monitor.id ? (
                          <LoaderCircle size={14} className="spin" />
                        ) : (
                          <Play size={14} />
                        )}
                        Verificar agora
                      </button>
                      <button
                        className="text-button"
                        disabled={Boolean(working)}
                        onClick={async () => {
                          setWorking(monitor.id);
                          try {
                            await api(`/radar/monitors/${monitor.id}/state`, {
                              method: 'PATCH',
                              body: JSON.stringify({ active: !monitor.active }),
                            });
                            props.onChanged();
                            props.notify(
                              monitor.active ? 'Monitor pausado.' : 'Monitor reativado.',
                            );
                          } catch (e) {
                            props.notify((e as Error).message, true);
                          } finally {
                            setWorking('');
                          }
                        }}
                      >
                        {monitor.active ? <Pause size={14} /> : <Play size={14} />}{' '}
                        {monitor.active ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        className="text-button"
                        onClick={() => navigateRadar('comparator', { monitor: monitor.id })}
                      >
                        Comparar preços
                      </button>
                      <button className="text-button" onClick={() => setLogMonitor(monitor)}>
                        Ver execuções
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <Empty
              title="Seu primeiro alvo começa aqui"
              description="Defina o produto, as especificações e o valor desejado. O Radar acompanha as fontes autorizadas por você."
              action={
                <button className="button primary" onClick={() => setEditor(null)}>
                  <Plus size={16} />
                  Cadastrar monitor
                </button>
              }
            />
          )}
          <Pagination page={page} total={total} setPage={setPage} />
        </section>
      )}
      <div className="notice radar-footer-note">
        <Clock3 size={18} />
        <span>
          O monitoramento continua com o servidor ligado quando o worker está habilitado. “Verificar
          agora” roda no servidor e respeita cooldown, autorização e limites de cada fonte.
        </span>
      </div>
      {editor !== undefined && (
        <MonitorEditor {...props} monitor={editor} onClose={() => setEditor(undefined)} />
      )}
      {settings && <RadarSettings {...props} onClose={() => setSettings(false)} />}
      {logMonitor && <MonitorLogs monitor={logMonitor} onClose={() => setLogMonitor(null)} />}
    </>
  );
}
function MonitorLogs({ monitor, onClose }: { monitor: RadarMonitor; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null);
    api(`/radar/logs?monitor_id=${monitor.id}&page=${page}`)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [monitor.id, page]);
  return (
    <Modal title={`Execuções · ${monitor.name}`} onClose={onClose}>
      <ErrorNotice message={error} />
      {data ? (
        <>
          {data.items.length ? (
            data.items.map((log: any) => (
              <article className="radar-log" key={log.id}>
                <strong>
                  {stores[log.store_slug]} ·{' '}
                  {
                    (
                      {
                        collected: 'Coletado',
                        reused: 'Reutilizado',
                        blocked: 'Bloqueado',
                        failed: 'Falhou',
                      } as Record<string, string>
                    )[log.status]
                  }
                </strong>
                <time>{dateTime(log.created_at)}</time>
                <p>{log.detail}</p>
              </article>
            ))
          ) : (
            <Empty
              title="Nenhuma execução registrada"
              description="Inicie uma verificação ou habilite o worker."
            />
          )}
          <Pagination page={page} total={data.total} setPage={setPage} />
        </>
      ) : (
        !error && <Loading />
      )}
    </Modal>
  );
}
