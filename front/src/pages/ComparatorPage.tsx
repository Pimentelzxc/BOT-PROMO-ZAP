import { useEffect, useState } from 'react';
import { ArrowUpRight, GitCompareArrows, History, Package, ShieldCheck } from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, money, stores } from '../lib';
import { Badge, Empty, Loading, Pagination } from '../components';
import {
  navigateRadar,
  paymentLabel,
  radarParams,
  type RadarMonitor,
  type RadarResult,
} from '../radar';
import { StoreMark } from './radar/RadarResults';
import { Heading, ErrorNotice } from './page-ui';
export function ComparatorPage(props: PageProps) {
  const [monitors, setMonitors] = useState<RadarMonitor[]>([]);
  const [monitor, setMonitor] = useState(radarParams().get('monitor') || '');
  const [rows, setRows] = useState<RadarResult[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (props.authenticated)
      api('/radar/monitors?page_size=100')
        .then((data) => setMonitors(data.items))
        .catch((e) => setError(e.message));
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
    api(
      `/radar/results?compare=true&sort=price&page=${page}${monitor ? '&monitor_id=' + monitor : ''}`,
    )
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
  }, [props.authenticated, props.refresh, monitor, page]);
  const groups = rows.reduce<Record<string, RadarResult[]>>((all, row) => {
    const key = `${row.monitor_id}:${row.identity_key}:${row.payment_key}`;
    (all[key] ||= []).push(row);
    return all;
  }, {});
  return (
    <>
      <Heading
        eyebrow="VORKA RADAR · COMPARAÇÃO COM CONTEXTO"
        title="Comparador"
        description="Compare a mesma variante, na mesma condição e modalidade de pagamento."
        action={
          <button className="button" onClick={() => navigateRadar('radar')}>
            <GitCompareArrows size={16} />
            Meus monitores
          </button>
        }
      />
      <div className="panel radar-result-filters">
        <label>
          Monitor
          <select
            value={monitor}
            onChange={(e) => {
              setMonitor(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todos os monitores</option>
            {monitors.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          <ShieldCheck size={16} />O menor preço considera todas as correspondências atuais,
          inclusive em outras páginas.
        </p>
      </div>
      <ErrorNotice message={error} />
      {loading ? (
        <Loading />
      ) : rows.length ? (
        Object.entries(groups).map(([key, items]) => {
          const group = items!;
          return (
            <section className="panel radar-compare-group" key={key}>
              <div className="panel-heading">
                <div>
                  <h2>{group[0].monitor_name}</h2>
                  <p>
                    {paymentLabel(group[0].offer)} ·{' '}
                    {group[0].offer.item_condition === 'used' ? 'Usado' : 'Novo'}
                    {group[0].offer.coupon_required
                      ? ` · cupom ${group[0].offer.coupon_code || 'obrigatório'}`
                      : ''}
                  </p>
                </div>
                <Badge tone={group[0].identity_confidence === 'high' ? 'green' : 'neutral'}>
                  {group[0].identity_method === 'gtin'
                    ? 'GTIN/EAN'
                    : group[0].identity_method === 'brand_mpn'
                      ? 'Marca + MPN'
                      : group[0].identity_method === 'brand_model_specs'
                        ? 'Modelo e especificações'
                        : 'Anúncio da mesma loja'}
                </Badge>
              </div>
              <div className="radar-table-scroll">
                <table className="radar-compare-table">
                  <thead>
                    <tr>
                      <th>Loja / produto</th>
                      <th>Preço atual</th>
                      <th>À vista / PIX</th>
                      <th>Parcelado</th>
                      <th>Cupom</th>
                      <th>Estoque / frete</th>
                      <th>Verificação / links</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.map((row) => {
                      const o = row.offer;
                      const best =
                        o.available === true &&
                        Date.now() - Date.parse(row.last_checked_at) < 86400000 &&
                        row.cross_store_comparable &&
                        row.comparable_min_price !== null &&
                        Number(o.current_price) === Number(row.comparable_min_price);
                      return (
                        <tr key={row.id} className={best ? 'radar-best-price' : ''}>
                          <td>
                            <div className="radar-table-product">
                              <div className="radar-table-image">
                                {o.image_url ? (
                                  <img
                                    src={o.image_url}
                                    alt=""
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <Package size={22} />
                                )}
                              </div>
                              <div>
                                <strong className="radar-result-store">
                                  <StoreMark slug={o.store_slug} />
                                  {stores[o.store_slug]}
                                </strong>
                                <span>{o.title}</span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <strong>{money(o.current_price)}</strong>
                            <small>{paymentLabel(o)}</small>
                            {best && <Badge tone="green">Menor comparável</Badge>}
                          </td>
                          <td>
                            {o.payment_method === 'pix' ? (
                              <>
                                {money(o.current_price)}
                                <small>PIX</small>
                              </>
                            ) : o.cash_price !== null ? (
                              money(o.cash_price)
                            ) : o.payment_method === 'cash' ? (
                              money(o.current_price)
                            ) : (
                              'Não informado'
                            )}
                          </td>
                          <td>
                            {o.installment_total !== null ? (
                              <>
                                {money(o.installment_total)}
                                <small>
                                  {o.installment_count
                                    ? `${o.installment_count} parcelas`
                                    : 'Condições na loja'}
                                </small>
                              </>
                            ) : (
                              'Não informado'
                            )}
                          </td>
                          <td>
                            {o.coupon_code || 'Não informado'}
                            {o.coupon_required && <small>Necessário para o preço</small>}
                          </td>
                          <td>
                            <Badge tone={o.available === true ? 'green' : 'neutral'}>
                              {o.available === true
                                ? 'Disponível'
                                : o.available === false
                                  ? 'Indisponível'
                                  : 'Não informado'}
                            </Badge>
                            <small>
                              Frete:{' '}
                              {o.shipping_price != null ? money(o.shipping_price) : 'a consultar'}
                            </small>
                          </td>
                          <td>
                            <time>{dateTime(row.last_checked_at)}</time>
                            <div className="actions">
                              <a
                                className="text-button purple-text"
                                href={o.original_url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Loja <ArrowUpRight size={14} />
                              </a>
                              {o.affiliate_url && (
                                <a
                                  className="text-button"
                                  href={o.affiliate_url}
                                  target="_blank"
                                  rel="noopener noreferrer sponsored"
                                >
                                  Afiliado
                                </a>
                              )}
                              <button
                                className="icon-button"
                                aria-label={`Histórico de ${stores[o.store_slug]}`}
                                onClick={() => navigateRadar('history', { match: row.id })}
                              >
                                <History size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="radar-table-note">
                {group[0].cross_store_comparable
                  ? 'Comparação sem frete, quando não informado. Confirme as condições antes de comprar.'
                  : 'Sem equivalência confirmada entre lojas ou modalidade conhecida para destacar um menor preço.'}
              </p>
            </section>
          );
        })
      ) : (
        <section className="panel">
          <Empty
            title="Compare com dados reais"
            description="Cadastre um monitor e habilite fontes autorizadas. A comparação aparece quando o Radar confirma os produtos e as condições."
            action={
              <button className="button primary" onClick={() => navigateRadar('radar')}>
                Abrir Radar de Preços
              </button>
            }
          />
        </section>
      )}
      <Pagination page={page} total={total} setPage={setPage} />
    </>
  );
}
