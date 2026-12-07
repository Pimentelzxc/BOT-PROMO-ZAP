import { useState, type FormEvent } from 'react';
import { LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import { Modal } from '../../components';
import { api, categories, stores } from '../../lib';
import { defaultMonitor, intervalLabels, radarStores, type RadarMonitor } from '../../radar';
import type { PageProps } from '../../App';
import { ErrorNotice } from '../page-ui';
export function MonitorEditor(
  props: PageProps & { monitor: RadarMonitor | null; onClose: () => void },
) {
  const [form, setForm] = useState(() => ({
    ...defaultMonitor,
    ...props.monitor,
    stores: (props.monitor?.stores || defaultMonitor.stores).filter((store) => radarStores.includes(store)),
  }));
  const [words, setWords] = useState((props.monitor?.keywords || []).join('\n'));
  const [specs, setSpecs] = useState((props.monitor?.required_specs || []).join('\n'));
  const [negatives, setNegatives] = useState((props.monitor?.negative_keywords || []).join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key: string, value: any) => setForm((current) => ({ ...current, [key]: value }));
  const lines = (text: string) => [
    ...new Set(
      text
        .split('\n')
        .map((word) => word.trim())
        .filter(Boolean),
    ),
  ];
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const input = {
        ...Object.fromEntries(Object.keys(defaultMonitor).map((key) => [key, (form as any)[key]])),
        keywords: lines(words),
        required_specs: lines(specs),
        negative_keywords: lines(negatives),
      };
      await api(props.monitor ? `/radar/monitors/${props.monitor.id}` : '/radar/monitors', {
        method: props.monitor ? 'PUT' : 'POST',
        body: JSON.stringify(input),
      });
      props.onChanged();
      props.notify('Monitor salvo. A coleta seguirá as permissões e limites das fontes.');
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={props.monitor ? 'Editar monitor' : 'Novo monitor de preço'}
      onClose={props.onClose}
    >
      <ErrorNotice message={error} />
      <form className="form-stack" onSubmit={save}>
        <label>
          Nome do produto
          <input
            value={form.name}
            onChange={(e) => field('name', e.target.value)}
            minLength={3}
            maxLength={240}
            placeholder="Ex.: RTX 5060 Ti 16GB"
            required
          />
        </label>
        <div className="field-grid">
          <label>
            Marca
            <input
              value={form.brand}
              onChange={(e) => field('brand', e.target.value)}
              maxLength={100}
            />
          </label>
          <label>
            Modelo exato
            <input
              value={form.model}
              onChange={(e) => field('model', e.target.value)}
              maxLength={120}
            />
          </label>
        </div>
        <label>
          Palavras-chave obrigatórias · uma por linha
          <textarea
            rows={3}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            placeholder={'RTX 5060 Ti'}
          />
          <small>
            Todos os termos devem ser comprovados. Sem termos ou identificadores, será usado o nome
            do produto.
          </small>
        </label>
        <label>
          Especificações obrigatórias · uma por linha
          <textarea
            rows={3}
            value={specs}
            onChange={(e) => setSpecs(e.target.value)}
            placeholder={'16GB'}
          />
        </label>
        <label>
          Palavras-chave negativas · uma por linha
          <textarea
            rows={3}
            value={negatives}
            onChange={(e) => setNegatives(e.target.value)}
            placeholder={'8GB\ndefeito\ncaixa vazia\nsucata'}
          />
        </label>
        <div className="field-grid">
          <label>
            GTIN / EAN (opcional)
            <input
              value={form.gtin || ''}
              onChange={(e) => field('gtin', e.target.value || null)}
              inputMode="numeric"
              pattern="[0-9]{8,14}"
              maxLength={14}
            />
          </label>
          <label>
            MPN do fabricante (opcional)
            <input
              value={form.mpn}
              onChange={(e) => field('mpn', e.target.value)}
              maxLength={120}
            />
          </label>
        </div>
        <label>
          Link direto de produto (opcional)
          <input
            type="url"
            value={form.direct_url}
            onChange={(e) => field('direct_url', e.target.value)}
            placeholder="https://loja-selecionada/produto"
            maxLength={2048}
          />
          <small>
            Use um anúncio específico. O link não autoriza coleta nem contorna regras da loja.
          </small>
        </label>
        <div className="field-grid">
          <label>
            Preço-alvo (R$)
            <input
              type="number"
              min={0.01}
              max={10000000}
              step=".01"
              value={form.target_price ?? ''}
              onChange={(e) =>
                field('target_price', e.target.value ? Number(e.target.value) : null)
              }
            />
          </label>
          <label>
            Desconto mínimo verificado (%)
            <input
              type="number"
              min={0}
              max={99}
              step=".1"
              value={form.min_discount}
              onChange={(e) => field('min_discount', Number(e.target.value))}
              required
            />
          </label>
          <label>
            Categoria
            <select value={form.category} onChange={(e) => field('category', e.target.value)}>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          <label>
            Condição exigida
            <select value={form.condition} onChange={(e) => field('condition', e.target.value)}>
              <option value="new">Novo</option>
              <option value="used">Usado</option>
            </select>
          </label>
          <label>
            Intervalo desejado
            <select
              value={form.frequency_minutes}
              onChange={(e) => field('frequency_minutes', Number(e.target.value))}
            >
              {Object.entries(intervalLabels).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prioridade
            <select value={form.priority} onChange={(e) => field('priority', e.target.value)}>
              <option value="high">Alta</option>
              <option value="normal">Normal</option>
              <option value="low">Baixa</option>
            </select>
          </label>
        </div>
        <fieldset className="category-checks">
          <legend>Lojas selecionadas</legend>
          {radarStores.map((store) => (
            <label key={store} className="checkbox-label">
              <input
                type="checkbox"
                checked={form.stores.includes(store)}
                onChange={(e) =>
                  field(
                    'stores',
                    e.target.checked
                      ? [...form.stores, store]
                      : form.stores.filter((value) => value !== store),
                  )
                }
              />
              {stores[store]}
            </label>
          ))}
        </fieldset>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => field('active', e.target.checked)}
          />
          Monitor ativo
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.auto_publish_enabled}
            onChange={(e) => field('auto_publish_enabled', e.target.checked)}
          />
          Permitir envio automático deste monitor, somente por API oficial elegível
        </label>
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            Condição desconhecida, modelo ou capacidade incompatível não geram correspondência.
            Scraping nunca é publicado automaticamente. O intervalo efetivo respeita também a fonte
            e o orçamento de requisições.
          </span>
        </div>
        <button
          className="button primary"
          disabled={busy || !props.authenticated || !form.stores.length}
        >
          {busy ? <LoaderCircle className="spin" size={16} /> : <Save size={16} />}Salvar monitor
        </button>
      </form>
    </Modal>
  );
}
