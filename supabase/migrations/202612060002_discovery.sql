begin;
insert into public.marketplaces(slug,name,import_supported) values ('pichau','Pichau',false),('terabyte','Terabyte',false) on conflict do nothing;

create table public.store_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  store_slug text not null references public.marketplaces(slug),
  mode text not null default 'disabled' check(mode in ('disabled','official_api','scraping','feed','manual')),
  collection_enabled boolean not null default false,
  auto_publish_enabled boolean not null default false,
  collection_authorized boolean not null default false,
  authorization_note text not null default '' check(length(authorization_note)<=1000),
  images_allowed boolean not null default false,
  image_download_allowed boolean not null default false,
  frequency_minutes integer not null default 60 check(frequency_minutes between 15 and 10080),
  categories text[] not null default '{}', keywords text[] not null default '{}',
  min_price numeric(12,2) not null default 0 check(min_price>=0), max_price numeric(12,2) check(max_price>0),
  min_discount numeric(5,2) not null default 0 check(min_discount between 0 and 99),
  min_rating numeric(2,1) not null default 0 check(min_rating between 0 and 5),
  product_limit integer not null default 20 check(product_limit between 1 and 50),
  retention_days integer not null default 30 check(retention_days between 7 and 90),
  page_urls text[] not null default '{}', feed_url text not null default '',
  engine text not null default 'axios' check(engine in ('axios','playwright')),
  seller_id text not null default '',
  encrypted_credentials text,
  last_run_at timestamptz, next_run_at timestamptz not null default now(),
  running_until timestamptz, run_token uuid, last_error text,
  primary key(user_id,store_slug),
  check(max_price is null or max_price>=min_price),
  check(not collection_enabled or (collection_authorized and length(authorization_note)>=5 and mode not in ('disabled','manual'))),
  check(not auto_publish_enabled or (collection_enabled and mode='official_api' and store_slug in ('mercado-livre','shopee','amazon'))),
  check(mode<>'scraping' or store_slug in ('pichau','kabum','terabyte')),
  check(mode<>'official_api' or store_slug in ('mercado-livre','shopee','amazon')),
  check(not image_download_allowed or (images_allowed and store_slug<>'amazon'))
);
create table public.discovered_offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store_slug text not null references public.marketplaces(slug),
  source_kind text not null check(source_kind in ('official_api','scraping','feed','manual')),
  canonical_url text not null check(canonical_url ~ '^https://'),
  original_url text not null check(original_url ~ '^https://'),
  external_id text, title text not null check(length(title) between 3 and 240),
  image_url text check(image_url is null or image_url ~ '^https://'),
  current_price numeric(12,2) not null check(current_price>0),
  previous_price numeric(12,2), cash_price numeric(12,2), installment_total numeric(12,2), installment_count integer,
  price_basis text not null default 'standard' check(price_basis in ('cash','standard','installment','variant_minimum')),
  store_reference_price numeric(12,2),
  reference_price numeric(12,2), discount_pct numeric(5,2), historical_low numeric(12,2),
  history_count integer not null default 0,
  rating numeric(2,1) check(rating between 0 and 5), available boolean,
  category text not null default 'Ofertas variadas', comparison_key text,
  comparison_price numeric(12,2), score integer not null default 0 check(score between 0 and 100),
  score_details jsonb not null default '{}',
  affiliate_url text check(affiliate_url is null or affiliate_url ~ '^https://'),
  affiliate_verified boolean not null default false,
  promotional_description text,
  favorite boolean not null default false, discarded boolean not null default false,
  published_at timestamptz, publication_method text check(publication_method in ('manual_confirmed','provider_accepted')),
  discovered_at timestamptz not null default now(), last_checked_at timestamptz not null default now(),
  unique(user_id,store_slug,canonical_url), unique(id,user_id),
  check(source_kind<>'scraping' or store_slug in ('pichau','kabum','terabyte')),
  check(not affiliate_verified or (source_kind='official_api' and affiliate_url is not null)),
  check(installment_total is null or installment_total>0), check(cash_price is null or cash_price>0)
);
create table public.price_observations (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  discovered_offer_id uuid not null,
  price numeric(12,2) not null check(price>0), price_basis text not null,
  observed_at timestamptz not null default now(),
  foreign key(discovered_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade
);
create table public.collection_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store_slug text not null references public.marketplaces(slug),
  status text not null check(status in ('running','completed','blocked','failed')),
  collected_count integer not null default 0,
  detail text, started_at timestamptz not null default now(), finished_at timestamptz
);
alter table public.offers add column discovery_id uuid;
alter table public.offers add constraint offers_discovery_owner_fk foreign key(discovery_id,user_id) references public.discovered_offers(id,user_id) on delete restrict;
create unique index offers_discovery_unique on public.offers(discovery_id) where discovery_id is not null;
alter table public.publication_queue add column publication_mode text not null default 'manual' check(publication_mode in ('manual','automatic'));
alter table public.publication_queue add column claim_token uuid;
alter table public.publication_queue add column lease_until timestamptz;
alter table public.publication_queue add column next_attempt_at timestamptz;
alter table public.publication_history add column provider_message_id text;
alter table public.publication_history drop constraint publication_history_delivery_mode_check;
alter table public.publication_history add constraint publication_history_delivery_mode_check check(delivery_mode in ('manual_confirmed','provider_confirmed','provider_accepted'));
create index discovery_owner_time on public.discovered_offers(user_id,discovered_at desc);
create index discovery_owner_price on public.discovered_offers(user_id,current_price);
create index discovery_comparison on public.discovered_offers(user_id,comparison_key,price_basis) where comparison_key is not null;
create index observation_offer_time on public.price_observations(discovered_offer_id,observed_at desc);
create index collection_due on public.store_settings(next_run_at) where collection_enabled;
create index auto_queue_due on public.publication_queue(status,next_attempt_at) where publication_mode='automatic';
create index runs_owner_time on public.collection_runs(user_id,started_at desc);
grant select,insert,update,delete on public.products,public.offers,public.publication_queue,public.publication_history,public.automation_settings,public.activity_logs to service_role;

