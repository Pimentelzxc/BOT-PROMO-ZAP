import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Link2, LoaderCircle, MessageCircle, Save, ShieldCheck, WandSparkles } from 'lucide-react';
import {
  activeStores,
  api,
  categories,
  defaultTemplate,
  localDateInput,
  money,
  stores,
  toSaoPauloISO,
  type Offer,
  type OfferDraft,
  type Queue,
} from '../lib';
import { Badge } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';

const blankOffer = {
  title: '',
  original_url: '',
  affiliate_url: '',
  image_url: '',
  original_price: '',
  current_price: '',
  coupon: '',
  description: '',
  category: 'Ofertas variadas',
  marketplace_slug: 'mercado-livre',
  scheduled_at: '',
};

export function previewMessage(form: Pick<typeof blankOffer, 'title' | 'original_price' | 'current_price' | 'coupon' | 'affiliate_url' | 'description'>, template: string, signature: string) {
  const values: Record<string, string> = {
    title: form.title || 'Nome do produto',
    original_price: Number(form.original_price)
      ? `❌ De: ${money(Number(form.original_price))}`
      : '',
    current_price:
      Number(form.current_price) > 0 ? money(Number(form.current_price)) : '[preço atual]',
    coupon: form.coupon ? `🏷️ Cupom: ${form.coupon}` : '',
    link: form.affiliate_url || '[seu link de afiliado]',
    description: form.description,
    signature,
  };
  let message = template
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const disclosure = 'Link de afiliado: podemos receber uma comissão pela compra.';
  if (!message.includes(disclosure)) message += `\n\n${disclosure}`;
  return message;
}

