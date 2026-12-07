begin;
-- A instalação V1 tem um único dono. RLS dos módulos existentes é preservada.
create table public.installation_control (
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null unique references auth.users(id) on delete restrict,
  test_mode boolean not null default true,
  automatic_enabled boolean not null default false,
  emergency_stopped boolean not null default false,
  revision integer not null default 1,
  authorized_at timestamptz,
  runtime_hash text,
  store_hashes jsonb not null default '{}',
  stopped_at timestamptz,updated_at timestamptz not null default now(),
  check(not automatic_enabled or (not test_mode and not emergency_stopped and authorized_at is not null and runtime_hash is not null))
);
create table public.integration_checks (
  service_key text primary key check(service_key in ('supabase','whatsapp','telegram','mercado-livre','shopee','amazon','pichau','kabum','terabyte')),
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null check(status in ('running','ready','blocked','error','not_configured')),
  checked_at timestamptz not null default now(),
  response_ms integer check(response_ms>=0),
  detail text not null check(length(detail)<=1500),
  context_hash text not null,run_token uuid,lease_until timestamptz
);
create table public.automation_test_runs (
  id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,
  monitor_id uuid,store_slug text,
  status text not null default 'running' check(status in ('running','passed','blocked','failed','interrupted')),
  steps jsonb not null default '[]',preview text,
  started_at timestamptz not null default now(),finished_at timestamptz,
  run_token uuid not null default gen_random_uuid(),lease_until timestamptz not null default now()+interval '15 minutes',
  foreign key(monitor_id,owner_id) references public.radar_monitors(id,user_id) on delete cascade
);
create index automation_tests_owner on public.automation_test_runs(owner_id,started_at desc);
create table public.integration_activity (
  service_key text primary key,owner_id uuid not null references auth.users(id) on delete cascade,
  executed_at timestamptz not null default now(),response_ms integer not null check(response_ms>=0),
  status text not null check(status in ('ready','error','uncertain')),detail text not null check(length(detail)<=1500)
);
create unique index one_automation_test on public.automation_test_runs(owner_id) where status='running';
do $$ declare t text;begin
  foreach t in array array['installation_control','integration_checks','automation_test_runs','integration_activity'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy owner_read on public.%I for select to authenticated using(owner_id=(select auth.uid()))',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end loop;
end $$;

create function public.bind_v1_owner(p_owner uuid) returns void language plpgsql security invoker set search_path=public as $$
begin
  insert into installation_control(owner_id) values(p_owner) on conflict(singleton) do nothing;
  if not exists(select 1 from installation_control where owner_id=p_owner) then raise exception 'Esta instalação V1 já pertence a outro administrador';end if;
end $$;
create function public.claim_integration_probe(p_owner uuid,p_key text,p_context text) returns uuid language plpgsql security invoker set search_path=public as $$
declare token uuid:=gen_random_uuid();result uuid;
begin
  if not exists(select 1 from installation_control where owner_id=p_owner) then raise exception 'Administrador não vinculado';end if;
  insert into integration_checks(service_key,owner_id,status,detail,context_hash,run_token,lease_until) values(p_key,p_owner,'running','Diagnóstico iniciado no servidor.',p_context,token,now()+interval '15 minutes')
  on conflict(service_key) do update set status='running',detail=excluded.detail,checked_at=now(),response_ms=null,context_hash=excluded.context_hash,run_token=excluded.run_token,lease_until=excluded.lease_until where integration_checks.checked_at<now()-interval '60 seconds' and (integration_checks.status<>'running' or integration_checks.lease_until<now()) returning run_token into result;
  return result;
end $$;
create function public.v1_store_hash(s public.store_settings) returns text language sql immutable set search_path=public as $$
select md5((to_jsonb(s)-array['last_run_at','next_run_at','running_until','run_token','last_error'])::text);
$$;
create function public.v1_store_contexts(p_owner uuid) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(jsonb_build_object('store_slug',store_slug,'context_hash',v1_store_hash(s),'automatic',auto_publish_enabled and collection_enabled and collection_authorized and mode='official_api')),'[]') from store_settings s where user_id=p_owner;
$$;
create function public.v1_latest_collections(p_owner uuid) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(x),'[]') from (select distinct on(store_slug) store_slug,status,detail,started_at,finished_at from collection_runs where user_id=p_owner order by store_slug,started_at desc) x;
$$;
create function public.v1_live_ready(p_owner uuid,p_store text default null) returns boolean language sql stable security invoker set search_path=public as $$
select coalesce((select automatic_enabled and not test_mode and not emergency_stopped and exists(select 1 from store_settings s where s.user_id=p_owner and (p_store is null or s.store_slug=p_store) and s.mode='official_api' and s.collection_authorized and s.collection_enabled and s.auto_publish_enabled and store_hashes->>s.store_slug=v1_store_hash(s)) from installation_control where owner_id=p_owner),false);
$$;
create function public.v1_policy(p_owner uuid,p_runtime_hash text,p_store text default null) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce((select jsonb_build_object('live',v1_live_ready(p_owner,p_store) and runtime_hash=p_runtime_hash,'test_mode',test_mode,'emergency_stopped',emergency_stopped,'revision',revision) from installation_control where owner_id=p_owner),'{"live":false,"test_mode":true,"emergency_stopped":false,"revision":0}'::jsonb);
$$;
create function public.v1_control(p_owner uuid,p_action text,p_runtime_hash text default null,p_store_hashes jsonb default '{}',p_confirmed boolean default false,p_expected_revision integer default null) returns jsonb language plpgsql security invoker set search_path=public as $$
declare c installation_control;entry record;
begin
  select * into c from installation_control where owner_id=p_owner for update;
  if not found then raise exception 'Administrador da instalação não vinculado';end if;
  if p_action='authorize' then
    if p_expected_revision is distinct from c.revision then raise exception 'Estado alterado. Atualize a página e revise a autorização';end if;
    if not p_confirmed or p_runtime_hash is null or p_store_hashes='{}'::jsonb then raise exception 'Revise as integrações e confirme a ativação';end if;
    if exists(select 1 from unnest(array['supabase','whatsapp']) k where not exists(select 1 from integration_checks d where d.service_key=k and d.owner_id=p_owner and d.status='ready' and d.context_hash=p_runtime_hash and d.checked_at>now()-interval '24 hours')) then raise exception 'Valide Supabase e WhatsApp antes de ativar';end if;
    for entry in select * from jsonb_each_text(p_store_hashes) loop
      if not exists(select 1 from store_settings s join integration_checks d on d.service_key=s.store_slug and d.owner_id=s.user_id where s.user_id=p_owner and s.store_slug=entry.key and s.mode='official_api' and s.collection_enabled and s.collection_authorized and s.auto_publish_enabled and v1_store_hash(s)=entry.value and d.status='ready' and d.context_hash=entry.value and d.checked_at>now()-interval '24 hours') then raise exception 'Loja sem validação atual e permissão para API oficial';end if;
      if not exists(select 1 from automation_test_runs t where owner_id=p_owner and status='passed' and started_at>now()-interval '24 hours' and t.steps @> jsonb_build_array(jsonb_build_object('key','configuration','context_hash',p_runtime_hash,'store_hash',entry.value,'store',entry.key))) then raise exception 'Teste completo atual necessário para cada loja autorizada';end if;
    end loop;
    if not exists(select 1 from automation_test_runs t where owner_id=p_owner and status='passed' and started_at>now()-interval '24 hours' and t.steps @> jsonb_build_array(jsonb_build_object('key','configuration','context_hash',p_runtime_hash))) then raise exception 'Execute um teste completo com sucesso nesta configuração antes de ativar';end if;
    update installation_control set test_mode=false,automatic_enabled=true,emergency_stopped=false,authorized_at=now(),runtime_hash=p_runtime_hash,store_hashes=p_store_hashes,revision=revision+1,updated_at=now() where owner_id=p_owner;
  elsif p_action in ('stop','test') then
    update installation_control set test_mode=true,automatic_enabled=false,emergency_stopped=case when p_action='stop' then true else emergency_stopped end,stopped_at=case when p_action='stop' then now() else stopped_at end,authorized_at=null,runtime_hash=null,store_hashes='{}',revision=revision+1,updated_at=now() where owner_id=p_owner;
    if p_action='stop' then update publication_queue set publication_mode='manual',status='awaiting_approval',last_error='Parada de emergência. Revise manualmente antes de publicar.' where user_id=p_owner and publication_mode='automatic' and status in ('pending','failed');end if;
  else raise exception 'Ação de controle inválida';end if;
  return (select to_jsonb(x)-'runtime_hash'-'store_hashes' from installation_control x where owner_id=p_owner);
