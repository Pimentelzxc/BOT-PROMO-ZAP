import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, Copy, Download, Image, Save } from 'lucide-react';
import type { PageProps } from '../App';
import { api, categories, dateTime, stores } from '../lib';
import { Badge, Loading } from '../components';
import { ErrorNotice, Heading } from './page-ui';

type Destination = { stores: string[]; categories: string[]; min_discount: number; max_price: number | null };
export type Brand = { name: string; logo_url: string; accent: string };
export type Site = { enabled: boolean; slug: string; description: string; cover_url: string; channel_url: string; show_images: boolean };
export type Workspace = {
  days: number[]; destination: Destination; brand: Brand; site: Site;
  channel: { channel_name: string; daily_limit: number; interval_minutes: number; start_hour: number; end_hour: number };
  schedule: { open: boolean; next: string | null };
};

export function useWorkspace(refresh: number, enabled = true) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) { setData(null); return; }
    let active = true;
    api<Workspace>('/workspace').then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [refresh, enabled]);
  return { data, error };
}

function useSave(props: PageProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(value: Partial<Workspace>, message: string) {
    setBusy(true);
    setError('');
    try {
      await api('/workspace', { method: 'PUT', body: JSON.stringify(value) });
      props.notify(message);
      props.onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

function toggled<T>(value: T, selected: T[]) {
  return selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
}

export function ScheduleDays(props: PageProps) {
  const { data, error } = useWorkspace(props.refresh);
  const [days, setDays] = useState<number[]>([]);
  const form = useSave(props);
  useEffect(() => { if (data) setDays(data.days); }, [data]);
  if (!data) return error ? <ErrorNotice message={error} /> : <Loading />;
  return (
    <form className="panel form-panel" onSubmit={(e) => { e.preventDefault(); void form.save({ days }, 'Dias de postagem salvos.'); }}>
      <h2>Dias de postagem automática</h2>
      <ErrorNotice message={form.error} />
      <div className="actions workspace-chips" role="group" aria-label="Dias de postagem">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, value) => (
          <button type="button" key={day} className={`button ${days.includes(value) ? 'primary' : 'subtle'}`}
            aria-pressed={days.includes(value)} onClick={() => setDays(toggled(value, days))}>{day}</button>
        ))}
      </div>
      <p className="muted">{data.schedule.open ? 'Dentro do horário configurado.' : data.schedule.next ? `Próxima janela em ${dateTime(data.schedule.next)}.` : 'Fora do horário configurado.'}</p>
      <div className="actions"><button className="button primary" disabled={!days.length || form.busy}><Save size={16} /> Salvar dias</button></div>
    </form>
  );
}

export function DestinationPage(props: PageProps) {
  const { data, error } = useWorkspace(props.refresh);
  const [value, setValue] = useState<Destination | null>(null);
  const [manual, setManual] = useState<{ channel: string; configured: boolean; live: boolean } | null>(null);
  const form = useSave(props);
  useEffect(() => { if (data) setValue(data.destination); }, [data]);
  useEffect(() => { api<typeof manual>('/whatsapp/manual').then(setManual).catch(() => setManual(null)); }, [props.refresh]);
  return (
    <>
      <Heading eyebrow="WHATSAPP" title="Canal de publicação" description="Confira o destino e escolha quais ofertas podem entrar na postagem automática."
        action={<button className="button" onClick={() => props.navigate('offer-inbox')}>Abrir grupo de entrada <ArrowUpRight size={16} /></button>} />
      <ErrorNotice message={error || form.error} />
      {data && value ? (
        <form className="panel form-panel" onSubmit={(e) => { e.preventDefault(); void form.save({ destination: value }, 'Filtros do canal salvos.'); }}>
          <div className="workspace-identity">
            <img width="48" height="48" src={data.brand.logo_url || '/logo.png'} alt="" />
            <div><h2>{data.channel.channel_name}</h2><p className="muted">{manual?.channel || 'Configure o canal na integração do WhatsApp.'}</p></div>
            <Badge tone={manual?.configured ? 'green' : 'neutral'}>{manual?.configured ? 'Canal configurado' : 'Aguardando configuração'}</Badge>
          </div>
          <h3>Lojas</h3>
          <div className="actions workspace-chips" role="group" aria-label="Lojas permitidas">
            {['mercado-livre', 'shopee', 'amazon'].map((slug) => (
              <button type="button" key={slug} aria-pressed={value.stores.includes(slug)} className={`button ${value.stores.includes(slug) ? 'primary' : 'subtle'}`}
                onClick={() => setValue({ ...value, stores: toggled(slug, value.stores) })}>{stores[slug]}</button>
            ))}
          </div>
          <h3>Assuntos</h3>
          <div className="actions workspace-chips" role="group" aria-label="Categorias permitidas">
            {categories.map((category) => (
              <button type="button" key={category} aria-pressed={value.categories.includes(category)} className={`button ${value.categories.includes(category) ? 'primary' : 'subtle'}`}
                onClick={() => setValue({ ...value, categories: toggled(category, value.categories) })}>{category}</button>
            ))}
          </div>
          <p className="muted">Sem categorias selecionadas, o canal aceita todos os assuntos.</p>
          <div className="field-grid">
            <label>Desconto mínimo (%)<input type="number" min={0} max={100} step={0.01} value={value.min_discount}
              onChange={(e) => setValue({ ...value, min_discount: Number(e.target.value) })} /></label>
            <label>Preço máximo (R$)<input type="number" min={0.01} max={10000000} step={0.01} placeholder="Sem limite" value={value.max_price ?? ''}
              onChange={(e) => setValue({ ...value, max_price: e.target.value ? Number(e.target.value) : null })} /></label>
          </div>
          <div className="actions">
            <button className="button primary" disabled={form.busy}><Save size={16} /> Salvar filtros</button>
            <button className="button" type="button" onClick={() => props.navigate('settings')}>Ajustar horário e frequência</button>
            <button className="button" type="button" onClick={() => props.navigate('whatsapp')}>Configurar WhatsApp</button>
          </div>
        </form>
      ) : !error && <Loading />}
    </>
  );
}