do $$ declare t text; begin
  foreach t in array array['store_settings','discovered_offers','price_observations','collection_runs'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_records on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated,service_role',t);
  end loop;
end $$;
grant usage,select on sequence public.price_observations_id_seq to authenticated,service_role;

create function public.protect_discovery_origin() returns trigger language plpgsql set search_path=public as $$
begin
  if (new.source_kind,new.store_slug,new.user_id,new.canonical_url) is distinct from (old.source_kind,old.store_slug,old.user_id,old.canonical_url) then raise exception 'A origem da descoberta é imutável'; end if;
  return new;
end $$;
create trigger immutable_discovery_origin before update on public.discovered_offers for each row execute function public.protect_discovery_origin();
create function public.protect_auto_queue() returns trigger language plpgsql set search_path=public as $$
begin
  if new.publication_mode='automatic' and not exists(select 1 from offers o join discovered_offers d on d.id=o.discovery_id where o.id=new.offer_id and d.user_id=new.user_id and d.source_kind='official_api' and d.store_slug in ('mercado-livre','shopee','amazon')) then raise exception 'Scraping, feeds e cadastros manuais nunca entram no envio automático'; end if;
  return new;
end $$;
create trigger auto_queue_origin before insert or update on public.publication_queue for each row execute function public.protect_auto_queue();

-- INVOKER: o usuário não pode escolher outro proprietário; o worker usa service_role.
create function public.discovery_owner(p_owner uuid default null) returns uuid language plpgsql stable security invoker set search_path=public as $$
begin
  if auth.uid() is not null then
    if p_owner is not null and p_owner<>auth.uid() then raise exception 'Proprietário inválido'; end if;
    return auth.uid();
  end if;
  if current_user='service_role' and p_owner is not null then return p_owner; end if;
  raise exception 'Autenticação necessária';
end $$;

create function public.begin_collection(p_store text,p_owner uuid default null) returns uuid language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner); s store_settings; token uuid:=gen_random_uuid();
begin
  select * into s from store_settings where user_id=u and store_slug=p_store for update;
  if not found or not s.collection_enabled or not s.collection_authorized or s.mode in ('disabled','manual') then raise exception 'Coleta não autorizada ou desativada'; end if;
  if s.running_until>now() or s.last_run_at>now()-interval '60 seconds' then raise exception 'Coleta em andamento ou em intervalo de segurança'; end if;
  update collection_runs set status='failed',detail='Execução interrompida; concessão expirada',finished_at=now() where user_id=u and store_slug=p_store and status='running';
  update store_settings set run_token=token,running_until=now()+interval '15 minutes',last_run_at=now(),next_run_at=now()+make_interval(mins=>s.frequency_minutes),last_error=null where user_id=u and store_slug=p_store;
  insert into collection_runs(id,user_id,store_slug,status) values(token,u,p_store,'running');
  return token;
end $$;

