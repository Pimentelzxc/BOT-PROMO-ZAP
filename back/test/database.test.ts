import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// PostgreSQL real em WASM. Apenas o schema Auth é mínimo e exclusivo deste teste.
test('migration, RLS, transações, duplicidade e confirmação manual', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
      insert into auth.users values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');`);
    const migration = await readFile(
      new URL('../../supabase/migrations/202612060001_initial.sql', import.meta.url),
      'utf8',
    );
    await db.exec(migration);
    await db.exec(
      `set role authenticated; set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';`,
    );
    const payload = {
      title: 'Produto para teste transacional',
      marketplace_slug: 'mercado-livre',
      original_url: 'https://loja.example/produto',
      canonical_url: 'https://loja.example/produto',
      affiliate_url: 'https://loja.example/afiliado',
      current_price: 199.9,
      category: 'Games',
    };
    const saved = await db.query<{ id: string }>('select public.save_offer($1::jsonb) as id', [
      JSON.stringify(payload),
    ]);
    const offerId = saved.rows[0].id;
    let queue = (
      await db.query<{ id: string; status: string }>(
        'select id,status from public.publication_queue',
      )
    ).rows[0];
    assert.equal(queue.status, 'awaiting_approval');
    await assert.rejects(
      db.query('select public.save_offer($1::jsonb)', [JSON.stringify(payload)]),
      /duplicate key/,
    );
    const productCount = await db.query<{ count: number }>(
      'select count(*)::int as count from public.products',
    );
    assert.equal(productCount.rows[0].count, 1);
    await assert.rejects(
      db.query(
        `select public.queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
        [queue.id],
      ),
      /Aprove a oferta/,
    );
    // A configuração permite o teste em qualquer hora real do dia.
    await db.exec(
      `insert into public.automation_settings(user_id,start_hour,end_hour) values(auth.uid(),0,24);`,
    );
    await db.query(`select public.queue_action($1,'approve')`, [queue.id]);
    await assert.rejects(
      db.query(
        `select public.queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',false)`,
        [queue.id],
      ),
      /Confirme preço/,
    );
    await db.query(
      `select public.queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
      [queue.id],
    );
    await assert.rejects(
      db.query(
        `select public.queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
        [queue.id],
      ),
      /já concluída/,
    );
    const history = await db.query<{ delivery_mode: string }>(
      'select delivery_mode from publication_history',
    );
    assert.equal(history.rows.length, 1);
    assert.equal(history.rows[0].delivery_mode, 'manual_confirmed');
    await assert.rejects(db.query('select public.delete_offer($1)', [offerId]), /preserve ofertas/);
    const metrics = await db.query<{ data: any }>('select public.dashboard_metrics() as data');
    assert.equal(metrics.rows[0].data.offers, 1);
    assert.equal(metrics.rows[0].data.published_today, 1);
    await db.exec(
      `insert into affiliate_accounts(user_id,marketplace_slug,encrypted_credentials) values(auth.uid(),'mercado-livre','ciphertext-exclusivo-de-teste');`,
    );
    await db.exec(`set request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';`);
    assert.equal((await db.query('select * from public.offers')).rows.length, 0);
    assert.equal((await db.query('select * from public.affiliate_accounts')).rows.length, 0);
    assert.equal(
      (await db.query<{ data: any }>('select public.dashboard_metrics() as data')).rows[0].data
        .offers,
      0,
    );
    await assert.rejects(
      db.query(`select public.queue_action($1,'approve')`, [queue.id]),
      /Item não encontrado/,
    );
    await assert.rejects(
      db.query(
        `insert into products(user_id,marketplace_slug,canonical_url,title) values('11111111-1111-4111-8111-111111111111','amazon','https://x.example','Intrusão')`,
      ),
      /row-level security/,
    );
    await assert.rejects(db.exec('select public.prune_old_records()'), /permission denied/);
    await db.exec(`reset role;`);
    const token = (
      await db.query<{ tracking_token: string }>('select tracking_token from offers where id=$1', [
        offerId,
      ])
    ).rows[0].tracking_token;
    await db.exec('set role anon;');
    assert.equal(
      (await db.query<{ url: string }>('select resolve_tracking($1) as url', [token])).rows[0].url,
      payload.affiliate_url,
    );
    await assert.rejects(db.query('select * from offers'), /permission denied/);
    await db.exec(
      `reset role; set role authenticated; set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';`,
    );
    assert.equal(
      (await db.query<{ data: any }>('select dashboard_metrics() as data')).rows[0].data.clicks,
      1,
    );
    // Template padrão único e falha em uma alteração não apagam o padrão anterior.
    await db.query(
      `select save_template(null,'Vorka','{{title}} {{current_price}} {{link}}',true)`,
    );
    await assert.rejects(
      db.query(
        `select save_template('33333333-3333-4333-8333-333333333333','Outro','{{title}} {{current_price}} {{link}}',true)`,
      ),
      /não encontrado/,
    );
    assert.equal(
      (await db.query('select * from message_templates where is_default')).rows.length,
      1,
    );
    const anotherPayload = {
      ...payload,
      original_url: 'https://loja.example/segundo',
      canonical_url: 'https://loja.example/segundo',
    };
    const anotherId = (
      await db.query<{ id: string }>('select save_offer($1::jsonb) as id', [
        JSON.stringify(anotherPayload),
      ])
    ).rows[0].id;
    const anotherQueue = (
      await db.query<{ id: string }>('select id from publication_queue where offer_id=$1', [
        anotherId,
      ])
    ).rows[0].id;
    await db.query(`select queue_action($1,'reschedule',now()+interval '1 hour')`, [anotherQueue]);
    await db.query(`select queue_action($1,'approve')`, [anotherQueue]);
    assert.equal(
      (
        await db.query<{ status: string }>('select status from publication_queue where id=$1', [
          anotherQueue,
        ])
      ).rows[0].status,
      'scheduled',
    );
    await assert.rejects(
      db.query(
        `select queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
        [anotherQueue],
      ),
      /aguarde o horário/,
    );
    await db.query(`select queue_action($1,'release_now')`, [anotherQueue]);
    await assert.rejects(
      db.query(
        `select queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true,'2020-01-01T00:00:00Z')`,
        [anotherQueue],
      ),
      /Oferta alterada/,
    );
    await assert.rejects(
      db.query(
        `select queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
        [anotherQueue],
      ),
      /intervalo entre publicações/,
    );
    await db.exec('update automation_settings set daily_limit=1;');
    await assert.rejects(
      db.query(
        `select queue_action($1,'confirm_manual',null,'Mensagem publicada manualmente',true)`,
        [anotherQueue],
      ),
      /Limite diário/,
    );
    await db.exec('update automation_settings set daily_limit=20;');
    await db.query(`select queue_action($1,'cancel')`, [anotherQueue]);
    await db.query('select delete_offer($1)', [anotherId]);
    assert.equal((await db.query('select * from products')).rows.length, 1);
    // Retenção executada por papel autorizado remove registros antigos, preservando ofertas publicadas.
    await db.exec(
      `reset role; update activity_logs set created_at=now()-interval '40 days'; select prune_old_records();`,
    );
    assert.equal((await db.query('select * from activity_logs')).rows.length, 0);
    assert.equal((await db.query('select * from offers')).rows.length, 1);
  } finally {
    await db.close();
  }
});
