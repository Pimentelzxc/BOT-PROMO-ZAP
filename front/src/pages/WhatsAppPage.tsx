import { ArrowRight, MessageCircle, ShieldCheck } from 'lucide-react';
import { Badge } from '../components';
import type { PageProps } from '../App';
import { Heading } from './page-ui';
import { useEffect, useState } from 'react';
import { api, dateTime } from '../lib';

type Connection = { connection: string; instance: string; name: string | null; number: string | null;
  channel?: { name: string | null; followers: number | null }; last_post?: string | null; posted_today?: number | null };

export function WhatsAppPage(props: PageProps) {
  const [publisher, setPublisher] = useState(false);
  const [manual, setManual] = useState<any>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (props.authenticated)
      api('/discovery/status')
        .then((data) => setPublisher(Boolean(data.publisher.enabled)))
        .catch(() => {});
  }, [props.authenticated, props.refresh]);
  useEffect(() => {
    if (props.authenticated) {
      api('/whatsapp/manual').then(setManual).catch(() => setManual(null));
      api<Connection>('/workspace/whatsapp').then((data) => setConnection(data.connection ? data : null)).catch(() => setConnection(null));
    }
  }, [props.authenticated, props.refresh]);
  return (
    <>
      <Heading
        eyebrow="SEU CANAL, SUA COMUNIDADE"
        title="WhatsApp"
        description="Configure o canal e publique suas ofertas pelo painel."
        action={<button className="button" onClick={() => props.navigate('offer-inbox')}>Caixa de entrada <ArrowRight size={16} /></button>}
      />
      {connection && <section className="panel form-panel">
        <div className="workspace-identity"><img src="/logo.png" alt="" width="48" height="48" />
          <div><h2>{connection.name || connection.instance || 'Conta WhatsApp'}</h2>{connection.number && <p className="muted">+{connection.number}</p>}</div>
          <Badge tone={connection.connection === 'connected' ? 'green' : 'neutral'}>
            {connection.connection === 'connected' ? 'Conectado' : connection.connection === 'disconnected' ? 'Desconectado' : 'Conexão indisponível'}
          </Badge>
        </div>
        <div className="field-grid">
          <div><p className="muted">Última postagem</p><strong>{connection.last_post ? dateTime(connection.last_post) : 'Sem registro'}</strong></div>
          <div><p className="muted">Postadas hoje</p><strong>{connection.posted_today ?? '—'}</strong></div>
          <div><p className="muted">Canal</p><strong>{connection.channel?.name || '—'}</strong></div>
          <div><p className="muted">Seguidores</p><strong>{connection.channel?.followers ?? 'Indisponível'}</strong></div>
        </div>
        <div className="actions"><button className="button" onClick={props.onChanged}>Atualizar conexão</button>
          <button className="button" onClick={() => props.navigate('destination')}>Ver canal de publicação</button></div>
      </section>}
      <section className="panel form-panel">
        <h2>Publicação pelo botão</h2>
        <p>Canal: <strong>{manual?.channel || 'Ainda não configurado no servidor'}</strong></p>
        <p>Instância: <strong>{manual?.instance || 'Não configurada'}</strong></p>
        <p>{manual?.live ? 'Envio por clique ativo. Cada envio exige sua revisão na fila.' : manual?.test_mode ? 'Modo de teste: o botão simula e não envia mensagens.' : 'Envio por clique desativado.'}</p>
        <p className="muted">Envie suas ofertas com foto e texto na legenda. A prévia permite escolher somente texto. A automação das lojas permanece sob o controle do Diagnóstico.</p>
        {manual?.message && <p className="form-error">{manual.message}</p>}
        {!manual?.configured && <p>É necessário configurar o JID do canal e validar o suporte da Evolution antes de ativar.</p>}
        {props.authenticated && !manual?.live && (
          <>
            <label className="checkbox-label">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              Administro o canal acima e autorizo envios somente quando clicar em Publicar.
            </label>
            <button className="button primary" disabled={!confirmed || busy || !manual?.available || !manual?.configured}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await api('/whatsapp/manual/authorize', {method:'POST',body:JSON.stringify({revision:manual.revision,confirmed:true})});
                  props.notify(result.message); props.onChanged(); setConfirmed(false);
                } catch(error) { props.notify((error as Error).message,true); }
                finally {setBusy(false);}
              }}>Ativar envio por clique</button>
          </>
        )}
        {props.authenticated && <button className="button" disabled={busy}
          onClick={async () => {
            setBusy(true);
            try { const result=await api('/operations/test-mode',{method:'POST',body:'{}'}); props.notify(result.message); props.onChanged(); }
            catch(error) {props.notify((error as Error).message,true);} finally {setBusy(false);}
          }}>Usar modo de teste — sem envio</button>}
        <button className="button" onClick={() => props.navigate('diagnostics')}>Validar Supabase e WhatsApp no Diagnóstico</button>
      </section>
      <div className="whatsapp-layout">
        <section className="panel whatsapp-intro">
          <span className="whatsapp-large">
            <MessageCircle size={40} />
          </span>
          <Badge tone="green">Modo manual disponível</Badge>
          <h2>
            Uma boa oferta.
            <br />
            Pronta para compartilhar.
          </h2>
          <p>
            Prepare a divulgação, inclua seu link e publique no canal. Ofertas coletadas por
            scraping permanecem sempre neste fluxo manual.
          </p>
          <button className="button primary" onClick={() => props.navigate('queue')}>
            Abrir fila de publicações <ArrowRight size={16} />
          </button>
        </section>
        <section className="panel form-panel">
          <h2>Como publicar no seu canal</h2>
          <ol className="setup-steps">
            <li>
              <span>1</span>
              <div>
                <strong>Cadastre e aprove uma oferta</strong>
                <p>Confira o produto, o preço e o link de afiliado.</p>
              </div>
            </li>
            <li>
              <span>2</span>
              <div>
                <strong>Prepare o conteúdo na fila</strong>
                <p>Use “Preparar publicação” para copiar o texto e abrir a imagem.</p>
              </div>
            </li>
            <li>
              <span>3</span>
              <div>
                <strong>Publique no WhatsApp</strong>
                <p>Abra Atualizações → seu canal administrado e compartilhe o conteúdo.</p>
              </div>
            </li>
            <li>
              <span>4</span>
              <div>
                <strong>Registre a confirmação</strong>
                <p>
                  Volte à fila e confirme que publicou. O registro será identificado como manual.
                </p>
              </div>
            </li>
          </ol>
          <div className="notice">
            <ShieldCheck size={19} />
            <span>
              {publisher
                ? 'Provedor configurado para um canal validado pelo administrador. A conexão é consultada antes de cada envio; esta tela não comprova uma conexão ativa.'
                : 'O canal ainda não foi validado para envio. Confira a instância no Diagnóstico; o fluxo de copiar e publicar continua disponível.'}{' '}
              O pareamento por QR Code ocorre no provedor opcional. Bibliotecas não oficiais exigem
              validação da release, conta e canal administrado e podem gerar restrições à conta.
            </span>
          </div>
        </section>
      </div>
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          O envio automático exige API oficial com todos os dados validados, permissão da loja e
          provedor habilitado no servidor. A V1.0 também exige teste aprovado e autorização no
          Diagnóstico. Feeds, scraping e importação manual não usam esse envio.
        </span>
        <button onClick={() => props.navigate('diagnostics')}>
          Diagnóstico e controle <ArrowRight size={15} />
        </button>
      </div>
    </>
  );
}