export function BrandPage(props: PageProps) {
  const { data, error } = useWorkspace(props.refresh);
  const [brand, setBrand] = useState<Brand | null>(null);
  const form = useSave(props);
  useEffect(() => { if (data) setBrand(data.brand); }, [data]);
  return (
    <>
      <Heading eyebrow="DIVULGAÇÃO" title="Marca e mensagens" description="Personalize a vitrine e os materiais que você compartilha." />
      <ErrorNotice message={error || form.error} />
      {brand ? (
        <form className="panel form-panel" onSubmit={(e) => { e.preventDefault(); void form.save({ brand }, 'Marca salva.'); }}>
          <div className="workspace-identity"><img src={brand.logo_url || '/logo.png'} width="64" height="64" alt="" /><h2>{brand.name}</h2></div>
          <div className="field-grid">
            <label>Nome da marca<input value={brand.name} required minLength={2} maxLength={80} onChange={(e) => setBrand({ ...brand, name: e.target.value })} /></label>
            <label>Cor da marca<input type="color" value={brand.accent} onChange={(e) => setBrand({ ...brand, accent: e.target.value })} /></label>
          </div>
          <label>URL do seu logo<input type="url" maxLength={2048} placeholder="Usa o logo do Vorka se estiver vazio" value={brand.logo_url}
            onChange={(e) => setBrand({ ...brand, logo_url: e.target.value })} /></label>
          <div className="actions">
            <button className="button primary" disabled={form.busy}><Save size={16} /> Salvar marca</button>
            <button className="button" type="button" onClick={() => props.navigate('templates')}>Editar modelos de mensagens</button>
            <button className="button" type="button" onClick={() => props.navigate('images')}>Criar arte de cupom</button>
          </div>
        </form>
      ) : !error && <Loading />}
    </>
  );
}

