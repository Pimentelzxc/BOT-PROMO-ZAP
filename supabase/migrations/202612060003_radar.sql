begin;

create function public.radar_valid_weights(w jsonb) returns boolean language sql immutable as $$
select jsonb_typeof(w)='object' and w ?& array['history','comparison','target','availability','freshness','compatibility','rating'] and (select count(*)=7 and bool_and(value::numeric between 0 and 100 and value::numeric=trunc(value::numeric)) and sum(value::numeric)=100 from jsonb_each_text(w));
$$;

alter table public.discovered_offers
  add column brand text, add column model text, add column mpn text, add column sku text,
  add column specifications jsonb not null default '{}',
  add column item_condition text not null default 'unknown' check(item_condition in ('new','used','unknown')),
  add column payment_method text not null default 'unknown' check(payment_method in ('cash','pix','installment','unknown')),
  add column coupon_code text, add column coupon_required boolean not null default false,
  add column coupon_expires_at timestamptz, add column offer_expires_at timestamptz,
  add column shipping_price numeric(12,2) check(shipping_price>=0),
  add column radar_managed boolean not null default false;

create table public.radar_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  weights jsonb not null default '{"history":20,"comparison":15,"target":20,"availability":10,"freshness":10,"compatibility":20,"rating":5}',
  check(public.radar_valid_weights(weights)),
  min_publication_score integer not null default 75 check(min_publication_score between 0 and 100),
  publication_interval_minutes integer not null default 30 check(publication_interval_minutes between 5 and 1440),
  daily_publication_limit integer not null default 10 check(daily_publication_limit between 1 and 100),
  auto_publication_enabled boolean not null default false, telegram_enabled boolean not null default false,
  raw_retention_days integer not null default 30 check(raw_retention_days between 7 and 30),
  daily_retention_days integer not null default 90 check(daily_retention_days between 30 and 90),
  alert_retention_days integer not null default 30 check(alert_retention_days between 7 and 180),
  log_retention_days integer not null default 14 check(log_retention_days between 7 and 30),
  significant_drop_pct numeric not null default 10 check(significant_drop_pct between 1 and 99),
  price_change_pct numeric not null default 0.5 check(price_change_pct between 0.1 and 10),
  template_body text not null default '🔥 {{classification}}

{{description}}

{{previous_price}}
💰 Por: {{current_price}}
{{payment}}
{{coupon}}

🏪 Loja: {{store}}

🛒 Aproveite:
{{link}}

⚠️ Preço e disponibilidade sujeitos a alterações.

