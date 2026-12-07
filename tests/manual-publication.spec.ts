import {test,expect} from '@playwright/test';

for (const withPhoto of [false, true]) {
test(`oferta cadastrada ${withPhoto ? 'com foto' : 'sem foto'} publica pelo botão e modo de teste não marca como publicada`,async({page})=>{
  const user={id:'11111111-1111-4111-8111-111111111111',email:'fixture@example.com',aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-07T00:00:00Z'};
  const token='e30.'+Buffer.from(JSON.stringify({sub:user.id,exp:2208988800,role:'authenticated'})).toString('base64url')+'.test';
  await page.addInitScript(session=>localStorage.setItem('sb-mockproject-auth-token',JSON.stringify(session)),{access_token:token,refresh_token:'fixture-only',expires_at:2208988800,expires_in:3600,token_type:'bearer',user});
  await page.route('https://mockproject.supabase.co/**',route=>route.abort());
  await page.route('**/api/config',route=>route.fulfill({json:{configured:true,supabaseUrl:'https://mockproject.supabase.co',supabaseAnonKey:'sb_publishable_FIXTURE_ONLY'}}));
  const photoUrl = withPhoto ? 'https://images.fixture.example/photo.png' : null;
  await page.route('https://images.fixture.example/**', route => route.fulfill({body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=', 'base64'), contentType: 'image/png'}));
  const queue:any={id:'22222222-2222-4222-8222-222222222222',status:'awaiting_approval',publication_mode:'manual',attempts:0,last_error:null,scheduled_at:null,publication_history:null,
    offers:{id:'33333333-3333-4333-8333-333333333333',title:'Oferta exclusiva de teste',marketplace_slug:'amazon',current_price:99.9,image_url:photoUrl,discovery_id:null}};
  const state={available:true,configured:true,live:false,test_mode:true,revision:1,channel:'120363000000001@newsletter',instance:'vorka-promo',media_supported:true};
  const posts:any[]=[];
  await page.route('**/api/whatsapp/manual',route=>route.fulfill({json:state}));
  await page.route('**/api/queue?*',route=>route.fulfill({json:{items:[queue],total:1,page:1}}));
  await page.route('**/api/offers/*/message',route=>route.fulfill({json:{message:'Texto exclusivo de teste',proof:'fixture-proof',image_url:photoUrl,click_publish_eligible:true,channel:state.channel}}));
  await page.route('**/api/queue/*/publish',route=>{
    const body=route.request().postDataJSON();posts.push(body);
    if(body.dry_run)return route.fulfill({json:{kind:'simulated',message:'Simulação concluída. Nenhuma mensagem enviada.'}});
    queue.status='published';queue.publication_history={delivery_mode:'provider_accepted'};
    return route.fulfill({json:{kind:'accepted',message:'Provedor aceitou o texto.'}});
  });
  await page.goto('/#queue');
  await page.getByRole('button',{name:'Publicar',exact:true}).click();
  if (withPhoto) {
    await expect(page.getByRole('img', {name:'Foto que será publicada no canal'})).toBeVisible();
    await expect(page.getByRole('checkbox', {name:'Enviar foto junto, com o texto na legenda.'})).toBeChecked();
  }
  await page.getByRole('checkbox',{name:'Revisei o preço, a disponibilidade, o link de afiliado e o canal acima.'}).check();
  await page.getByRole('button',{name:'Simular publicação — sem envio',exact:true}).click();
  expect(posts[0]).toEqual({proof:'fixture-proof',verified:true,dry_run:true,include_image:withPhoto});
  expect(queue.status).toBe('awaiting_approval');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'Fechar',exact:true}).click();
  state.live=true;state.test_mode=false;
  await page.reload();
  await page.getByRole('button',{name:'Publicar',exact:true}).click();
  await page.getByRole('checkbox',{name:'Revisei o preço, a disponibilidade, o link de afiliado e o canal acima.'}).check();
  await page.getByRole('button',{name:'Publicar no canal',exact:true}).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByText('Aceita pelo provedor',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Publicar',exact:true})).toHaveCount(0);
  expect(posts[1]).toEqual({proof:'fixture-proof',verified:true,dry_run:false,include_image:withPhoto});
});
}
