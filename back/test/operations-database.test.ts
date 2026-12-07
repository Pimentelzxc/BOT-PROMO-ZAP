import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
test('V1: dono único, teste inicial, autorização validada, configuração alterada e parada persistente', async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;insert into auth.users values('${owner}'),('${other}');`,
    );
    for (const name of [
      '202612060001_initial.sql',
      '202612060002_discovery.sql',
      '202612060003_radar.sql',
      '202612060004_v1_operations.sql',
    ])
      await db.exec(
        await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8'),
      );
    await db.exec('set role service_role');
    await db.query('select bind_v1_owner($1)', [owner]);
    await assert.rejects(db.query('select bind_v1_owner($1)', [other]), /outro administrador/);
    let policy = (await db.query<any>('select v1_policy($1,$2) as data', [owner, 'runtime-test']))
      .rows[0].data;
    assert.equal(policy.live, false);
    assert.equal(policy.test_mode, true);
    await db.query(
      "insert into store_settings(user_id,store_slug,mode,collection_enabled,collection_authorized,authorization_note,auto_publish_enabled) values($1,'amazon','official_api',true,true,'Teste isolado autorizado',true)",
      [owner],
    );
    const hash = (
      await db.query<any>(
        "select v1_store_hash(s) as hash from store_settings s where store_slug='amazon'",
      )
    ).rows[0].hash;
    const sample = {
      title: 'Fixture exclusiva V1',
      original_url: 'https://www.amazon.com.br/dp/B000TEST16',
      canonical_url: 'https://www.amazon.com.br/dp/B000TEST16',
      current_price: 100,
      available: true,
      affiliate_url: 'https://www.amazon.com.br/dp/B000TEST16?tag=fixture-20',
      affiliate_verified: true,
    };
    const source = (
      await db.query<any>(
        "select record_discoveries('amazon','official_api',$1::jsonb,$2) as items",
        [JSON.stringify([sample]), owner],
      )
    ).rows[0].items[0];
    const queue = (
      await db.query<any>('select enqueue_discovered($1,true,$2) as id', [source.id, owner])
    ).rows[0].id;
    assert.equal(
      (await db.query<any>('select claim_auto_publication($1) as token', [queue])).rows[0].token,
      null,
    );
    const authorize = () =>
      db.query("select v1_control($1,'authorize','runtime-test',$2::jsonb,true,1)", [
        owner,
        JSON.stringify({ amazon: hash }),
      ]);
    await assert.rejects(authorize(), /Valide Supabase/);
    for (const [key, context] of [
      ['supabase', 'runtime-test'],
      ['whatsapp', 'runtime-test'],
      ['amazon', hash],
    ])
      await db.query(
        "insert into integration_checks(owner_id,service_key,status,detail,context_hash) values($1,$2,'ready','Fixture isolada',$3)",
        [owner, key, context],
      );
    await assert.rejects(authorize(), /Teste completo/);
    await db.query(
      "insert into automation_test_runs(owner_id,store_slug,status,steps,finished_at) values($1,'amazon','passed',$2::jsonb,now())",
      [
        owner,
        JSON.stringify([
          { key: 'configuration', context_hash: 'runtime-test', store_hash: hash, store: 'amazon' },
        ]),
      ],
    );
    await authorize();
    policy = (await db.query<any>("select v1_policy($1,'runtime-test','amazon') as data", [owner]))
      .rows[0].data;
    assert.equal(policy.live, true);
    assert.equal(
      (await db.query<any>("select v1_policy($1,'changed-runtime','amazon') as data", [owner]))
        .rows[0].data.live,
      false,
    );
    await db.query("update store_settings set keywords=array['alterado'] where user_id=$1", [
      owner,
    ]);
    assert.equal(
      (await db.query<any>("select v1_policy($1,'runtime-test','amazon') as data", [owner])).rows[0]
        .data.live,
      false,
    );
    await db.query("select v1_control($1,'stop')", [owner]);
    policy = (await db.query<any>("select v1_policy($1,'runtime-test') as data", [owner])).rows[0]
      .data;
    assert.equal(policy.emergency_stopped, true);
    assert.equal(policy.live, false);
    assert.equal(policy.test_mode, true);
    assert.equal(
      (await db.query<any>('select status from publication_queue where id=$1', [queue])).rows[0]
        .status,
      'awaiting_approval',
    );
    assert.equal(
      (await db.query<any>('select claim_auto_publication($1) as token', [queue])).rows[0].token,
      null,
    );
    await assert.rejects(authorize(), /Estado alterado/);
    const token = (
      await db.query<any>("select claim_integration_probe($1,'amazon','new') as token", [owner])
    ).rows[0].token;
    // A recent diagnostic cannot be spammed, including while its lease is active.
    assert.equal(token, null);
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${owner}';`);
    assert.equal((await db.query('select * from installation_control')).rows.length, 1);
    await assert.rejects(
      db.query('update installation_control set automatic_enabled=true'),
      /permission/,
    );
    await assert.rejects(db.query("select v1_control($1,'authorize')", [owner]), /permission/);
    await assert.rejects(
      db.query('select * from vorka_private.claim_auto_publication($1)', [owner]),
      /permission/,
    );
    await db.exec(`set request.jwt.claim.sub='${other}';`);
    for (const table of [
      'installation_control',
      'integration_checks',
      'automation_test_runs',
      'integration_activity',
    ])
      assert.equal((await db.query(`select * from ${table}`)).rows.length, 0);
  } catch (error) {
    if (error && typeof error === 'object' && 'query' in error) delete (error as any).query;
    throw error;
  } finally {
    await db.close();
  }
});
