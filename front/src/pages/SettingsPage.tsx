import { useEffect, useState, type FormEvent } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import { api, defaultSettings } from '../lib';
import { Loading } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';
import { ScheduleDays } from './WorkspacePages';

export function SettingsPage(props: PageProps) {
  const [form, setForm] = useState(defaultSettings);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/settings')
      .then((data) => {
        if (data)
          setForm(
            Object.fromEntries(
              Object.keys(defaultSettings).map((k) => [k, data[k]]),
            ) as typeof defaultSettings,
          );
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  const update = (key: keyof typeof defaultSettings, value: string | number) =>
    setForm((v) => ({ ...v, [key]: value }));
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/settings', { method: 'PUT', body: JSON.stringify(form) });
      props.onChanged();
      props.notify('Configurações salvas.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="DO SEU JEITO"
        title="Horário e limites"
        description="Defina a identidade do canal e os limites da sua operação."
      />
      <ErrorNotice message={error} />
      {loading ? (
        <Loading />
      ) : (
        <form className="settings-layout" onSubmit={save}>
          <section className="panel form-panel">
            <h2>Identidade do canal</h2>
            <label>
              Nome do canal
              <input
                value={form.channel_name}
                onChange={(e) => update('channel_name', e.target.value)}
                maxLength={100}
                required
              />
            </label>
            <label>
              Assinatura das mensagens
              <input
                value={form.signature}
                onChange={(e) => update('signature', e.target.value)}
                maxLength={200}
              />
            </label>
            <label>
              Fuso horário
              <input value="America/Sao_Paulo" readOnly />
            </label>
            <div className="notice">
              <ShieldCheck size={18} />
              <span>
                O cadastro manual exige sua aprovação. Permissões de coleta e envio automático são
                configuradas separadamente em Lojas e automação.
              </span>
            </div>
          </section>
          <section className="panel form-panel">
            <h2>Limites e histórico</h2>
            <div className="field-grid">
              <label>
                Início (hora de São Paulo)
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={form.start_hour}
                  onChange={(e) => update('start_hour', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Fim (hora de São Paulo)
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={form.end_hour}
                  onChange={(e) => update('end_hour', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Publicações por dia
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={form.daily_limit}
                  onChange={(e) => update('daily_limit', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Intervalo (minutos)
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={form.interval_minutes}
                  onChange={(e) => update('interval_minutes', Number(e.target.value))}
                  required
                />
              </label>
            </div>
            <label>
              Retenção do histórico (dias)
              <input
                type="number"
                min={7}
                max={365}
                value={form.retention_days}
                onChange={(e) => update('retention_days', Number(e.target.value))}
                required
              />
              <small>
                O job de limpeza requer SUPABASE_SERVICE_ROLE_KEY no servidor ou um agendamento SQL.
                Consulte o README.
              </small>
            </label>
            <button className="button primary" disabled={busy}>
              <Save size={16} />
              {busy ? 'Salvando…' : 'Salvar configurações'}
            </button>
          </section>
        </form>
      )}
      <ScheduleDays {...props} />
    </>
  );
}