create function public.record_discoveries(p_store text,p_source text,p_items jsonb,p_owner uuid default null) returns jsonb language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner); s store_settings; item jsonb; d discovered_offers; last_o price_observations;
  ref numeric; low numeric; n integer; oldest timestamptz; comparison numeric; discount numeric; comps jsonb; relevance integer; ids uuid[]:='{}';
begin
  if p_source not in ('official_api','scraping','feed','manual') or jsonb_array_length(p_items)>50 then raise exception 'Lote de coleta inválido'; end if;
  select * into s from store_settings where user_id=u and store_slug=p_store;
  if p_source<>'manual' and (not found or not s.collection_enabled or not s.collection_authorized or s.mode<>p_source) then raise exception 'Permissão da coleta foi revogada'; end if;
  foreach item in array array(select jsonb_array_elements(p_items)) loop
    insert into discovered_offers(user_id,store_slug,source_kind,canonical_url,original_url,external_id,title,image_url,current_price,cash_price,installment_total,installment_count,price_basis,store_reference_price,rating,available,category,comparison_key,affiliate_url,affiliate_verified)
    values(u,p_store,p_source,item->>'canonical_url',item->>'original_url',item->>'external_id',item->>'title',case when s.images_allowed or p_source='manual' then item->>'image_url' else null end,(item->>'current_price')::numeric,(item->>'cash_price')::numeric,(item->>'installment_total')::numeric,(item->>'installment_count')::integer,coalesce(item->>'price_basis','standard'),(item->>'store_reference_price')::numeric,(item->>'rating')::numeric,(item->>'available')::boolean,coalesce(item->>'category','Ofertas variadas'),item->>'comparison_key',item->>'affiliate_url',p_source='official_api' and coalesce((item->>'affiliate_verified')::boolean,false))
    on conflict(user_id,store_slug,canonical_url) do update set
      title=excluded.title,image_url=excluded.image_url,current_price=excluded.current_price,
      previous_price=case when discovered_offers.price_basis<>excluded.price_basis then null when discovered_offers.current_price<>excluded.current_price then discovered_offers.current_price else discovered_offers.previous_price end,
      cash_price=excluded.cash_price,installment_total=excluded.installment_total,installment_count=excluded.installment_count,price_basis=excluded.price_basis,
      store_reference_price=excluded.store_reference_price,rating=excluded.rating,available=excluded.available,
      category=excluded.category,comparison_key=excluded.comparison_key,last_checked_at=now(),
      affiliate_url=case when excluded.affiliate_verified and discovered_offers.source_kind='official_api' then excluded.affiliate_url else discovered_offers.affiliate_url end,
      affiliate_verified=excluded.affiliate_verified and discovered_offers.source_kind='official_api'
    returning * into d;
    select percentile_cont(0.5) within group(order by price),min(price),count(*),min(observed_at) into ref,low,n,oldest from price_observations where discovered_offer_id=d.id and price_basis=d.price_basis and observed_at>=now()-interval '30 days';
    if n<2 or oldest>now()-interval '24 hours' then ref:=null; end if;
    discount:=case when ref>d.current_price then floor((1-d.current_price/ref)*100) when ref is not null then 0 else null end;
    select min(current_price) into comparison from discovered_offers where user_id=u and store_slug<>p_store and comparison_key=d.comparison_key and price_basis=d.price_basis and d.price_basis in ('cash','installment') and (d.price_basis='cash' or (d.installment_count is not null and installment_count=d.installment_count)) and available and not discarded and last_checked_at>now()-interval '24 hours';
    comps:=jsonb_build_object('history',case when discount is null then 0 else least(greatest(discount,0)/40,1)*35 end,'comparison',case when comparison is null then 0 else least(greatest((comparison-d.current_price)/comparison,0)/0.2,1)*20 end,'rating',coalesce(d.rating/5*10,0),'availability',case when d.available then 15 else 0 end,'category',case when d.category=any(s.categories) then 10 else 0 end,'freshness',10);
    select round(sum(value::numeric))::integer into relevance from jsonb_each_text(comps);
    update discovered_offers set reference_price=ref,discount_pct=discount,historical_low=low,history_count=n,comparison_price=comparison,score=relevance,score_details=comps where id=d.id;
    select * into last_o from price_observations where discovered_offer_id=d.id order by observed_at desc,id desc limit 1;
    if not found or last_o.price_basis<>d.price_basis or abs(last_o.price-d.current_price)/last_o.price>=0.005 then
      insert into price_observations(user_id,discovered_offer_id,price,price_basis) values(u,d.id,d.current_price,d.price_basis);
    end if;
    ids:=array_append(ids,d.id);
  end loop;
  return (select coalesce(jsonb_agg(x),'[]') from discovered_offers x where id=any(ids));
