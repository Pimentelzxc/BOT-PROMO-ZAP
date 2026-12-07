import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('envio por clique: autorização independente, concessão única, aceite, incerteza e emergência',async()=>{
  const db=new PGlite();const owner='11111111-1111-4111-8111-111111111111';const channel='120363000000001@newsletter';
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;insert into auth.users values('${owner}');`);
    for(const file of ['202612060001_initial.sql','202612060002_discovery.sql','202612060003_radar.sql','202612060004_v1_operations.sql','202612070005_manual_publish.sql'])await db.exec(await readFile(new URL('../../supabase/migrations/'+file,import.meta.url),'utf8'));
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${owner}',false)`);
    const make=async(n:number)=>{
      const payload={marketplace_slug:'amazon',title:'Fixture manual '+n,canonical_url:'https://www.amazon.com.br/dp/FIXTURE'+n,original_url:'https://www.amazon.com.br/dp/FIXTURE'+n,affiliate_url:'https://www.amazon.com.br/dp/FIXTURE'+n+'?tag=fixture-20',current_price:99.9,category:'Hardware'};
      const id=(await db.query<any>('select save_offer($1::jsonb) as id',[JSON.stringify(payload)])).rows[0].id;
      return(await db.query<any>('select q.id,o.updated_at from publication_queue q join offers o on o.id=q.offer_id where o.id=$1',[id])).rows[0];
    };
    const one=await make(1);const two=await make(2);const three=await make(3);
    await assert.rejects(db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,one.id,'fixture-context',channel,one.updated_at]),/permission denied/);
    await db.exec('reset role;set role service_role');await db.query('select bind_v1_owner($1)',[owner]);
    const authorize=()=>db.query('select authorize_manual_publication($1,$2,$3,$4,true)',[owner,'fixture-context',channel,1]);
    await assert.rejects(authorize(),/Valide Supabase/);
    for(const key of ['supabase','whatsapp'])await db.query("insert into integration_checks(owner_id,service_key,status,context_hash,detail) values($1,$2,'ready','fixture-context','Fixture isolada de teste')",[owner,key]);
    await authorize();
    let control=(await db.query<any>('select automatic_enabled,test_mode from installation_control')).rows[0];
    assert.equal(control.automatic_enabled,false);assert.equal(control.test_mode,false);
    const claim=()=>db.query<any>('select claim_manual_publication($1,$2,$3,$4,$5) as token',[owner,one.id,'fixture-context',channel,one.updated_at]);
    await assert.rejects(db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,one.id,'fixture-context',channel,'2020-01-01T00:00:00Z']),/alterada/);
    const token=(await claim()).rows[0].token;
    await assert.rejects(claim(),/em envio/);
    await assert.rejects(db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,two.id,'fixture-context',channel,two.updated_at]),/andamento/);
    await db.query("select finish_manual_publication($1,$2,$3,'fixture','provider-fixture')",[owner,one.id,token]);
    assert.equal((await db.query<any>('select count(*)::int as n from publication_history')).rows[0].n,1);
    await assert.rejects(claim(),/publicada/);
    const token2=(await db.query<any>('select claim_manual_publication($1,$2,$3,$4,$5) as token',[owner,two.id,'fixture-context',channel,two.updated_at])).rows[0].token;
    await db.query("select finish_manual_publication($1,$2,$3,'fixture',null,'timeout',true)",[owner,two.id,token2]);
    await assert.rejects(db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,two.id,'fixture-context',channel,two.updated_at]),/incerto/);
    await db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,three.id,'fixture-context',channel,three.updated_at]);
    await db.query("update publication_queue set lease_until=now()-interval '1 minute' where id=$1",[three.id]);
    await db.query('select recover_manual_publications($1)',[owner]);
    await assert.rejects(db.query('select claim_manual_publication($1,$2,$3,$4,$5)',[owner,three.id,'fixture-context',channel,three.updated_at]),/incerto/);
    await db.query("select v1_control($1,'test')",[owner]);
    const policy=(await db.query<any>('select manual_publication_policy($1,$2,$3) as p',[owner,'fixture-context',channel])).rows[0].p;
    assert.equal(policy.live,false);assert.equal(policy.test_mode,true);
    assert.equal((await db.query<any>('select enabled from manual_publication_control')).rows[0].enabled,false);
    const revision=(await db.query<any>('select revision from installation_control')).rows[0].revision;
    await db.query('select authorize_manual_publication($1,$2,$3,$4,true)',[owner,'fixture-context',channel,revision]);
    await db.query("select v1_control($1,'stop')",[owner]);
    const stopped=(await db.query<any>('select manual_publication_policy($1,$2,$3) as p',[owner,'fixture-context',channel])).rows[0].p;
    assert.equal(stopped.live,false);assert.equal(stopped.emergency_stopped,true);
    assert.equal((await db.query<any>('select enabled from manual_publication_control')).rows[0].enabled,false);
  }finally{await db.close();}
});
