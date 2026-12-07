import { useEffect, useState } from 'react';
import { ExternalLink, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api, money, stores, type Offer } from '../lib';
import { Badge, Empty, Loading, Modal, Pagination } from '../components';
import type { PageProps } from '../App';
import { Heading, ErrorNotice } from './page-ui';

export function OffersPage(
  props: PageProps & { onEdit: (offer: Offer) => void; products?: boolean; initialSearch: string },
) {
  const [items, setItems] = useState<Offer[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState(props.initialSearch);
  const [query, setQuery] = useState(props.initialSearch);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState<Offer | null>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    setSearch(props.initialSearch);
    setQuery(props.initialSearch);
    setPage(1);
  }, [props.initialSearch]);
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    api(`/offers?page=${page}&search=${encodeURIComponent(query)}`)
      .then((data) => {
        if (active) {
          setItems(data.items);
          setTotal(data.total);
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
  }, [page, query, props.refresh]);
  async function deleteOffer() {
    if (!remove) return;
    setDeleting(true);
    try {
      await api(`/offers/${remove.id}`, { method: 'DELETE' });
      setRemove(null);
      props.onChanged();
      props.notify('Oferta excluída.');
    } catch (e) {
      props.notify((e as Error).message, true);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <>
      <Heading
        eyebrow="SUAS OPORTUNIDADES"
        title={props.products ? 'Produtos' : 'Minhas ofertas'}
        description={
          props.products
            ? 'O catálogo dos produtos que você cadastrou nas ofertas.'
            : 'Organize, revise e encontre sua próxima publicação.'
        }
        action={
          <button className="button primary" onClick={() => props.navigate('new')}>
            <Plus size={17} />
            Nova oferta
          </button>
        }
      />
      <div className="panel">
        <form
          className="list-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(search);
          }}
        >
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label="Filtrar por título"
              placeholder="Buscar pelo nome do produto…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button className="button">Buscar</button>
          <Badge tone="neutral">
            {total} {props.products ? 'produtos' : 'ofertas'}
          </Badge>
        </form>
        <ErrorNotice message={error} />
        {busy ? (
          <Loading />
        ) : items.length ? (
          <div className="offer-grid">
            {items.map((offer) => (
              <article className="offer-card" key={offer.id}>
                <div className="offer-image">
                  {offer.image_url ? (
                    <img
                      src={offer.image_url}
                      alt={offer.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <Package size={48} />
                  )}
                  {offer.original_price && offer.original_price > offer.current_price && (
                    <Badge tone="green">
                      −{Math.floor((1 - offer.current_price / offer.original_price) * 100)}%
                    </Badge>
                  )}
                </div>
                <div className="offer-card-body">
                  <span className="offer-store">
                    {stores[offer.marketplace_slug]} <span>· {offer.category}</span>
                  </span>
                  <h3>{offer.title}</h3>
                  <div className="offer-prices">
                    {offer.original_price && <del>{money(offer.original_price)}</del>}
                    <strong>{money(offer.current_price)}</strong>
                  </div>
                  <div className="offer-card-actions">
                    <button className="button small" onClick={() => props.onEdit(offer)}>
                      <Pencil size={14} />
                      Editar
                    </button>
                    <a
                      className="icon-button"
                      href={offer.original_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir ${offer.title}`}
                    >
                      <ExternalLink size={16} />
                    </a>
                    <button
                      className="icon-button danger-text"
                      onClick={() => setRemove(offer)}
                      aria-label={`Excluir ${offer.title}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty
            title={query ? 'Nenhuma oferta encontrada' : 'Seu catálogo está pronto para começar'}
            description={
              query
                ? 'Tente outro nome ou limpe a busca.'
                : 'Cadastre sua primeira oportunidade com o link do produto e seu link de afiliado.'
            }
            action={
              <button className="button primary" onClick={() => props.navigate('new')}>
                <Plus size={16} />
                Cadastrar oferta
              </button>
            }
          />
        )}
        <Pagination page={page} total={total} setPage={setPage} />
      </div>
      {remove && (
        <Modal title="Excluir oferta?" onClose={() => setRemove(null)}>
          <p>
            Excluir “{remove.title}” também removerá o item da fila. Essa ação não pode ser
            desfeita.
          </p>
          <div className="actions">
            <button className="button" onClick={() => setRemove(null)}>
              Voltar
            </button>
            <button className="button danger" disabled={deleting} onClick={deleteOffer}>
              {deleting ? 'Excluindo…' : 'Excluir oferta'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
