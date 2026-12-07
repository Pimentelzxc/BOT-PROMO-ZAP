import { ArrowRight, MessageCircle, ShieldCheck } from 'lucide-react';
import { Badge } from '../components';
import type { PageProps } from '../App';
import { Heading } from './page-ui';
import { useEffect, useState } from 'react';
import { api } from '../lib';

export function WhatsAppPage(props: PageProps) {
  const [publisher, setPublisher] = useState(false);
  useEffect(() => {
    if (props.authenticated)
      api('/discovery/status')
        .then((data) => setPublisher(Boolean(data.publisher.enabled)))
        .catch(() => {});
  }, [props.authenticated, props.refresh]);
  return (
    <>
      <Heading
        eyebrow="SEU CANAL, SUA COMUNIDADE"
        title="WhatsApp"
        description="Prepare mensagens para o canal na aba Atualizações."
      />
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
                : 'Nenhuma sessão de WhatsApp está conectada por este painel. O fluxo manual continua disponível.'}{' '}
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