export function NewOffer(props: PageProps & { edit: Offer | null; draft?: OfferDraft | null; onReview: (id: string) => void }) {
  const [form, setForm] = useState(blankOffer);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [error, setError] = useState('');
  const [template, setTemplate] = useState(defaultTemplate);
  const [signature, setSignature] = useState('💜 VORKA PROMO');
  useEffect(() => {
    if (props.edit) {
      const offer = props.edit;
      const relation = offer.publication_queue;
      const queue = Array.isArray(relation) ? relation[0] : (relation as Queue | undefined);
      setForm({
        title: offer.title,
        original_url: offer.original_url,
        affiliate_url: offer.affiliate_url,
        image_url: offer.image_url || '',
        original_price: offer.original_price?.toString() || '',
        current_price: offer.current_price.toString(),
        coupon: offer.coupon,
        description: offer.description,
        category: offer.category,
        marketplace_slug: offer.marketplace_slug,
        scheduled_at: queue?.scheduled_at ? localDateInput(queue.scheduled_at) : '',
      });
    } else if (props.draft) {
      const draft = props.draft;
      setForm({
        ...blankOffer,
        title: draft.title,
        original_url: draft.original_url,
        affiliate_url: draft.affiliate_url,
        current_price: draft.current_price?.toString() ?? '',
        image_url: draft.image_url,
        marketplace_slug: draft.marketplace_slug,
      });
    } else setForm(blankOffer);
    setVerified(false);
    setError('');
  }, [props.edit, props.draft]);
  useEffect(() => {
    if (!props.authenticated) return;
    Promise.all([api('/templates'), api('/settings')])
      .then(([templates, settings]) => {
        setTemplate(templates.find((t: any) => t.is_default)?.body || defaultTemplate);
        setSignature(settings?.signature ?? '💜 VORKA PROMO');
      })
      .catch((e) => setError(e.message));
  }, [props.authenticated]);
  const field = (name: keyof typeof blankOffer, value: string) => {
    setForm((v) => ({ ...v, [name]: value }));
    setVerified(false);
  };
  async function importProduct() {
    setImporting(true);
    setError('');
    try {
      const result = await api('/import', {
        method: 'POST',
        body: JSON.stringify({ url: form.original_url }),
      });
      setForm((v) => ({
        ...v,
        title: result.title,
        original_url: result.original_url,
        image_url: result.image_url || '',
        original_price: result.original_price?.toString() || '',
        current_price: result.current_price.toString(),
        marketplace_slug: result.marketplace_slug,
        affiliate_url: result.affiliate_url || v.affiliate_url,
      }));
      setVerified(false);
      props.notify(result.affiliate_url ? 'Produto e link de afiliado importados. Confira os dados antes de publicar.' : 'Informações importadas. Confira o preço e adicione seu link de afiliado.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }
  async function generateAffiliateLink() {
    setGeneratingLink(true); setError('');
    try {
      const result = await api('/mercado-livre/affiliate-link', { method: 'POST', body: JSON.stringify({ url: form.original_url }) });
      field('affiliate_url', result.affiliate_url);
      props.notify('Link de afiliado confirmado para sua etiqueta.');
    } catch (e) { setError((e as Error).message); }
    finally { setGeneratingLink(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!props.authenticated) throw new Error('Entre na sua conta antes de salvar uma oferta.');
      const payload = {
        ...form,
        original_price: form.original_price ? Number(form.original_price) : null,
        current_price: Number(form.current_price),
        scheduled_at: form.scheduled_at ? toSaoPauloISO(form.scheduled_at) : null,
        price_verified: verified,
      };
      const result = await api<{ id: string }>(props.edit ? `/offers/${props.edit.id}` : '/offers', {
        method: props.edit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      props.notify('Oferta salva e enviada para aprovação.');
      props.onChanged();
      if (props.draft && !form.scheduled_at) props.onReview(result.id);
      else props.navigate('queue');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const preview = previewMessage(form, template, signature);
  return (
    <>
      <Heading
        eyebrow="UMA NOVA OPORTUNIDADE"
        title={props.edit ? 'Editar oferta' : 'Nova oferta'}
        description="Do link à mensagem. Prepare sua próxima boa oportunidade."
      />
      <ErrorNotice message={error} />
      {props.draft?.notice && <div className="notice"><ShieldCheck size={18} /><span>{props.draft.notice}</span></div>}
      {!props.authenticated && (
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            Você pode preparar a mensagem. Para salvar, configure o Supabase e entre na sua conta.
          </span>
        </div>
      )}
      <form onSubmit={submit} className="editor-grid">
        <div className="form-stack">
          <section className="panel form-panel">
            <div className="section-title">
              <span className="step-number">01</span>
              <div>
                <h2>Comece pelo produto</h2>
                <p>Importe do Mercado Livre ou preencha os dados abaixo.</p>
                <button className="text-button" type="button" onClick={() => props.navigate('offer-inbox')}>
                  Preparar a partir de um link do WhatsApp
                </button>
              </div>
            </div>
            <label>
              Link original do produto <span className="required">*</span>
              <div className="import-row">
                <input
                  type="url"
                  placeholder="https://produto.mercadolivre.com.br/MLB-…"
                  value={form.original_url}
                  disabled={importing || generatingLink}
                  onChange={(e) => field('original_url', e.target.value)}
                  required
                  maxLength={2048}
                />
                <button
                  type="button"
                  className="button"
                  disabled={importing || !props.authenticated || !form.original_url}
                  onClick={importProduct}
                >
                  {importing ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <WandSparkles size={16} />
                  )}
                  Importar
                </button>
              </div>
            </label>
            <div className="field-grid">
              <label>
                Marketplace
                <select
                  value={form.marketplace_slug}
                  onChange={(e) => field('marketplace_slug', e.target.value)}
                >
                  {!activeStores[form.marketplace_slug] && stores[form.marketplace_slug] && (
                    <option value={form.marketplace_slug}>{stores[form.marketplace_slug]} · histórico</option>
                  )}
                  {Object.entries(activeStores).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Categoria
                <select value={form.category} onChange={(e) => field('category', e.target.value)}>
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Título da oferta <span className="required">*</span>
              <input
                value={form.title}
                onChange={(e) => field('title', e.target.value)}
                placeholder="Qual é a boa de hoje?"
                minLength={3}
                maxLength={240}
                required
              />
            </label>
            <label>
              URL da imagem
              <input
                type="url"
                value={form.image_url}
                onChange={(e) => field('image_url', e.target.value)}
                placeholder="https://…"
                maxLength={2048}
              />
              <small>Use uma imagem que você tenha autorização para divulgar.</small>
            </label>
          </section>
          <section className="panel form-panel">
            <div className="section-title">
              <span className="step-number">02</span>
              <div>
                <h2>Os detalhes da oportunidade</h2>
                <p>Informe somente preços e descontos que você verificou.</p>
              </div>
            </div>
            <div className="field-grid">
              <label>
                Preço original (R$)
                <input
                  type="number"
                  min="0.01"
                  max="10000000"
                  step="0.01"
                  placeholder="Opcional"
                  value={form.original_price}
                  onChange={(e) => field('original_price', e.target.value)}
                />
              </label>
              <label>
                Preço atual (R$) <span className="required">*</span>
                <input
                  type="number"
                  min="0.01"
                  max="10000000"
                  step="0.01"
                  placeholder="0,00"
                  value={form.current_price}
                  onChange={(e) => field('current_price', e.target.value)}
                  required
                />
              </label>
            </div>
            <label>
              Cupom de desconto
              <input
                placeholder="Opcional · ex.: PROMO10"
                maxLength={80}
                value={form.coupon}
                onChange={(e) => field('coupon', e.target.value)}
              />
            </label>
            <label>
              Descrição
              <textarea
                rows={3}
                placeholder="O que torna esta oferta especial?"
                value={form.description}
                onChange={(e) => field('description', e.target.value)}
                maxLength={2000}
              />
            </label>
            <label>
              Link de afiliado <span className="required">*</span>
              <input
                type="url"
                placeholder="Cole o link gerado no programa oficial de afiliados"
                value={form.affiliate_url}
                onChange={(e) => field('affiliate_url', e.target.value)}
                maxLength={2048}
                required
              />
              <small>Use um link do programa oficial ou gere pelo botão abaixo com sua sessão conectada.</small>
            </label>
            {form.marketplace_slug === 'mercado-livre' && <button
              type="button" className="button" onClick={generateAffiliateLink}
              disabled={!props.authenticated || !form.original_url || generatingLink || importing}
            >{generatingLink ? <LoaderCircle size={16} className="spin" /> : <Link2 size={16} />}Gerar link com minha sessão</button>}
          </section>
          <section className="panel form-panel">
            <div className="section-title">
              <span className="step-number">03</span>
              <div>
                <h2>Prepare a publicação</h2>
                <p>A oferta passará pela sua aprovação antes de ser divulgada.</p>
              </div>
            </div>
            <label>
              Horário desejado · São Paulo
              <input
                type="datetime-local"
                value={form.scheduled_at}
                onChange={(e) => field('scheduled_at', e.target.value)}
              />
              <small>Opcional. Neste cadastro, o horário organiza a fila; o envio continua manual.</small>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
                required
              />
              <span>Verifiquei o preço, a disponibilidade e a validade do link de afiliado.</span>
            </label>
            <button className="button primary" disabled={busy || !props.authenticated}>
              {busy ? <LoaderCircle size={17} className="spin" /> : <Save size={17} />}
              {busy ? 'Salvando…' : props.draft && !form.scheduled_at ? 'Salvar e conferir envio' : 'Salvar e enviar para aprovação'}
            </button>
          </section>
        </div>
        <aside className="preview-sidebar">
          <div className="preview-label">
            <MessageCircle size={17} />
            <strong>Prévia da mensagem</strong>
            <Badge tone="neutral">Rascunho</Badge>
          </div>
          <div className="phone-preview">
            <div className="phone-header">
              <span className="phone-avatar">
                <img src="/logo.png" alt="" />
              </span>
              <div>
                <strong>VORKA PROMO</strong>
                <span>Canal de ofertas</span>
              </div>
              <ShieldCheck size={16} />
            </div>
            <div className="phone-chat">
              <div className="message-bubble">
                {form.image_url && (
                  <img
                    className="message-product-image"
                    src={form.image_url}
                    alt="Prévia do produto"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <pre>{preview}</pre>
                <span className="message-caption">Prévia · não publicada</span>
              </div>
            </div>
          </div>
          <p className="preview-note">
            <ShieldCheck size={14} />
            Após salvar, a mensagem usará um link rastreável que redireciona para seu link de
            afiliado.
          </p>
          <button
            type="button"
            className="button full-width"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(preview);
                props.notify('Rascunho copiado. Nenhuma publicação foi feita.');
              } catch {
                props.notify('Não foi possível copiar. Selecione o texto da prévia.', true);
              }
            }}
          >
            <Copy size={16} />
            Copiar rascunho
          </button>
        </aside>
      </form>
    </>
  );
}
