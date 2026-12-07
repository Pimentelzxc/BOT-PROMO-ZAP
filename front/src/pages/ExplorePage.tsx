import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Heart,
  History,
  Link2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Zap,
} from 'lucide-react';
import type { PageProps } from '../App';
import { activeStores, api, categories, dateTime, money, stores } from '../lib';
import { Badge, Empty, Loading, Modal, Pagination } from '../components';
import {
  sourceLabels,
  draftDiscovery,
  downloadDiscoveryImage,
  copyText,
  type DiscoveredOffer,
} from '../discovery';
import { Heading, ErrorNotice } from './page-ui';

const blankFilters = {
  search: '',
  store: '',
  source: '',
  category: '',
  min_price: '',
  max_price: '',
  min_discount: '',
  availability: '',
  affiliate: '',
  after: '',
  before: '',
  historical_low: false,
  unpublished: true,
  favorite: false,
  discarded: false,
  configured_only: true,
  sort: 'relevance',
};
export function ExplorePage(props: PageProps) {
  const [filters, setFilters] = useState(blankFilters);
  const [applied, setApplied] = useState(blankFilters);
  const [advanced, setAdvanced] = useState(false);
  const [offers, setOffers] = useState<DiscoveredOffer[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<DiscoveredOffer | null>(null);
  const [history, setHistory] = useState<DiscoveredOffer | null>(null);
  const [mark, setMark] = useState<DiscoveredOffer | null>(null);
  const [importing, setImporting] = useState(false);
  const [working, setWorking] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    if (!props.authenticated) {
      setOffers([]);
      setTotal(0);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(applied)) {
      if ((value === false && key !== 'configured_only') || value === '') continue;
      if (key === 'after') params.set(key, new Date(`${value}T00:00:00-03:00`).toISOString());
      else if (key === 'before') params.set(key, new Date(`${value}T23:59:59-03:00`).toISOString());
      else params.set(key, String(value));
    }
    api(`/discovery/offers?${params}`)
      .then((data) => {
        if (active) {
          setOffers(data.items);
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
  }, [props.authenticated, props.refresh, applied, page]);
  function filter<K extends keyof typeof blankFilters>(key: K, value: (typeof blankFilters)[K]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }
  async function patch(offer: DiscoveredOffer, changes: object) {
    setWorking(true);
    try {
      await api(`/discovery/offers/${offer.id}`, {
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
  async function copyOffer(offer: DiscoveredOffer) {
    setWorking(true);
    try {
      const data = await api(`/discovery/offers/${offer.id}/message`);
      await copyText(data.message);
      props.notify(
        offer.affiliate_url
          ? 'Divulgação copiada com seu link de afiliado.'
          : 'Divulgação copiada com o link original, sem comissão de afiliado.',
      );
    } catch (e) {
      props.notify((e as Error).message, true);
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="ENCONTRE A PRÓXIMA OPORTUNIDADE"
        title="Explorar Ofertas"
        description="Descobertas com contexto, histórico e a decisão final nas suas mãos."
        action={
          <div className="actions">
            <button
              className="button subtle"
              onClick={props.onChanged}
              aria-label="Atualizar descobertas"
            >
              <RefreshCw size={16} />
            </button>
            <button
              className="button primary"
              disabled={!props.authenticated}
              onClick={() => setImporting(true)}
            >
              <Plus size={16} />
              Importar manualmente
            </button>
          </div>
        }
      />
      <div className="discovery-mode-grid">
        <div className="discovery-mode">
          <span className="connection-icon purple">
            <Zap size={22} />
          </span>
          <div>
            <strong>API oficial</strong>
            <p>Automação só com preço, estoque e link de afiliado validados.</p>
          </div>
          <Badge tone="purple">Validação obrigatória</Badge>
        </div>
        <div className="discovery-mode">
          <span className="connection-icon orange">
            <ShieldCheck size={22} />
          </span>
          <div>
            <strong>Web Scraping autorizado</strong>
            <p>Selecione, edite e divulgue manualmente. Sem envio automático.</p>
          </div>
          <Badge tone="neutral">Seu controle</Badge>
        </div>
      </div>
      <form
        className="panel explore-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied({ ...filters });
        }}
      >
        <div className="explore-filter-top">
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label="Buscar ofertas descobertas"
              placeholder="Produto, modelo ou palavra-chave…"
              value={filters.search}
              onChange={(e) => filter('search', e.target.value)}
            />
          </div>
          <select
            aria-label="Loja"
            value={filters.store}
            onChange={(e) => filter('store', e.target.value)}
          >
            <option value="">Todas as lojas</option>
            {Object.entries(activeStores).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Ordenar ofertas"
            value={filters.sort}
            onChange={(e) => filter('sort', e.target.value)}
          >
            <option value="relevance">Mais relevantes</option>
            <option value="discount">Maior desconto observado</option>
            <option value="price">Menor preço</option>
            <option value="recent">Mais recentes</option>
          </select>
          <button
            type="button"
            className="button"
            aria-expanded={advanced}
            onClick={() => setAdvanced((value) => !value)}
          >
            <SlidersHorizontal size={16} />
            Filtros
          </button>
          <button className="button primary">
            <Search size={15} />
            Buscar
          </button>
        </div>
        {advanced && (
          <div className="advanced-filters">
            <label>
              Categoria
              <select value={filters.category} onChange={(e) => filter('category', e.target.value)}>
                <option value="">Todas as categorias</option>
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Origem
              <select value={filters.source} onChange={(e) => filter('source', e.target.value)}>
                <option value="">Todas as origens</option>
                {Object.entries(sourceLabels)
                  .filter(([id]) => id !== 'disabled')
                  .map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Preço mínimo (R$)
              <input
                type="number"
                min={0}
                step="0.01"
                value={filters.min_price}
                onChange={(e) => filter('min_price', e.target.value)}
              />
            </label>
            <label>
              Preço máximo (R$)
              <input
                type="number"
                min={0.01}
                step="0.01"
                value={filters.max_price}
                onChange={(e) => filter('max_price', e.target.value)}
              />
            </label>
            <label>
              Desconto mínimo observado (%)
              <input
                type="number"
                min={0}
                max={99}
                value={filters.min_discount}
                onChange={(e) => filter('min_discount', e.target.value)}
              />
            </label>
            <label>
              Disponibilidade
              <select
                value={filters.availability}
                onChange={(e) => filter('availability', e.target.value)}
              >
                <option value="">Todas</option>
                <option value="true">Disponível</option>
                <option value="false">Indisponível</option>
                <option value="unknown">Não informada</option>
              </select>
            </label>
            <label>
              Link de afiliado
              <select
                value={filters.affiliate}
                onChange={(e) => filter('affiliate', e.target.value)}
              >
                <option value="">Com ou sem link</option>
                <option value="yes">Com link de afiliado</option>
                <option value="no">Sem link de afiliado</option>
              </select>
            </label>
            <label>
              Descobertas a partir de
              <input
                type="date"
                value={filters.after}
                onChange={(e) => filter('after', e.target.value)}
              />
            </label>
            <label>
              Descobertas até
              <input
                type="date"
                value={filters.before}
                onChange={(e) => filter('before', e.target.value)}
              />
            </label>
            <div className="explore-checkboxes">
              {(
                [
                  ['historical_low', 'Menor preço já observado'],
                  ['unpublished', 'Ainda não publicadas'],
                  ['favorite', 'Somente favoritas'],
                  ['discarded', 'Mostrar descartadas'],
                  ['configured_only', 'Respeitar os filtros de cada loja'],
                ] as const
              ).map(([key, label]) => (
                <label className="checkbox-label" key={key}>
                  <input
                    type="checkbox"
                    checked={filters[key]}
                    onChange={(e) => filter(key, e.target.checked)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="filter-note">
          <span>
            <Filter size={13} />
            {props.authenticated ? `${total} resultados` : 'Entre para acessar suas descobertas'} ·
            desconto calculado sobre histórico observado
          </span>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setFilters(blankFilters);
              setApplied(blankFilters);
              setPage(1);
            }}
          >
            Limpar filtros
          </button>
        </div>
      </form>
      <ErrorNotice message={error} />
      {!props.authenticated && (
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            Conecte o Supabase e entre para coletar ou importar produtos. Nenhum resultado fictício
            é exibido aqui.
          </span>
        </div>
      )}
      {loading ? (
        <Loading />
      ) : offers.length ? (
        <div className="discovered-grid">
          {offers.map((offer) => (
            <article
              className={`discovered-card ${offer.discarded ? 'discarded-card' : ''}`}
              key={offer.id}
            >
              <div className="discovered-image">
                {offer.image_url ? (
                  <img
                    src={offer.image_url}
                    alt={offer.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Package size={46} />
                )}
                <span className="discovered-source">
                  <Badge tone={offer.source_kind === 'official_api' ? 'purple' : 'neutral'}>
                    {sourceLabels[offer.source_kind]}
                  </Badge>
                </span>
                <button
                  className={`favorite-button ${offer.favorite ? 'is-favorite' : ''}`}
                  disabled={working}
                  onClick={() => patch(offer, { favorite: !offer.favorite })}
                  aria-label={offer.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
                >
                  <Heart size={18} fill={offer.favorite ? 'currentColor' : 'none'} />
                </button>
                {(offer.discount_pct || 0) > 0 && (
                  <span className="discovered-discount">
                    −{offer.discount_pct}%<small>no histórico</small>
                  </span>
                )}
              </div>
              <div className="discovered-body">
                <div className="discovered-store">
                  <strong>{stores[offer.store_slug]}</strong>
                  <span title={JSON.stringify(offer.score_details)}>
                    Relevância {offer.relevance_score}/100
                  </span>
                </div>
                <h3>{offer.title}</h3>
                <span className="discovered-category">{offer.category}</span>
                <div className="discovered-price">
                  {offer.previous_price !== null && (
                    <span>Anterior observado: {money(offer.previous_price)}</span>
                  )}
                  <strong>
                    {offer.price_basis === 'variant_minimum' ? 'A partir de ' : ''}
                    {money(offer.current_price)}
                  </strong>
                  <small>
                    {offer.price_basis === 'cash'
                      ? 'Preço à vista'
                      : offer.price_basis === 'installment'
                        ? 'Preço total parcelado'
                        : 'Condição de pagamento não especificada'}
                  </small>
                </div>
                <div className="payment-details">
                  <span>
                    À vista <b>{offer.cash_price ? money(offer.cash_price) : 'Não informado'}</b>
                  </span>
                  <span>
                    Parcelado{' '}
                    <b>
                      {offer.installment_total
                        ? `${offer.installment_count || '—'}x · total ${money(offer.installment_total)}`
                        : 'Não informado'}
                    </b>
                  </span>
                </div>
                <div className="discovered-tags">
                  <Badge tone={offer.available === true ? 'green' : 'neutral'}>
                    {offer.available === null
                      ? 'Disponibilidade não informada'
                      : offer.available
                        ? 'Disponível'
                        : 'Indisponível'}
                  </Badge>
                  {offer.historical_low_now && <Badge tone="purple">Menor preço observado</Badge>}
                  {offer.rating !== null && <Badge tone="neutral">★ {offer.rating}/5</Badge>}
                  {offer.published_at && (
                    <Badge tone="green">
                      {offer.publication_method === 'provider_accepted'
                        ? 'Aceita pelo provedor'
                        : 'Publicada manualmente'}
                    </Badge>
                  )}
                </div>
                <p className="discovery-checked">Verificada em {dateTime(offer.last_checked_at)}</p>
                <pre className="discovery-description">{draftDiscovery(offer)}</pre>
                <div className="affiliate-state">
                  <Link2 size={13} />
                  {offer.affiliate_url
                    ? offer.affiliate_verified
                      ? 'Link retornado pela API oficial'
                      : 'Link de afiliado manual'
                    : 'Sem link de afiliado'}
                  <button className="text-button" onClick={() => setEditing(offer)}>
                    Editar
                  </button>
                </div>
                <div className="discovery-actions">
                  <button
                    className="button small primary"
                    disabled={working}
                    onClick={() => (offer.affiliate_url ? copyOffer(offer) : setEditing(offer))}
                  >
                    <Copy size={14} />
                    Copiar descrição
                  </button>
                  <button className="button small" onClick={() => setEditing(offer)}>
                    <Pencil size={14} />
                    Editar divulgação
                  </button>
                  <button
                    className="icon-button"
                    title={
                      offer.can_download_image
                        ? 'Baixar imagem autorizada'
                        : 'Download não autorizado nas configurações da loja'
                    }
                    aria-label="Baixar imagem"
                    disabled={!offer.image_url || !offer.can_download_image || working}
                    onClick={async () => {
                      setWorking(true);
                      try {
                        await downloadDiscoveryImage(offer.id);
                      } catch (e) {
                        props.notify((e as Error).message, true);
                      } finally {
                        setWorking(false);
                      }
                    }}
                  >
                    <Download size={16} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Copiar link"
                    onClick={async () => {
                      try {
                        await copyText(offer.affiliate_url || offer.original_url);
                        props.notify('Link copiado.');
                      } catch {
                        props.notify('Não foi possível acessar a área de transferência.', true);
                      }
                    }}
                  >
                    <Link2 size={16} />
                  </button>
                  <a
                    className="icon-button"
                    href={offer.original_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Abrir produto na loja"
                  >
                    <ExternalLink size={16} />
                  </a>
                  <button
                    className="icon-button"
                    aria-label="Ver histórico de preços"
                    onClick={() => setHistory(offer)}
                  >
                    <History size={16} />
                  </button>
                </div>
                <div className="discovery-secondary">
                  <button
                    className="text-button"
                    disabled={Boolean(offer.published_at) || working}
                    onClick={() => {
                      setMark(offer);
                      setConfirmed(false);
                    }}
                  >
                    <CheckCheck size={14} />
                    Marcar como publicada
                  </button>
                  <button
                    className="text-button"
                    disabled={working}
                    onClick={() => patch(offer, { discarded: !offer.discarded })}
                  >
                    {offer.discarded ? <Undo2 size={14} /> : <Trash2 size={14} />}{' '}
                    {offer.discarded ? 'Restaurar' : 'Descartar'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="panel">
          <Empty
            title={
              props.authenticated
                ? 'Nenhuma oferta nestes filtros'
                : 'Suas próximas descobertas começam aqui'
            }
            description={
              props.authenticated
                ? 'Configure uma fonte autorizada, execute uma coleta ou importe produtos manualmente.'
                : 'APIs oficiais e coleta autorizada compartilham a central, com regras de publicação independentes.'
            }
            action={
              <button className="button" onClick={() => props.navigate('stores')}>
                <SlidersHorizontal size={16} />
                Configurar lojas
                <ArrowRight size={15} />
              </button>
            }
          />
        </section>
      )}
      {offers.length > 0 && <Pagination page={page} total={total} setPage={setPage} />}
      {editing && <EditDiscovery offer={editing} {...props} onClose={() => setEditing(null)} />}
      {history && <DiscoveryHistory offer={history} onClose={() => setHistory(null)} />}
      {importing && <ManualDiscovery {...props} onClose={() => setImporting(false)} />}
      {mark && (
        <Modal title="Registrar publicação manual" onClose={() => setMark(null)}>
          <p>
            Esta ação registra sua declaração de que já publicou “{mark.title}”. Ela não envia
            conteúdo ao WhatsApp.
          </p>
          <label className="checkbox-label confirmation">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            Revisei preço e disponibilidade e já publiquei no canal correto.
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

function EditDiscovery(props: PageProps & { offer: DiscoveredOffer; onClose: () => void }) {
  const [affiliate, setAffiliate] = useState(props.offer.affiliate_url || '');
  const [intro, setIntro] = useState(
    props.offer.promotional_description || `🛍️ ${props.offer.title}`,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(copy = false) {
    setBusy(true);
    setError('');
    try {
      await api(`/discovery/offers/${props.offer.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ affiliate_url: affiliate || null, promotional_description: intro }),
      });
      props.onChanged();
      if (copy) {
        const result = await api(`/discovery/offers/${props.offer.id}/message`);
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
    <Modal title="Editar divulgação" onClose={props.onClose}>
      <ErrorNotice message={error} />
      <div className="form-stack">
        <label>
          Link de afiliado manual
          <input
            type="url"
            value={affiliate}
            onChange={(e) => setAffiliate(e.target.value)}
            placeholder="Cole o link gerado no programa oficial"
            maxLength={2048}
          />
          <small>
            Opcional. Sem afiliado, será usado o link original. Alterar a divulgação exige revisão
            manual da fila.
          </small>
        </label>
        <label>
          Texto promocional de abertura
          <textarea
            rows={3}
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            maxLength={3000}
            required
          />
        </label>
        <pre className="message-output">
          {draftDiscovery({ ...props.offer, affiliate_url: affiliate || null }, intro)}
        </pre>
        <div className="actions">
          <button className="button" disabled={busy} onClick={() => save()}>
            Salvar
          </button>
          <button
            className="button primary"
            disabled={busy || !intro.trim()}
            onClick={() => save(true)}
          >
            <Copy size={15} />
            Salvar e copiar descrição
          </button>
          <button
            className="button"
            disabled={busy || !props.offer.affiliate_url || Boolean(props.offer.published_at)}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/discovery/offers/${props.offer.id}/enqueue`, {
                  method: 'POST',
                  body: '{}',
                });
                props.onChanged();
                props.navigate('queue');
                props.onClose();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Adicionar à fila manual
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DiscoveryHistory({ offer, onClose }: { offer: DiscoveredOffer; onClose: () => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/discovery/offers/${offer.id}/history`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [offer.id]);
  return (
    <Modal title="Histórico e comparação" onClose={onClose}>
      <ErrorNotice message={error} />
      <p>{offer.title}</p>
      <div className="notice">
        <History size={18} />
        <span>
          A referência é a mediana dos preços observados, com pelo menos duas observações anteriores
          distribuídas em 24h. Preço riscado da loja não é usado como prova de desconto.
        </span>
      </div>
      {data ? (
        <>
          <div className="price-history-list">
            {data.history.length ? (
              data.history.map((point: any) => (
                <div key={point.id}>
                  <time>{dateTime(point.observed_at)}</time>
                  <Badge tone="neutral">
                    {point.price_basis === 'cash'
                      ? 'À vista'
                      : point.price_basis === 'variant_minimum'
                        ? 'Mínimo de variantes'
                        : point.price_basis === 'installment'
                          ? 'Total parcelado'
                          : 'Condição não informada'}
                  </Badge>
                  <strong>{money(point.price)}</strong>
                </div>
              ))
            ) : (
              <p className="muted">Histórico ainda indisponível.</p>
            )}
          </div>
          <h3>Comparação entre lojas</h3>
          <p className="muted">
            Apenas GTIN idêntico, mesma condição de pagamento e verificação nas últimas 24h.
          </p>
          {data.comparisons.length ? (
            data.comparisons.map((item: any) => (
              <a
                className="comparison-row"
                key={item.id}
                href={item.original_url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <strong>{stores[item.store_slug]}</strong>
                <span>{money(item.current_price)}</span>
                <ExternalLink size={14} />
              </a>
            ))
          ) : (
            <p className="muted">Não há produtos equivalentes confirmados para comparar.</p>
          )}
          <details className="score-details">
            <summary>Como a relevância foi pontuada</summary>
            {Object.entries(offer.score_details).map(([key, value]) => (
              <p key={key}>
                {
                  (
                    {
                      history: 'Histórico (até 35)',
                      comparison: 'Outras lojas (até 20)',
                      rating: 'Avaliação (até 10)',
                      availability: 'Disponibilidade (até 15)',
                      category: 'Categoria (até 10)',
                      freshness: 'Atualidade na verificação (até 10)',
                    } as Record<string, string>
                  )[key]
                }
                : {Number(value).toFixed(1)}
              </p>
            ))}
            <p>
              A atualidade perde pontos ao longo de 48h. Campos desconhecidos não recebem pontos.
            </p>
          </details>
        </>
      ) : (
        <Loading />
      )}
    </Modal>
  );
}

function ManualDiscovery(props: PageProps & { onClose: () => void }) {
  const [form, setForm] = useState({
    store_slug: 'mercado-livre',
    title: '',
    original_url: '',
    image_url: '',
    current_price: '',
    cash_price: '',
    installment_total: '',
    installment_count: '',
    price_basis: 'standard',
    payment_method: 'unknown',
    item_condition: 'unknown',
    coupon_code: '',
    coupon_required: 'false',
    brand: '',
    model: '',
    mpn: '',
    category: 'Ofertas variadas',
    affiliate_url: '',
    available: 'unknown',
  });
  const [images, setImages] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const items = jsonMode
        ? JSON.parse(json)
        : [
            {
              title: form.title,
              original_url: form.original_url,
              image_url: form.image_url || null,
              current_price: Number(form.current_price),
              cash_price: form.cash_price ? Number(form.cash_price) : null,
              installment_total: form.installment_total ? Number(form.installment_total) : null,
              installment_count: form.installment_count ? Number(form.installment_count) : null,
              price_basis: form.price_basis,
              payment_method: form.payment_method,
              item_condition: form.item_condition,
              coupon_code: form.coupon_code || null,
              coupon_required: form.coupon_required === 'true',
              brand: form.brand,
              model: form.model,
              mpn: form.mpn,
              category: form.category,
              affiliate_url: form.affiliate_url || null,
              available: form.available === 'unknown' ? null : form.available === 'true',
            },
          ];
      await api('/discovery/import', {
        method: 'POST',
        body: JSON.stringify({ store_slug: form.store_slug, items, image_use_authorized: images }),
      });
      props.onChanged();
      props.notify(
        'Importação manual concluída. Estes itens não serão publicados automaticamente.',
      );
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Importar oferta manualmente" onClose={props.onClose}>
      <p className="muted">
        Use esta opção quando a loja não permite coleta ou quando os dados precisam de revisão.
      </p>
      <ErrorNotice message={error} />
      <form className="form-stack" onSubmit={submit}>
        <label>
          Loja
          <select value={form.store_slug} onChange={(e) => field('store_slug', e.target.value)}>
            {Object.entries(activeStores).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={jsonMode}
            onChange={(e) => setJsonMode(e.target.checked)}
          />
          Importar lista JSON no contrato do coletor
        </label>
        {jsonMode ? (
          <label>
            Lista JSON (até 50 produtos)
            <textarea
              rows={10}
              value={json}
              onChange={(e) => setJson(e.target.value)}
              placeholder={
                '[{"title":"Produto","original_url":"https://www.mercadolivre.com.br/...","current_price":199.9}]'
              }
              required
            />
          </label>
        ) : (
          <>
            <label>
              Título
              <input
                value={form.title}
                onChange={(e) => field('title', e.target.value)}
                minLength={3}
                maxLength={240}
                required
              />
            </label>
            <label>
              Link original
              <input
                type="url"
                value={form.original_url}
                onChange={(e) => field('original_url', e.target.value)}
                required
              />
            </label>
            <div className="field-grid">
              <label>
                Preço atual (R$)
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={form.current_price}
                  onChange={(e) => field('current_price', e.target.value)}
                  required
                />
              </label>
              <label>
                Condição do preço
                <select
                  value={form.price_basis}
                  onChange={(e) => field('price_basis', e.target.value)}
                >
                  <option value="standard">Não especificada</option>
                  <option value="cash">À vista</option>
                  <option value="installment">Total parcelado</option>
                </select>
              </label>
              <label>
                Preço à vista (R$)
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={form.cash_price}
                  onChange={(e) => field('cash_price', e.target.value)}
                />
              </label>
              <label>
                Total parcelado (R$)
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={form.installment_total}
                  onChange={(e) => field('installment_total', e.target.value)}
                />
              </label>
              <label>
                Número de parcelas
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={form.installment_count}
                  onChange={(e) => field('installment_count', e.target.value)}
                />
              </label>
              <label>
                Disponibilidade
                <select value={form.available} onChange={(e) => field('available', e.target.value)}>
                  <option value="unknown">Não informada</option>
                  <option value="true">Verifiquei: disponível</option>
                  <option value="false">Verifiquei: indisponível</option>
                </select>
              </label>
            </div>
            <div className="field-grid">
              <label>
                Condição do produto
                <select
                  value={form.item_condition}
                  onChange={(e) => field('item_condition', e.target.value)}
                >
                  <option value="unknown">Não informada</option>
                  <option value="new">Verifiquei: novo</option>
                  <option value="used">Verifiquei: usado</option>
                </select>
              </label>
              <label>
                Modalidade de pagamento
                <select
                  value={form.payment_method}
                  onChange={(e) => field('payment_method', e.target.value)}
                >
                  <option value="unknown">Não informada</option>
                  <option value="pix">PIX</option>
                  <option value="cash">À vista</option>
                  <option value="installment">Parcelado (preço total)</option>
                </select>
              </label>
              <label>
                Marca
                <input
                  value={form.brand}
                  onChange={(e) => field('brand', e.target.value)}
                  maxLength={160}
                />
              </label>
              <label>
                Modelo
                <input
                  value={form.model}
                  onChange={(e) => field('model', e.target.value)}
                  maxLength={160}
                />
              </label>
              <label>
                MPN do fabricante
                <input
                  value={form.mpn}
                  onChange={(e) => field('mpn', e.target.value)}
                  maxLength={160}
                />
              </label>
              <label>
                Cupom verificado
                <input
                  value={form.coupon_code}
                  onChange={(e) => field('coupon_code', e.target.value)}
                  maxLength={120}
                />
              </label>
              <label>
                Cupom obrigatório para o preço?
                <select
                  value={form.coupon_required}
                  onChange={(e) => field('coupon_required', e.target.value)}
                >
                  <option value="false">Não</option>
                  <option value="true">Sim</option>
                </select>
              </label>
            </div>
            <label>
              Categoria
              <select value={form.category} onChange={(e) => field('category', e.target.value)}>
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              URL da imagem
              <input
                type="url"
                value={form.image_url}
                onChange={(e) => field('image_url', e.target.value)}
              />
            </label>
            <label>
              Link de afiliado (opcional)
              <input
                type="url"
                value={form.affiliate_url}
                onChange={(e) => field('affiliate_url', e.target.value)}
              />
            </label>
          </>
        )}
        <label className="checkbox-label">
          <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} />
          Tenho autorização para exibir as imagens informadas.
        </label>
        <button className="button primary" disabled={busy}>
          {busy ? 'Importando…' : 'Importar para revisão manual'}
        </button>
      </form>
    </Modal>
  );
}
