import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
test('Radar: migrations, agregações idempotentes, alertas por transição, RLS e trava de publicação', async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(
      `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon,service_role;grant execute on function auth.uid() to authenticated,anon,service_role;insert into auth.users values('${owner}'),('22222222-2222-4222-8222-222222222222');`,
    );
    for (const name of [
      '202612060001_initial.sql',
      '202612060002_discovery.sql',
      '202612060003_radar.sql',
    ])
      await db.exec(
        await readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8'),
      );
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${owner}';`);
    const payload = {
      name: 'RTX 5060 Ti 16GB',
      keywords: ['RTX 5060 Ti'],
      required_specs: ['16GB'],
      negative_keywords: ['8GB'],
      brand: '',
      model: 'RTX 5060 Ti',
      category: 'Hardware',
      target_price: 2300,
      min_discount: 0,
      stores: ['pichau'],
      frequency_minutes: 30,
      condition: 'new',
      priority: 'high',
      active: true,
      auto_publish_enabled: false,
    };
    const monitor = (
      await db.query<{ id: string }>('select save_radar_monitor($1::jsonb) as id', [
        JSON.stringify(payload),
      ])
    ).rows[0].id;
    assert.equal((await db.query('select * from radar_keywords')).rows.length, 3);
    const item = {
      title: 'RTX 5060 Ti 16GB',
      current_price: 2200,
      price_basis: 'cash',
      payment_method: 'cash',
      item_condition: 'new',
      original_url: 'https://www.pichau.com.br/produto',
      canonical_url: 'https://www.pichau.com.br/produto',
      category: 'Hardware',
      affiliate_url: 'https://www.pichau.com.br/afiliado',
      affiliate_verified: false,
      radar_managed: true,
    };
    const offer = (
      await db.query<{ data: any[] }>(
        `select record_discoveries('pichau','manual',$1::jsonb) as data`,
        [JSON.stringify([item])],
      )
    ).rows[0].data[0];
    assert.equal(offer.item_condition, 'new');
    assert.equal(offer.payment_method, 'cash');
    assert.equal(offer.radar_managed, true);
    const evaluation = {
      discovered_offer_id: offer.id,
      compatible: true,
      identity_key: 'store:pichau:produto',
      identity_method: 'store_listing',
      identity_confidence: 'limited',
      score: 60,
      score_details: {},
      score_factors: { target: 1, availability: 1, compatibility: 1, freshness: 1 },
      reference_price: null,
      verified_discount: null,
      history_confidence: 'limited_history',
      history_samples: 0,
      alert_state: {
        target_hit: true,
        historical_low: false,
        significant_drop: false,
        back_in_stock: true,
        coupon_found: false,
        expiring: false,
      },
    };
    await db.query('select save_radar_evaluations($1,1,$2::jsonb)', [
      monitor,
      JSON.stringify([evaluation]),
    ]);
    await db.query('select save_radar_evaluations($1,1,$2::jsonb)', [
      monitor,
      JSON.stringify([evaluation]),
    ]);
    assert.equal((await db.query('select * from radar_alerts')).rows.length, 1);
    assert.equal((await db.query('select * from price_history')).rows.length, 1);
    assert.equal(
      (await db.query<{ n: number }>('select sample_count as n from price_daily_summary')).rows[0]
        .n,
      1,
    );
    await db.query(
      "update discovered_offers set last_checked_at=last_checked_at+interval '1 second' where id=$1",
      [offer.id],
    );
    await db.query('select save_radar_evaluations($1,1,$2::jsonb)', [
      monitor,
      JSON.stringify([evaluation]),
    ]);
    assert.equal((await db.query('select * from price_history')).rows.length, 1);
    assert.equal(
      (await db.query<{ n: number }>('select sample_count as n from price_daily_summary')).rows[0]
        .n,
      2,
    );
    assert.equal((await db.query('select * from radar_alerts')).rows.length, 1);
    const queue = (
      await db.query<{ id: string }>('select enqueue_discovered($1,false) as id', [offer.id])
    ).rows[0].id;
    await assert.rejects(
      db.query(`update publication_queue set publication_mode='automatic' where id=$1`, [queue]),
      /nunca entram/,
    );
    await db.query(`select log_radar_collection($1,'pichau','blocked','Autorização ausente')`, [
      monitor,
    ]);
    await db.query(`select log_radar_collection($1,'pichau','blocked','Autorização ausente')`, [
      monitor,
    ]);
    assert.equal(
      (await db.query(`select * from radar_alerts where kind='collection_failure'`)).rows.length,
      1,
    );
    // Same URL, different payment/variant: independent history rather than a false price drop.
    const match = (await db.query<{ id: string }>('select id from radar_matches')).rows[0].id;
    const currentKey = (
      await db.query<{ key: string }>('select history_key as key from radar_results')
    ).rows[0].key;
    const chart = (await db.query<{ data: any }>('select radar_chart($1,30) as data', [match]))
      .rows[0].data;
    assert.equal(chart.series.length, 1);
    assert.equal(chart.stats[0].samples, 2);
    await db.query(
      "update discovered_offers set payment_method='pix',last_checked_at=last_checked_at+interval '1 second' where id=$1",
      [offer.id],
    );
    await db.query('select radar_snapshot($1)', [offer.id]);
    assert.equal((await db.query('select * from price_daily_summary')).rows.length, 2);
    await db.query(
      "update discovered_offers set title='RTX 5060 Ti 8GB',last_checked_at=last_checked_at+interval '1 second' where id=$1",
      [offer.id],
    );
    await db.query('select radar_snapshot($1)', [offer.id]);
    assert.equal((await db.query('select * from price_daily_summary')).rows.length, 3);
    const changed = (
      await db.query<{ key: string }>(
        'select radar_history_key(d) as key from discovered_offers d where id=$1',
        [offer.id],
      )
    ).rows[0].key;
    assert.notEqual(changed, currentKey);
    const oldVersion = (
      await db.query<{ data: any }>('select radar_chart($1,30,$2,false) as data', [
        match,
        currentKey,
      ])
    ).rows[0].data;
    assert.equal(oldVersion.series.length, 1);
    assert.equal(oldVersion.stats[0].latest_price, 2200);
    // Identity/payment equivalent rows compare across stores, not across payment modes.
    await db.query(
      "update discovered_offers set title='RTX 5060 Ti 16GB',payment_method='cash',available=true,last_checked_at=now() where id=$1",
      [offer.id],
    );
    await db.query('select save_radar_monitor($1::jsonb,$2)', [
      JSON.stringify({ ...payload, stores: ['pichau', 'kabum'] }),
      monitor,
    ]);
    const peer = (
      await db.query<{ data: any[] }>(
        "select record_discoveries('kabum','manual',$1::jsonb) as data",
        [
          JSON.stringify([
            {
              ...item,
              title: 'RTX 5060 Ti 16GB',
              current_price: 2400,
              available: true,
              original_url: 'https://www.kabum.com.br/produto/123',
              canonical_url: 'https://www.kabum.com.br/produto/123',
            },
          ]),
        ],
      )
    ).rows[0].data[0];
    const shared = {
      ...evaluation,
      identity_key: 'mpn:test:gpu16',
      identity_method: 'brand_mpn',
      identity_confidence: 'high',
    };
    await db.query('select save_radar_evaluations($1,2,$2::jsonb)', [
      monitor,
      JSON.stringify([
        { ...shared, discovered_offer_id: offer.id },
        { ...shared, discovered_offer_id: peer.id },
      ]),
    ]);
    const compared = (
      await db.query<any>(
        'select comparable_min_price,cross_store_comparable from radar_comparison order by current_price',
      )
    ).rows;
    assert.equal(compared.length, 2);
    assert.equal(Number(compared[0].comparable_min_price), 2200);
    assert.equal(compared[1].cross_store_comparable, true);
    await db.query(
      "update discovered_offers set payment_method='pix',last_checked_at=now()+interval '1 second' where id=$1",
      [peer.id],
    );
    await db.query('select save_radar_evaluations($1,2,$2::jsonb)', [
      monitor,
      JSON.stringify([{ ...shared, discovered_offer_id: peer.id }]),
    ]);
    assert.ok(
      (await db.query<any>('select cross_store_comparable from radar_comparison')).rows.every(
        (row) => !row.cross_store_comparable,
      ),
    );
    await assert.rejects(
      db.query('insert into radar_settings(user_id,weights) values($1,$2::jsonb)', [
        owner,
        JSON.stringify({ history: 100 }),
      ]),
      /constraint/,
    );
    // Ordinary authenticated users cannot invoke service-only maintenance/publication gates.
    await assert.rejects(db.query('select prune_radar_records()'), /permission/);
    await assert.rejects(db.query('select radar_publication_ready($1)', [queue]), /permission/);
    // A managed API offer cannot bypass the Radar via the legacy queue function.
    await db.query(
      "insert into store_settings(user_id,store_slug,mode,collection_enabled,collection_authorized,authorization_note,auto_publish_enabled) values($1,'amazon','official_api',true,true,'Autorizacao exclusiva de teste',true)",
      [owner],
    );
    await db.query('select save_radar_monitor($1::jsonb,$2)', [
      JSON.stringify({ ...payload, stores: ['amazon'], auto_publish_enabled: true }),
      monitor,
    ]);
    await db.query(
      'insert into radar_settings(user_id,auto_publication_enabled,min_publication_score) values($1,true,0)',
      [owner],
    );
    const apiItem = {
      ...item,
      available: true,
      affiliate_verified: true,
      original_url: 'https://www.amazon.com.br/dp/B000TEST16',
      canonical_url: 'https://www.amazon.com.br/dp/B000TEST16',
      affiliate_url: 'https://www.amazon.com.br/dp/B000TEST16?tag=teste-20',
    };
    const official = (
      await db.query<{ data: any[] }>(
        "select record_discoveries('amazon','official_api',$1::jsonb) as data",
        [JSON.stringify([apiItem])],
      )
    ).rows[0].data[0];
    await assert.rejects(db.query('select enqueue_discovered($1,true)', [official.id]), /Radar/);
    await db.query('select save_radar_evaluations($1,3,$2::jsonb)', [
      monitor,
      JSON.stringify([{ ...shared, discovered_offer_id: official.id }]),
    ]);
    const officialMatch = (
      await db.query<{ id: string }>('select id from radar_matches where discovered_offer_id=$1', [
        official.id,
      ])
    ).rows[0].id;
    const autoQueue = (
      await db.query<{ id: string }>('select enqueue_radar_match($1) as id', [officialMatch])
    ).rows[0].id;
    assert.ok(autoQueue);
    assert.equal(
      (
        await db.query<any>('select publication_mode from publication_queue where id=$1', [
          autoQueue,
        ])
      ).rows[0].publication_mode,
      'automatic',
    );
    await db.exec('set role service_role');
    assert.equal(
      (await db.query<any>('select radar_publication_ready($1) as ready', [autoQueue])).rows[0]
        .ready,
      true,
    );
    await db.query('update radar_settings set min_publication_score=100 where user_id=$1', [owner]);
    assert.equal(
      (await db.query<any>('select radar_publication_ready($1) as ready', [autoQueue])).rows[0]
        .ready,
      false,
    );
    await db.exec(
      "update price_history set observed_at=now()-interval '200 days';update price_daily_summary set day=day-200;update collector_logs set created_at=now()-interval '200 days';update radar_alerts set created_at=now()-interval '200 days';select prune_radar_records();",
    );
    for (const table of ['price_history', 'price_daily_summary', 'collector_logs', 'radar_alerts'])
      assert.equal((await db.query(`select * from ${table}`)).rows.length, 0, table);
    await db.exec('set role authenticated');
    await db.exec(`set request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';`);
    for (const table of [
      'radar_monitors',
      'radar_keywords',
      'radar_results',
      'price_history',
      'price_daily_summary',
      'radar_alerts',
      'collector_logs',
    ])
      assert.equal((await db.query(`select * from ${table}`)).rows.length, 0, table);
    await assert.rejects(db.query('select radar_snapshot($1,$2)', [offer.id, owner]), /inválido/);
  } catch (error) {
    if (error && typeof error === 'object' && 'query' in error) delete (error as any).query;
    throw error;
  } finally {
    await db.close();
  }
});
