-- Envio supervisionado: somente uma oferta cadastrada pelo administrador e um clique explícito.
begin;
create table public.manual_publication_control (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  channel_jid text not null check(channel_jid ~ '^\d+@newsletter$'),
  context_hash text not null,
  authorized_at timestamptz not null default now()
);
alter table public.manual_publication_control enable row level security;
revoke all on public.manual_publication_control from public,anon,authenticated;
grant select,insert,update,delete on public.manual_publication_control to service_role;
alter table public.publication_queue add column manual_outcome text check(manual_outcome in ('accepted','rejected','uncertain'));

create function public.revoke_manual_publication() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.test_mode or new.emergency_stopped then
    update manual_publication_control set enabled=false where owner_id=new.owner_id;
  end if;
  return new;
end $$;
create trigger manual_control_stop after update on public.installation_control for each row execute function public.revoke_manual_publication();

create function public.manual_publication_policy(p_owner uuid,p_context text,p_channel text) returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce((select jsonb_build_object(
  'live',coalesce(m.enabled and m.context_hash=p_context and m.channel_jid=p_channel and not c.test_mode and not c.emergency_stopped,false),
  'test_mode',c.test_mode,'emergency_stopped',c.emergency_stopped,'revision',c.revision
) from installation_control c left join manual_publication_control m on m.owner_id=c.owner_id where c.owner_id=p_owner),
'{"live":false,"test_mode":true,"emergency_stopped":false,"revision":0}'::jsonb);
$$;

create function public.authorize_manual_publication(p_owner uuid,p_context text,p_channel text,p_revision integer,p_confirmed boolean) returns void language plpgsql security invoker set search_path=public as $$
declare c installation_control;
begin
  select * into c from installation_control where owner_id=p_owner for update;
  if not found or c.revision is distinct from p_revision then raise exception 'Estado alterado. Atualize antes de autorizar';end if;
  if not p_confirmed or p_context is null or p_channel is null or p_channel !~ '^\d+@newsletter$' then raise exception 'Confirme o único canal e o envio por clique';end if;
  if exists(select 1 from unnest(array['supabase','whatsapp']) k where not exists(select 1 from integration_checks d where d.owner_id=p_owner and d.service_key=k and d.status='ready' and d.context_hash=p_context and d.checked_at>now()-interval '24 hours')) then raise exception 'Valide Supabase e WhatsApp no Diagnóstico antes de ativar';end if;
  -- Não concede permissão a lojas, nem habilita workers ou publicação automática.
  update installation_control set test_mode=false,emergency_stopped=false,revision=revision+1,updated_at=now() where owner_id=p_owner;
  insert into manual_publication_control(owner_id,enabled,channel_jid,context_hash) values(p_owner,true,p_channel,p_context)
    on conflict(owner_id) do update set enabled=true,channel_jid=excluded.channel_jid,context_hash=excluded.context_hash,authorized_at=now();
end $$;

create function public.claim_manual_publication(p_owner uuid,p_id uuid,p_context text,p_channel text,p_updated_at timestamptz) returns uuid language plpgsql security invoker set search_path=public as $$
declare q publication_queue;o offers;token uuid:=gen_random_uuid();n bigint;
begin
  perform 1 from installation_control where owner_id=p_owner for update;
  if not coalesce((manual_publication_policy(p_owner,p_context,p_channel)->>'live')::boolean,false) then raise exception 'Envio por clique desativado, em teste ou interrompido';end if;
  select * into q from publication_queue where id=p_id and user_id=p_owner for update;
  if not found then raise exception 'Oferta não encontrada';end if;
  select * into o from offers where id=q.offer_id and user_id=p_owner for update;
  if o.discovery_id is not null or q.publication_mode<>'manual' then raise exception 'Envio por clique disponível somente para ofertas cadastradas manualmente';end if;
  if o.updated_at is distinct from p_updated_at then raise exception 'Oferta alterada. Prepare a divulgação novamente';end if;
  if q.status not in ('awaiting_approval','pending','scheduled','failed') or exists(select 1 from publication_history where queue_id=p_id) then raise exception 'Oferta já publicada, cancelada ou em envio';end if;
  if q.manual_outcome='uncertain' then raise exception 'Resultado anterior incerto. Confira o canal e use o fluxo de revisão manual';end if;
  if q.scheduled_at>now() then raise exception 'Horário futuro. Libere a oferta para publicar agora';end if;
  if q.attempts>=3 then raise exception 'Limite de tentativas atingido. Revise a publicação manualmente';end if;
  if exists(select 1 from publication_queue where user_id=p_owner and status='publishing') then raise exception 'Já existe um envio em andamento. Aguarde antes de publicar outra oferta';end if;
  select count(*) into n from publication_history where user_id=p_owner and published_at>=((now() at time zone 'America/Sao_Paulo')::date at time zone 'America/Sao_Paulo');
  if n>=coalesce((select daily_limit from automation_settings where user_id=p_owner),20) then raise exception 'Limite diário atingido';end if;
  update publication_queue set status='publishing',claim_token=token,lease_until=now()+interval '2 minutes',attempts=attempts+1,last_error=null,updated_at=now() where id=p_id;
  return token;
end $$;

create function public.finish_manual_publication(p_owner uuid,p_id uuid,p_claim uuid,p_message text,p_provider_id text,p_error text default null,p_uncertain boolean default false) returns void language plpgsql security invoker set search_path=public as $$
declare q publication_queue;
begin
  select * into q from publication_queue where id=p_id and user_id=p_owner and claim_token=p_claim for update;
  if not found or q.status<>'publishing' or q.publication_mode<>'manual' then raise exception 'Concessão de publicação inválida';end if;
  if p_provider_id is not null and p_error is null then
    insert into publication_history(user_id,offer_id,queue_id,message,delivery_mode,provider_message_id) values(q.user_id,q.offer_id,q.id,p_message,'provider_accepted',p_provider_id);
    update publication_queue set status='published',manual_outcome='accepted',claim_token=null,lease_until=null,last_error=null,updated_at=now() where id=p_id;
  else
    update publication_queue set status='awaiting_approval',manual_outcome=case when p_uncertain then 'uncertain' else 'rejected' end,last_error=left(coalesce(p_error,'Falha no envio'),500),claim_token=null,lease_until=null,updated_at=now() where id=p_id;
  end if;
end $$;

create function public.recover_manual_publications(p_owner uuid) returns void language plpgsql security invoker set search_path=public as $$
begin
  update publication_queue set status='awaiting_approval',manual_outcome='uncertain',claim_token=null,lease_until=null,last_error='Envio interrompido. Confira o canal antes de publicar manualmente.',updated_at=now()
    where user_id=p_owner and publication_mode='manual' and status='publishing' and lease_until<now();
end $$;
revoke all on function public.revoke_manual_publication(),public.manual_publication_policy(uuid,text,text),public.authorize_manual_publication(uuid,text,text,integer,boolean),public.claim_manual_publication(uuid,uuid,text,text,timestamptz),public.finish_manual_publication(uuid,uuid,uuid,text,text,text,boolean),public.recover_manual_publications(uuid) from public,anon,authenticated;
grant execute on function public.manual_publication_policy(uuid,text,text),public.authorize_manual_publication(uuid,text,text,integer,boolean),public.claim_manual_publication(uuid,uuid,text,text,timestamptz),public.finish_manual_publication(uuid,uuid,uuid,text,text,text,boolean),public.recover_manual_publications(uuid) to service_role;
notify pgrst,'reload schema';
commit;
