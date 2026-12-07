begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Administrador',
  created_at timestamptz not null default now()
);
create table public.marketplaces (
  slug text primary key,
  name text not null,
  import_supported boolean not null default false
);
insert into public.marketplaces values
  ('mercado-livre', 'Mercado Livre', true), ('shopee', 'Shopee', false),
  ('amazon', 'Amazon', false), ('aliexpress', 'AliExpress', false),
  ('magalu', 'Magalu', false), ('kabum', 'KaBuM!', false);

create table public.affiliate_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  marketplace_slug text not null references public.marketplaces(slug),
  identifier text not null default '',
  encrypted_credentials text,
  updated_at timestamptz not null default now(),
  unique(user_id, marketplace_slug)
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  marketplace_slug text not null references public.marketplaces(slug),
  canonical_url text not null check(canonical_url ~ '^https://'),
  title text not null check(length(title) between 3 and 240),
  image_url text check(image_url is null or image_url ~ '^https://'),
  created_at timestamptz not null default now(),
  unique(user_id, canonical_url), unique(id, user_id)
);
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null,
  marketplace_slug text not null references public.marketplaces(slug),
  title text not null check(length(title) between 3 and 240),
  original_url text not null check(original_url ~ '^https://'),
  affiliate_url text not null check(affiliate_url ~ '^https://'),
  image_url text check(image_url is null or image_url ~ '^https://'),
  original_price numeric(12,2) check(original_price > 0),
  current_price numeric(12,2) not null check(current_price > 0),
  coupon text not null default '' check(length(coupon) <= 80),
  description text not null default '' check(length(description) <= 2000),
  category text not null check(category in ('Informática','Hardware','Games','Videogames','Celulares','Eletrônicos','Periféricos','Casa e utilidades','Ofertas variadas')),
  price_verified_at timestamptz not null default now(),
  tracking_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(original_price is null or original_price >= current_price),
  foreign key(product_id, user_id) references public.products(id, user_id) on delete cascade,
  unique(user_id, product_id), unique(id, user_id)
);
create table public.publication_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  offer_id uuid not null unique,
  status text not null default 'awaiting_approval' check(status in ('pending','awaiting_approval','scheduled','publishing','published','failed','cancelled')),
  scheduled_at timestamptz,
  attempts integer not null default 0 check(attempts between 0 and 3),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(offer_id, user_id) references public.offers(id, user_id) on delete cascade,
  unique(id, user_id)
);
create table public.publication_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  offer_id uuid not null,
  queue_id uuid not null unique,
  message text not null,
  delivery_mode text not null default 'manual_confirmed' check(delivery_mode in ('manual_confirmed','provider_confirmed')),
  published_at timestamptz not null default now(),
  foreign key(offer_id, user_id) references public.offers(id, user_id) on delete cascade,
  foreign key(queue_id, user_id) references public.publication_queue(id, user_id) on delete cascade
);
create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 80),
  body text not null check(length(body) between 20 and 5000),
  is_default boolean not null default false,
  updated_at timestamptz not null default now(),
  unique(id, user_id)
);
create unique index one_default_template on public.message_templates(user_id) where is_default;
create table public.automation_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  channel_name text not null default 'VORKA PROMO',
  signature text not null default '💜 VORKA PROMO',
  timezone text not null default 'America/Sao_Paulo' check(timezone = 'America/Sao_Paulo'),
  daily_limit integer not null default 20 check(daily_limit between 1 and 100),
  interval_minutes integer not null default 15 check(interval_minutes between 5 and 1440),
  retention_days integer not null default 30 check(retention_days between 7 and 365),
  start_hour integer not null default 8 check(start_hour between 0 and 23),
  end_hour integer not null default 22 check(end_hour between 1 and 24),
  manual_approval boolean not null default true check(manual_approval),
  enabled boolean not null default false check(not enabled),
  check(end_hour > start_hour)
);
create table public.whatsapp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'manual' check(provider = 'manual'),
  status text not null default 'manual' check(status = 'manual'),
  channel_name text,
  created_at timestamptz not null default now()
);
create table public.click_tracking (
  user_id uuid not null references auth.users(id) on delete cascade,
  offer_id uuid not null,
  day date not null default (now() at time zone 'America/Sao_Paulo')::date,
  clicks bigint not null default 1 check(clicks > 0),
  primary key(offer_id, day),
  foreign key(offer_id, user_id) references public.offers(id, user_id) on delete cascade
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event text not null,
  detail text not null,
  created_at timestamptz not null default now()
);

