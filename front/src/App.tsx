import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowRight,
  BellRing,
  Boxes,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Link2,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  MousePointer2,
  Package,
  Pause,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingUp,
  WifiOff,
  X,
  Zap,
  Square,
} from 'lucide-react';
import {
  api,
  auth,
  dateTime,
  initialize,
  money,
  stores,
  type Offer,
  type PublicConfig,
} from './lib';
import { Badge, Empty, Loading, Modal } from './components';
import { ExplorePage } from './pages/ExplorePage';
import { StoresPage } from './pages/StoresPage';
import { RadarPage } from './pages/RadarPage';
import { ComparatorPage } from './pages/ComparatorPage';
import { AlertsPage } from './pages/AlertsPage';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
const PriceHistoryPage = lazy(() => import('./pages/PriceHistoryPage'));
import {
  AffiliatePage,
  NewOffer,
  OffersPage,
  QueuePage,
  SettingsPage,
  TemplatesPage,
  WhatsAppPage,
} from './pages';

type Page =
  | 'diagnostics'
  | 'radar'
  | 'comparator'
  | 'history'
  | 'alerts'
  | 'explore'
  | 'stores'
  | 'dashboard'
  | 'offers'
  | 'new'
  | 'products'
  | 'queue'
  | 'templates'
  | 'affiliates'
  | 'whatsapp'
  | 'settings';
const navigation = [
  { id: 'dashboard', name: 'Visão geral', icon: LayoutDashboard },
  { id: 'explore', name: 'Explorar Ofertas', icon: Search },
  { id: 'radar', name: 'Radar de Preços', icon: Activity },
  { id: 'comparator', name: 'Comparador', icon: ChartNoAxesCombined },
  { id: 'history', name: 'Histórico de Preços', icon: TrendingUp },
  { id: 'alerts', name: 'Alertas', icon: BellRing },
  { id: 'diagnostics', name: 'Diagnóstico', icon: ShieldCheck },
  { id: 'offers', name: 'Minhas ofertas', icon: Tag },
  { id: 'new', name: 'Nova oferta', icon: Plus },
  { id: 'queue', name: 'Fila de publicações', icon: ClipboardList },
  { id: 'products', name: 'Produtos', icon: Boxes },
  { id: 'templates', name: 'Mensagens', icon: FileText },
  { id: 'affiliates', name: 'Afiliados', icon: Link2 },
  { id: 'stores', name: 'Lojas e automação', icon: Settings2 },
  { id: 'whatsapp', name: 'WhatsApp', icon: MessageCircle },
  { id: 'settings', name: 'Configurações', icon: Settings2 },
] as const;
function getPage(): Page {
  const name = location.hash.slice(1).split('?')[0];
  return navigation.some((n) => n.id === name) ? (name as Page) : 'dashboard';
}
export interface PageProps {
  authenticated: boolean;
  notify: (message: string, error?: boolean) => void;
  navigate: (page: Page) => void;
  refresh: number;
  onChanged: () => void;
}