end $$;

create view public.discovery_catalog with(security_invoker=true) as
select d.*, (history_count>0 and current_price<=historical_low) as historical_low_now,
  coalesce((select s.images_allowed and s.image_download_allowed and s.store_slug<>'amazon' from public.store_settings s where s.user_id=d.user_id and s.store_slug=d.store_slug),false) as can_download_image,
  coalesce((select d.current_price>=s.min_price and (s.max_price is null or d.current_price<=s.max_price) and (s.min_discount=0 or coalesce(d.discount_pct,-1)>=s.min_discount) and (s.min_rating=0 or coalesce(d.rating,-1)>=s.min_rating) and (cardinality(s.categories)=0 or d.category=any(s.categories)) and (cardinality(s.keywords)=0 or exists(select 1 from unnest(s.keywords) word where position(lower(word) in lower(d.title))>0)) from public.store_settings s where s.user_id=d.user_id and s.store_slug=d.store_slug),true) as matches_store_filters,
  greatest(0,round(score-10+10*greatest(0,1-extract(epoch from (now()-last_checked_at))/172800)))::integer as relevance_score
from public.discovered_offers d;
grant select on public.discovery_catalog to authenticated,service_role;

create function public.enqueue_discovered(p_id uuid,p_automatic boolean default false,p_owner uuid default null) returns uuid language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner); d discovered_offers; s store_settings; product uuid; offer uuid; q uuid; q_state text;
begin
  select * into d from discovered_offers where id=p_id and user_id=u for update;
  if not found or d.discarded or d.published_at is not null then raise exception 'Descoberta indisponível ou já publicada'; end if;
  if d.affiliate_url is null then raise exception 'Cadastre o link de afiliado antes de enviar à fila'; end if;
  select * into s from store_settings where user_id=u and store_slug=d.store_slug;
  if p_automatic and (d.source_kind<>'official_api' or d.store_slug not in ('mercado-livre','shopee','amazon') or not coalesce(s.auto_publish_enabled,false) or not coalesce(s.collection_enabled,false) or not coalesce(s.collection_authorized,false) or s.mode<>'official_api' or not d.affiliate_verified or d.available is distinct from true or d.price_basis='variant_minimum' or d.last_checked_at<now()-interval '10 minutes') then raise exception 'Origem ou dados não autorizam publicação automática'; end if;
  insert into products(user_id,marketplace_slug,canonical_url,title,image_url) values(u,d.store_slug,d.canonical_url,d.title,d.image_url) on conflict(user_id,canonical_url) do update set title=excluded.title returning id into product;
  select id into offer from offers where user_id=u and product_id=product;
  if found then
    if not exists(select 1 from offers where id=offer and discovery_id=d.id) then raise exception 'Produto já possui oferta cadastrada'; end if;
    select id,status into q,q_state from publication_queue where offer_id=offer for update;
    if q_state='publishing' then raise exception 'Publicação em andamento'; end if;
    if not p_automatic then
      update offers set title=d.title,current_price=d.current_price,original_price=case when d.reference_price>d.current_price then d.reference_price else null end,affiliate_url=d.affiliate_url,image_url=d.image_url,category=d.category,description=coalesce(d.promotional_description,''),price_verified_at=d.last_checked_at,updated_at=now() where id=offer;
      update publication_queue set status='awaiting_approval',publication_mode='manual',next_attempt_at=null,scheduled_at=null,last_error=null where id=q;
    end if;
    return q;
  end if;
  insert into offers(user_id,product_id,marketplace_slug,title,original_url,affiliate_url,image_url,original_price,current_price,category,description,discovery_id)
    values(u,product,d.store_slug,d.title,d.original_url,d.affiliate_url,d.image_url,case when d.reference_price>d.current_price then d.reference_price else null end,d.current_price,d.category,coalesce(d.promotional_description,''),d.id) returning id into offer;
  insert into publication_queue(user_id,offer_id,status,publication_mode) values(u,offer,case when p_automatic then 'pending' else 'awaiting_approval' end,case when p_automatic then 'automatic' else 'manual' end) returning id into q;
  insert into activity_logs(user_id,event,detail) values(u,'discovery_queued',d.title);
  return q;
end $$;

-- A procedência da fila também não pode ser apagada por uma edição comum.
create function public.protect_offer_discovery() returns trigger language plpgsql set search_path=public as $$
begin
  if new.discovery_id is distinct from old.discovery_id then raise exception 'A origem da oferta é imutável'; end if;
  return new;
