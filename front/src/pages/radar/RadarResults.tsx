import { useEffect, useState } from 'react';
import {
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  Heart,
  History,
  Link2,
  Package,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { PageProps } from '../../App';
import { api, dateTime, money, stores } from '../../lib';
import { Badge, Empty, Loading, Modal, Pagination } from '../../components';
import { copyText, downloadDiscoveryImage } from '../../discovery';
import {
  classification,
  navigateRadar,
  paymentLabel,
  radarParams,
  radarStores,
  renderRadarPreview,
  defaultRadarSettings,
  type RadarMonitor,
  type RadarResult,
} from '../../radar';
import { ErrorNotice } from '../page-ui';
export function StoreMark({ slug }: { slug: string }) {
  const [failed, setFailed] = useState(false);
  const origin: Record<string, string> = {
    'mercado-livre': 'https://www.mercadolivre.com.br',
    amazon: 'https://www.amazon.com.br',
    shopee: 'https://shopee.com.br',
    pichau: 'https://www.pichau.com.br',
    kabum: 'https://www.kabum.com.br',
    terabyte: 'https://www.terabyteshop.com.br',
  };
  return (
    <span className={`radar-store-mark store-${slug}`} aria-hidden="true">
      {!failed && origin[slug] ? (
        <img
          src={`${origin[slug]}/favicon.ico`}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : slug === 'mercado-livre' ? (
        'ML'
      ) : slug === 'kabum' ? (
        'K!'
      ) : slug === 'amazon' ? (
        'a'
      ) : (
        slug[0].toUpperCase()
      )}
    </span>
  );
}
export function RadarResults(props: PageProps) {
  const [monitors, setMonitors] = useState<RadarMonitor[]>([]);
  const [selected, setSelected] = useState(radarParams().get('monitor') || '');
  const [store, setStore] = useState('');
  const [sort, setSort] = useState('score');
  const [rows, setRows] = useState<RadarResult[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<RadarResult | null>(null);
  const [mark, setMark] = useState<RadarResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [working, setWorking] = useState(false);
  const [template, setTemplate] = useState(defaultRadarSettings.template_body);
  const parameterMonitor = radarParams().get('monitor') || '';
  const parameterOffer = radarParams().get('offer') || '';
  useEffect(() => {
    if (props.authenticated)
      Promise.all([api('/radar/monitors?page_size=100'), api('/radar/settings')])
        .then(([data, settings]) => {
          setMonitors(data.items);
          setTemplate(settings.template_body || defaultRadarSettings.template_body);
        })
        .catch((e) => setError(e.message));
    else setMonitors([]);
  }, [props.authenticated, props.refresh]);
  useEffect(() => {
    if (!props.authenticated) {
      setRows([]);
      setTotal(0);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    const query = new URLSearchParams({
      page: String(page),
      sort,
      ...(radarParams().get('offer') ? { offer_id: radarParams().get('offer')! } : {}),
      ...(selected ? { monitor_id: selected } : {}),
      ...(store ? { store } : {}),
    });
    api(`/radar/results?${query}`)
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
  }, [props.authenticated, props.refresh, selected, store, sort, page, parameterOffer]);
  useEffect(() => {
    setSelected(radarParams().get('monitor') || '');
    setPage(1);
  }, [parameterMonitor]);
  async function patch(row: RadarResult, changes: object) {
    setWorking(true);
    try {
      await api(`/discovery/offers/${row.discovered_offer_id}`, {
        method: 'PATCH',
        body: JSON.stringify(changes),
      });
      props.onChanged();
      return true;
    } catch (e) {
      props.notify((e as Error).message, true);
      return false;
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <div className="panel radar-result-filters">
        <label>
          Monitor
          <select
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todos os monitores</option>
            {monitors.map((monitor) => (
              <option key={monitor.id} value={monitor.id}>
                {monitor.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Loja
          <select
            value={store}
            onChange={(e) => {
              setStore(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todas as lojas</option>
            {radarStores.map((slug) => (
              <option value={slug} key={slug}>
                {stores[slug]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ordenar
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
          >
            <option value="score">Maior pontuação</option>
            <option value="price">Menor preço</option>
            <option value="recent">Verificação recente</option>
          </select>
        </label>
        <span>
          {props.authenticated ? `${total} resultados` : 'Entre para consultar resultados'}
        </span>
      </div>
      <ErrorNotice message={error} />
      {loading ? (
        <Loading />
      ) : rows.length ? (
        <div className="radar-result-grid">
          {rows.map((row) => (
            <article className="radar-result-card" key={row.id}>
              <div className="radar-result-image">
                {row.offer.image_url ? (
                  <img
                    src={row.offer.image_url}
                    alt={row.offer.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                  />
                ) : (
                  <Package size={44} />
                )}
                <Badge tone={row.offer.source_kind === 'official_api' ? 'purple' : 'neutral'}>
                  {row.offer.source_kind === 'official_api' ? 'API oficial' : 'Revisão manual'}
                </Badge>
                <button
                  className={`favorite-button ${row.offer.favorite ? 'is-favorite' : ''}`}
                  aria-label={row.offer.favorite ? 'Remover dos favoritos' : 'Favoritar oferta'}
                  disabled={working}
                  onClick={() => patch(row, { favorite: !row.offer.favorite })}
                >
                  <Heart size={17} fill={row.offer.favorite ? 'currentColor' : 'none'} />
                </button>
              </div>
              <div className="radar-result-body">
                <div className="radar-result-store">
                  <StoreMark slug={row.offer.store_slug} />
                  <strong>{stores[row.offer.store_slug]}</strong>
                  <span>{row.current_score}/100</span>
                </div>
                <h3>{row.offer.title}</h3>
                <p className="radar-result-monitor">{row.monitor_name}</p>
                <div className="radar-result-price">
                  {row.previous_comparable_price !== null && (
                    <small>Anterior registrado: {money(row.previous_comparable_price)}</small>
                  )}
                  <strong>{money(row.offer.current_price)}</strong>
                  <span>
                    {paymentLabel(row.offer)}
                    {row.offer.coupon_required ? ' · cupom necessário' : ''}
                  </span>
                </div>
                <div className="radar-target-line">
                  <span>Seu alvo</span>
                  <strong>{row.target_price ? money(row.target_price) : 'Não definido'}</strong>
                </div>
                <div className="radar-score-line">
                  <Badge tone={row.current_score >= 75 ? 'green' : 'purple'}>
                    {classification(row.current_score)}
                  </Badge>
                  <Badge tone={row.offer.available === true ? 'green' : 'neutral'}>
                    {row.offer.available === true
                      ? 'Disponível'
                      : row.offer.available === false
                        ? 'Indisponível'
                        : 'Estoque não informado'}
                  </Badge>
                </div>
                {row.history_confidence === 'limited_history' && (
                  <p className="radar-confidence">
                    <ShieldCheck size={14} />
                    Histórico insuficiente · confiança limitada
                  </p>
                )}
                <p className="radar-history-summary">
                  {row.history_samples} verificações anteriores
                  {(row.verified_discount || 0) > 0
                    ? ` · ${row.verified_discount}% abaixo da referência observada`
                    : ''}
                </p>
                <time>Verificado em {dateTime(row.last_checked_at)}</time>
                <pre className="discovery-description">
                  {renderRadarPreview(row.offer, row, template)}
                </pre>
                <div className="discovery-actions">
                  <button
                    className="button small primary"
                    disabled={working}
                    onClick={async () => {
                      if (!row.offer.affiliate_url) {
                        setEditing(row);
                        return;
                      }
                      setWorking(true);
                      try {
                        const response = await api(`/radar/results/${row.id}/message`);
                        await copyText(response.message);
                        props.notify('Divulgação do Radar copiada.');
                      } catch (e) {
                        props.notify((e as Error).message, true);
                      } finally {
                        setWorking(false);
                      }
                    }}
                  >
                    <Copy size={14} />
                    Copiar divulgação
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Editar descrição e afiliado"
                    onClick={() => setEditing(row)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Copiar link"
                    onClick={async () => {
                      try {
                        await copyText(row.offer.affiliate_url || row.offer.original_url);
                        props.notify('Link copiado.');
                      } catch {
                        props.notify('Não foi possível copiar o link.', true);
                      }
                    }}
                  >
                    <Link2 size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Baixar imagem autorizada"
                    disabled={!row.offer.image_url || !row.can_download_image || working}
                    onClick={async () => {
                      setWorking(true);
                      try {
                        await downloadDiscoveryImage(row.discovered_offer_id);
                      } catch (e) {
                        props.notify((e as Error).message, true);
                      } finally {
                        setWorking(false);
                      }
                    }}
                  >
                    <Download size={16} />
                  </button>
                  <a
                    className="icon-button"
                    href={row.offer.original_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Abrir produto na loja"
                  >
                    <ExternalLink size={16} />
                  </a>
                  <button
                    className="icon-button"
                    aria-label="Visualizar histórico"
                    onClick={() =>
                      navigateRadar('history', { match: row.id, monitor: row.monitor_id })
                    }
                  >
                    <History size={16} />
                  </button>
                </div>
                <div className="discovery-secondary">
                  <button
                    className="text-button"
                    disabled={Boolean(row.offer.published_at) || working}
                    onClick={() => {
                      setMark(row);
                      setConfirmed(false);
                    }}
                  >
                    <CheckCheck size={14} />
                    {row.offer.published_at ? 'Publicação registrada' : 'Marcar como publicado'}
                  </button>
                  <button
                    className="text-button"
                    disabled={working}
                    onClick={() => patch(row, { discarded: true })}
                  >
                    <Trash2 size={14} />
                    Descartar
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="panel">
          <Empty
            title="Nenhuma correspondência nestes filtros"
            description="O Radar só apresenta produtos que atendem ao monitor. Não há estimativas de preço nem resultados fictícios."
          />
        </section>
      )}
      <Pagination page={page} total={total} setPage={setPage} />
      {editing && (
        <RadarOfferEditor {...props} row={editing} onClose={() => setEditing(null)} />
      )}{' '}
      {mark && (
        <Modal title="Registrar publicação manual" onClose={() => setMark(null)}>
          <p>
            Este registro não envia mensagens. Confirme apenas depois de publicar “
            {mark.offer.title}” no canal.
          </p>
          <label className="checkbox-label confirmation">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Verifiquei preço e disponibilidade e já publiquei manualmente.
          </label>
          <button
            className="button primary"
            disabled={!confirmed || working}
            onClick={async () => {
              if (await patch(mark, { published: true, confirmed: true })) {
                setMark(null);
                props.notify('Publicação manual registrada.');
              }
            }}
          >
            Confirmar registro
          </button>
        </Modal>
      )}
    </>
  );
}
function RadarOfferEditor(props: PageProps & { row: RadarResult; onClose: () => void }) {
  const [affiliate, setAffiliate] = useState(props.row.offer.affiliate_url || '');
  const [description, setDescription] = useState(
    props.row.offer.promotional_description || `🛍️ ${props.row.offer.title}`,
  );
  const [template, setTemplate] = useState(defaultRadarSettings.template_body);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/radar/results/${props.row.id}/message`)
      .then((result) => setTemplate(result.template_body))
      .catch((e) => setError(e.message));
  }, [props.row.id]);
  async function save(copy: boolean) {
    setBusy(true);
    setError('');
    try {
      await api(`/discovery/offers/${props.row.discovered_offer_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          affiliate_url: affiliate || null,
          promotional_description: description,
        }),
      });
      props.onChanged();
      if (copy) {
        const result = await api(`/radar/results/${props.row.id}/message`);
        await copyText(result.message);
      }
      props.notify(copy ? 'Divulgação salva e copiada.' : 'Divulgação salva para revisão manual.');
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Editar divulgação do Radar" onClose={props.onClose}>
      <ErrorNotice message={error} />
      <div className="form-stack">
        <label>
          Link de afiliado manual
          <input
            type="url"
            value={affiliate}
            onChange={(e) => setAffiliate(e.target.value)}
            maxLength={2048}
          />
          <small>
            Sem afiliado, a divulgação usa o link original. Alterações exigem revisão manual da
            fila.
          </small>
        </label>
        <label>
          Descrição de abertura
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={3000}
          />
        </label>
        <pre className="message-output">
          {renderRadarPreview(
            {
              ...props.row.offer,
              affiliate_url: affiliate || null,
              promotional_description: description,
            },
            props.row,
            template,
          )}
        </pre>
        <div className="actions">
          <button
            className="button"
            disabled={busy || !description.trim()}
            onClick={() => save(false)}
          >
            Salvar
          </button>
          <button
            className="button primary"
            disabled={busy || !description.trim()}
            onClick={() => save(true)}
          >
            <Copy size={15} />
            Salvar e copiar
          </button>
        </div>
      </div>
    </Modal>
  );
}
