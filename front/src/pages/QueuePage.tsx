import { useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckCheck,
  Copy,
  Image,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Send,
  X,
} from 'lucide-react';
import {
  activeStores,
  api,
  dateTime,
  money,
  statusNames,
  stores,
  toSaoPauloISO,
  type Offer,
  type Queue,
} from '../lib';
import { Badge, Empty, Loading, Modal, Pagination } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';

export function QueuePage(props: PageProps & { onEdit: (offer: Offer) => void; reviewOfferId: string | null; onReviewed: () => void }) {
  const [items, setItems] = useState<Queue[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('');
  const [store, setStore] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState<{
    queue: Queue;
    text: string;
    proof: string;
    image: string | null;
  } | null>(null);
  const [verified, setVerified] = useState(false);
  const [sendVerified, setSendVerified] = useState(false);
  const [includeImage, setIncludeImage] = useState(true);
  const [manual, setManual] = useState<any>(null);
  const [clickEligible, setClickEligible] = useState(false);
  const [reschedule, setReschedule] = useState<Queue | null>(null);
  const [schedule, setSchedule] = useState('');
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (props.authenticated) api('/whatsapp/manual').then(setManual).catch(() => setManual(null));
  }, [props.authenticated, props.refresh]);
  const accepted = (item: Queue) => {
    const history = Array.isArray(item.publication_history) ? item.publication_history[0] : item.publication_history;
    return item.publication_mode === 'automatic' || history?.delivery_mode === 'provider_accepted';
  };
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    api(`/queue?page=${page}${status ? `&status=${status}` : ''}${store ? `&store=${store}` : ''}`)
      .then((data) => {
        if (active) {
          setItems(data.items);
          setTotal(data.total);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [page, status, store, props.refresh]);
  useEffect(() => {
    if (!props.reviewOfferId || busy) return;
    const next = items.find((item) => item.offers.id === props.reviewOfferId);
    props.onReviewed();
    if (next) void prepare(next);
  }, [props.reviewOfferId, busy, items]);
  async function action(item: Queue, name: string, extra = {}) {
    setWorking(true);
    try {
      await api(`/queue/${item.id}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: name,
          ...extra,
          ...(name === 'confirm_manual' && message ? { proof: message.proof } : {}),
        }),
      });
      props.onChanged();
      props.notify(
        name === 'confirm_manual'
          ? 'Publicação manual registrada pela sua confirmação.'
          : 'Fila atualizada.',
      );
      return true;
    } catch (e) {
      props.notify((e as Error).message, true);
      return false;
    } finally {
      setWorking(false);
    }
  }
  async function prepare(item: Queue) {
    setWorking(true);
    try {
      const result = await api(`/offers/${item.offers.id}/message`);
      setMessage({
        queue: item,
        text: result.message,
        proof: result.proof,
        image: result.image_url,
      });
      setVerified(false);
      setSendVerified(false);
      setIncludeImage(Boolean(result.image_url));
      setClickEligible(Boolean(result.click_publish_eligible));
    } catch (e) {
      props.notify((e as Error).message, true);
    } finally {
      setWorking(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="CADA OFERTA NO SEU TEMPO"
        title="Fila de publicações"
        description="Revise, aprove e prepare o conteúdo para o seu canal."
        action={
          <div className="actions workspace-chips">
            <button className="button" onClick={() => props.navigate('offer-inbox')}><MessageCircle size={16} /> Caixa de entrada</button>
            <button className="button primary" onClick={() => props.navigate('new')}><Plus size={16} /> Nova oferta</button>
          </div>
        }
      />
      <div className="notice">
        <MessageCircle size={19} />
        <span>
          <strong>Você escolhe quando publicar.</strong> Ofertas cadastradas podem ser enviadas pelo botão após configurar o WhatsApp. Coletas e envios automáticos mantêm suas próprias permissões.
        </span>
      </div>
      <div className="panel">
        <div className="list-toolbar">
          <label className="inline-label">
            Status
            <select
              aria-label="Filtrar status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
            >
              <option value="">Todos os status</option>
              {Object.entries(statusNames).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-label">Loja
            <select aria-label="Filtrar loja" value={store} onChange={(e) => { setPage(1); setStore(e.target.value); }}>
              <option value="">Todas</option>
              {Object.entries(activeStores).map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
            </select>
          </label>
          <Badge tone="neutral">{total} itens na fila</Badge>
        </div>
        <ErrorNotice message={error} />
        {busy ? (
          <Loading />
        ) : !items.length ? (
          <Empty
            title="Tudo em ordem por aqui"
            description={
              status
                ? 'Nenhuma publicação com este status.'
                : 'As ofertas cadastradas aparecerão aqui para sua aprovação.'
            }
          />
        ) : (
          <div className="queue-list">
            {items.map((item) => (
              <article className="queue-item" key={item.id}>
                <div className="queue-top">
                  <div className="product-thumb">
                    {item.offers.image_url ? (
                      <img src={item.offers.image_url} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      <Package size={24} />
                    )}
                  </div>
                  <div className="queue-title">
                    <h3>{item.offers.title}</h3>
                    <span>
                      {stores[item.offers.marketplace_slug]} · {money(item.offers.current_price)}
                    </span>
                  </div>
                  <Badge
                    tone={
                      item.status === 'published'
                        ? 'green'
                        : item.status === 'failed'
                          ? 'red'
                          : item.status === 'cancelled'
                            ? 'neutral'
                            : 'purple'
                    }
                  >
                    {item.status === 'published' && accepted(item)
                      ? 'Aceita pelo provedor'
                      : statusNames[item.status]}
                  </Badge>
                </div>
                {item.scheduled_at && (
                  <p className="queue-schedule">
                    <CalendarClock size={14} />
                    {dateTime(item.scheduled_at)} · São Paulo · envio manual
                  </p>
                )}
                {item.last_error && (
                  <p className="form-error">
                    {item.last_error} · Tentativas: {item.attempts}/3
                  </p>
                )}
                <div className="queue-actions">
                  {item.publication_mode !== 'automatic' &&
                    ['awaiting_approval', 'pending', 'failed'].includes(item.status) &&
                    item.status !== 'pending' && (
                      <button
                        className="button small primary"
                        disabled={working}
                        onClick={() => action(item, 'approve')}
                      >
                        <Check size={14} />
                        Aprovar
                      </button>
                    )}
                  {item.publication_mode !== 'automatic' &&
                    ['awaiting_approval', 'pending', 'scheduled', 'failed'].includes(item.status) && (
                      <button
                        className="button small primary"
                        disabled={working}
                        onClick={() => prepare(item)}
                      >
                        <Send size={14} />
                        Publicar
                      </button>
                    )}
                  {!['published', 'publishing'].includes(item.status) && (
                    <>
                      <button
                        className="button small"
                        disabled={working}
                        onClick={() => props.onEdit({ ...item.offers, publication_queue: [item] })}
                      >
                        <Pencil size={14} />
                        Editar
                      </button>
                      <button
                        className="button small"
                        disabled={working}
                        onClick={() => {
                          setReschedule(item);
                          setSchedule('');
                        }}
                      >
                        <CalendarClock size={14} />
                        Reagendar
                      </button>
                      {item.status !== 'cancelled' && (
                        <button
                          className="text-button danger-text"
                          disabled={working}
                          onClick={() => action(item, 'cancel')}
                        >
                          <X size={14} />
                          Cancelar
                        </button>
                      )}
                    </>
                  )}
                  {item.status === 'published' && (
                    <span className="muted small-text">
                      <CheckCheck size={15} />
                      {accepted(item)
                        ? 'O provedor aceitou o envio. Este registro não confirma leitura nem entrega final.'
                        : 'Publicação declarada pelo administrador. Sem confirmação de entrega por API.'}
                    </span>
                  )}
                </div>
                {item.publication_mode === 'automatic' && (
                  <p className="muted small-text">
                    Fila automática · a API oficial será consultada novamente antes do envio. Editar
                    ou reagendar converte este item para revisão manual.
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
        <Pagination page={page} total={total} setPage={setPage} />
      </div>
      {reschedule && (
        <Modal title="Reagendar publicação" onClose={() => setReschedule(null)}>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await action(reschedule, 'reschedule', { scheduled_at: toSaoPauloISO(schedule) }))
                setReschedule(null);
            }}
          >
            <label>
              Novo horário · São Paulo
              <input
                type="datetime-local"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                required
              />
            </label>
            <p className="muted">O novo horário exige aprovação. A publicação permanece manual.</p>
            <button className="button primary" disabled={working}>
              Salvar novo horário
            </button>
          </form>
        </Modal>
      )}
      {message && (
        <Modal title="Publicar no seu canal" onClose={() => setMessage(null)}>
          <div className="notice">
            <MessageCircle size={18} />
            <span>
              {clickEligible ? 'Confira o texto e o canal antes de enviar pela Evolution.' : 'Esta oferta usa a divulgação manual: copie o conteúdo e publique no WhatsApp.'}
            </span>
          </div>
          <pre className="message-output">{message.text}</pre>
          {clickEligible && (
            <div className="form-stack">
              <p>Canal de destino: <strong>{manual?.channel || 'Ainda não configurado'}</strong></p>
              {message.image ? (
                <>
                  <img src={message.image} alt="Foto que será publicada no canal" referrerPolicy="no-referrer" style={{maxWidth:'100%',maxHeight:280,objectFit:'contain'}} />
                  <label className="checkbox-label">
                    <input type="checkbox" checked={includeImage} onChange={(e) => setIncludeImage(e.target.checked)} />
                    Enviar foto junto, com o texto na legenda.
                  </label>
                  {includeImage && !manual?.media_supported && <p className="form-error">Envio de foto ainda não habilitado. Aguarde a configuração ou desmarque para enviar somente texto.</p>}
                </>
              ) : <p className="muted">Esta oferta não possui foto cadastrada; será enviada somente a mensagem.</p>}
              {!manual?.available || !manual?.configured ? (
                <div className="notice">
                  <span>{manual?.message || 'Configure o canal e valide a Evolution em WhatsApp.'}</span>
                  <button onClick={() => { setMessage(null); props.navigate('whatsapp'); }}>Configurar WhatsApp</button>
                </div>
              ) : (
                <>
                  <label className="checkbox-label">
                    <input type="checkbox" checked={sendVerified} onChange={(e) => setSendVerified(e.target.checked)} />
                    Revisei o preço, a disponibilidade, o link de afiliado e o canal acima.
                  </label>
                  <button className="button primary" disabled={!sendVerified || working || (!manual.live && !manual.test_mode) || Boolean(message.image && includeImage && !manual.media_supported)}
                    onClick={async () => {
                      setWorking(true);
                      try {
                        const result = await api(`/queue/${message.queue.id}/publish`, {
                          method: 'POST', body: JSON.stringify({ proof: message.proof, verified: true, dry_run: Boolean(manual.test_mode), include_image: Boolean(message.image && includeImage) }),
                        });
                        props.notify(result.message, result.kind === 'uncertain');
                        if (result.kind !== 'simulated') { setMessage(null); props.onChanged(); }
                      } catch (error) { props.notify((error as Error).message, true); props.onChanged(); }
                      finally { setWorking(false); }
                    }}>
                    <Send size={16} />{working ? 'Processando…' : manual.test_mode ? 'Simular publicação — sem envio' : 'Publicar no canal'}
                  </button>
                </>
              )}
            </div>
          )}
          <div className="actions">
            <button
              className="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message.text);
                  props.notify('Mensagem copiada. Publique no seu canal do WhatsApp.');
                } catch {
                  props.notify('Selecione e copie o texto manualmente.', true);
                }
              }}
            >
              <Copy size={16} />
              Copiar mensagem
            </button>
            {message.image && (
              <a className="button" href={message.image} target="_blank" rel="noopener noreferrer">
                <Image size={16} />
                Abrir imagem para salvar
              </a>
            )}
          </div>
          {message.queue.scheduled_at && Date.parse(message.queue.scheduled_at) > Date.now() && (
            <div className="notice">
              <CalendarClock size={18} />
              <span>Horário futuro. Para publicar agora, libere esta oferta.</span>
              <button
                disabled={working}
                onClick={async () => {
                  if (await action(message.queue, 'release_now'))
                    setMessage({ ...message, queue: { ...message.queue, scheduled_at: null } });
                }}
              >
                Liberar agora
              </button>
            </div>
          )}
          <label className="checkbox-label confirmation">
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />
            <span>Já publiquei esta oferta manualmente no canal correto e quero apenas registrar a confirmação.</span>
          </label>
          <button
            className="button primary full-width"
            disabled={!verified || working}
            onClick={async () => {
              if (await action(message.queue, 'confirm_manual', { verified: true }))
                setMessage(null);
            }}
          >
            <CheckCheck size={16} />
            Registrar publicação manual
          </button>
        </Modal>
      )}
    </>
  );
}
