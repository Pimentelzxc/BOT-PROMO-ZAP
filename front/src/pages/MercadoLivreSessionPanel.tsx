import { useEffect, useState, type FormEvent } from 'react';
import { Copy, ExternalLink, Link2, LoaderCircle, Save, ShieldCheck, Unplug } from 'lucide-react';
import { api, dateTime } from '../lib';
import { Badge } from '../components';
import type { PageProps } from '../App';
import { ErrorNotice } from './page-ui';
type SessionState = {
  configured: boolean; status: string; tag: string; detail: string;
  checked_at?: string | null; expires_at?: string;
  test_url?: string;
};
const labels: Record<string, string> = {
  not_configured: 'Não conectada', not_checked: 'Aguardando teste', ready: 'Link validado',
  expired: 'Reconectar', blocked: 'Consulta recusada',
};
export function MercadoLivreSessionPanel(props: PageProps & { onConfigured?: (configured: boolean) => void }) {
  const [state, setState] = useState<SessionState | null>(null);
  const [cookies, setCookies] = useState('');
  const [tag, setTag] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [url, setUrl] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const isCapture = /^(?:curl(?:\.exe)?)(?:\s|$)|^```/i.test(cookies.trim());
  useEffect(() => { props.onConfigured?.(Boolean(state?.configured)); }, [state?.configured, props.onConfigured]);
  async function refresh() {
    const result = await api<SessionState>('/mercado-livre/session');
    setState(result);
    setTag(result.tag || '');
  }
  useEffect(() => {
    let active = true;
    if (props.authenticated) api<SessionState>('/mercado-livre/session').then((result) => {
      if (active) { setState(result); setTag(result.tag || ''); setUrl(result.test_url || ''); }
    }).catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [props.authenticated]);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy('save'); setError(''); setLink('');
    try {
      const result = await api<SessionState>('/mercado-livre/session', {
        method: 'PUT', body: JSON.stringify({ tag, cookies, authorized }),
      });
      setState(result); setTag(result.tag); setUrl(result.test_url || '');
      setCookies(''); setAuthorized(false);
      props.notify('Sessão salva com criptografia. Gere um link para validar a conexão.');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }
  async function generate(event: FormEvent) {
    event.preventDefault(); setBusy('generate'); setError(''); setLink('');
    try {
      const result = await api('/mercado-livre/affiliate-link', { method: 'POST', body: JSON.stringify({ url }) });
      setLink(result.affiliate_url);
      props.notify('Link confirmado para sua etiqueta. Nada foi publicado no WhatsApp.');
    } catch (e) { setError((e as Error).message); }
    finally { await refresh().catch(() => {}); setBusy(''); }
  }
  async function remove() {
    setBusy('remove'); setError(''); setLink('');
    try {
      setState(await api('/mercado-livre/session', { method: 'DELETE' }));
      setCookies(''); setTag(''); setAuthorized(false);
      props.notify('Sessão removida do servidor.');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }
  return <section className="panel form-panel affiliate-form ml-session-panel">
    <div className="panel-heading">
      <div><h2>Mercado Livre por sessão</h2><p>Gere seu link de afiliado sem criar uma aplicação.</p></div>
      <Badge tone={state?.status === 'ready' ? 'purple' : 'neutral'}>{labels[state?.status || 'not_configured']}</Badge>
    </div>
    <p className="muted">Conecte a sessão da sua própria conta e informe a etiqueta exatamente como aparece no portal de afiliados. Esta conexão usa o portal web do Mercado Livre.</p>
    <ErrorNotice message={error} />
    <div className="ml-session-layout">
      <div className="ml-session-instructions">
        <details open>
          <summary>Conectar pelo cURL do gerador de links</summary>
          <ol>
            <li>Abra um produto do Mercado Livre e copie o link completo.</li>
            <li>Abra o <a href="https://www.mercadolivre.com.br/afiliados/linkbuilder" target="_blank" rel="noopener noreferrer">gerador de links de afiliado <ExternalLink size={12} /></a>, cole o produto e escolha sua etiqueta.</li>
            <li>Aperte F12, abra a aba “Rede” (Network) e clique em “Gerar” no portal.</li>
            <li>Na linha “createLink”, clique com o botão direito → Copiar → Copiar como cURL (bash).</li>
            <li>Cole a captura no campo abaixo e clique em “Salvar sessão”. Depois, use “Testar e gerar link”.</li>
          </ol>
          <small>O Vorka lê a captura como texto; não executa o comando. A etiqueta e o produto são preenchidos pela captura quando disponíveis.</small>
        </details>
        <details>
          <summary>Alternativa: copiar cookies com a extensão local Vorka</summary>
          <ol>
            <li><a href="/downloads/vorka-mercado-livre-session.zip" download>Baixe a extensão local</a>, extraia o ZIP e abra <code>chrome://extensions</code> ou <code>edge://extensions</code>.</li>
            <li>Ative o modo de desenvolvedor, escolha “Carregar sem compactação” e selecione a pasta extraída.</li>
            <li>Entre no <a href="https://www.mercadolivre.com.br/afiliados/linkbuilder" target="_blank" rel="noopener noreferrer">gerador de links do Mercado Livre <ExternalLink size={12} /></a> com sua conta de afiliado.</li>
            <li>Abra a extensão Vorka, clique em “Copiar minha sessão” e cole no campo abaixo. A extensão só copia quando você clicar; não envia dados pela rede.</li>
          </ol>
        </details>
      </div>
      <div className="ml-session-actions">
        <form onSubmit={save} className="form-stack">
          <label>Etiqueta de afiliado do Mercado Livre
            <input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={100} required={!isCapture} placeholder="Preenchida automaticamente pelo cURL; obrigatória para cookies" autoComplete="off" />
          </label>
          <label>Sessão ou cURL do Mercado Livre
            <textarea className="session-secret" value={cookies} onChange={(e) => setCookies(e.target.value)} maxLength={48000} required autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} rows={5} placeholder={state?.configured ? 'Sessão salva · cole uma nova captura para substituir' : 'Cole o cURL (bash) da requisição createLink ou o JSON da extensão Vorka'} />
            <small>A sessão dá acesso à sua conta. Cole somente aqui, nunca no chat. Ela fica criptografada no servidor local e não é devolvida ao navegador.</small>
          </label>
          <label className="checkbox-label"><input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} required /><span>Esta sessão é da minha conta e autorizo o Vorka a gerar meus links de afiliado.</span></label>
          <div className="button-row">
            <button className="button primary" disabled={!props.authenticated || Boolean(busy) || !authorized || !cookies || (!tag && !isCapture)}>{busy === 'save' ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}Salvar sessão</button>
            {state?.configured && <button type="button" className="button" onClick={remove} disabled={Boolean(busy)}><Unplug size={16} />Desconectar sessão</button>}
          </div>
        </form>
        {state?.configured && <>
          <p className="muted">{state.detail}{state.checked_at ? ` Última verificação: ${dateTime(state.checked_at)}.` : ''}</p>
          <form onSubmit={generate} className="form-stack">
            <label>Produto para testar a sessão
              <input type="url" value={url} onChange={(e) => { setUrl(e.target.value); setLink(''); }} required maxLength={2048} placeholder="https://produto.mercadolivre.com.br/MLB-…" />
            </label>
            <button className="button" disabled={!props.authenticated || Boolean(busy) || !url}>{busy === 'generate' ? <LoaderCircle size={16} className="spin" /> : <Link2 size={16} />}Testar e gerar link</button>
          </form>
        </>}
        {link && <div className="form-stack"><label>Link de afiliado gerado<input readOnly value={link} /></label><button className="button" onClick={async () => { try { await navigator.clipboard.writeText(link); props.notify('Link copiado.'); } catch { setError('Selecione o link acima e copie manualmente.'); } }}><Copy size={16} />Copiar link gerado</button></div>}
      </div>
    </div>
    <div className="notice"><ShieldCheck size={18} /><span>Salvar a sessão não ativa publicações. Cada link precisa ser confirmado pelo Mercado Livre para a sua etiqueta; bloqueios e pedidos de login interrompem a consulta.</span></div>
  </section>;
}
