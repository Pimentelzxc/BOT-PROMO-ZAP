import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { Storefront } from './pages/Storefront';
import './styles.css';
import './discovery.css';
import './radar.css';
import './operations.css';
import './workspace.css';

function Router() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const change = () => setHash(location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const storefront = hash.match(/^#vitrine\/([a-z0-9-]{3,50})$/);
  return storefront ? <Storefront slug={storefront[1]} /> : <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Router />
  </React.StrictMode>,
);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      console.info('Instalação offline indisponível. O painel continua acessível pela rede.');
    });
  });
}