export function App() {
  const [page, setPage] = useState<Page>(getPage);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState('');
  const [email, setEmail] = useState('');
  const [login, setLogin] = useState(false);
  const [guide, setGuide] = useState(false);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [edit, setEdit] = useState<Offer | null>(null);
  const [search, setSearch] = useState('');
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [stopping, setStopping] = useState(false);
  function notify(text: string, error = false) {
    setToast({ text, error });
  }
  function navigate(next: Page) {
    location.hash = next;
    setPage(next);
    setMobile(false);
    if (next !== 'new') setEdit(null);
  }
  useEffect(() => {
    const handler = () => {
      setPage(getPage());
      setRefresh((value) => value + 1);
      setMobile(false);
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    api<PublicConfig>('/config')
      .then(async (c) => {
        if (!active) return;
        initialize(c);
        setConfig(c);
        if (auth) {
          const { data } = await auth.auth.getSession();
          if (active) setEmail(data.session?.user.email || '');
          const listener = auth.auth.onAuthStateChange((_event, session) => {
            setEmail(session?.user.email || '');
            setRefresh((v) => v + 1);
          });
          unsubscribe = () => listener.data.subscription.unsubscribe();
        }
      })
      .catch((e) => {
        if (active) setConfigError(e.message);
      });
    const install = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener('beforeinstallprompt', install);
    return () => {
      active = false;
      unsubscribe?.();
      window.removeEventListener('beforeinstallprompt', install);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 7000);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const props: PageProps = {
    authenticated: Boolean(email),
    notify,
    navigate,
    refresh,
    onChanged: () => setRefresh((v) => v + 1),
  };
  const access = (children: ReactNode) =>
    email ? (
      children
    ) : (
      <div className="panel">
        <Empty
          title="Seu espaço de trabalho começa aqui"
          description={
            config?.configured
              ? 'Entre com sua conta de administrador para acessar os dados e gerenciar suas ofertas.'
              : 'Conecte o Supabase para salvar ofertas, organizar publicações e acompanhar seus resultados.'
          }
          action={
            <button
              className="button primary"
              onClick={() => (config?.configured ? setLogin(true) : setGuide(true))}
            >
              {config?.configured ? <LogIn size={16} /> : <Settings2 size={16} />}
              {config?.configured ? 'Entrar na minha conta' : 'Configurar meu projeto'}
            </button>
          }
        />
      </div>
    );
  const editOffer = (offer: Offer) => {
    setEdit(offer);
    navigate('new');
  };
  return (
    <div className={`app ${collapsed ? 'collapsed' : ''}`}>
      {mobile && (
        <button className="nav-overlay" aria-label="Fechar menu" onClick={() => setMobile(false)} />
      )}
      <aside className={`sidebar ${mobile ? 'mobile-open' : ''}`}>
        <a href="#dashboard" className="brand" aria-label="Vorka Promo início">
          <span className="brand-mark">V</span>
          <span className="brand-text">
            VORKA
            <span>
              PROMO BOT <span className="version">1.0</span>
            </span>
          </span>
        </a>
        <div className="workspace">
          <div className="workspace-icon">
            <img src="/logo.png" alt="Logo Vorka Promo" />
          </div>
          <div className="nav-label">
            <strong>Vorka Promo</strong>
            <span>Central de operações</span>
          </div>
          <ChevronDown size={14} className="nav-label" />
        </div>
        <span className="nav-section nav-label">WORKSPACE</span>
        <nav aria-label="Navegação principal">
          {navigation.map((item) => (
            <div key={item.id}>
              {item.id === 'stores' && (
                <span className="nav-section nav-label integration-label">CONEXÕES E AJUSTES</span>
              )}
              <a
                title={collapsed ? item.name : undefined}
                className={`nav-item ${page === item.id ? 'active' : ''}`}
                href={`#${item.id}`}
                aria-current={page === item.id ? 'page' : undefined}
                onClick={() => {
                  setMobile(false);
                  if (item.id === 'new') setEdit(null);
                }}
              >
                <item.icon size={18} />
                <span className="nav-label">{item.name}</span>
                {item.id === 'whatsapp' && <span className="nav-dot nav-label" />}
              </a>
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-card nav-label">
            <ShieldCheck size={19} />
            <strong>Seu servidor. Seu controle.</strong>
            <p>Uma central feita para crescer junto com o seu canal.</p>
            <button onClick={() => setGuide(true)}>
              Guia de configuração <ArrowRight size={14} />
            </button>
          </div>
          <button
            className="collapse-button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
            <span className="nav-label">Recolher menu</span>
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Abrir menu"
              onClick={() => setMobile(true)}
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{navigation.find((n) => n.id === page)?.name}</strong>
          </div>
          <div className="top-actions">
            <button
              className="operations-stop emergency-button"
              aria-label="Parada de emergência"
              title="Interromper todas as publicações automáticas"
              disabled={!email || stopping}
              onClick={async () => {
                setStopping(true);
                try {
                  const result = await api('/operations/emergency-stop', {
                    method: 'POST',
                    body: '{}',
                  });
                  notify(result.message);
                  setRefresh((value) => value + 1);
                } catch (error) {
                  notify((error as Error).message, true);
                } finally {
                  setStopping(false);
                }
              }}
            >
              <Square size={15} />
              <span>{stopping ? 'Interrompendo…' : 'Parar publicações'}</span>
            </button>
            <form
              className="global-search"
              onSubmit={(e) => {
                e.preventDefault();
                navigate('offers');
              }}
            >
              <Search size={15} />
              <input
                placeholder="Buscar uma oferta…"
                aria-label="Buscar uma oferta"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <kbd>↵</kbd>
            </form>
            <button
              className="icon-button help-button"
              onClick={() => setGuide(true)}
              aria-label="Ajuda de configuração"
            >
              <CircleHelp size={19} />
            </button>
            <div className="top-divider" />
            {email ? (
              <button
                className="avatar"
                title={`Sair de ${email}`}
                aria-label="Sair da conta"
                onClick={async () => {
                  await auth?.auth.signOut();
                  notify('Você saiu da conta.');
                }}
              >
                <LogOut size={17} />
              </button>
            ) : (
              <button
                className="login-button"
                onClick={() => (config?.configured ? setLogin(true) : setGuide(true))}
              >
                <LogIn size={16} />
                <span>Entrar</span>
              </button>
            )}
          </div>
        </header>
        <main>
          {configError && (
            <div className="notice error">
              <WifiOff size={18} />
              <span>{configError}</span>
              <button onClick={() => location.reload()}>Tentar novamente</button>
            </div>
          )}
          {!configError && config && !config.configured && (
            <div className="notice setup-notice">
              <span className="notice-icon">
                <Settings2 size={16} />
              </span>
              <span>
                <strong>Vamos preparar sua central?</strong> Conecte o Supabase para começar a
                trabalhar com suas ofertas.
              </span>
              <button onClick={() => setGuide(true)}>
                Configurar agora <ArrowRight size={15} />
              </button>
            </div>
          )}
          {page === 'dashboard' && (
            <Dashboard
              {...props}
              ready={Boolean(config?.configured)}
              onSetup={() => (config?.configured ? setLogin(true) : setGuide(true))}
            />
          )}
          {page === 'new' && <NewOffer {...props} edit={edit} />}
          {page === 'explore' && <ExplorePage {...props} />}
          {page === 'radar' && <RadarPage {...props} />}
          {page === 'comparator' && <ComparatorPage {...props} />}
          {page === 'history' && (
            <Suspense fallback={<Loading />}>
              <PriceHistoryPage {...props} />
            </Suspense>
          )}
          {page === 'alerts' && <AlertsPage {...props} />}
          {page === 'diagnostics' && <DiagnosticsPage {...props} />}
          {page === 'stores' && <StoresPage {...props} />}
          {page === 'offers' &&
            access(<OffersPage {...props} onEdit={editOffer} initialSearch={search} />)}
          {page === 'products' &&
            access(<OffersPage {...props} onEdit={editOffer} products initialSearch="" />)}
          {page === 'queue' && access(<QueuePage {...props} onEdit={editOffer} />)}
          {page === 'templates' && access(<TemplatesPage {...props} />)}
          {page === 'affiliates' && access(<AffiliatePage {...props} />)}
          {page === 'settings' && access(<SettingsPage {...props} />)}
          {page === 'whatsapp' && <WhatsAppPage {...props} />}
          <footer>
            <span>
              VORKA PROMO BOT <span className="footer-dot">·</span> Feito para encontrar boas
              oportunidades.
            </span>
            <span>
              <span className="status-dot" /> Coleta em dois modos{' '}
              <span className="footer-dot">·</span> America/Sao_Paulo
            </span>
          </footer>
        </main>
      </div>
      {toast && (
        <div
          className={`toast ${toast.error ? 'error' : ''}`}
          role={toast.error ? 'alert' : 'status'}
        >
          {toast.error ? <BellRing size={19} /> : <Check size={19} />}
          <span>{toast.text}</span>
          <button
            className="icon-button"
            aria-label="Dispensar aviso"
            onClick={() => setToast(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {login && <Login onClose={() => setLogin(false)} notify={notify} />}
      {guide && (
        <Modal title="Configure sua central" onClose={() => setGuide(false)}>
          <p className="muted">
            O painel está instalado. Para usar os dados reais, conclua a configuração no seu
            computador.
          </p>
          <ol className="setup-steps">
            <li>
              <span>1</span>
              <div>
                <strong>Crie um projeto no Supabase</strong>
                <p>
                  Copie a URL e a chave pública anon ou publishable nas variáveis SUPABASE_URL e
                  SUPABASE_ANON_KEY do arquivo .env.
                </p>
              </div>
            </li>
            <li>
              <span>2</span>
              <div>
                <strong>Prepare o banco de dados</strong>
                <p>
                  Execute as quatro migrations, de 202612060001_initial.sql até
                  202612060004_v1_operations.sql, em ordem, no SQL Editor. Aplique apenas as que
                  ainda não foram executadas.
                  Para o botão de envio no canal, aplique também 202612070005_manual_publish.sql.
                </p>
              </div>
            </li>
            <li>
              <span>3</span>
              <div>
                <strong>Crie seu administrador</strong>
                <p>
                  Em Authentication → Users, crie um usuário com e-mail confirmado. Adicione o
                  e-mail em ADMIN_EMAILS no .env. Após a API reiniciar, clique em “Verificar
                  configuração” abaixo para atualizar o painel.
                </p>
              </div>
            </li>
            <li>
              <span>4</span>
              <div>
                <strong>Entre e cadastre sua primeira oferta</strong>
                <p>
                  Comece com um link de afiliado manual. Consulte o README do projeto para os
                  comandos completos.
                </p>
              </div>
            </li>
          </ol>
          <div className="notice">
            <ShieldCheck size={20} />
            <span>
              Tokens privados ficam no servidor. Use somente a chave pública no campo
              SUPABASE_ANON_KEY.
            </span>
          </div>
          <div className="actions">
            <button className="button primary" onClick={() => location.reload()}>
              <RefreshCw size={16} />
              Verificar configuração
            </button>
            {installPrompt && (
              <button
                className="button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
              >
                <ArrowDownToLine size={16} />
                Instalar aplicativo
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Login({ onClose, notify }: { onClose: () => void; notify: PageProps['notify'] }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!auth) throw new Error('Configure o Supabase primeiro.');
      const result = await auth.auth.signInWithPassword({ email, password });
      if (result.error)
        throw new Error(
          'Não foi possível entrar. Confira o e-mail e a senha da conta confirmada no Supabase.',
        );
      try {
        await api('/dashboard');
      } catch (e) {
        await auth.auth.signOut();
        throw e;
      }
      notify('Bem-vindo à sua central.');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Bem-vindo de volta" onClose={onClose}>
      <p className="muted">Entre com sua conta de administrador.</p>
      <form onSubmit={submit} className="form-stack">
        <label>
          E-mail
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar na minha central'}
          <ArrowRight size={16} />
        </button>
      </form>
    </Modal>
  );
}

function Dashboard(props: PageProps & { ready: boolean; onSetup: () => void }) {
  const [data, setData] = useState<any>(null);
  const [recent, setRecent] = useState<Offer[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null);
    setRecent([]);
    setError('');
    if (!props.authenticated) return;
    setBusy(true);
    Promise.all([api('/dashboard'), api('/offers?page=1')])
      .then(([metrics, offers]) => {
        if (active) {
          setData(metrics);
          setRecent(offers.items.slice(0, 4));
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
  }, [props.authenticated, props.refresh]);
  const value = (key: string) => (data ? Number(data[key]).toLocaleString('pt-BR') : '—');
  const cards = [
    {
      title: 'Ofertas cadastradas',
      value: value('offers'),
      icon: Tag,
      hint: 'Oportunidades na sua central',
      tone: 'purple',
    },
    {
      title: 'Publicadas hoje',
      value: value('published_today'),
      icon: TrendingUp,
      hint: 'Registros manuais e aceites do provedor',
      tone: 'green',
    },
    {
      title: 'Na fila de publicação',
      value: value('queued'),
      icon: Clock3,
      hint: 'Prontas para o próximo passo',
      tone: 'orange',
    },
    {
      title: 'Cliques rastreados',
      value: value('clicks'),
      icon: MousePointer2,
      hint: 'Total no período de retenção',
      tone: 'blue',
    },
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="tiny-line" /> SEU CENTRO DE CONTROLE
          </div>
          <h1>
            Visão geral<span className="heading-dot">.</span>
          </h1>
          <p>Boas ofertas merecem chegar mais longe. Acompanhe tudo por aqui.</p>
        </div>
        <div className="actions">
          <button className="button subtle" aria-label="Atualizar dados" onClick={props.onChanged}>
            <RefreshCw size={16} />
          </button>
          <button className="button primary" onClick={() => props.navigate('new')}>
            <Plus size={17} />
            Nova oferta
          </button>
        </div>
      </div>
      <div className="overview-strip">
        <div>
          <span className="status-dot purple-dot" />
          <strong>Coleta em dois modos</strong>
          <span className="strip-divider" />
          <span>Permissões de coleta e publicação independentes.</span>
        </div>
        <span>
          <Clock3 size={14} />
          {new Intl.DateTimeFormat('pt-BR', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            timeZone: 'America/Sao_Paulo',
          }).format(new Date())}
        </span>
      </div>
      {error && (
        <div className="notice error" role="alert">
          {error}
          <button onClick={props.onChanged}>Tentar novamente</button>
        </div>
      )}
      <div className="stats-grid">
        {cards.map((card) => (
          <section className="stat-card" key={card.title}>
            <div className="stat-top">
              <span>{card.title}</span>
              <span className={`stat-icon ${card.tone}`}>
                <card.icon size={19} />
              </span>
            </div>
            <strong>{busy ? '…' : card.value}</strong>
            <span className="stat-hint">{card.hint}</span>
          </section>
        ))}
      </div>
      <div className="dashboard-grid">
        <section className="panel publications-panel">
          <div className="panel-heading">
            <div>
              <h2>Ritmo das publicações</h2>
              <p>Cada oferta compartilhada é uma nova oportunidade.</p>
            </div>
            <Badge>
              <span className="legend-dot" />
              Últimos 7 dias
            </Badge>
          </div>
          <div className="chart-summary">
            <strong>
              {data ? data.series.reduce((n: number, item: any) => n + item.count, 0) : '—'}
            </strong>
            <span>publicações no período</span>
            <span className="chart-live">{data ? 'Dados do Supabase' : 'Aguardando conexão'}</span>
          </div>
          <div className="chart">
            <div className="chart-grid">
              <span>Publicações</span>
              <i />
              <i />
              <i />
              <i />
            </div>
            {data && data.series.some((item: any) => item.count > 0) ? (
              <div className="chart-bars">
                {data.series.map((item: any) => (
                  <div key={item.day} title={`${item.day}: ${item.count} publicações`}>
                    <span>{item.count}</span>
                    <i
                      style={{
                        height: `${(item.count / Math.max(...data.series.map((s: any) => s.count), 1)) * 130}px`,
                      }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="chart-empty">
                <ChartNoAxesCombined size={28} />
                <strong>
                  {data
                    ? 'Seu próximo resultado começa com uma oferta'
                    : 'O próximo capítulo do seu canal começa aqui'}
                </strong>
                <span>
                  {data
                    ? 'As publicações confirmadas aparecerão neste gráfico.'
                    : 'Conecte sua conta para acompanhar publicações reais.'}
                </span>
              </div>
            )}
          </div>
          <div className="chart-labels">
            {(
              data?.series ||
              Array.from({ length: 7 }, (_, index) => {
                const date = new Date();
                date.setDate(date.getDate() - 6 + index);
                return { day: date.toISOString().slice(0, 10) };
              })
            ).map((item: any) => (
              <span key={item.day}>
                {new Intl.DateTimeFormat('pt-BR', {
                  weekday: 'short',
                  timeZone: 'America/Sao_Paulo',
                })
                  .format(new Date(`${item.day}T12:00:00-03:00`))
                  .replace('.', '')}
              </span>
            ))}
          </div>
        </section>
        <section className="brand-panel">
          <div className="brand-panel-top">
            <span className="brand-mini">
              <Zap size={13} fill="currentColor" />
              VORKA PROMO
            </span>
            <span className="mini-pill">SEU CANAL, MAIS FORTE</span>
          </div>
          <div className="brand-panel-copy">
            <h2>
              Encontre.
              <br />
              Organize.
              <br />
              <span>Compartilhe.</span>
            </h2>
            <p>
              Menos tarefas repetitivas.
              <br />
              Mais espaço para boas ofertas.
            </p>
            <button onClick={() => props.navigate('new')}>
              Criar minha primeira oferta <ArrowRight size={17} />
            </button>
          </div>
          <img
            className="hero-logo"
            src="/logo.png"
            alt="Vorka Promo — ofertas, promoções e achados"
          />
          <div className="brand-panel-bottom">
            <ShieldCheck size={14} />A aprovação final é sempre sua.
          </div>
        </section>
      </div>
      <div className="dashboard-grid lower-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>
                Ofertas recentes <span className="count-pill">{data ? data.offers : '—'}</span>
              </h2>
              <p>Suas últimas oportunidades, em um só lugar.</p>
            </div>
            <button className="text-button" onClick={() => props.navigate('offers')}>
              Ver todas <ArrowRight size={14} />
            </button>
          </div>
          {busy ? (
            <Loading />
          ) : recent.length ? (
            <div className="recent-list">
              {recent.map((offer) => (
                <div className="recent-row" key={offer.id}>
                  <div className="product-thumb">
                    {offer.image_url ? (
                      <img
                        src={offer.image_url}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <Package size={22} />
                    )}
                  </div>
                  <div>
                    <strong>{offer.title}</strong>
                    <span>
                      {stores[offer.marketplace_slug]} · {offer.category}
                    </span>
                  </div>
                  <b>{money(offer.current_price)}</b>
                  <button
                    className="icon-button"
                    aria-label={`Ver ${offer.title}`}
                    onClick={() => props.navigate('offers')}
                  >
                    <ChevronRight size={17} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Empty
              title="Uma boa oferta pode ser a primeira"
              description="Adicione um produto, prepare sua mensagem e dê o próximo passo."
              action={
                <button className="text-button purple-text" onClick={() => props.navigate('new')}>
                  <Plus size={15} />
                  Cadastrar oferta
                </button>
              }
            />
          )}
        </section>
        <section className="panel connections-panel">
          <div className="panel-heading">
            <div>
              <h2>Central de conexões</h2>
              <p>A base da sua operação.</p>
            </div>
            <Activity size={18} className="muted" />
          </div>
          <div className="connection-row">
            <span className="connection-icon green">
              <MessageCircle size={20} />
            </span>
            <div>
              <strong>WhatsApp</strong>
              <span>Canal · publicação manual</span>
            </div>
            <Badge tone="neutral">Manual</Badge>
          </div>
          <div className="connection-row">
            <span className="connection-icon purple">
              <Boxes size={20} />
            </span>
            <div>
              <strong>Supabase</strong>
              <span>
                {data
                  ? 'Banco de dados conectado'
                  : props.ready
                    ? 'Entre para acessar os dados'
                    : 'Configuração pendente'}
              </span>
            </div>
            <span className={`status-dot ${data ? '' : 'muted-dot'}`} />
          </div>
          <div className="connection-row">
            <span className="connection-icon orange">
              <Package size={20} />
            </span>
            <div>
              <strong>Produtos cadastrados</strong>
              <span>Seu catálogo de oportunidades</span>
            </div>
            <b>{value('products')}</b>
          </div>
          <button
            className="button connection-button"
            onClick={() => (props.authenticated ? props.navigate('affiliates') : props.onSetup())}
          >
            Gerenciar conexões <ArrowRight size={15} />
          </button>
        </section>
      </div>
      <section className="panel activity-panel">
        <div className="panel-heading">
          <div>
            <h2>Últimas atividades</h2>
            <p>O que aconteceu na sua central.</p>
          </div>
          <Badge tone="neutral">
            <Clock3 size={12} />
            Histórico recente
          </Badge>
        </div>
        {data?.activities.length ? (
          <div className="activity-list">
            {data.activities.map((item: any) => (
              <div className="activity-row" key={item.id}>
                <span className="activity-check">
                  <Check size={14} />
                </span>
                <div>
                  <strong>
                    {(
                      {
                        offer_saved: 'Oferta salva',
                        offer_deleted: 'Oferta excluída',
                        approve: 'Oferta aprovada',
                        confirm_manual: 'Publicação manual confirmada',
                        cancel: 'Publicação cancelada',
                        reschedule: 'Horário atualizado',
                        release_now: 'Liberada para publicação',
                      } as Record<string, string>
                    )[item.event] || item.event}
                  </strong>
                  <span>{item.detail}</span>
                </div>
                <time>{dateTime(item.created_at)}</time>
              </div>
            ))}
          </div>
        ) : (
          <div className="activity-empty">
            <span>
              <Activity size={18} />
            </span>
            <p>
              Por enquanto, tudo tranquilo por aqui.
              <br />
              <small>Suas ações aparecerão neste histórico.</small>
            </p>
            <ShieldCheck size={28} />
          </div>
        )}
      </section>
    </>
  );
}
