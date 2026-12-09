import { useEffect, useState, type FormEvent } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import { activeStores, api, stores } from '../lib';
import { Badge } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';
import { MercadoLivreSessionPanel } from './MercadoLivreSessionPanel';

export function AffiliatePage(props: PageProps) {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selected, setSelected] = useState('mercado-livre');
  const [identifier, setIdentifier] = useState('');
  const [token, setToken] = useState('');
  const [clear, setClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionConfigured, setSessionConfigured] = useState(false);
  useEffect(() => {
    api('/affiliates')
      .then(setAccounts)
      .catch((e) => setError(e.message));
  }, [props.refresh]);
  useEffect(() => {
    setIdentifier(accounts.find((a) => a.marketplace_slug === selected)?.identifier || '');
    setToken('');
    setClear(false);
  }, [selected, accounts]);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/affiliates/${selected}`, {
        method: 'PUT',
        body: JSON.stringify({
          identifier,
          ...(token ? { access_token: token } : {}),
          clear_credentials: clear,
        }),
      });
      setToken('');
      props.onChanged();
      props.notify('Configuração de afiliado salva.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="CONEXÕES QUE GERAM OPORTUNIDADES"
        title="Afiliados"
        description="Organize suas contas e utilize links gerados pelos programas oficiais."
      />
      <ErrorNotice message={error} />
      <div className="marketplace-grid">
        {Object.entries(activeStores).map(([slug, name]) => (
          <button
            className={`marketplace-card ${selected === slug ? 'selected' : ''}`}
            key={slug}
            onClick={() => setSelected(slug)}
          >
            <span className={`store-logo store-${slug}`}>{name.slice(0, 1)}</span>
            <strong>{name}</strong>
            <Badge tone={slug === 'mercado-livre' ? 'purple' : 'neutral'}>
              {slug === 'mercado-livre' ? 'Sessão ou API' : slug === 'amazon' ? 'ID de associado' : 'Links manuais'}
            </Badge>
            <span>
              {(slug === 'mercado-livre' && sessionConfigured) || accounts.find((a) => a.marketplace_slug === slug)
                ? 'Conta cadastrada'
                : 'Não configurado'}
            </span>
          </button>
        ))}
      </div>
      {selected === 'mercado-livre' && <MercadoLivreSessionPanel {...props} onConfigured={setSessionConfigured} />}
      <form className="panel form-panel affiliate-form" onSubmit={save}>
        <h2>{stores[selected]}{selected === 'mercado-livre' ? ' · API opcional' : ''}</h2>
        <p className="muted">
          {selected === 'amazon'
            ? 'Seu ID é usado para gerar o link de afiliado ao preparar uma oferta na Caixa de entrada. Para buscar produtos automaticamente, conecte a Creators API em Lojas e automação.'
            : 'Use este identificador para organizar as contas dos seus programas de afiliados.'}
        </p>
        {selected === 'magalu' && (
          <p className="muted">
            O programa é o Influenciador Magalu. Gere seu link no{' '}
            <a href="https://www.magazinevoce.com.br/" target="_blank" rel="noopener noreferrer">
              portal oficial
            </a>{' '}
            e informe o link de afiliado ao cadastrar a oferta.
          </p>
        )}
        <label>
          {selected === 'amazon' ? 'ID de associado da Amazon' : 'Identificador da conta'}
          <input
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder={selected === 'amazon' ? 'vorkapromo-20' : 'Seu ID, tag ou nome de conta'}
            maxLength={200}
          />
        </label>
        {selected === 'mercado-livre' && (
          <>
            <label>
              Access token autorizado
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="new-password"
                maxLength={4096}
                placeholder={
                  accounts.find((a) => a.marketplace_slug === selected)?.has_credentials
                    ? 'Token salvo · deixe vazio para manter'
                    : 'Token da aplicação autorizada pelo Mercado Livre'
                }
              />
              <small>
                Criptografado no backend. Tokens expirados precisam ser substituídos; este MVP não
                implementa renovação OAuth.
              </small>
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={clear}
                onChange={(e) => {
                  setClear(e.target.checked);
                  if (e.target.checked) setToken('');
                }}
              />
              <span>Remover o token salvo ao salvar</span>
            </label>
          </>
        )}
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            {selected === 'mercado-livre'
              ? 'A API opcional importa dados do anúncio e depende das permissões da sua aplicação. Para gerar links sem aplicação, use a conexão por sessão acima.'
              : 'A importação e a geração automática de links deste marketplace estão previstas para uma próxima etapa. Cadastre ofertas manualmente.'}
          </span>
        </div>
        <button className="button primary" disabled={busy}>
          <Save size={16} />
          {busy ? 'Salvando…' : 'Salvar configuração'}
        </button>
      </form>
    </>
  );
}