end $$;

-- O RPC antigo deixa de ser exposto; somente a concessão controlada é pública.
create schema if not exists vorka_private;
revoke all on schema vorka_private from public,anon,authenticated;
grant usage on schema vorka_private to service_role;
alter function public.claim_auto_publication(uuid) set schema vorka_private;
create function public.claim_auto_publication(p_id uuid) returns uuid language plpgsql security invoker set search_path=public as $$
declare q publication_queue;slug text;
begin
  perform 1 from installation_control for update;
  select * into q from publication_queue where id=p_id;
  select d.store_slug into slug from offers o join discovered_offers d on d.id=o.discovery_id where o.id=q.offer_id;
  if not v1_live_ready(q.user_id,slug) then return null;end if;
  return vorka_private.claim_auto_publication(p_id);
end $$;
create function public.prune_v1_operations() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update automation_test_runs set status='interrupted',finished_at=now() where status='running' and lease_until<now();
  update integration_checks set status='error',detail='Diagnóstico interrompido. Execute novamente.',run_token=null,lease_until=null where status='running' and lease_until<now();
  delete from automation_test_runs where status<>'running' and (started_at<now()-interval '14 days' or id in (select id from (select id,row_number() over(partition by owner_id order by started_at desc) n from automation_test_runs) x where n>100));
end $$;
revoke all on function public.bind_v1_owner(uuid),public.v1_store_contexts(uuid),public.v1_live_ready(uuid,text),public.v1_policy(uuid,text,text),public.v1_control(uuid,text,text,jsonb,boolean,integer),public.claim_auto_publication(uuid),public.prune_v1_operations() from public,anon,authenticated;
grant execute on function public.bind_v1_owner(uuid),public.v1_store_contexts(uuid),public.v1_live_ready(uuid,text),public.v1_policy(uuid,text,text),public.v1_control(uuid,text,text,jsonb,boolean,integer),public.claim_auto_publication(uuid),public.prune_v1_operations() to service_role;
revoke all on function public.claim_integration_probe(uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_integration_probe(uuid,text,text) to service_role;
revoke all on function public.v1_latest_collections(uuid) from public,anon,authenticated;
grant execute on function public.v1_latest_collections(uuid) to service_role;
commit;
