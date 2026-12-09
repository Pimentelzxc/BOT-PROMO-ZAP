import { useEffect, useState, type FormEvent } from 'react';
import { FileText, Pencil, Plus, Save } from 'lucide-react';
import { api, defaultTemplate } from '../lib';
import { Badge, Empty } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';
import { previewMessage } from './NewOffer';
import { useWorkspace } from './WorkspacePages';

const sample = { title: 'Controle sem fio', original_price: '249.90', current_price: '189.90',
  coupon: 'CUPOMEXEMPLO', affiliate_url: '[seu link de afiliado]', description: 'Confira as condições na loja.' };

export function TemplatesPage(props: PageProps) {
  const { data: workspace } = useWorkspace(props.refresh);
  const [items, setItems] = useState<any[]>([]);
  const [id, setId] = useState<string | undefined>();
  const [name, setName] = useState('Oferta Vorka');
  const [body, setBody] = useState(defaultTemplate);
  const [isDefault, setDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/templates')
      .then(setItems)
      .catch((e) => setError(e.message));
  }, [props.refresh]);
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/templates', {
        method: 'PUT',
        body: JSON.stringify({ ...(id ? { id } : {}), name, body, is_default: isDefault }),
      });
      setId(result.id);
      props.onChanged();
      props.notify('Modelo de mensagem salvo.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="A VOZ DO SEU CANAL"
        title="Mensagens"
        description="Templates personalizáveis, sem depender de inteligência artificial paga."
      />
      <ErrorNotice message={error} />
      <div className="editor-grid">
        <form className="panel form-panel" onSubmit={save}>
          <div className="panel-heading compact">
            <h2>{id ? 'Editar modelo' : 'Criar modelo'}</h2>
            <button
              className="text-button"
              type="button"
              onClick={() => {
                setId(undefined);
                setName('Novo modelo');
                setBody(defaultTemplate);
                setDefault(false);
              }}
            >
              <Plus size={16} />
              Novo
            </button>
          </div>
          <label>
            Nome do modelo
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </label>
          <label>
            Conteúdo
            <textarea
              className="template-editor"
              rows={17}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              minLength={20}
              maxLength={5000}
              required
            />
          </label>
          <div className="template-variables">
            {[
              'title',
              'original_price',
              'current_price',
              'coupon',
              'link',
              'description',
              'signature',
            ].map((key) => (
              <button
                key={key}
                className="variable"
                type="button"
                onClick={() => setBody((v) => `${v}{{${key}}}`)}
              >{`{{${key}}}`}</button>
            ))}
          </div>
          <p className="muted small-text">
            Título, preço atual e link são obrigatórios. Campos opcionais vazios são omitidos; o
            aviso de afiliado é sempre incluído.
          </p>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setDefault(e.target.checked)}
            />
            <span>Usar como modelo padrão</span>
          </label>
          <button className="button primary" disabled={busy}>
            <Save size={16} />
            {busy ? 'Salvando…' : 'Salvar modelo'}
          </button>
        </form>
        <div className="form-stack">
          <section className="panel form-panel">
            <h2>Prévia da mensagem</h2>
            <div className="message-bubble">{previewMessage(sample, body, workspace?.brand.name || 'Vorka Promo')}</div>
          </section>
          <section className="panel form-panel">
          <h2>Meus modelos</h2>
          <p className="muted">
            Até 50 modelos exibidos. Se nenhum padrão for definido, o modelo Vorka será utilizado.
          </p>
          {items.length ? (
            items.map((item) => (
              <button
                key={item.id}
                className={`template-item ${id === item.id ? 'selected' : ''}`}
                onClick={() => {
                  setId(item.id);
                  setName(item.name);
                  setBody(item.body);
                  setDefault(item.is_default);
                }}
              >
                <FileText size={20} />
                <strong>{item.name}</strong>
                {item.is_default && <Badge tone="purple">Padrão</Badge>}
                <Pencil size={15} />
              </button>
            ))
          ) : (
            <Empty
              title="Seu primeiro modelo"
              description="Personalize o texto ao lado e salve para usar nas próximas ofertas."
            />
          )}
          </section>
        </div>
      </div>
    </>
  );
}
