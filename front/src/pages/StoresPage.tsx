import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  Clock3,
  KeyRound,
  LoaderCircle,
  Play,
  Save,
  ShieldCheck,
  Store,
  Zap,
} from 'lucide-react';
import type { PageProps } from '../App';
import { api, categories, dateTime, stores } from '../lib';
import { Badge, Empty } from '../components';
import {
  defaultStoreForm,
  publicStoreDefaults,
  sourceLabels,
  type StoreConfig,
} from '../discovery';
import { Heading, ErrorNotice } from './page-ui';

export function StoresPage(props: PageProps) {
  const [configs, setConfigs] = useState<StoreConfig[]>(publicStoreDefaults);
  const [selected, setSelected] = useState('mercado-livre');
  const [form, setForm] = useState<StoreConfig>(publicStoreDefaults()[0]);
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [clearCredentials, setClearCredentials] = useState(false);
  const [busy, setBusy] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<any>(null);
  const [runs, setRuns] = useState<any[]>([]);
  useEffect(() => {
    if (!props.authenticated) {
      setConfigs(publicStoreDefaults());setStatus(null);setRuns([]);return;
    }
    let active = true;
    Promise.all([api('/discovery/stores'), api('/discovery/status'), api('/discovery/runs')])
      .then(([rows, state, history]) => {
        if (active) {
          setConfigs(rows);
          setStatus(state);
          setRuns(history);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [props.authenticated, props.refresh]);
  useEffect(() => {
    const current = configs.find((item) => item.store_slug === selected);
    if (current) setForm({ ...current });
    setCredentials({});
    setClearCredentials(false);
  }, [selected, configs]);
  function field(key: string, value: unknown) {
    setForm((current) => ({ ...current, [key]: value }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const settings = Object.fromEntries(
        Object.keys(defaultStoreForm).map((key) => [key, (form as any)[key]]),
      );
      const nonEmpty = Object.fromEntries(
        Object.entries(credentials).filter(([, value]) => value.trim()),
      );
      const pause = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'pause';
      const start = form.mode === 'official_api' && !pause && !clearCredentials;
      if (pause || clearCredentials) {
        settings.collection_enabled = false;
        settings.auto_publish_enabled = false;
      }
      const result = await api(`/discovery/stores/${selected}`, {
        method: 'PUT',
        body: JSON.stringify({
          settings,
          ...(!clearCredentials && !pause && Object.keys(nonEmpty).length ? { credentials: nonEmpty } : {}),
          clear_credentials: clearCredentials,
          ...(start ? { start_collection: true } : {}),
        }),
      });
      props.onChanged();
      if (result.collection_error) setError(result.collection_error);
      else if (result.collection) props.notify(`API conectada. ${result.collection.collected} produtos recebidos.${status?.official_schedule_available ? ' As próximas buscas seguem o intervalo da loja.' : ''}`);
      else props.notify(pause ? 'Coleta pausada.' : 'Configuração da loja salva.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function collect() {
    setCollecting(true);
    setError('');
    try {
      const result = await api(`/discovery/stores/${selected}/collect`, {
        method: 'POST',
        body: '{}',
      });
      props.onChanged();
      props.notify(`${result.collected} produtos coletados. ${result.detail}`);
    } catch (e) {
      setError((e as Error).message);
      props.onChanged();
    } finally {
      setCollecting(false);
    }
  }
  const credentialFields =
    selected === 'amazon'
      ? ['client_id', 'client_secret', 'partner_tag']
      : selected === 'shopee'
        ? ['app_id', 'app_secret']
        : selected === 'mercado-livre'
          ? ['access_token']
          : [];
  return (
    <>
      <Heading
        eyebrow="CADA LOJA, SUAS REGRAS"
        title="Lojas e automação"
        description="Configure fontes autorizadas e controle a coleta e o envio separadamente."
        action={
          <button className="button" onClick={() => props.navigate('explore')}>
            Explorar Ofertas
            <ArrowRight size={15} />
          </button>
        }
      />
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          {!props.authenticated
            ? 'Entre para salvar configurações. Os campos abaixo mostram os padrões da instalação.'
            : status?.worker_enabled
              ? 'Coletor em segundo plano habilitado no servidor. Só lojas autorizadas e ativadas serão consultadas.'
              : status?.official_schedule_available
                ? 'Ao conectar uma API, o painel inicia a primeira busca e agenda as próximas pelo intervalo escolhido.'
                : 'Ao conectar uma API, o painel inicia a primeira busca. O agendamento requer a chave de serviço no backend.'}{' '}
          <strong>Scraping, feeds e importações manuais nunca são enviados automaticamente.</strong>
        </span>
      </div>
      <div className="store-config-layout">
        <aside className="store-selector panel">
          {configs.map((item) => (
            <button
              key={item.store_slug}
              className={`store-selector-item ${item.store_slug === selected ? 'selected' : ''}`}
              onClick={() => { setSelected(item.store_slug); setError(''); }}
            >
              <span className={`store-logo store-${item.store_slug}`}>{item.name[0]}</span>
              <span>
                <strong>{item.name}</strong>
                <small>
                  {sourceLabels[item.mode]}
                  {item.collection_enabled ? ' · coleta ativa' : ''}
                </small>
              </span>
              <span
                className={`status-dot ${item.collection_enabled ? 'purple-dot' : 'muted-dot'}`}
              />
            </button>
          ))}
        </aside>
        <form className="form-stack" onSubmit={save}>
          <section className="panel form-panel">
            <div className="store-config-heading">
              <div>
                <h2>{form.name}</h2>
                <p className="muted">{form.limitations}</p>
              </div>
              <Badge
                tone={
                  configs.find((item) => item.store_slug === selected)?.collection_enabled
                    ? 'purple'
                    : 'neutral'
                }
              >
                {configs.find((item) => item.store_slug === selected)?.collection_enabled
                  ? 'Coleta habilitada'
                  : 'Coleta desativada'}
              </Badge>
            </div>
            <ErrorNotice message={error} />
            <label>
              Modalidade de integração
              <select
                value={form.mode}
                onChange={(e) => {
                  field('mode', e.target.value);
                  if (e.target.value !== 'official_api') field('auto_publish_enabled', false);
                  if (['disabled', 'manual'].includes(e.target.value)) {
                    field('collection_enabled', false);
                    field('auto_publish_enabled', false);
                  }
                }}
              >
                <option value="disabled">Integração desativada</option>
                <option value="official_api" disabled={!form.capabilities.official_api}>
                  API oficial
                </option>
                {form.capabilities.scraping && <option value="scraping">Web Scraping autorizado</option>}
                <option value="feed">Feed de produtos autorizado</option>
                <option value="manual">Cadastro manual</option>
              </select>
            </label>
            <div className="permission-cards">
              {form.mode !== 'official_api' && <label className="permission-card">
                <input
                  type="checkbox"
                  checked={form.collection_enabled}
                  disabled={['disabled', 'manual'].includes(form.mode)}
                  onChange={(e) => {
                    field('collection_enabled', e.target.checked);
                    if (!e.target.checked) field('auto_publish_enabled', false);
                  }}
                />
                <span>
                  <strong>Permitir coleta</strong>
                  <small>Consulta somente fontes autorizadas e registra descobertas.</small>
                </span>
              </label>}
              <label className="permission-card">
                <input
                  type="checkbox"
                  checked={form.auto_publish_enabled}
                  disabled={
                    form.mode !== 'official_api' ||
                    !form.capabilities.automatic_complete ||
                    !form.collection_enabled
                  }
                  onChange={(e) => field('auto_publish_enabled', e.target.checked)}
                />
                <span>
                  <strong>Permitir publicação automática</strong>
                  <small>
                    {form.mode === 'scraping'
                      ? 'Bloqueada por regra: esta origem exige revisão manual.'
                      : !form.capabilities.automatic_complete
                        ? 'Este adaptador ainda não comprova todos os dados exigidos para envio.'
                        : 'Exige revalidação oficial, link retornado pela API e canal administrado validado no servidor.'}
                  </small>
                </span>
              </label>
            </div>
            <div className="field-grid">
              <label>
                Frequência da busca (minutos)
                <input
                  type="number"
                  min={15}
                  max={10080}
                  value={form.frequency_minutes}
                  onChange={(e) => field('frequency_minutes', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Limite de produtos por execução
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={form.product_limit}
                  onChange={(e) => field('product_limit', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Preço mínimo (R$)
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  step="0.01"
                  value={form.min_price}
                  onChange={(e) => field('min_price', Number(e.target.value))}
                />
              </label>
              <label>
                Preço máximo (R$)
                <input
                  type="number"
                  min={0.01}
                  max={10000000}
                  step="0.01"
                  value={form.max_price ?? ''}
                  onChange={(e) =>
                    field('max_price', e.target.value ? Number(e.target.value) : null)
                  }
                />
              </label>
              <label>
                Desconto mínimo no histórico (%)
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={form.min_discount}
                  onChange={(e) => field('min_discount', Number(e.target.value))}
                  required
                />
              </label>
              <label>
                Avaliação mínima (0 a 5)
                <input
                  type="number"
                  min={0}
                  max={5}
                  step="0.1"
                  value={form.min_rating}
                  onChange={(e) => field('min_rating', Number(e.target.value))}
                  required
                />
              </label>
            </div>
            <label>
              Palavras-chave (uma por linha)
              <textarea
                rows={3}
                value={form.keywords.join('\n')}
                onChange={(e) => field('keywords', e.target.value.split('\n').slice(0, 10))}
                onBlur={() =>
                  field('keywords', form.keywords.map((value) => value.trim()).filter(Boolean))
                }
                placeholder={'placa de vídeo\nmonitor'}
              />
            </label>
            <fieldset className="category-checks">
              <legend>Categorias monitoradas</legend>
              {categories.map((category) => (
                <label key={category} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={form.categories.includes(category)}
                    onChange={(e) =>
                      field(
                        'categories',
                        e.target.checked
                          ? [...form.categories, category]
                          : form.categories.filter((value) => value !== category),
                      )
                    }
                  />
                  {category}
                </label>
              ))}
            </fieldset>
            <p className="muted">
              Com uma única categoria selecionada, ela também identifica os produtos cuja fonte não
              informou categoria. Os filtros de desconto e avaliação controlam a elegibilidade para
              a fila; as observações continuam sendo registradas para formar histórico.
            </p>
            {form.mode === 'scraping' && (
              <>
                <label>
                  Páginas públicas autorizadas (até 5, uma por linha)
                  <textarea
                    rows={4}
                    value={form.page_urls.join('\n')}
                    onChange={(e) => field('page_urls', e.target.value.split('\n').slice(0, 5))}
                    onBlur={() =>
                      field(
                        'page_urls',
                        form.page_urls.map((value) => value.trim()).filter(Boolean),
                      )
                    }
                    placeholder="https://loja.exemplo.com/pagina-autorizada"
                  />
                  <small>
                    Não são geradas URLs de busca que burlem o robots.txt. Palavras-chave filtram os
                    resultados coletados.
                  </small>
                </label>
                <label>
                  Mecanismo de coleta
                  <select value={form.engine} onChange={(e) => field('engine', e.target.value)}>
                    <option value="axios">Axios + Cheerio · dados estruturados</option>
                    <option value="playwright">
                      Playwright · renderização autorizada com sandbox
                    </option>
                  </select>
                  <small>
                    O navegador não resolve CAPTCHA, não usa sessão autenticada e respeita
                    robots.txt em cada requisição.
                  </small>
                </label>
              </>
            )}
            {form.mode === 'feed' && (
              <label>
                URL do feed JSON
                <input
                  type="url"
                  value={form.feed_url}
                  onChange={(e) => field('feed_url', e.target.value)}
                  placeholder="https://host-autorizado/feed.json"
                />
                <small>
                  O administrador do servidor precisa permitir o host em FEED_ALLOWED_HOSTS. O feed
                  segue o contrato JSON documentado.
                </small>
              </label>
            )}
            {form.mode === 'official_api' && selected === 'mercado-livre' && (
              <label>
                ID do vendedor autorizado
                <input
                  value={form.seller_id}
                  onChange={(e) => field('seller_id', e.target.value)}
                  inputMode="numeric"
                  pattern="[0-9]*"
                />
                <small>
                  A consulta usa somente itens do vendedor autorizado. O adaptador não presume
                  acesso a uma busca irrestrita ou gerador público de afiliados.
                </small>
              </label>
            )}
          </section>
          <section className="panel form-panel">
            <h2>Permissões de uso e retenção</h2>
            {form.mode !== 'official_api' && <>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={form.collection_authorized}
                onChange={(e) => {
                  field('collection_authorized', e.target.checked);
                  if (!e.target.checked) {
                    field('collection_enabled', false);
                    field('auto_publish_enabled', false);
                  }
                }}
              />
              Confirmo que esta coleta é autorizada pelas condições da fonte.
            </label>
            <label>
              Referência da autorização
              <textarea
                rows={2}
                value={form.authorization_note}
                onChange={(e) => field('authorization_note', e.target.value)}
                maxLength={1000}
                placeholder="Documento, contrato ou condições aplicáveis à coleta"
              />
            </label>
            </>}
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={form.images_allowed}
                onChange={(e) => {
                  field('images_allowed', e.target.checked);
                  if (!e.target.checked) field('image_download_allowed', false);
                }}
              />
              Tenho autorização para usar as URLs das imagens na divulgação.
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={form.image_download_allowed}
                disabled={!form.images_allowed || !form.capabilities.image_download}
                onChange={(e) => field('image_download_allowed', e.target.checked)}
              />
              A licença também permite baixar imagens temporariamente.
              {!form.capabilities.image_download && ' O adaptador Amazon não oferece este recurso.'}
            </label>
            <label>
              Limpar descobertas antigas após (dias)
              <input
                type="number"
                min={7}
                max={90}
                value={form.retention_days}
                onChange={(e) => field('retention_days', Number(e.target.value))}
                required
              />
              <small>
                Favoritos e ofertas vinculadas à fila são preservados. O histórico tem limite de 30
                dias e 120 alterações relevantes por produto.
              </small>
            </label>
          </section>
          {form.mode === 'official_api' && credentialFields.length > 0 && (
            <section className="panel form-panel">
              <h2>
                <KeyRound size={17} /> Credenciais no servidor
              </h2>
              <p className="muted">
                {form.has_credentials
                  ? 'Há credenciais criptografadas salvas. Deixe os campos vazios para mantê-las.'
                  : 'Cadastre as credenciais do programa oficial. Elas não são devolvidas ao navegador.'}
              </p>
              {credentialFields.map((key) => (
                <label key={key}>
                  {
                    (
                      {
                        access_token: 'Access token',
                        app_id: 'App ID',
                        app_secret: 'App Secret',
                        client_id: 'Client ID · NA versão 3.1',
                        client_secret: 'Client Secret',
                        partner_tag: 'Partner Tag do Brasil',
                      } as Record<string, string>
                    )[key]
                  }
                  <input
                    type={['app_id', 'partner_tag'].includes(key) ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={credentials[key] || ''}
                    onChange={(e) =>
                      setCredentials((current) => ({ ...current, [key]: e.target.value }))
                    }
                    maxLength={4096}
                  />
                </label>
              ))}
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={clearCredentials}
                  onChange={(e) => setClearCredentials(e.target.checked)}
                />
                Remover credenciais salvas ao salvar
              </label>
            </section>
          )}
          <div className="store-save-bar">
            <button
              className="button primary"
              disabled={busy || collecting || !props.authenticated}
            >
              <Save size={16} />
              {busy ? 'Salvando…' : form.mode === 'official_api' && !clearCredentials ? 'Conectar e coletar' : 'Salvar configurações'}
            </button>
            {form.mode === 'official_api' && form.collection_enabled && (
              <button type="submit" value="pause" className="button" disabled={busy || collecting || !props.authenticated}>Pausar coleta</button>
            )}
            <button
              className="button"
              type="button"
              disabled={
                busy ||
                collecting ||
                !props.authenticated ||
                !configs.find((item) => item.store_slug === selected)?.collection_enabled
              }
              onClick={collect}
            >
              {collecting ? <LoaderCircle className="spin" size={16} /> : <Play size={16} />}{' '}
              {collecting ? 'Consultando fonte autorizada…' : 'Executar coleta salva'}
            </button>
          </div>
          {form.last_error && <div className="notice error">Última coleta: {form.last_error}</div>}
          {form.last_run_at && (
            <p className="muted">
              Última execução: {dateTime(form.last_run_at)} · Próxima janela:{' '}
              {form.next_run_at ? dateTime(form.next_run_at) : 'Não agendada'}
            </p>
          )}
        </form>
      </div>
      <section className="panel collection-history">
        <div className="panel-heading">
          <div>
            <h2>Histórico de coletas</h2>
            <p>Erros e bloqueios são registrados sem expor tokens ou senhas.</p>
          </div>
          <Activity size={18} />
        </div>
        {runs.length ? (
          <div className="collection-runs">
            {runs.map((run) => (
              <div key={run.id}>
                <span className="connection-icon purple">
                  <Store size={17} />
                </span>
                <div>
                  <strong>{stores[run.store_slug]}</strong>
                  <p>{run.detail || 'Coleta em andamento'}</p>
                  <time>
                    {dateTime(run.started_at)} · {run.collected_count} produtos
                  </time>
                </div>
                <Badge tone={run.status === 'completed' ? 'green' : 'neutral'}>
                  {
                    (
                      {
                        running: 'Em execução',
                        completed: 'Concluída',
                        blocked: 'Bloqueada',
                        failed: 'Falhou',
                      } as Record<string, string>
                    )[run.status]
                  }
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="Nenhuma coleta executada"
            description="Ative uma fonte autorizada para registrar as primeiras verificações."
          />
        )}
      </section>
    </>
  );
}