create index offers_owner_date on public.offers(user_id, created_at desc);
create index products_owner_date on public.products(user_id, created_at desc);
create index queue_owner_status_date on public.publication_queue(user_id, status, created_at desc);
create index history_owner_date on public.publication_history(user_id, published_at desc);
create index activity_owner_date on public.activity_logs(user_id, created_at desc);
create index clicks_owner_day on public.click_tracking(user_id, day);

-- Todas as consultas normais usam o JWT do usuário e estão sujeitas a RLS.
do $$
declare t text;
begin
  foreach t in array array['profiles','affiliate_accounts','products','offers','publication_queue','publication_history','message_templates','automation_settings','whatsapp_connections','click_tracking','activity_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    if t = 'profiles' then
      execute 'create policy own_profile on public.profiles for all to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()))';
    else
      execute format('create policy own_records on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    end if;
  end loop;
end $$;
alter table public.marketplaces enable row level security;
create policy read_marketplaces on public.marketplaces for select to authenticated using(true);
grant select on public.marketplaces to authenticated;
grant select, insert, update, delete on public.profiles, public.affiliate_accounts, public.products, public.offers,
 public.publication_queue, public.publication_history, public.message_templates, public.automation_settings,
 public.whatsapp_connections, public.click_tracking, public.activity_logs to authenticated;

create function public.save_offer(p_payload jsonb, p_id uuid default null)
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
    update publication_queue set status='awaiting_approval',scheduled_at=(p_payload->>'scheduled_at')::timestamptz,last_error=null,updated_at=now() where offer_id=p_id;
  end if;
  delete from products p where p.user_id=auth.uid() and not exists(select 1 from offers o where o.product_id=p.id);
  insert into activity_logs(user_id,event,detail) values(auth.uid(),'offer_saved',p_payload->>'title');
  return result;
end $$;

create function public.queue_action(p_id uuid, p_action text, p_scheduled_at timestamptz default null, p_message text default null, p_verified boolean default false, p_expected_updated_at timestamptz default null)
returns void language plpgsql security invoker set search_path = public as $$
declare q public.publication_queue; s public.automation_settings; published_today integer; last_publication timestamptz; local_hour integer;
begin
  select * into q from publication_queue where id=p_id for update;
  if not found or q.user_id <> auth.uid() then raise exception 'Item não encontrado'; end if;
  if q.status in ('published','publishing') then raise exception 'Publicação já concluída ou em andamento'; end if;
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
      into published_today,last_publication from publication_history where user_id=auth.uid();
    if published_today >= coalesce(s.daily_limit,20) then raise exception 'Limite diário atingido'; end if;
    if last_publication > now() - make_interval(mins => coalesce(s.interval_minutes,15)) then raise exception 'Aguarde o intervalo entre publicações'; end if;
    insert into publication_history(user_id,offer_id,queue_id,message) values(auth.uid(),q.offer_id,q.id,p_message);
    update offers set price_verified_at=now() where id=q.offer_id;
    update publication_queue set status='published',updated_at=now(),last_error=null where id=p_id;
  else raise exception 'Ação inválida'; end if;
  insert into activity_logs(user_id,event,detail) values(auth.uid(),p_action,'Fila de publicação atualizada');
end $$;

create function public.delete_offer(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare q public.publication_queue;
begin
  select * into q from publication_queue where offer_id=p_id for update;
  if not found or q.user_id <> auth.uid() then raise exception 'Oferta não encontrada'; end if;
  if q.status in ('publishing','published') then raise exception 'Cancele ou preserve ofertas já publicadas para manter o histórico'; end if;
  delete from offers where id=p_id;
  delete from products p where p.user_id=auth.uid() and not exists(select 1 from offers o where o.product_id=p.id);
  insert into activity_logs(user_id,event,detail) values(auth.uid(),'offer_deleted','Oferta excluída');
end $$;

create function public.save_template(p_id uuid, p_name text, p_body text, p_default boolean)
returns uuid language plpgsql security invoker set search_path = public as $$
declare result uuid;
begin
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if p_default then update message_templates set is_default=false where user_id=auth.uid(); end if;
  if p_id is null then
    insert into message_templates(user_id,name,body,is_default) values(auth.uid(),p_name,p_body,p_default) returning id into result;
  else
    update message_templates set name=p_name,body=p_body,is_default=p_default,updated_at=now() where id=p_id returning id into result;
    if not found then raise exception 'Template não encontrado'; end if;
  end if;
  return result;
end $$;

create function public.dashboard_metrics()
returns jsonb language sql stable security invoker set search_path = public as $$
select jsonb_build_object(
  'offers',(select count(*) from offers),
  'products',(select count(*) from products),
  'published_today',(select count(*) from publication_history where published_at >= ((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),
  'queued',(select count(*) from publication_queue where status in ('pending','awaiting_approval','scheduled')),
  'clicks',(select coalesce(sum(clicks),0) from click_tracking),
  'series',(select jsonb_agg(jsonb_build_object('day',d.day::date,'count',(select count(*) from publication_history h where (h.published_at at time zone 'America/Sao_Paulo')::date=d.day::date)) order by d.day)
    from generate_series((now() at time zone 'America/Sao_Paulo')::date - 6,(now() at time zone 'America/Sao_Paulo')::date,interval '1 day') as d(day)),
  'activities',(select coalesce(jsonb_agg(a),'[]'::jsonb) from (select id,event,detail,created_at from activity_logs order by created_at desc limit 10) a)
);
$$;

-- O link é um identificador aleatório. O RPC não expõe registros nem dados pessoais.
create function public.resolve_tracking(p_token uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.offers;
begin
  select * into o from offers where tracking_token=p_token;
  if not found then return null; end if;
  insert into click_tracking(user_id,offer_id) values(o.user_id,o.id)
    on conflict(offer_id,day) do update set clicks=click_tracking.clicks+1;
  return o.affiliate_url;
end $$;

create function public.prune_old_records()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from activity_logs a where a.created_at < now() - make_interval(days => coalesce((select retention_days from automation_settings s where s.user_id=a.user_id),30));
  delete from click_tracking c where c.day < current_date - coalesce((select retention_days from automation_settings s where s.user_id=c.user_id),30);
  delete from publication_history h where h.published_at < now() - make_interval(days => coalesce((select retention_days from automation_settings s where s.user_id=h.user_id),30));
end $$;
revoke all on function public.save_offer(jsonb,uuid), public.queue_action(uuid,text,timestamptz,text,boolean,timestamptz), public.dashboard_metrics(), public.delete_offer(uuid), public.save_template(uuid,text,text,boolean) from public, anon;
grant execute on function public.save_offer(jsonb,uuid), public.queue_action(uuid,text,timestamptz,text,boolean,timestamptz), public.dashboard_metrics(), public.delete_offer(uuid), public.save_template(uuid,text,text,boolean) to authenticated;
revoke all on function public.resolve_tracking(uuid) from public;
grant execute on function public.resolve_tracking(uuid) to anon,authenticated;
revoke all on function public.prune_old_records() from public,anon,authenticated;
grant execute on function public.prune_old_records() to service_role;

commit;
