import { useEffect, useState, type FormEvent } from 'react';
import { Inbox, Link2, MessageCircle, RefreshCw, WandSparkles } from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, stores, type OfferDraft } from '../lib';
import { Empty, Loading } from '../components';
import { ErrorNotice, Heading } from './page-ui';

type GroupStatus = { available: boolean; group: { name: string } | null };
type InboxItem = { url: string; store: string; received_at: string };

export function OfferInboxPage(props: PageProps & { onPrepare: (offer: OfferDraft) => void }) {
  const [status, setStatus] = useState<GroupStatus | null>(null);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [preparing, setPreparing] = useState('');
  const hasGroup = Boolean(status?.group);

  useEffect(() => {
    if (!props.authenticated) return;
    let active = true;
    api<GroupStatus>('/offer-inbox/group')
      .then((result) => { if (active) setStatus(result); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [props.authenticated]);

  async function refreshLinks() {
    setRefreshing(true);
    try {
      const result = await api<{ items: InboxItem[] }>('/offer-inbox/messages');
      setItems(result.items);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (!props.authenticated || !hasGroup) return;
    void refreshLinks();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshLinks();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [props.authenticated, hasGroup]);

  async function createGroup() {
    setError('');
    setCreating(true);
    try {
      const result = await api<Pick<GroupStatus, 'group'>>('/offer-inbox/group', { method: 'POST' });
      setStatus({ available: true, group: result.group });
      props.notify('Grupo de entrada criado. Ele já pode receber seus links.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function prepare(value: string) {
    setError('');
    setPreparing(value);
    try {
      const result = await api<OfferDraft>('/offer-inbox/prepare', {
        method: 'POST', body: JSON.stringify({ url: value }),
      });
      props.onPrepare(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreparing('');
    }
  }

  function handlePaste(event: FormEvent) {
    event.preventDefault();
    void prepare(url.trim());
  }

  return (
    <>
      <Heading eyebrow="PUBLICAÇÃO MANUAL" title="Caixa de entrada" description="Transforme links recebidos em ofertas para revisar e publicar pelo Vorka." />
      <ErrorNotice message={error} />
      {!props.authenticated && <div className="notice"><Inbox size={18} /> Entre para preparar ofertas e conectar seu grupo do WhatsApp.</div>}
      <div className="form-stack">
        <section className="panel form-panel">
          <h2><MessageCircle size={18} /> Grupo do WhatsApp</h2>
          {status?.group ? (
            <>
              <p className="muted">Encaminhe a oferta ou envie o link no grupo <strong>{status.group.name}</strong> com o número conectado ao Vorka.</p>
              <button className="button" disabled={!props.authenticated || refreshing} onClick={() => void refreshLinks()}>
                <RefreshCw size={16} className={refreshing ? 'spin' : ''} /> Atualizar links
              </button>
            </>
          ) : (
            <>
              <p className="muted">Crie um grupo privado na sua conta conectada para receber links de produto.</p>
              <div className="actions">
                <button className="button primary" disabled={!props.authenticated || !status?.available || creating} onClick={() => void createGroup()}>
                  <MessageCircle size={16} /> {creating ? 'Criando grupo…' : 'Criar grupo de entrada'}
                </button>
                {status && !status.available && <button className="button" onClick={() => props.navigate('whatsapp')}>Configurar WhatsApp</button>}
              </div>
            </>
          )}
        </section>
        <form className="panel form-panel" onSubmit={handlePaste}>
          <h2><Link2 size={18} /> Preparar por link</h2>
          <label>
            Link do Mercado Livre, Amazon Brasil ou Shopee
            <input type="url" required maxLength={2048} value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" />
          </label>
          <div className="actions">
            <button className="button primary" type="submit" disabled={!props.authenticated || Boolean(preparing)}>
              <WandSparkles size={16} /> {preparing && preparing === url.trim() ? 'Preparando…' : 'Preparar oferta'}
            </button>
          </div>
        </form>
        {hasGroup && props.authenticated && (
          <section className="panel form-panel">
            <h2>Links recebidos</h2>
            {refreshing && !items.length ? <Loading /> : items.length ? (
              <div className="radar-table-scroll">
                <table className="radar-compare-table">
                  <thead><tr><th>Produto</th><th>Recebido em</th><th>Ação</th></tr></thead>
                  <tbody>{items.map((item) => (
                    <tr key={item.url}>
                      <td><a href={item.url} target="_blank" rel="noopener noreferrer" title={item.url}>{stores[item.store] ?? item.store}</a></td>
                      <td>{dateTime(item.received_at)}</td>
                      <td><button className="button" disabled={Boolean(preparing)} onClick={() => void prepare(item.url)}>
                        {preparing === item.url ? 'Preparando…' : 'Preparar oferta'}
                      </button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <Empty title="Nenhum link recebido" description="Envie um link de produto no grupo para começar." />}
          </section>
        )}
      </div>
    </>
  );
}