export function SitePage(props: PageProps) {
  const { data, error } = useWorkspace(props.refresh);
  const [site, setSite] = useState<Site | null>(null);
  const form = useSave(props);
  useEffect(() => { if (data) setSite(data.site); }, [data]);
  const url = data ? `${location.origin}/#vitrine/${data.site.slug}` : '';
  async function copy() {
    try { await navigator.clipboard.writeText(url); props.notify('Link da vitrine copiado.'); }
    catch { props.notify('Abra a vitrine e copie o endereço do navegador.', true); }
  }
  return (
    <>
      <Heading eyebrow="DIVULGAÇÃO" title="Site de ofertas" description="Uma vitrine pública com a sua marca, os links de afiliado e as ofertas registradas como publicadas." />
      <ErrorNotice message={error || form.error} />
      {site && data ? (
        <form className="panel form-panel" onSubmit={(e) => { e.preventDefault(); void form.save({ site }, 'Vitrine atualizada.'); }}>
          <div className="workspace-identity"><img src={data.brand.logo_url || '/logo.png'} width="48" height="48" alt="" /><h2>{data.brand.name}</h2>
            <Badge tone={data.site.enabled ? 'green' : 'neutral'}>{data.site.enabled ? 'No ar' : 'Desativada'}</Badge></div>
          <label className="checkbox-label"><input type="checkbox" checked={site.enabled} onChange={(e) => setSite({ ...site, enabled: e.target.checked })} /> Disponibilizar vitrine pública</label>
          <label className="checkbox-label"><input type="checkbox" checked={site.show_images} onChange={(e) => setSite({ ...site, show_images: e.target.checked })} /> Exibir imagens autorizadas na vitrine</label>
          <label>Endereço da vitrine<input required minLength={3} maxLength={50} pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]" value={site.slug}
            onChange={(e) => setSite({ ...site, slug: e.target.value.toLowerCase() })} /></label>
          <label>Descrição<textarea maxLength={280} value={site.description} onChange={(e) => setSite({ ...site, description: e.target.value })} /></label>
          <div className="field-grid">
            <label>URL da capa<input type="url" maxLength={2048} value={site.cover_url} onChange={(e) => setSite({ ...site, cover_url: e.target.value })} /></label>
            <label>Convite público do canal<input type="url" value={site.channel_url} placeholder="https://whatsapp.com/channel/…"
              onChange={(e) => setSite({ ...site, channel_url: e.target.value })} /></label>
          </div>
          <div className="actions">
            <button className="button primary" disabled={form.busy}><Save size={16} /> Salvar vitrine</button>
            {data.site.enabled && <><button type="button" className="button" onClick={() => void copy()}><Copy size={16} /> Copiar link</button>
              <a className="button" href={url} target="_blank" rel="noopener noreferrer">Abrir vitrine <ArrowUpRight size={16} /></a></>}
          </div>
        </form>
      ) : !error && <Loading />}
    </>
  );
}

export function ImagesPage(props: PageProps) {
  const { data, error } = useWorkspace(props.refresh);
  const [title, setTitle] = useState('Cupom disponível');
  const [code, setCode] = useState('');
  const [detail, setDetail] = useState('Confira as condições na loja');
  const [art, setArt] = useState('');
  const [artError, setArtError] = useState('');
  async function render(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    setArtError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080; canvas.height = 1080;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('O navegador não oferece suporte à geração da arte.');
      ctx.fillStyle = '#160d28'; ctx.fillRect(0, 0, 1080, 1080);
      ctx.fillStyle = data.brand.accent; ctx.fillRect(72, 72, 936, 12); ctx.fillRect(72, 700, 936, 260);
      const logo = new window.Image();
      logo.crossOrigin = 'anonymous';
      logo.src = data.brand.logo_url || '/logo.png';
      let headingX = 72;
      try {
        await logo.decode();
        const scale = 104 / Math.max(logo.naturalWidth, logo.naturalHeight);
        ctx.drawImage(logo, 72, 142, logo.naturalWidth * scale, logo.naturalHeight * scale);
        headingX = 204;
      } catch { /* O nome da marca é o fallback para imagens sem CORS. */ }
      ctx.fillStyle = '#fff'; ctx.font = '700 44px system-ui'; ctx.fillText(data.brand.name, headingX, 219, 1008 - headingX);
      ctx.font = '700 108px system-ui'; ctx.fillText(title, 72, 445, 936);
      ctx.font = '45px system-ui'; ctx.fillText(detail, 72, 561, 936);
      ctx.fillStyle = '#130a20'; ctx.fillRect(96, 731, 888, 198);
      ctx.fillStyle = '#fff'; ctx.font = '700 96px system-ui'; ctx.textAlign = 'center'; ctx.fillText(code, 540, 862, 820);
      setArt(canvas.toDataURL('image/png'));
    } catch (e) { setArtError((e as Error).message); }
  }
  return (
    <>
      <Heading eyebrow="DIVULGAÇÃO" title="Imagens" description="Gere uma arte quadrada para divulgar um cupom com as cores da sua marca." />
      <ErrorNotice message={error || artError} />
      <div className="settings-layout">
        <form className="panel form-panel" onSubmit={render}>
          <h2>Arte de cupom</h2>
          <label>Título<input value={title} required maxLength={45} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Código do cupom<input value={code} required maxLength={32} onChange={(e) => setCode(e.target.value)} /></label>
          <label>Condições<input value={detail} maxLength={85} onChange={(e) => setDetail(e.target.value)} /></label>
          <div className="actions"><button className="button primary" disabled={!data}><Image size={16} /> Gerar prévia</button>
            {art && <a className="button" download="vorka-cupom.png" href={art}><Download size={16} /> Baixar PNG</a>}</div>
        </form>
        {art && <img className="coupon-preview" src={art} alt="Prévia da arte do cupom" />}
      </div>
    </>
  );
}
