import { useEffect, useState, type FormEvent } from 'react';
import { Database, Save, ShieldCheck } from 'lucide-react';
import { Modal } from '../../components';
import { api } from '../../lib';
import { defaultRadarSettings, weightLabels } from '../../radar';
import type { PageProps } from '../../App';
import { ErrorNotice } from '../page-ui';
export function RadarSettings(props: PageProps & { onClose: () => void }) {
  const [form, setForm] = useState(defaultRadarSettings);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  useEffect(() => {
    if (props.authenticated)
      Promise.all([api('/radar/settings'), api('/radar/status')])
        .then(([settings, state]) => {
          setForm(
            Object.fromEntries(
              Object.keys(defaultRadarSettings).map((key) => [key, settings[key]]),
            ) as typeof defaultRadarSettings,
          );
          setStatus(state);
        })
        .catch((e) => setError(e.message));
  }, [props.authenticated]);
  const sum = Object.values(form.weights).reduce((a, b) => a + b, 0);
  const field = (key: string, value: any) => setForm((current) => ({ ...current, [key]: value }));
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/radar/settings', { method: 'PUT', body: JSON.stringify(form) });
      props.onChanged();
      props.notify('Configurações do Radar salvas.');
      props.onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Configurações do VORKA RADAR" onClose={props.onClose}>
      <ErrorNotice message={error} />
      <form className="form-stack" onSubmit={save}>
        <div className="radar-section-title">
          <h3>Pesos da classificação</h3>
          <b className={sum === 100 ? 'success-text' : 'danger-text'}>{sum}/100</b>
        </div>
        <div className="field-grid">
          {Object.entries(weightLabels).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                value={form.weights[key as keyof typeof form.weights]}
                onChange={(e) =>
                  field('weights', { ...form.weights, [key]: Number(e.target.value) })
                }
                required
              />
            </label>
          ))}
        </div>
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            Os pesos devem somar 100. Falta de histórico, avaliação ou comparação não é substituída
            por dados fictícios.
          </span>
        </div>
        <h3>Publicação de ofertas por API oficial</h3>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.auto_publication_enabled}
            onChange={(e) => field('auto_publication_enabled', e.target.checked)}
          />
          Habilitar envio automático de monitores elegíveis
        </label>
        <div className="field-grid">
          <label>
            Pontuação mínima
            <input
              type="number"
              min={0}
              max={100}
              value={form.min_publication_score}
              onChange={(e) => field('min_publication_score', Number(e.target.value))}
              required
            />
          </label>
          <label>
            Intervalo entre envios (minutos)
            <input
              type="number"
              min={5}
              max={1440}
              value={form.publication_interval_minutes}
              onChange={(e) => field('publication_interval_minutes', Number(e.target.value))}
              required
            />
          </label>
          <label>
            Limite diário
            <input
              type="number"
              min={1}
              max={100}
              value={form.daily_publication_limit}
              onChange={(e) => field('daily_publication_limit', Number(e.target.value))}
              required
            />
          </label>
          <label>
            Queda significativa (%)
            <input
              type="number"
              min={1}
              max={99}
              step=".1"
              value={form.significant_drop_pct}
              onChange={(e) => field('significant_drop_pct', Number(e.target.value))}
              required
            />
          </label>
        </div>
        <p className="muted">
          O monitor e a loja também precisam autorizar o envio. Valem os limites mais restritivos
          entre Radar e configurações gerais; não há envio para scraping, feed ou importação manual.
        </p>
        <h3>Notificações e retenção</h3>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.telegram_enabled}
            disabled={!status?.telegram_configured}
            onChange={(e) => field('telegram_enabled', e.target.checked)}
          />
          Receber novos alertas no Telegram configurado no servidor
        </label>
        <p className="muted">
          {status?.telegram_configured
            ? 'Telegram habilitado no servidor; a entrega depende do bot e do chat autorizado.'
            : 'Telegram não configurado. Defina o token, chat e autorização no servidor para habilitar as notificações.'}
        </p>
        <div className="field-grid">
          {(
            [
              ['raw_retention_days', 'Histórico detalhado (dias)', 7, 30],
              ['daily_retention_days', 'Agregações diárias (dias)', 30, 90],
              ['alert_retention_days', 'Alertas (dias)', 7, 180],
              ['log_retention_days', 'Logs (dias)', 7, 30],
              ['price_change_pct', 'Alteração relevante (%)', 0.1, 10],
            ] as const
          ).map(([key, label, min, max]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={min}
                max={max}
                step={key === 'price_change_pct' ? '.1' : '1'}
                value={form[key]}
                onChange={(e) => field(key, Number(e.target.value))}
                required
              />
            </label>
          ))}
        </div>
        <label>
          Template de divulgação
          <textarea
            rows={13}
            value={form.template_body}
            onChange={(e) => field('template_body', e.target.value)}
            minLength={20}
            maxLength={5000}
          />
          <small>
            Variáveis:{' '}
            {
              '{{classification}}, {{description}}, {{title}}, {{previous_price}}, {{current_price}}, {{payment}}, {{coupon}}, {{store}}, {{link}}'
            }
            . O aviso de afiliado é obrigatório quando houver comissão.
          </small>
        </label>
        <div className="actions">
          <button
            className="button"
            type="button"
            disabled={!props.authenticated || busy}
            onClick={async () => {
              try {
                setUsage(await api('/radar/usage'));
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <Database size={16} />
            Consultar consumo
          </button>
          <button className="button primary" disabled={busy || sum !== 100 || !props.authenticated}>
            <Save size={16} />
            Salvar configurações
          </button>
        </div>
        {usage && (
          <div className="radar-usage">
            <strong>Registros do seu Radar</strong>
            <div>
              {[
                ['monitors', 'Monitores'],
                ['matches', 'Correspondências'],
                ['raw_history', 'Alterações'],
                ['daily_rows', 'Agregações diárias'],
                ['alerts', 'Alertas'],
                ['logs', 'Logs'],
              ].map(([key, label]) => (
                <span key={key}>
                  {label}
                  <b>{Number(usage[key]).toLocaleString('pt-BR')}</b>
                </span>
              ))}
            </div>
            <p>
              Histórico estimado: {(Number(usage.estimated_row_bytes) / 1024).toFixed(1)} KB, sem
              índices. A cota e o consumo total do plano Supabase não são disponibilizados por esta
              integração.
            </p>
          </div>
        )}
      </form>
    </Modal>
  );
}
