import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowUpRight, MessageCircle, Tag } from 'lucide-react';
import { api, money, stores } from '../lib';
import { Empty, Loading } from '../components';
import type { Brand, Site } from './WorkspacePages';

type StorefrontData = {
  brand: Brand; site: Site;
  offers: { id: string; title: string; category: string; current_price: number; marketplace_slug: string; affiliate_url: string; coupon: string; image_url?: string }[];
};

export function Storefront({ slug }: { slug: string }) {
  const [data, setData] = useState<StorefrontData | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [store, setStore] = useState('');
  const [coupons, setCoupons] = useState(false);
  useEffect(() => {
    let active = true;
    setError(''); setData(null);
    api<StorefrontData>(`/storefront/${encodeURIComponent(slug)}`).then((value) => {
      if (active) setData(value);
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [slug]);
  useEffect(() => {
    if (!data) return;
    const title = document.title;
    document.title = `${data.brand.name} | Ofertas`;
    return () => { document.title = title; };
  }, [data]);
  if (!data) return <main className="storefront">{error ? <Empty title="Vitrine indisponível" description={error} /> : <Loading />}</main>;
  const filter = search.trim().toLowerCase();
  const offers = data.offers.filter((offer) => (!store || offer.marketplace_slug === store) && (!coupons || offer.coupon) &&
    `${offer.title} ${offer.category} ${offer.coupon}`.toLowerCase().includes(filter));
  return (
    <main className="storefront" style={{ '--storefront-accent': data.brand.accent } as CSSProperties}>
      <header className="storefront-hero">
        {data.site.cover_url && <img className="storefront-cover" src={data.site.cover_url} alt="" referrerPolicy="no-referrer" />}
        <div className="storefront-brand"><img src={data.brand.logo_url || '/logo.png'} width="76" height="76" alt="" referrerPolicy="no-referrer" />
          <div><h1>{data.brand.name}</h1><p>{data.site.description}</p></div>
        </div>
        {data.site.channel_url && <a className="button" href={data.site.channel_url} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} /> Seguir no WhatsApp</a>}
      </header>
      <div className="storefront-body">
        <div className="storefront-filters">
          <label>Buscar oferta<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Produto ou cupom" /></label>
          <label>Loja<select value={store} onChange={(e) => setStore(e.target.value)}><option value="">Todas as lojas</option>
            {[...new Set(data.offers.map((offer) => offer.marketplace_slug))].map((slug) => <option value={slug} key={slug}>{stores[slug] || slug}</option>)}
          </select></label>
          <label className="checkbox-label"><input type="checkbox" checked={coupons} onChange={(e) => setCoupons(e.target.checked)} /> Com cupom</label>
        </div>
        <p className="muted">Preços e estoque podem mudar. Podemos receber uma comissão pelos links da vitrine.</p>
        {offers.length ? <div className="storefront-grid">{offers.map((offer) => <article className="panel storefront-card" key={offer.id}>
          {offer.image_url && <img src={offer.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <p className="muted">{stores[offer.marketplace_slug] || offer.marketplace_slug}</p>
          <h2>{offer.title}</h2><strong>{money(offer.current_price)}</strong>
          {offer.coupon && <span className="storefront-coupon"><Tag size={15} /> Cupom {offer.coupon}</span>}
          <a className="button" href={offer.affiliate_url} target="_blank" rel="noopener noreferrer sponsored">Ver na loja <ArrowUpRight size={16} /></a>
        </article>)}</div> : <Empty title="Nenhuma oferta encontrada" description="Tente outra busca ou volte quando houver novas publicações." />}
      </div>
    </main>
  );
}
