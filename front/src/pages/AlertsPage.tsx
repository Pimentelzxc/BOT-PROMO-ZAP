import { useEffect, useState } from 'react';
import { Archive, ArrowUpRight, BellRing, CheckCheck, RefreshCw } from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime } from '../lib';
import { Badge, Empty, Loading, Pagination } from '../components';
import { alertNames, navigateRadar } from '../radar';
import { Heading, ErrorNotice } from './page-ui';
export function AlertsPage(props: PageProps) {
  const [filter, setFilter] = useState('unread');
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!props.authenticated) {
      setRows([]);
      setTotal(0);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    api(`/radar/alerts?filter=${filter}&page=${page}`)
      .then((data) => {
        if (active) {
          setRows(data.items);
          setTotal(data.total);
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
  }, [props.authenticated, props.refresh, filter, page]);
  async function change(id: string, patch: object) {
    setBusy(true);
    try {
      await api(`/radar/alerts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      props.onChanged();
    } catch (e) {
      props.notify((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="VORKA RADAR · ACOMPANHE O QUE MUDOU"
        title="Alertas"
        description="Mudanças confirmadas de preço, disponibilidade e monitoramento."
        action={
          <button className="button" onClick={props.onChanged}>
            <RefreshCw size={16} />
            Atualizar
          </button>
        }
      />
      <div className="panel radar-result-filters">
        <label>
          Exibir
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="unread">Não lidos</option>
            <option value="all">Todos os não arquivados</option>
            <option value="archived">Arquivados</option>
          </select>
        </label>
        <span>{props.authenticated ? `${total} alertas` : 'Entre para acessar seus alertas'}</span>
        <button
          className="text-button purple-text"
          onClick={() => navigateRadar('radar', { settings: '1' })}
        >
          Configurar Telegram opcional
        </button>
      </div>
      <ErrorNotice message={error} />
      {loading ? (
        <Loading />
      ) : rows.length ? (
        <section className="panel radar-alert-list">
          {rows.map((row) => (
            <article className={`radar-alert ${row.read_at ? 'is-read' : ''}`} key={row.id}>
              <span
                className={`radar-alert-icon ${row.kind === 'collection_failure' ? 'warning' : ''}`}
              >
                <BellRing size={21} />
              </span>
              <div className="radar-alert-body">
                <div className="radar-alert-top">
                  <Badge tone={row.kind === 'collection_failure' ? 'orange' : 'purple'}>
                    {alertNames[row.kind] || row.kind}
                  </Badge>
                  {!row.read_at && <Badge tone="green">Não lido</Badge>}
                  <time>{dateTime(row.created_at)}</time>
                </div>
                <h3>{row.title}</h3>
                <p>{row.detail}</p>
                {['sent', 'failed', 'uncertain'].includes(row.delivery_status) && (
                  <small>
                    Telegram:{' '}
                    {row.delivery_status === 'sent'
                      ? 'enviado'
                      : row.delivery_status === 'failed'
                        ? 'falhou'
                        : 'envio incerto, sem repetição automática'}
                  </small>
                )}
                <div className="actions">
                  <button
                    className="text-button purple-text"
                    onClick={() =>
                      navigateRadar(
                        'radar',
                        row.discovered_offer_id
                          ? {
                              tab: 'results',
                              monitor: row.monitor_id,
                              offer: row.discovered_offer_id,
                            }
                          : { monitor: row.monitor_id },
                      )
                    }
                  >
                    <ArrowUpRight size={15} />
                    {row.discovered_offer_id ? 'Abrir oferta' : 'Abrir monitor'}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => change(row.id, { read: !row.read_at })}
                  >
                    <CheckCheck size={15} />
                    {row.read_at ? 'Marcar não lido' : 'Marcar como lido'}
                  </button>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => change(row.id, { archived: !row.archived_at })}
                  >
                    <Archive size={15} />
                    {row.archived_at ? 'Restaurar' : 'Arquivar'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      ) : (
        <section className="panel">
          <Empty
            title={filter === 'archived' ? 'Nenhum alerta arquivado' : 'Tudo acompanhado por aqui'}
            description="Alertas aparecem quando uma condição muda nas verificações reais. Eventos repetidos não geram novas notificações."
          />
        </section>
      )}
      <Pagination page={page} total={total} setPage={setPage} />
    </>
  );
}