end $$;
create trigger immutable_offer_discovery before update on public.offers for each row execute function public.protect_offer_discovery();

create function public.claim_auto_publication(p_id uuid) returns uuid language plpgsql security invoker set search_path=public as $$
declare q publication_queue; d discovered_offers; s store_settings; a automation_settings; token uuid:=gen_random_uuid(); last_time timestamptz; n integer; hour_now integer;
begin
  select * into q from publication_queue where id=p_id for update skip locked;
  if not found or q.publication_mode<>'automatic' or q.status not in ('pending','failed') or q.attempts>=3 or q.next_attempt_at>now() then return null; end if;
  perform pg_advisory_xact_lock(hashtext(q.user_id::text));
  if exists(select 1 from publication_queue where user_id=q.user_id and status='publishing') then return null; end if;
  select d2.* into d from discovered_offers d2 join offers o on o.discovery_id=d2.id where o.id=q.offer_id;
  select * into s from store_settings where user_id=q.user_id and store_slug=d.store_slug;
  if d.source_kind is distinct from 'official_api' or d.store_slug not in ('mercado-livre','shopee','amazon') or d.available is distinct from true or not d.affiliate_verified or d.affiliate_url is null or d.discarded or d.published_at is not null or d.price_basis='variant_minimum' or d.last_checked_at<now()-interval '10 minutes' or not coalesce(s.auto_publish_enabled,false) or not coalesce(s.collection_enabled,false) or not coalesce(s.collection_authorized,false) or s.mode<>'official_api' then return null; end if;
  if d.current_price<s.min_price or (s.max_price is not null and d.current_price>s.max_price) or (s.min_discount>0 and coalesce(d.discount_pct,-1)<s.min_discount) or (s.min_rating>0 and coalesce(d.rating,-1)<s.min_rating) or (cardinality(s.categories)>0 and not d.category=any(s.categories)) or (cardinality(s.keywords)>0 and not exists(select 1 from unnest(s.keywords) word where position(lower(word) in lower(d.title))>0)) then return null; end if;
  select * into a from automation_settings where user_id=q.user_id;
  hour_now:=extract(hour from now() at time zone 'America/Sao_Paulo');
  if hour_now<coalesce(a.start_hour,8) or hour_now>=coalesce(a.end_hour,22) then return null; end if;
  select count(*) filter(where published_at>=((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),max(published_at) into n,last_time from all_publications where user_id=q.user_id;
  if n>=coalesce(a.daily_limit,20) or last_time>now()-make_interval(mins=>coalesce(a.interval_minutes,15)) then return null; end if;
  update offers set title=d.title,category=d.category,current_price=d.current_price,original_price=case when d.reference_price>d.current_price then d.reference_price else null end,affiliate_url=d.affiliate_url,image_url=d.image_url,price_verified_at=d.last_checked_at,updated_at=now() where id=q.offer_id;
  update publication_queue set status='publishing',attempts=attempts+1,claim_token=token,lease_until=now()+interval '5 minutes',updated_at=now() where id=p_id;
  return token;
end $$;

create function public.finish_auto_publication(p_id uuid,p_claim uuid,p_message text,p_provider_id text,p_error text default null,p_uncertain boolean default false) returns void language plpgsql security invoker set search_path=public as $$
declare q publication_queue;
begin
  select * into q from publication_queue where id=p_id and claim_token=p_claim for update;
  if not found or q.status<>'publishing' then raise exception 'Concessão de publicação inválida'; end if;
  if p_provider_id is not null and p_error is null then
    insert into publication_history(user_id,offer_id,queue_id,message,delivery_mode,provider_message_id) values(q.user_id,q.offer_id,q.id,p_message,'provider_accepted',p_provider_id);
    update discovered_offers set published_at=now(),publication_method='provider_accepted' where id=(select discovery_id from offers where id=q.offer_id);
    update publication_queue set status='published',last_error=null,claim_token=null,lease_until=null,updated_at=now() where id=q.id;
  else
    update publication_queue set status=case when p_uncertain or attempts>=3 then 'awaiting_approval' else 'failed' end,publication_mode=case when p_uncertain or attempts>=3 then 'manual' else publication_mode end,last_error=left(coalesce(p_error,'Falha no provedor'),500),next_attempt_at=case when p_uncertain or attempts>=3 then null else now()+make_interval(mins=>power(2,attempts)::integer) end,claim_token=null,lease_until=null,updated_at=now() where id=q.id;
  end if;
end $$;
create function public.sync_discovery_manual() returns trigger language plpgsql set search_path=public as $$
begin
  update discovered_offers set published_at=new.published_at,publication_method=case when new.delivery_mode='provider_accepted' then 'provider_accepted' else 'manual_confirmed' end where id=(select discovery_id from offers where id=new.offer_id);
  return new;
end $$;
create trigger sync_discovery_history after insert on public.publication_history for each row execute function public.sync_discovery_manual();

create function public.prune_discovery_records() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update publication_queue set status='awaiting_approval',publication_mode='manual',last_error='Servidor interrompido durante envio. Verifique o canal antes de qualquer nova tentativa.',claim_token=null,lease_until=null where status='publishing' and publication_mode='automatic' and lease_until<now();
  delete from collection_runs where started_at<now()-interval '14 days';
  delete from price_observations p where observed_at<now()-interval '30 days' or id in (select id from (select id,row_number() over(partition by discovered_offer_id order by observed_at desc,id desc) as rn from price_observations) x where rn>120);
  delete from discovered_offers d where not favorite and last_checked_at<now()-make_interval(days=>coalesce((select retention_days from store_settings s where s.user_id=d.user_id and s.store_slug=d.store_slug),30)) and not exists(select 1 from offers o where o.discovery_id=d.id);
end $$;

create function public.review_discovery(p_id uuid,p_patch jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare d discovered_offers; q publication_queue;
begin
  select q2.* into q from publication_queue q2 join offers o on o.id=q2.offer_id where o.discovery_id=p_id for update of q2;
  if q.status='publishing' then raise exception 'Publicação em andamento. Aguarde antes de alterar a descoberta'; end if;
  select * into d from discovered_offers where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'Descoberta não encontrada'; end if;
  if p_patch ? 'affiliate_url' then
    update discovered_offers set affiliate_url=p_patch->>'affiliate_url',affiliate_verified=case when (p_patch->>'affiliate_url') is distinct from d.affiliate_url then false else affiliate_verified end where id=p_id;
  end if;
  update discovered_offers set favorite=coalesce((p_patch->>'favorite')::boolean,favorite),discarded=coalesce((p_patch->>'discarded')::boolean,discarded),promotional_description=coalesce(p_patch->>'promotional_description',promotional_description) where id=p_id;
  if (p_patch->>'published')::boolean then
    if not coalesce((p_patch->>'confirmed')::boolean,false) then raise exception 'Confirme a publicação manual'; end if;
    update discovered_offers set published_at=coalesce(published_at,now()),publication_method=coalesce(publication_method,'manual_confirmed') where id=p_id;
  end if;
  if q.id is not null and q.status not in ('published','cancelled') and (p_patch ? 'affiliate_url' or p_patch ? 'promotional_description' or coalesce((p_patch->>'published')::boolean,false) or coalesce((p_patch->>'discarded')::boolean,false)) then
    update publication_queue set publication_mode='manual',status=case when coalesce((p_patch->>'published')::boolean,false) or coalesce((p_patch->>'discarded')::boolean,false) then 'cancelled' else 'awaiting_approval' end,last_error=null,updated_at=now() where id=q.id;
    if p_patch ? 'affiliate_url' and p_patch->>'affiliate_url' is not null then update offers set affiliate_url=p_patch->>'affiliate_url' where id=q.offer_id; end if;
  end if;
  insert into activity_logs(user_id,event,detail) values(auth.uid(),'discovery_reviewed',d.title);
end $$;

create view public.all_publications with(security_invoker=true) as
select user_id,published_at from publication_history
union all
select d.user_id,d.published_at from discovered_offers d where d.published_at is not null and not exists(select 1 from offers o join publication_history h on h.offer_id=o.id where o.discovery_id=d.id);
grant select on public.all_publications to authenticated,service_role;

revoke all on function public.discovery_owner(uuid),public.begin_collection(text,uuid),public.record_discoveries(text,text,jsonb,uuid),public.enqueue_discovered(uuid,boolean,uuid),public.review_discovery(uuid,jsonb) from public,anon;
grant execute on function public.discovery_owner(uuid),public.begin_collection(text,uuid),public.record_discoveries(text,text,jsonb,uuid),public.enqueue_discovered(uuid,boolean,uuid),public.review_discovery(uuid,jsonb) to authenticated,service_role;
revoke all on function public.claim_auto_publication(uuid),public.finish_auto_publication(uuid,uuid,text,text,text,boolean),public.prune_discovery_records() from public,anon,authenticated;
grant execute on function public.claim_auto_publication(uuid),public.finish_auto_publication(uuid,uuid,text,text,text,boolean),public.prune_discovery_records() to service_role;

-- Compatible updates to the existing flows.
create or replace function public.save_offer(p_payload jsonb, p_id uuid default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare product uuid; result uuid; q public.publication_queue;
begin
  if auth.uid() is null then raise exception 'Autenticação necessária'; end if;
  if p_id is not null then
    select * into q from publication_queue where offer_id = p_id for update;
    if not found or q.user_id <> auth.uid() then raise exception 'Oferta não encontrada'; end if;
    if q.status in ('publishing','published') then raise exception 'Oferta já publicada ou em publicação'; end if;
  end if;
  insert into products(user_id, marketplace_slug, canonical_url, title, image_url)
    values(auth.uid(), p_payload->>'marketplace_slug', p_payload->>'canonical_url', p_payload->>'title', nullif(p_payload->>'image_url',''))
    on conflict(user_id, canonical_url) do update set title = excluded.title, image_url = excluded.image_url
    returning id into product;
  if p_id is null then
    insert into offers(user_id,product_id,marketplace_slug,title,original_url,affiliate_url,image_url,original_price,current_price,coupon,description,category)
      values(auth.uid(),product,p_payload->>'marketplace_slug',p_payload->>'title',p_payload->>'original_url',p_payload->>'affiliate_url',
      nullif(p_payload->>'image_url',''),(p_payload->>'original_price')::numeric,(p_payload->>'current_price')::numeric,
      coalesce(p_payload->>'coupon',''),coalesce(p_payload->>'description',''),p_payload->>'category') returning id into result;
    insert into publication_queue(user_id,offer_id,scheduled_at) values(auth.uid(),result,(p_payload->>'scheduled_at')::timestamptz);
  else
    update offers set product_id=product,marketplace_slug=p_payload->>'marketplace_slug', title=p_payload->>'title',
      original_url=p_payload->>'original_url',affiliate_url=p_payload->>'affiliate_url',image_url=nullif(p_payload->>'image_url',''),
      original_price=(p_payload->>'original_price')::numeric,current_price=(p_payload->>'current_price')::numeric,
      coupon=coalesce(p_payload->>'coupon',''),description=coalesce(p_payload->>'description',''),category=p_payload->>'category',
      price_verified_at=now(),updated_at=now() where id=p_id returning id into result;
    update publication_queue set publication_mode='manual',status='awaiting_approval',scheduled_at=(p_payload->>'scheduled_at')::timestamptz,last_error=null,updated_at=now() where offer_id=p_id;
  end if;
  delete from products p where p.user_id=auth.uid() and not exists(select 1 from offers o where o.product_id=p.id);
  insert into activity_logs(user_id,event,detail) values(auth.uid(),'offer_saved',p_payload->>'title');
  return result;
end $$;

create or replace function public.queue_action(p_id uuid, p_action text, p_scheduled_at timestamptz default null, p_message text default null, p_verified boolean default false, p_expected_updated_at timestamptz default null)
returns void language plpgsql security invoker set search_path = public as $$
declare q public.publication_queue; s public.automation_settings; published_today integer; last_publication timestamptz; local_hour integer;
begin
  select * into q from publication_queue where id=p_id for update;
  if not found or q.user_id <> auth.uid() then raise exception 'Item não encontrado'; end if;
  if q.status in ('published','publishing') then raise exception 'Publicação já concluída ou em andamento'; end if;
  update publication_queue set publication_mode='manual' where id=p_id;
  if p_action = 'approve' then
    if q.status not in ('pending','awaiting_approval','failed') then raise exception 'Estado não permite aprovação'; end if;
    update publication_queue set status=case when scheduled_at > now() then 'scheduled' else 'pending' end,updated_at=now(),last_error=null where id=p_id;
  elsif p_action = 'cancel' then
    update publication_queue set status='cancelled',updated_at=now() where id=p_id;
  elsif p_action = 'reschedule' then
    if p_scheduled_at is null or p_scheduled_at <= now() then raise exception 'Escolha uma data futura'; end if;
    update publication_queue set status='awaiting_approval',scheduled_at=p_scheduled_at,updated_at=now() where id=p_id;
  elsif p_action = 'release_now' then
    if q.status not in ('pending','scheduled') then raise exception 'Aprove a oferta primeiro'; end if;
    update publication_queue set status='pending',scheduled_at=null,updated_at=now() where id=p_id;
  elsif p_action = 'confirm_manual' then
    if q.status not in ('pending','scheduled') or q.scheduled_at > now() then raise exception 'Aprove a oferta e aguarde o horário ou libere para agora'; end if;
    if not p_verified or p_message is null or length(p_message) < 20 then raise exception 'Confirme preço, disponibilidade e publicação manual'; end if;
    if p_expected_updated_at is not null and not exists(select 1 from offers where id=q.offer_id and updated_at=p_expected_updated_at) then raise exception 'Oferta alterada. Prepare a publicação novamente'; end if;
    select * into s from automation_settings where user_id=auth.uid();
    local_hour := extract(hour from now() at time zone 'America/Sao_Paulo');
    if local_hour < coalesce(s.start_hour,8) or local_hour >= coalesce(s.end_hour,22) then raise exception 'Fora do horário permitido nas configurações'; end if;
    -- Serializar confirmações por usuário para aplicar limites mesmo em abas simultâneas.
    perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
    select count(*) filter(where published_at >= ((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),max(published_at)
      into published_today,last_publication from all_publications where user_id=auth.uid();
    if published_today >= coalesce(s.daily_limit,20) then raise exception 'Limite diário atingido'; end if;
    if last_publication > now() - make_interval(mins => coalesce(s.interval_minutes,15)) then raise exception 'Aguarde o intervalo entre publicações'; end if;
    insert into publication_history(user_id,offer_id,queue_id,message) values(auth.uid(),q.offer_id,q.id,p_message);
    update offers set price_verified_at=now() where id=q.offer_id;
    update publication_queue set status='published',updated_at=now(),last_error=null where id=p_id;
  else raise exception 'Ação inválida'; end if;
  insert into activity_logs(user_id,event,detail) values(auth.uid(),p_action,'Fila de publicação atualizada');
end $$;

create or replace function public.dashboard_metrics()
returns jsonb language sql stable security invoker set search_path = public as $$
select jsonb_build_object(
  'offers',(select count(*) from offers),
  'products',(select count(*) from products),
  'discovered',(select count(*) from discovered_offers where not discarded),
  'published_today',(select count(*) from all_publications where published_at >= ((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),
  'queued',(select count(*) from publication_queue where status in ('pending','awaiting_approval','scheduled')),
  'clicks',(select coalesce(sum(clicks),0) from click_tracking),
  'series',(select jsonb_agg(jsonb_build_object('day',d.day::date,'count',(select count(*) from all_publications h where (h.published_at at time zone 'America/Sao_Paulo')::date=d.day::date)) order by d.day)
    from generate_series((now() at time zone 'America/Sao_Paulo')::date - 6,(now() at time zone 'America/Sao_Paulo')::date,interval '1 day') as d(day)),
  'activities',(select coalesce(jsonb_agg(a),'[]'::jsonb) from (select id,event,detail,created_at from activity_logs order by created_at desc limit 10) a)
);
$$;

create function public.auto_window_open(p_owner uuid) returns boolean language plpgsql security invoker set search_path=public as $$
declare a automation_settings; n integer; last_time timestamptz; h integer;
begin
 select * into a from automation_settings where user_id=p_owner;
 h:=extract(hour from now() at time zone 'America/Sao_Paulo');
 if h<coalesce(a.start_hour,8) or h>=coalesce(a.end_hour,22) then return false; end if;
 if exists(select 1 from publication_queue where user_id=p_owner and status='publishing') then return false; end if;
 select count(*) filter(where published_at>=((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),max(published_at) into n,last_time from all_publications where user_id=p_owner;
 return n<coalesce(a.daily_limit,20) and (last_time is null or last_time<=now()-make_interval(mins=>coalesce(a.interval_minutes,15)));
end $$;
revoke all on function public.auto_window_open(uuid) from public,anon,authenticated;
grant execute on function public.auto_window_open(uuid) to service_role;

create or replace function public.delete_offer(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare q public.publication_queue;
begin
  select * into q from publication_queue where offer_id=p_id for update;
  if not found or q.user_id <> auth.uid() then raise exception 'Oferta não encontrada'; end if;
  if q.status in ('publishing','published') then raise exception 'Cancele ou preserve ofertas já publicadas para manter o histórico'; end if;
  update discovered_offers set discarded=true where id=(select discovery_id from offers where id=p_id);
  delete from offers where id=p_id;
  delete from products p where p.user_id=auth.uid() and not exists(select 1 from offers o where o.product_id=p.id);
  insert into activity_logs(user_id,event,detail) values(auth.uid(),'offer_deleted','Oferta excluída');
end $$;

commit;
