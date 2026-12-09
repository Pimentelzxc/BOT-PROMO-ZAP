import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Upload } from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, money, stores } from '../lib';
import { Empty, Loading } from '../components';
import { ErrorNotice, Heading } from './page-ui';

type Totals = { posts: number; clicks: number; sales: number; gross: number; commission: number };
type Sale = { date: string; store: string; reference: string; product: string; gross: number; commission: number; source?: 'csv' | 'shopee_estimated' };
export type Metrics = {
  from: string; to: string; totals: Totals;
  series: { day: string; posts: number; commission: number }[];
  stores: { store: string; sales: number; gross: number; commission: number }[];
  sales: Sale[];
  latest: { published_at: string; delivery_mode: string; offers: { id: string; title: string; marketplace_slug: string; image_url: string | null } }[];
};

export function metricsDate(offset = 0) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const localDate = (value: string) => value.split('-').reverse().join('/');

function parseReport(content: string): Sale[] {
  const header = 'data;loja;referencia;produto;valor;comissao';
  const [first, ...lines] = content.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (first.toLowerCase() !== header) throw new Error(`Use o cabeçalho ${header}.`);
  const amount = (value: string) => /^\d+(?:[,.]\d{1,2})?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
  return lines.filter((line) => line.trim()).map((line, index) => {
    const [date, store, reference, product, gross, commission, ...extra] = line.split(';').map((field) => field.trim());
    if (!date || !stores[store] || !reference || !product || !Number.isFinite(amount(gross)) || !Number.isFinite(amount(commission)) || extra.length)
      throw new Error(`Confira os seis campos da linha ${index + 2}.`);
    return { date, store, reference, product, gross: amount(gross), commission: amount(commission) };
  });
}

export function RecentPostings({ rows }: { rows: Metrics['latest'] }) {
  return <ul className="workspace-posts">{rows.map((row) => (
    <li key={row.offers.id}>
      {row.offers.image_url && <img src={row.offers.image_url} alt="" width="42" height="42" loading="lazy" referrerPolicy="no-referrer" />}
      <div><strong>{row.offers.title}</strong><span className="muted">{stores[row.offers.marketplace_slug]} · {row.delivery_mode === 'manual_confirmed' ? 'Confirmação manual' : 'Aceita pelo provedor'}</span></div>
      <time dateTime={row.published_at}>{dateTime(row.published_at)}</time>
    </li>
  ))}</ul>;
}

function Chart({ rows, field, title }: { rows: Metrics['series']; field: 'posts' | 'commission'; title: string }) {
  const max = Math.max(1, ...rows.map((row) => row[field]));
  return (
    <section className="panel form-panel">
      <h2>{title}</h2>
      <div className="workspace-chart" role="list" aria-label={title}>
        {rows.map((row) => {
          const label = `${localDate(row.day)} · ${field === 'commission' ? money(row[field]) : row[field]}`;
          return <div role="listitem" key={row.day} aria-label={label} title={label} className="workspace-chart-column">
            <div style={{ height: `${Math.max(1, 100 * row[field] / max)}%` }} />
          </div>;
        })}
      </div>
      <div className="workspace-chart-axis muted"><span>{localDate(rows[0].day)}</span><span>{localDate(rows[rows.length - 1].day)}</span></div>
    </section>
  );
}