💜 VORKA PROMO',
  check((weights->>'history')::int+(weights->>'comparison')::int+(weights->>'target')::int+(weights->>'availability')::int+(weights->>'freshness')::int+(weights->>'compatibility')::int+(weights->>'rating')::int=100)
);
create table public.radar_monitors (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 3 and 240),brand text not null default '',model text not null default '',
  gtin text,mpn text not null default '',direct_url text not null default '' check(direct_url='' or direct_url ~ '^https://'),
  category text not null, target_price numeric(12,2) check(target_price>0),min_discount numeric not null default 0 check(min_discount between 0 and 99),
  stores text[] not null check(cardinality(stores) between 1 and 6 and stores <@ array['mercado-livre','shopee','amazon','pichau','kabum','terabyte']::text[]),
  frequency_minutes integer not null default 30 check(frequency_minutes in (15,30,60,120,360,1440)),
  condition text not null default 'new' check(condition in ('new','used')),
  priority text not null default 'normal' check(priority in ('low','normal','high')),
  active boolean not null default true,auto_publish_enabled boolean not null default false,
  version integer not null default 1,last_run_at timestamptz,next_run_at timestamptz not null default now(),
  run_token uuid,running_until timestamptz,failures jsonb not null default '{}',
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,user_id)
);
create table public.radar_keywords (
  id bigint generated always as identity primary key,user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid not null,kind text not null check(kind in ('required','negative','specification')),
  term text not null check(length(term) between 1 and 120),
  foreign key(monitor_id,user_id) references public.radar_monitors(id,user_id) on delete cascade,
  unique(monitor_id,kind,term)
);
create table public.radar_matches (
  id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid not null,discovered_offer_id uuid not null,monitor_version integer not null,
  compatible boolean not null default true,identity_key text not null,identity_method text not null,
  identity_confidence text not null check(identity_confidence in ('high','limited')),payment_key text not null,
  score integer not null check(score between 0 and 100),score_details jsonb not null default '{}',score_factors jsonb not null default '{}',
  reference_price numeric(12,2),verified_discount numeric,history_confidence text not null default 'limited_history',
  history_samples integer not null default 0,last_checked_at timestamptz not null,
  last_available boolean,alert_state jsonb not null default '{}',
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  foreign key(monitor_id,user_id) references public.radar_monitors(id,user_id) on delete cascade,
  foreign key(discovered_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  unique(monitor_id,discovered_offer_id),unique(id,user_id)
);
create table public.price_history (
  id bigint generated always as identity primary key,user_id uuid not null references auth.users(id) on delete cascade,
  discovered_offer_id uuid not null,store_slug text not null, payment_key text not null,
  price numeric(12,2) not null check(price>0),previous_price numeric(12,2),available boolean,
  payment_method text not null,item_condition text not null,coupon_code text,installment_count integer,
  observed_at timestamptz not null,
  observed_title text not null,
  foreign key(discovered_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  unique(discovered_offer_id,payment_key,observed_at)
);
create table public.price_daily_summary (
  user_id uuid not null references auth.users(id) on delete cascade,discovered_offer_id uuid not null,
  store_slug text not null,payment_key text not null,day date not null,
  min_price numeric(12,2) not null,max_price numeric(12,2) not null,price_sum numeric not null,sample_count integer not null default 1 check(sample_count>0),
  first_price numeric(12,2) not null,last_price numeric(12,2) not null,available boolean,
  first_checked_at timestamptz not null,last_checked_at timestamptz not null,
  payment_method text not null,item_condition text not null,coupon_code text,installment_count integer,
  observed_title text not null,
  foreign key(discovered_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  primary key(discovered_offer_id,payment_key,day)
);
create table public.product_matches (
  id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid not null,left_offer_id uuid not null,right_offer_id uuid not null,
  identity_key text not null,method text not null,confidence text not null,verified_at timestamptz not null default now(),
  foreign key(monitor_id,user_id) references public.radar_monitors(id,user_id) on delete cascade,
  foreign key(left_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  foreign key(right_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  unique(monitor_id,left_offer_id,right_offer_id),check(left_offer_id<right_offer_id)
);
create table public.radar_alerts (
  id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid not null,discovered_offer_id uuid,kind text not null check(kind in ('target_hit','historical_low','significant_drop','back_in_stock','coupon_found','expiring','collection_failure')),
  title text not null,detail text not null,dedupe_key text not null,
  read_at timestamptz,archived_at timestamptz,created_at timestamptz not null default now(),
  delivery_status text not null default 'disabled' check(delivery_status in ('disabled','pending','sending','sent','failed','uncertain')),
  delivery_token uuid,delivery_lease_until timestamptz,delivery_attempts integer not null default 0 check(delivery_attempts between 0 and 3),delivery_error text,
  foreign key(monitor_id,user_id) references public.radar_monitors(id,user_id) on delete cascade,
  foreign key(discovered_offer_id,user_id) references public.discovered_offers(id,user_id) on delete cascade,
  unique(user_id,dedupe_key)
);
create table public.collector_logs (
  id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid not null,store_slug text not null,status text not null check(status in ('collected','reused','blocked','failed')),
  compatible_count integer not null default 0,detail text not null,created_at timestamptz not null default now(),
  foreign key(monitor_id,user_id) references public.radar_monitors(id,user_id) on delete cascade
);
-- O cadastro de coletores continua sendo o mesmo, com as mesmas permissões e RLS.
create view public.store_collectors with(security_invoker=true) as
select user_id,store_slug,mode,collection_enabled,collection_authorized,frequency_minutes,last_run_at,next_run_at,last_error from public.store_settings;
alter table public.publication_queue add column radar_match_id uuid;
alter table public.publication_queue add constraint queue_radar_owner_fk foreign key(radar_match_id,user_id) references public.radar_matches(id,user_id) on delete restrict;

do $$ declare t text; begin
  foreach t in array array['radar_settings','radar_monitors','radar_keywords','radar_matches','price_history','price_daily_summary','product_matches','radar_alerts','collector_logs'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy own_records on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated,service_role',t);
  end loop;
end $$;
grant usage,select on sequence public.radar_keywords_id_seq,public.price_history_id_seq to authenticated,service_role;
grant select on public.store_collectors to authenticated,service_role;
create index radar_monitors_due on public.radar_monitors(next_run_at) where active;
create index radar_keywords_owner on public.radar_keywords(user_id,monitor_id);
create index radar_matches_owner on public.radar_matches(user_id,monitor_id,last_checked_at desc);
create index radar_matches_identity on public.radar_matches(user_id,monitor_id,identity_key,payment_key) where compatible;
create index radar_history_offer on public.price_history(discovered_offer_id,payment_key,observed_at desc);
create index radar_history_owner on public.price_history(user_id,observed_at desc);
create index radar_daily_owner on public.price_daily_summary(user_id,day desc);
create index radar_alerts_owner on public.radar_alerts(user_id,created_at desc);
create index radar_outbox on public.radar_alerts(created_at) where delivery_status='pending';
create index radar_logs_owner on public.collector_logs(user_id,created_at desc);
create index product_matches_owner on public.product_matches(user_id,monitor_id);

create function public.save_radar_monitor(p_payload jsonb,p_id uuid default null) returns uuid language plpgsql security invoker set search_path=public as $$
declare result uuid; u uuid:=discovery_owner(); kind text; word text;
begin
  perform pg_advisory_xact_lock(hashtext(u::text));
  if p_id is null then
    if (select count(*) from radar_monitors where user_id=u)>=100 then raise exception 'Limite de 100 monitores por usuário'; end if;
    insert into radar_monitors(user_id,name,category,stores) values(u,p_payload->>'name',p_payload->>'category',array(select jsonb_array_elements_text(p_payload->'stores'))) returning id into result;
  else
    select id into result from radar_monitors where id=p_id and user_id=u for update;
    if not found then raise exception 'Monitor não encontrado'; end if;
    update radar_monitors set version=version+1,failures='{}' where id=result;
    update radar_matches set compatible=false where monitor_id=result;
    delete from product_matches where monitor_id=result;
  end if;
  update radar_monitors set name=p_payload->>'name',brand=coalesce(p_payload->>'brand',''),model=coalesce(p_payload->>'model',''),gtin=p_payload->>'gtin',mpn=coalesce(p_payload->>'mpn',''),direct_url=coalesce(p_payload->>'direct_url',''),category=p_payload->>'category',target_price=(p_payload->>'target_price')::numeric,min_discount=(p_payload->>'min_discount')::numeric,stores=array(select jsonb_array_elements_text(p_payload->'stores')),frequency_minutes=coalesce((p_payload->>'frequency_minutes')::integer,30),condition=p_payload->>'condition',priority=p_payload->>'priority',active=(p_payload->>'active')::boolean,auto_publish_enabled=coalesce((p_payload->>'auto_publish_enabled')::boolean,false),next_run_at=now(),updated_at=now() where id=result;
  delete from radar_keywords where monitor_id=result;
  foreach kind in array array['required','negative','specification'] loop
    for word in select value from jsonb_array_elements_text(p_payload->case kind when 'required' then 'keywords' when 'negative' then 'negative_keywords' else 'required_specs' end) loop
      insert into radar_keywords(user_id,monitor_id,kind,term) values(u,result,kind,word) on conflict do nothing;
    end loop;
  end loop;
  return result;
end $$;

create function public.radar_payment_key(d public.discovered_offers) returns text language sql immutable set search_path=public as $$
select concat_ws('|',case when d.payment_method<>'unknown' then d.payment_method when d.price_basis='cash' then 'cash' when d.price_basis='installment' then 'installment' else 'unknown' end,case when d.payment_method='installment' or d.price_basis='installment' then coalesce(d.installment_count::text,'unknown') else '-' end,case when d.coupon_required then 'coupon:'||encode(convert_to(coalesce(d.coupon_code,'unknown'),'UTF8'),'hex') else 'no-coupon' end,d.item_condition,'BRL');
$$;
create function public.radar_weighted_score(f jsonb,w jsonb,checked timestamptz) returns integer language sql stable set search_path=public as $$
select least(100,greatest(0,round(coalesce(sum(least(1,greatest(0,case when k='freshness' then 1-extract(epoch from (now()-checked))/86400 else coalesce((f->>k)::numeric,0) end))*coalesce((w->>k)::numeric,0)),0))))::integer from unnest(array['history','comparison','target','availability','freshness','compatibility','rating']) k;
$$;
create function public.radar_history_key(d public.discovered_offers) returns text language sql immutable set search_path=public as $$
select radar_payment_key(d)||'|item:'||md5(concat_ws('|',d.comparison_key,lower(d.brand),lower(d.model),lower(d.mpn),d.specifications::text,
  regexp_replace(coalesce(substring(lower(d.title) from '(?:rtx|gtx|rx)\s*[0-9]{3,4}(?:\s*(?:ti|super|xtx|xt))?(?:\s*super)?'),''),'\s','','g'),
  (select string_agg(value[1]||value[2],',' order by value[1],value[2]) from regexp_matches(lower(d.title),'([0-9]+)\s*(gb|tb|mb)','g') value)));
$$;
create view public.radar_results with(security_invoker=true) as
select rm.*,to_jsonb(d) as offer,m.name as monitor_name,m.target_price,m.min_discount,m.condition,m.active as monitor_active,
  d.store_slug,d.current_price,d.available,d.category,d.published_at,d.discarded,d.favorite,d.payment_method,radar_history_key(d) as history_key,
  (select case when h.price=d.current_price then h.previous_price else h.price end from price_history h where h.discovered_offer_id=d.id and h.payment_key=radar_history_key(d) order by h.observed_at desc limit 1) as previous_comparable_price,
  coalesce((select images_allowed and image_download_allowed and store_slug<>'amazon' from store_settings where user_id=d.user_id and store_slug=d.store_slug),false) as can_download_image,
  (rm.monitor_version=m.version and rm.compatible and rm.last_checked_at=d.last_checked_at and (d.offer_expires_at is null or d.offer_expires_at>now()) and (not d.coupon_required or d.coupon_expires_at is null or d.coupon_expires_at>now())) as current_match,
  public.radar_weighted_score(rm.score_factors,coalesce(s.weights,'{"history":20,"comparison":15,"target":20,"availability":10,"freshness":10,"compatibility":20,"rating":5}'::jsonb),rm.last_checked_at) as current_score
from public.radar_matches rm join public.radar_monitors m on m.id=rm.monitor_id
join public.discovered_offers d on d.id=rm.discovered_offer_id left join public.radar_settings s on s.user_id=rm.user_id;
grant select on public.radar_results to authenticated,service_role;

create function public.radar_history_context(p_ids uuid[],p_owner uuid default null) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(x),'[]') from (
  select d.id as discovered_offer_id,radar_payment_key(d) as payment_key,min(p.min_price) as min_price,max(p.max_price) as max_price,
    sum(p.price_sum)/nullif(sum(p.sample_count),0) as reference_price,coalesce(sum(p.sample_count),0) as samples,
    coalesce(extract(epoch from (now()-min(p.first_checked_at)))/86400,0) as history_days,
    (select last_price from price_daily_summary z where z.discovered_offer_id=d.id and z.payment_key=radar_history_key(d) order by z.day desc limit 1) as previous_price
  from discovered_offers d left join price_daily_summary p on p.discovered_offer_id=d.id and p.payment_key=radar_history_key(d) and p.day>=(now() at time zone 'America/Sao_Paulo')::date-89
  where d.id=any(p_ids) and d.user_id=discovery_owner(p_owner) group by d.id
) x;
$$;
create function public.radar_snapshot(p_offer uuid,p_owner uuid default null) returns void language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner);d discovered_offers;k text;prior price_daily_summary;raw price_history;s radar_settings;day_key date;
begin
  select * into d from discovered_offers where id=p_offer and user_id=u for update;
  if not found or not d.radar_managed or d.last_checked_at>now()+interval '1 minute' then return; end if;
  k:=radar_history_key(d);day_key:=(d.last_checked_at at time zone 'America/Sao_Paulo')::date;
  select * into prior from price_daily_summary where discovered_offer_id=d.id and payment_key=k order by day desc limit 1;
  if prior.last_checked_at>=d.last_checked_at then return; end if;
  select * into s from radar_settings where user_id=u;
  select * into raw from price_history where discovered_offer_id=d.id and payment_key=k order by observed_at desc,id desc limit 1;
  if raw.id is null or abs(raw.price-d.current_price)/raw.price*100>=coalesce(s.price_change_pct,0.5) or raw.available is distinct from d.available then
    insert into price_history(user_id,discovered_offer_id,store_slug,payment_key,price,previous_price,available,payment_method,item_condition,coupon_code,installment_count,observed_at,observed_title)
      values(u,d.id,d.store_slug,k,d.current_price,prior.last_price,d.available,d.payment_method,d.item_condition,d.coupon_code,d.installment_count,d.last_checked_at,d.title) on conflict do nothing;
  end if;
  insert into price_daily_summary(user_id,discovered_offer_id,store_slug,payment_key,day,min_price,max_price,price_sum,sample_count,first_price,last_price,available,first_checked_at,last_checked_at,payment_method,item_condition,coupon_code,installment_count,observed_title)
    values(u,d.id,d.store_slug,k,day_key,d.current_price,d.current_price,d.current_price,1,d.current_price,d.current_price,d.available,d.last_checked_at,d.last_checked_at,d.payment_method,d.item_condition,d.coupon_code,d.installment_count,d.title)
    on conflict(discovered_offer_id,payment_key,day) do update set min_price=least(price_daily_summary.min_price,excluded.min_price),max_price=greatest(price_daily_summary.max_price,excluded.max_price),price_sum=price_daily_summary.price_sum+excluded.price_sum,sample_count=price_daily_summary.sample_count+1,last_price=excluded.last_price,available=excluded.available,last_checked_at=excluded.last_checked_at;
end $$;

create function public.save_radar_evaluations(p_monitor uuid,p_version integer,p_rows jsonb,p_owner uuid default null) returns jsonb language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner);m radar_monitors;d discovered_offers;old_rm radar_matches;result radar_matches;item jsonb;state jsonb;kind text;enabled boolean;keys uuid[]:='{}';event_key text;ok boolean;
begin
  select * into m from radar_monitors where id=p_monitor and user_id=u for update;
  if not found or not m.active or m.version<>p_version then return '[]'; end if;
  if jsonb_array_length(p_rows)>300 then raise exception 'Lote de avaliação excedido'; end if;
  select telegram_enabled into enabled from radar_settings where user_id=u;
  for item in select * from jsonb_array_elements(p_rows) loop
    select * into d from discovered_offers where id=(item->>'discovered_offer_id')::uuid and user_id=u;
    if not found or not d.store_slug=any(m.stores) then continue; end if;
    select * into old_rm from radar_matches where monitor_id=m.id and discovered_offer_id=d.id;
    if not coalesce((item->>'compatible')::boolean,false) then update radar_matches set compatible=false,updated_at=now() where id=old_rm.id; continue; end if;
    if old_rm.monitor_version=m.version and old_rm.last_checked_at>=d.last_checked_at then continue; end if;
    if d.item_condition<>m.condition or d.item_condition='unknown' then continue; end if;
    update discovered_offers set radar_managed=true where id=d.id;
    perform radar_snapshot(d.id,p_owner);
    state:=coalesce(item->'alert_state','{}');
    if old_rm.monitor_version is distinct from m.version or old_rm.payment_key is distinct from radar_payment_key(d) or old_rm.identity_key is distinct from item->>'identity_key' then old_rm.alert_state:='{}';old_rm.last_available:=null; end if;
    insert into radar_matches(user_id,monitor_id,discovered_offer_id,monitor_version,identity_key,identity_method,identity_confidence,payment_key,score,score_details,score_factors,reference_price,verified_discount,history_confidence,history_samples,last_checked_at,last_available,alert_state)
      values(u,m.id,d.id,m.version,item->>'identity_key',item->>'identity_method',item->>'identity_confidence',radar_payment_key(d),(item->>'score')::integer,coalesce(item->'score_details','{}'),coalesce(item->'score_factors','{}'),(item->>'reference_price')::numeric,(item->>'verified_discount')::numeric,item->>'history_confidence',coalesce((item->>'history_samples')::integer,0),d.last_checked_at,d.available,state)
      on conflict(monitor_id,discovered_offer_id) do update set monitor_version=excluded.monitor_version,compatible=true,identity_key=excluded.identity_key,identity_method=excluded.identity_method,identity_confidence=excluded.identity_confidence,payment_key=excluded.payment_key,score=excluded.score,score_details=excluded.score_details,score_factors=excluded.score_factors,reference_price=excluded.reference_price,verified_discount=excluded.verified_discount,history_confidence=excluded.history_confidence,history_samples=excluded.history_samples,last_checked_at=excluded.last_checked_at,last_available=excluded.last_available,alert_state=excluded.alert_state,updated_at=now() returning * into result;
    foreach kind in array array['target_hit','historical_low','significant_drop','back_in_stock','coupon_found','expiring'] loop
      ok:=coalesce((state->>kind)::boolean,false) and not coalesce((old_rm.alert_state->>kind)::boolean,false);
      if kind='back_in_stock' then ok:=coalesce((state->>'back_in_stock')::boolean,false) and d.available is true and old_rm.last_available is false; end if;
      if kind='coupon_found' and coalesce((state->>kind)::boolean,false) and (old_rm.alert_state->>'coupon_key') is distinct from (state->>'coupon_key') then ok:=true; end if;
      if kind='expiring' and coalesce((state->>kind)::boolean,false) and (old_rm.alert_state->>'expiry_key') is distinct from (state->>'expiry_key') then ok:=true; end if;
      if kind='historical_low' and coalesce((state->>kind)::boolean,false) and (old_rm.alert_state->>'low_price') is distinct from (state->>'low_price') then ok:=true; end if;
      if ok then
        event_key:=m.id::text||':'||m.version||':'||d.id||':'||radar_payment_key(d)||':'||kind||':'||d.last_checked_at;
        insert into radar_alerts(user_id,monitor_id,discovered_offer_id,kind,title,detail,dedupe_key,delivery_status)
          values(u,m.id,d.id,kind,m.name,d.title||' · R$ '||d.current_price::text,event_key,case when coalesce(enabled,false) then 'pending' else 'disabled' end) on conflict do nothing;
      end if;
    end loop;
    insert into product_matches(user_id,monitor_id,left_offer_id,right_offer_id,identity_key,method,confidence)
      select u,m.id,least(d.id,rm.discovered_offer_id),greatest(d.id,rm.discovered_offer_id),result.identity_key,result.identity_method,result.identity_confidence from radar_matches rm join discovered_offers peer on peer.id=rm.discovered_offer_id
      where rm.monitor_id=m.id and rm.id<>result.id and rm.compatible and rm.monitor_version=m.version and rm.identity_key=result.identity_key and peer.store_slug<>d.store_slug and rm.last_checked_at=peer.last_checked_at
      on conflict(monitor_id,left_offer_id,right_offer_id) do update set verified_at=now(),identity_key=excluded.identity_key,method=excluded.method,confidence=excluded.confidence;
    keys:=array_append(keys,result.id);
  end loop;
  return (select coalesce(jsonb_agg(x),'[]') from radar_matches x where id=any(keys));
end $$;

create function public.claim_radar_monitor(p_id uuid,p_owner uuid default null) returns uuid language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner);m radar_monitors;token uuid:=gen_random_uuid();
begin
  select * into m from radar_monitors where id=p_id and user_id=u for update skip locked;
  if not found or not m.active or m.running_until>now() or m.last_run_at>now()-interval '60 seconds' then return null; end if;
  update radar_monitors set run_token=token,running_until=now()+interval '15 minutes',last_run_at=now(),next_run_at=now()+make_interval(mins=>frequency_minutes) where id=m.id;
  return token;
end $$;
create function public.log_radar_collection(p_monitor uuid,p_store text,p_status text,p_detail text,p_count integer default 0,p_owner uuid default null) returns void language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner);m radar_monitors;enabled boolean;
begin
  select * into m from radar_monitors where id=p_monitor and user_id=u for update;
  if not found then raise exception 'Monitor não encontrado'; end if;
  insert into collector_logs(user_id,monitor_id,store_slug,status,detail,compatible_count) values(u,m.id,p_store,p_status,left(p_detail,1000),p_count);
  if p_status in ('blocked','failed') and not m.failures ? p_store then
    select telegram_enabled into enabled from radar_settings where user_id=u;
    insert into radar_alerts(user_id,monitor_id,kind,title,detail,dedupe_key,delivery_status) values(u,m.id,'collection_failure',m.name,left(p_detail,1000),m.id||':'||m.version||':failure:'||p_store||':'||now(),case when coalesce(enabled,false) then 'pending' else 'disabled' end) on conflict do nothing;
    update radar_monitors set failures=failures||jsonb_build_object(p_store,p_detail) where id=m.id;
  elsif p_status in ('collected','reused') then update radar_monitors set failures=failures-p_store where id=m.id; end if;
end $$;

create function public.radar_publication_ready(p_queue uuid,p_require_fresh boolean default true) returns boolean language plpgsql stable security invoker set search_path=public as $$
declare q publication_queue;r radar_results;s radar_settings;m radar_monitors;n integer;last_time timestamptz;
begin
  select * into q from publication_queue where id=p_queue;
  if not found then return false; end if;
  if q.radar_match_id is null then return not exists(select 1 from offers o join discovered_offers d on d.id=o.discovery_id where o.id=q.offer_id and d.radar_managed); end if;
  select * into r from radar_results where id=q.radar_match_id;
  select * into m from radar_monitors where id=r.monitor_id;
  select * into s from radar_settings where user_id=q.user_id;
  if not coalesce(s.auto_publication_enabled,false) or not coalesce(m.auto_publish_enabled,false) or not m.active or not r.compatible or r.monitor_version<>m.version or r.current_score<s.min_publication_score or r.available is distinct from true or (m.min_discount>0 and coalesce(r.verified_discount,-1)<m.min_discount) then return false; end if;
  if p_require_fresh and not r.current_match then return false; end if;
  select count(*) filter(where published_at>=((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo')),max(published_at) into n,last_time from all_publications where user_id=q.user_id;
  return n<s.daily_publication_limit and (last_time is null or last_time<=now()-make_interval(mins=>s.publication_interval_minutes));
end $$;
create function public.enqueue_radar_match(p_id uuid,p_owner uuid default null) returns uuid language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner);r radar_results;m radar_monitors;s radar_settings;q uuid;existing uuid;
begin
  select * into r from radar_results where id=p_id and user_id=u;
  if not found or not r.current_match or not r.monitor_active then return null; end if;
  select * into m from radar_monitors where id=r.monitor_id;
  select * into s from radar_settings where user_id=u;
  if not coalesce(s.auto_publication_enabled,false) or not m.auto_publish_enabled or r.current_score<s.min_publication_score or (m.min_discount>0 and coalesce(r.verified_discount,-1)<m.min_discount) then return null; end if;
  select pq.id into existing from publication_queue pq join offers o on o.id=pq.offer_id where o.discovery_id=r.discovered_offer_id;
  if existing is not null then return existing; end if;
  if (r.offer->>'source_kind')<>'official_api' or r.store_slug not in ('mercado-livre','shopee','amazon') or coalesce((r.offer->>'affiliate_verified')::boolean,false)=false or r.available is distinct from true then return null; end if;
  if not exists(select 1 from store_settings where user_id=u and store_slug=r.store_slug and mode='official_api' and auto_publish_enabled and collection_enabled and collection_authorized) then return null; end if;
  q:=enqueue_discovered(r.discovered_offer_id,false,p_owner);
  update publication_queue set radar_match_id=r.id,publication_mode='automatic',status='pending' where id=q;
  return q;
end $$;

create function public.radar_usage() returns jsonb language sql stable security invoker set search_path=public as $$
select jsonb_build_object('monitors',(select count(*) from radar_monitors),'matches',(select count(*) from radar_matches),'raw_history',(select count(*) from price_history),'daily_rows',(select count(*) from price_daily_summary),'alerts',(select count(*) from radar_alerts),'logs',(select count(*) from collector_logs),'estimated_row_bytes',(select coalesce(sum(pg_column_size(p)),0) from price_history p)+(select coalesce(sum(pg_column_size(p)),0) from price_daily_summary p));
$$;
create function public.prune_radar_records() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update radar_alerts set delivery_status='uncertain',delivery_token=null,delivery_lease_until=null,delivery_error='Notificação interrompida. Resultado desconhecido.' where delivery_status='sending' and delivery_lease_until<now();
  delete from price_history h where h.observed_at<now()-make_interval(days=>coalesce((select raw_retention_days from radar_settings s where s.user_id=h.user_id),30));
  delete from price_daily_summary p where p.day<(now() at time zone 'America/Sao_Paulo')::date-coalesce((select daily_retention_days from radar_settings s where s.user_id=p.user_id),90)+1;
  delete from collector_logs l where created_at<now()-make_interval(days=>coalesce((select log_retention_days from radar_settings s where s.user_id=l.user_id),14));
  delete from radar_alerts a where created_at<now()-make_interval(days=>coalesce((select alert_retention_days from radar_settings s where s.user_id=a.user_id),30)) and delivery_status<>'sending';
  delete from radar_matches r using discovered_offers d where d.id=r.discovered_offer_id and not d.favorite and r.updated_at<now()-make_interval(days=>coalesce((select daily_retention_days from radar_settings s where s.user_id=r.user_id),90)) and not exists(select 1 from publication_queue q where q.radar_match_id=r.id) and not exists(select 1 from price_daily_summary p where p.discovered_offer_id=r.discovered_offer_id);
  delete from product_matches p where p.verified_at<now()-make_interval(days=>coalesce((select daily_retention_days from radar_settings s where s.user_id=p.user_id),90));
end $$;

revoke all on function public.save_radar_monitor(jsonb,uuid),public.radar_history_context(uuid[],uuid),public.radar_snapshot(uuid,uuid),public.save_radar_evaluations(uuid,integer,jsonb,uuid),public.claim_radar_monitor(uuid,uuid),public.log_radar_collection(uuid,text,text,text,integer,uuid),public.enqueue_radar_match(uuid,uuid),public.radar_usage() from public,anon;
grant execute on function public.save_radar_monitor(jsonb,uuid),public.radar_history_context(uuid[],uuid),public.radar_snapshot(uuid,uuid),public.save_radar_evaluations(uuid,integer,jsonb,uuid),public.claim_radar_monitor(uuid,uuid),public.log_radar_collection(uuid,text,text,text,integer,uuid),public.enqueue_radar_match(uuid,uuid),public.radar_usage() to authenticated,service_role;
revoke all on function public.radar_publication_ready(uuid,boolean),public.prune_radar_records() from public,anon,authenticated;
grant execute on function public.radar_publication_ready(uuid,boolean),public.prune_radar_records() to service_role;


-- Compatible extensions: existing flows and origin restrictions remain in force.
create or replace function public.record_discoveries(p_store text,p_source text,p_items jsonb,p_owner uuid default null) returns jsonb language plpgsql security invoker set search_path=public as $$
declare u uuid:=discovery_owner(p_owner); s store_settings; item jsonb; d discovered_offers; last_o price_observations;
  ref numeric; low numeric; n integer; oldest timestamptz; comparison numeric; discount numeric; comps jsonb; relevance integer; ids uuid[]:='{}';
begin
  if p_source not in ('official_api','scraping','feed','manual') or jsonb_array_length(p_items)>50 then raise exception 'Lote de coleta inválido'; end if;
  select * into s from store_settings where user_id=u and store_slug=p_store;
  if p_source<>'manual' and (not found or not s.collection_enabled or not s.collection_authorized or s.mode<>p_source) then raise exception 'Permissão da coleta foi revogada'; end if;
  foreach item in array array(select jsonb_array_elements(p_items)) loop
    insert into discovered_offers(user_id,store_slug,source_kind,canonical_url,original_url,external_id,title,image_url,current_price,cash_price,installment_total,installment_count,price_basis,store_reference_price,rating,available,category,comparison_key,affiliate_url,affiliate_verified,brand,model,mpn,sku,specifications,item_condition,payment_method,coupon_code,coupon_required,coupon_expires_at,offer_expires_at,shipping_price,radar_managed)
    values(u,p_store,p_source,item->>'canonical_url',item->>'original_url',item->>'external_id',item->>'title',case when s.images_allowed or p_source='manual' then item->>'image_url' else null end,(item->>'current_price')::numeric,(item->>'cash_price')::numeric,(item->>'installment_total')::numeric,(item->>'installment_count')::integer,coalesce(item->>'price_basis','standard'),(item->>'store_reference_price')::numeric,(item->>'rating')::numeric,(item->>'available')::boolean,coalesce(item->>'category','Ofertas variadas'),item->>'comparison_key',item->>'affiliate_url',p_source='official_api' and coalesce((item->>'affiliate_verified')::boolean,false),item->>'brand',item->>'model',item->>'mpn',item->>'sku',coalesce(item->'specifications','{}'),coalesce(item->>'item_condition','unknown'),coalesce(item->>'payment_method','unknown'),item->>'coupon_code',coalesce((item->>'coupon_required')::boolean,false),(item->>'coupon_expires_at')::timestamptz,(item->>'offer_expires_at')::timestamptz,(item->>'shipping_price')::numeric,coalesce((item->>'radar_managed')::boolean,false))
    on conflict(user_id,store_slug,canonical_url) do update set
      title=excluded.title,image_url=excluded.image_url,current_price=excluded.current_price,
      previous_price=case when discovered_offers.price_basis<>excluded.price_basis then null when discovered_offers.current_price<>excluded.current_price then discovered_offers.current_price else discovered_offers.previous_price end,
      cash_price=excluded.cash_price,installment_total=excluded.installment_total,installment_count=excluded.installment_count,price_basis=excluded.price_basis,
      store_reference_price=excluded.store_reference_price,rating=excluded.rating,available=excluded.available,
      category=excluded.category,comparison_key=excluded.comparison_key,last_checked_at=now(),
      affiliate_url=case when excluded.affiliate_verified and discovered_offers.source_kind='official_api' then excluded.affiliate_url else discovered_offers.affiliate_url end,
      affiliate_verified=excluded.affiliate_verified and discovered_offers.source_kind='official_api',brand=excluded.brand,model=excluded.model,mpn=excluded.mpn,sku=excluded.sku,specifications=excluded.specifications,item_condition=excluded.item_condition,payment_method=excluded.payment_method,coupon_code=excluded.coupon_code,coupon_required=excluded.coupon_required,coupon_expires_at=excluded.coupon_expires_at,offer_expires_at=excluded.offer_expires_at,shipping_price=excluded.shipping_price,radar_managed=discovered_offers.radar_managed or excluded.radar_managed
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

create or replace function public.protect_auto_queue() returns trigger language plpgsql set search_path=public as $$
begin
  if new.publication_mode='automatic' and not exists(select 1 from offers o join discovered_offers d on d.id=o.discovery_id where o.id=new.offer_id and d.user_id=new.user_id and d.source_kind='official_api' and d.store_slug in ('mercado-livre','shopee','amazon')) then raise exception 'Scraping, feeds e cadastros manuais nunca entram no envio automático'; end if;
  if new.publication_mode='automatic' and exists(select 1 from offers o join discovered_offers d on d.id=o.discovery_id where o.id=new.offer_id and d.radar_managed) and not exists(select 1 from radar_matches r join offers o on o.discovery_id=r.discovered_offer_id where o.id=new.offer_id and r.id=new.radar_match_id and r.user_id=new.user_id) then raise exception 'Oferta do Radar exige compatibilidade e pontuacao validadas'; end if;
  return new;
end $$;

create or replace function public.claim_auto_publication(p_id uuid) returns uuid language plpgsql security invoker set search_path=public as $$
declare q publication_queue; d discovered_offers; s store_settings; a automation_settings; token uuid:=gen_random_uuid(); last_time timestamptz; n integer; hour_now integer;
begin
  select * into q from publication_queue where id=p_id for update skip locked;
  if not found or q.publication_mode<>'automatic' or q.status not in ('pending','failed') or q.attempts>=3 or q.next_attempt_at>now() then return null; end if;
  if not radar_publication_ready(p_id,true) then return null; end if;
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

create or replace function public.prune_discovery_records() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update publication_queue set status='awaiting_approval',publication_mode='manual',last_error='Servidor interrompido durante envio. Verifique o canal antes de qualquer nova tentativa.',claim_token=null,lease_until=null where status='publishing' and publication_mode='automatic' and lease_until<now();
  delete from collection_runs where started_at<now()-interval '14 days';
  delete from price_observations p where observed_at<now()-interval '30 days' or id in (select id from (select id,row_number() over(partition by discovered_offer_id order by observed_at desc,id desc) as rn from price_observations) x where rn>120);
  delete from discovered_offers d where not favorite and last_checked_at<now()-make_interval(days=>coalesce((select retention_days from store_settings s where s.user_id=d.user_id and s.store_slug=d.store_slug),30)) and not exists(select 1 from offers o where o.discovery_id=d.id) and not exists(select 1 from radar_matches r where r.discovered_offer_id=d.id) and not exists(select 1 from price_daily_summary p where p.discovered_offer_id=d.id);
end $$;

create function public.radar_peer_prices(p_queries jsonb,p_owner uuid default null) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(x),'[]') from (
  select q->>'monitor_id' as monitor_id,q->>'offer_id' as offer_id,min(r.current_price) as peer_price
  from jsonb_array_elements(p_queries) q left join radar_results r on r.user_id=discovery_owner(p_owner) and r.monitor_id=(q->>'monitor_id')::uuid and r.identity_key=q->>'identity_key' and r.payment_key=q->>'payment_key' and r.store_slug<>q->>'store_slug' and r.current_match and r.available and not r.discarded and r.last_checked_at>now()-interval '24 hours' and split_part(r.payment_key,'|',1) in ('cash','pix','installment') and split_part(r.payment_key,'|',2)<>'unknown'
  group by q->>'monitor_id',q->>'offer_id'
) x;
$$;
create view public.radar_comparison with(security_invoker=true) as
select r.*,
  min(current_price) filter(where available and last_checked_at>now()-interval '24 hours' and split_part(payment_key,'|',1) in ('cash','pix','installment') and split_part(payment_key,'|',2)<>'unknown') over(partition by user_id,monitor_id,identity_key,payment_key) as comparable_min_price,
  min(store_slug) filter(where available and last_checked_at>now()-interval '24 hours' and split_part(payment_key,'|',1) in ('cash','pix','installment') and split_part(payment_key,'|',2)<>'unknown') over(partition by user_id,monitor_id,identity_key,payment_key) is distinct from max(store_slug) filter(where available and last_checked_at>now()-interval '24 hours' and split_part(payment_key,'|',1) in ('cash','pix','installment') and split_part(payment_key,'|',2)<>'unknown') over(partition by user_id,monitor_id,identity_key,payment_key) as cross_store_comparable
from public.radar_results r where current_match and not discarded;
grant select on public.radar_comparison to authenticated,service_role;
revoke all on function public.radar_peer_prices(jsonb,uuid) from public,anon;
grant execute on function public.radar_peer_prices(jsonb,uuid) to authenticated,service_role;

create view public.radar_due_monitors with(security_invoker=true) as
select id,user_id,active,next_run_at,case priority when 'high' then 0 when 'normal' then 1 else 2 end as priority_order from public.radar_monitors;
grant select on public.radar_due_monitors to service_role;
create function public.radar_source_windows(p_monitor uuid,p_owner uuid default null) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(x),'[]') from (select store_slug,max(created_at) as last_collected_at from collector_logs where user_id=discovery_owner(p_owner) and monitor_id=p_monitor and status='collected' group by store_slug) x;
$$;
revoke all on function public.radar_source_windows(uuid,uuid) from public,anon;
grant execute on function public.radar_source_windows(uuid,uuid) to authenticated,service_role;

alter view public.discovery_catalog rename to discovery_catalog_base;
create view public.discovery_catalog with(security_invoker=true) as
select b.*,d.brand,d.model,d.mpn,d.sku,d.specifications,d.item_condition,d.payment_method,d.coupon_code,d.coupon_required,d.coupon_expires_at,d.offer_expires_at,d.shipping_price,d.radar_managed from public.discovery_catalog_base b join public.discovered_offers d on d.id=b.id;
grant select on public.discovery_catalog to authenticated,service_role;

create function public.radar_chart(p_match uuid,p_days integer default 30,p_key text default null,p_compare boolean default true) returns jsonb language sql stable security invoker set search_path=public as $$
with anchor as (select * from radar_results where id=p_match and user_id=auth.uid()),
 peers as (select r.discovered_offer_id,r.history_key from radar_results r,anchor a where p_compare and coalesce(p_key,a.history_key)=a.history_key and r.monitor_id=a.monitor_id and r.identity_key=a.identity_key and r.payment_key=a.payment_key and r.current_match and not r.discarded and r.user_id=a.user_id and r.discovered_offer_id<>a.discovered_offer_id order by r.discovered_offer_id limit 19),
 selected as (
   select discovered_offer_id,coalesce(p_key,history_key) as key from anchor
   union
   select discovered_offer_id,history_key from peers
 ), points as (
   select p.* from price_daily_summary p join selected s on s.discovered_offer_id=p.discovered_offer_id and s.key=p.payment_key where p.day>=(now() at time zone 'America/Sao_Paulo')::date-least(greatest(p_days,1),90)+1
 ), stats as (
   select discovered_offer_id,store_slug,payment_key,min(min_price) as min_price,max(max_price) as max_price,sum(price_sum)/sum(sample_count) as average_price,sum(sample_count) as samples,max(last_checked_at) as last_checked_at,(array_agg(last_price order by day desc))[1] as latest_price from points group by discovered_offer_id,store_slug,payment_key
 ), options as (
   select p.payment_key,p.payment_method,p.item_condition,p.coupon_code,p.installment_count,(array_agg(observed_title order by day desc))[1] as observed_title from price_daily_summary p join anchor a on a.discovered_offer_id=p.discovered_offer_id group by p.payment_key,p.payment_method,p.item_condition,p.coupon_code,p.installment_count
 )
select jsonb_build_object('series',(select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('average_price',price_sum/sample_count) order by day,store_slug),'[]') from points p),'stats',(select coalesce(jsonb_agg(s),'[]') from stats s),'options',(select coalesce(jsonb_agg(o),'[]') from options o),'history_key',(select history_key from anchor));
$$;
revoke all on function public.radar_chart(uuid,integer,text,boolean) from public,anon;
grant execute on function public.radar_chart(uuid,integer,text,boolean) to authenticated;

create function public.radar_summary() returns jsonb language sql stable security invoker set search_path=public as $$
select jsonb_build_object('monitors',(select count(*) from radar_monitors),'active',(select count(*) from radar_monitors where active),'matches',(select count(*) from radar_results where current_match and not discarded),'unread_alerts',(select count(*) from radar_alerts where read_at is null and archived_at is null),'target_hits',(select count(*) from radar_results where current_match and not discarded and available and target_price is not null and current_price<=target_price));
$$;
revoke all on function public.radar_summary() from public,anon;
grant execute on function public.radar_summary() to authenticated;

commit;
