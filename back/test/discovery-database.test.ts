import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { candidateSchema } from '../src/discovery/domain.js';

test('migration aditiva preserva o MVP e impede promoção automática de scraping', async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;insert into auth.users values('${owner}'),('22222222-2222-4222-8222-222222222222');`,
    );
    for (const name of ['202612060001_initial.sql', '202612060002_discovery.sql'])
      await db.exec(
        await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8'),
      );
    await db.exec(
      `set role authenticated;set request.jwt.claim.sub='${owner}';insert into automation_settings(user_id,start_hour,end_hour) values(auth.uid(),0,24);insert into store_settings(user_id,store_slug,mode,collection_authorized,authorization_note,collection_enabled) values(auth.uid(),'kabum','scraping',true,'Autorização de teste',true);`,
    );
    await assert.rejects(
      db.exec(`update store_settings set auto_publish_enabled=true where store_slug='kabum'`),
      /check constraint/,
    );
    const product = candidateSchema.parse({
      title: 'Produto de teste',
      original_url: 'https://www.kabum.com.br/produto/123',
      current_price: 1000,
      store_reference_price: 2000,
      available: true,
    });
    const record = async (items: any[], store = 'kabum', source = 'scraping') =>
      (
        await db.query<{ data: any[] }>('select record_discoveries($1,$2,$3::jsonb) as data', [
          store,
          source,
          JSON.stringify(items.map((item) => ({ ...item, canonical_url: item.original_url }))),
        ])
      ).rows[0].data;
    let row = (await record([product]))[0];
    const id = row.id;
    assert.equal(row.discount_pct, null);
    assert.equal(row.reference_price, null);
    await db.query(
      `update price_observations set observed_at=now()-interval '2 days' where discovered_offer_id=$1`,
      [id],
    );
    await db.query(
      `insert into price_observations(user_id,discovered_offer_id,price,price_basis,observed_at) values(auth.uid(),$1,1100,'standard',now()-interval '1 day')`,
      [id],
    );
    row = (await record([{ ...product, current_price: 900 }]))[0];
    assert.equal(Number(row.reference_price), 1050);
    assert.equal(Number(row.discount_pct), 14);
    assert.equal(Number(row.previous_price), 1000);
    const count = async () =>
      Number(
        (
          await db.query<{ n: number }>(
            'select count(*) as n from price_observations where discovered_offer_id=$1',
            [id],
          )
        ).rows[0].n,
      );
    assert.equal(await count(), 3);
    await record([{ ...product, current_price: 901 }]);
    assert.equal(await count(), 3);
    await record([{ ...product, current_price: 905 }]);
    assert.equal(await count(), 4);
    await db.query(`select review_discovery($1,$2::jsonb)`, [
      id,
      JSON.stringify({ affiliate_url: 'https://www.kabum.com.br/afiliado-test', favorite: true }),
    ]);
    await assert.rejects(db.query('select enqueue_discovered($1,true)', [id]), /não autorizam/);
    const queue = (
      await db.query<{ id: string }>('select enqueue_discovered($1,false) as id', [id])
    ).rows[0].id;
    await assert.rejects(
      db.query(`update publication_queue set publication_mode='automatic' where id=$1`, [queue]),
      /nunca entram/,
    );
    await assert.rejects(
      db.query(`update discovered_offers set source_kind='official_api' where id=$1`, [id]),
      /imutável/,
    );
    await assert.rejects(
      db.query(`select claim_auto_publication($1)`, [queue]),
      /permission denied/,
    );
    const lease = (await db.query<{ id: string }>(`select begin_collection('kabum') as id`)).rows[0]
      .id;
    assert.ok(lease);
    await assert.rejects(db.query(`select begin_collection('kabum')`), /em andamento/);
    await db.exec(`set request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';`);
    assert.equal((await db.query('select * from discovery_catalog')).rows.length, 0);
    assert.equal((await db.query('select * from price_observations')).rows.length, 0);
    await assert.rejects(db.query('select discovery_owner($1)', [owner]), /inválido/);
    await db.exec(
      `set request.jwt.claim.sub='${owner}';insert into store_settings(user_id,store_slug,mode,collection_enabled,collection_authorized,authorization_note,auto_publish_enabled) values(auth.uid(),'amazon','official_api',true,true,'Autorização API teste',true);`,
    );
    const official = candidateSchema.parse({
      title: 'Produto oficial teste',
      external_id: 'B012345678',
      original_url: 'https://www.amazon.com.br/dp/B012345678',
      current_price: 99,
      affiliate_url: 'https://www.amazon.com.br/dp/B012345678?tag=teste-20',
      affiliate_verified: true,
      available: true,
    });
    const apiRow = (await record([official], 'amazon', 'official_api'))[0];
    const autoQueue = (
      await db.query<{ id: string }>('select enqueue_discovered($1,true) as id', [apiRow.id])
    ).rows[0].id;
    // Uma edição pelo fluxo anterior revoga a modalidade automática sem perder procedência.
    const legacyOffer = (
      await db.query<{ id: string }>('select id from offers where discovery_id=$1', [apiRow.id])
    ).rows[0].id;
    await db.query(`select save_offer($1::jsonb,$2)`, [
      JSON.stringify({
        ...official,
        marketplace_slug: 'amazon',
        category: 'Ofertas variadas',
        canonical_url: official.original_url,
      }),
      legacyOffer,
    ]);
    assert.equal(
      (
        await db.query<{ publication_mode: string }>(
          'select publication_mode from publication_queue where id=$1',
          [autoQueue],
        )
      ).rows[0].publication_mode,
      'manual',
    );
    await db.query(
      `update publication_queue set publication_mode='automatic',status='pending' where id=$1`,
      [autoQueue],
    );
    await db.exec(`reset role;set role service_role;set request.jwt.claim.sub='';`);
    const claim = (
      await db.query<{ token: string }>('select claim_auto_publication($1) as token', [autoQueue])
    ).rows[0].token;
    assert.ok(claim);
    await db.query(
      `select finish_auto_publication($1,$2,'Mensagem de teste aceita pelo provedor','provider-id-teste')`,
      [autoQueue, claim],
    );
    assert.equal(
      (
        await db.query<{ status: string }>('select status from publication_queue where id=$1', [
          autoQueue,
        ])
      ).rows[0].status,
      'published',
    );
    assert.equal(
      (
        await db.query<{ delivery_mode: string }>(
          'select delivery_mode from publication_history where queue_id=$1',
          [autoQueue],
        )
      ).rows[0].delivery_mode,
      'provider_accepted',
    );
    assert.equal(
      (await db.query<{ token: string }>('select claim_auto_publication($1) as token', [autoQueue]))
        .rows[0].token,
      null,
    );
    assert.equal(
      Number(
        (await db.query<{ n: number }>('select count(*) as n from all_publications')).rows[0].n,
      ),
      1,
    );
    await db.exec(`update publication_history set published_at=now()-interval '20 minutes';`);
    const uncertainProduct = {
      ...official,
      external_id: 'B098765432',
      original_url: 'https://www.amazon.com.br/dp/B098765432',
      canonical_url: 'https://www.amazon.com.br/dp/B098765432',
      affiliate_url: 'https://www.amazon.com.br/dp/B098765432?tag=teste-20',
    };
    const uncertain = (
      await db.query<{ data: any[] }>(
        `select record_discoveries('amazon','official_api',$1::jsonb,$2) as data`,
        [JSON.stringify([uncertainProduct]), owner],
      )
    ).rows[0].data[0];
    const uncertainQueue = (
      await db.query<{ id: string }>(`select enqueue_discovered($1,true,$2) as id`, [
        uncertain.id,
        owner,
      ])
    ).rows[0].id;
    const uncertainClaim = (
      await db.query<{ token: string }>(`select claim_auto_publication($1) as token`, [
        uncertainQueue,
      ])
    ).rows[0].token;
    assert.ok(uncertainClaim);
    await db.query(
      `select finish_auto_publication($1,$2,'Envio exclusivamente de teste',null,'Timeout de teste',true)`,
      [uncertainQueue, uncertainClaim],
    );
    const ambiguous = (
      await db.query<{ status: string; publication_mode: string; next_attempt_at: string | null }>(
        `select status,publication_mode,next_attempt_at from publication_queue where id=$1`,
        [uncertainQueue],
      )
    ).rows[0];
    assert.equal(ambiguous.status, 'awaiting_approval');
    assert.equal(ambiguous.publication_mode, 'manual');
    assert.equal(ambiguous.next_attempt_at, null);
    assert.equal(
      (await db.query(`select * from publication_history where queue_id=$1`, [uncertainQueue])).rows
        .length,
      0,
    );
  } finally {
    await db.close();
  }
});