export function MetricsPage(props: PageProps) {
  const [data, setData] = useState<Metrics | null>(null);
  const [from, setFrom] = useState(() => metricsDate(-6));
  const [to, setTo] = useState(() => metricsDate());
  const [report, setReport] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  useEffect(() => {
    if (!from || !to) return;
    let active = true;
    setError('');
    setData(null);
    api<Metrics>(`/workspace/metrics?from=${from}&to=${to}`).then((value) => { if (active) setData(value); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [from, to, props.refresh]);

  async function importReport(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!report) return;
    setBusy(true); setError('');
    try {
      if (report.size > 60_000) throw new Error('Divida o arquivo em relatórios menores de 60 KB.');
      const sales = parseReport(await report.text());
      if (!sales.length || sales.length > 100) throw new Error('O relatório deve ter de 1 a 100 registros.');
      await api('/workspace/sales', { method: 'POST', body: JSON.stringify({ sales }) });
      props.notify(`${sales.length} registros processados.`);
      props.onChanged();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function syncShopee() {
    setSyncing(true); setError('');
    try {
      const result = await api<{ imported: number }>('/workspace/sales/shopee', { method: 'POST', body: JSON.stringify({ from, to }) });
      props.notify(`${result.imported} pedidos concluídos sincronizados com a Shopee.`);
      props.onChanged();
    } catch (e) { setError((e as Error).message); }
    finally { setSyncing(false); }
  }

  return (
    <>
      <Heading eyebrow="RESULTADOS" title="Métricas" description="Acompanhe suas publicações, cliques rastreados e vendas dos relatórios de afiliados."
        action={<button className="button" onClick={props.onChanged}><RefreshCw size={16} /> Atualizar</button>} />
      <ErrorNotice message={error} />
      <div className="form-stack">
        <section className="panel form-panel">
          <div className="actions workspace-chips">{[[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']].map(([days, label]) => (
            <button key={label} className={`button ${from === metricsDate(1 - Number(days)) && to === metricsDate() ? 'primary' : 'subtle'}`}
              onClick={() => { setFrom(metricsDate(1 - Number(days))); setTo(metricsDate()); }}>{label}</button>
          ))}</div>
          <div className="field-grid">
            <label>De<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>Até<input type="date" value={to} max={metricsDate()} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <div className="actions"><button className="button" disabled={syncing || !from || !to || from > to} onClick={() => void syncShopee()}>
            <RefreshCw size={16} /> {syncing ? 'Sincronizando…' : 'Sincronizar vendas da Shopee'}</button></div>
          <p className="muted">A API de afiliados da Shopee traz pedidos concluídos e comissões estimadas para períodos de até 31 dias.</p>
        </section>
        {data ? (
          <>
            <div className="stats-grid">
              {[
                ['Publicações', data.totals.posts], ['Cliques rastreados', data.totals.clicks],
                ['Vendas no relatório', data.totals.sales], ['Comissão no relatório', money(data.totals.commission)],
              ].map(([label, value]) => <section className="stat-card" key={label}><span>{label}</span><strong>{value}</strong></section>)}
            </div>
            <section className="panel form-panel">
              <h2>Resultados por loja</h2>
              {data.stores.length ? <div className="radar-table-scroll"><table className="radar-compare-table">
                <thead><tr><th>Loja</th><th>Vendas</th><th>Valor vendido</th><th>Comissão</th></tr></thead>
                <tbody>{data.stores.map((store) => <tr key={store.store}><td>{stores[store.store]}</td><td>{store.sales}</td><td>{money(store.gross)}</td><td>{money(store.commission)}</td></tr>)}</tbody>
              </table></div> : <p className="muted">Nenhuma venda importada para este período.</p>}
            </section>
            <div className="settings-layout"><Chart rows={data.series} field="posts" title="Publicações por dia" /><Chart rows={data.series} field="commission" title="Comissão por dia" /></div>
            <section className="panel form-panel">
              <h2>Últimas vendas no período</h2>
              {data.sales.length ? <div className="radar-table-scroll"><table className="radar-compare-table">
                <thead><tr><th>Data</th><th>Produto</th><th>Loja</th><th>Valor</th><th>Comissão</th></tr></thead>
                <tbody>{data.sales.map((sale) => <tr key={`${sale.store}:${sale.reference}`}><td>{localDate(sale.date)}</td><td>{sale.product}</td><td>{stores[sale.store]}</td><td>{money(sale.gross)}</td><td>{money(sale.commission)}{sale.source === 'shopee_estimated' && ' (estimada)'}</td></tr>)}</tbody>
              </table></div> : <Empty title="Sem vendas no período" description="Importe o relatório de vendas da sua conta de afiliado." />}
            </section>
          </>
        ) : !error && from && to && <Loading />}
        <form className="panel form-panel" onSubmit={importReport}>
          <h2>Importar vendas e comissões</h2>
          <p className="muted">CSV separado por ponto e vírgula. Use datas AAAA-MM-DD, o código da loja e uma referência única por venda ou item do relatório.</p>
          <code>data;loja;referencia;produto;valor;comissao</code>
          <p className="muted">Lojas aceitas: mercado-livre, shopee, amazon, aliexpress e magalu. Reimportar a mesma referência atualiza a venda.</p>
          <label>Relatório CSV<input required type="file" accept=".csv,text/csv" onChange={(e) => setReport(e.target.files?.[0] || null)} /></label>
          <div className="actions"><button className="button primary" disabled={!report || busy}><Upload size={16} /> {busy ? 'Importando…' : 'Importar relatório'}</button></div>
        </form>
      </div>
    </>
  );
}
