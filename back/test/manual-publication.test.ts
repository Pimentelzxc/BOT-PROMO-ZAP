import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manualPublication } from '../src/manual-publication.js';
import { runtimeHash } from '../src/operations/guard.js';
import type { Config } from '../src/config.js';
import request from 'supertest';
import express from 'express';
import { createVorkaChannelRouter } from '../../integrations/evolution-channel/router.js';
import { checkWhatsApp } from '../src/operations/diagnostics.js';

const owner='11111111-1111-4111-8111-111111111111';
const queueId='22222222-2222-4222-8222-222222222222';
const offerId='33333333-3333-4333-8333-333333333333';
const channel='120363000000001@newsletter';
const config:Config={port:3001,origin:'http://localhost:5173',publicBaseUrl:'https://vorka.example',supabaseUrl:'https://fixture.supabase.co',anonKey:'sb_publishable_FIXTURE',serviceRoleKey:'fixture-service-only',adminEmails:['fixture@example.com'],encryptionKey:'d'.repeat(64),trustProxy:false,
  discovery:{workerEnabled:false,feedHosts:[],evolutionUrl:'https://evolution.fixture.example',evolutionKey:'fixture-evolution-key',evolutionInstance:'vorka-promo',channelJid:channel,channelVerified:true,mediaVerified:false,channelAdapter:'vorka-v1'}};
const updatedAt='2026-12-07T00:00:00Z';
const snapshot={offerId,updatedAt,message:'Fixture promocional de teste',channel,context:runtimeHash(config)};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});

test('envio por clique simula sem concessão, histórico ou chamada ao provedor',async(t)=>{
  const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:unknown)=>{
    const url=String(input);calls.push(url);
    if(url.endsWith('/rpc/bind_v1_owner')||url.endsWith('/rpc/recover_manual_publications'))return json(null);
    if(url.endsWith('/rpc/manual_publication_policy'))return json({live:false,test_mode:true,emergency_stopped:false,revision:1});
    if(url.includes('/rest/v1/publication_queue?'))return json([{id:queueId,offer_id:offerId,status:'awaiting_approval',publication_mode:'manual',offers:{id:offerId,updated_at:updatedAt,discovery_id:null}}]);
    throw new Error('Unexpected endpoint');
  });
  const result=await manualPublication(config).send(owner,queueId,snapshot,false);
  assert.equal(result.kind,'simulated');
  assert.ok(!calls.some(url=>url.includes('claim_manual')||url.includes('finish_manual')||url.includes('evolution.fixture')));
});

test('envio supervisionado registra aceite e não repete um resultado incerto',async(t)=>{
  let sends=0;let uncertain=false;let outcome:string|null=null;const finishes:any[]=[];
  t.mock.method(globalThis,'fetch',async(input:unknown,init?:RequestInit)=>{
    const url=String(input);
    if(url.endsWith('/rpc/bind_v1_owner')||url.endsWith('/rpc/recover_manual_publications'))return json(null);
    if(url.endsWith('/rpc/manual_publication_policy'))return json({live:true,test_mode:false,emergency_stopped:false,revision:2});
    if(url.includes('/rest/v1/publication_queue?'))return json([{id:queueId,offer_id:offerId,status:'awaiting_approval',publication_mode:'manual',manual_outcome:outcome,offers:{id:offerId,updated_at:updatedAt,discovery_id:null}}]);
    if(url.endsWith('/rpc/claim_manual_publication'))return json('44444444-4444-4444-8444-444444444444');
    if(url.includes('/instance/connectionState/'))return json({instance:{state:'open'}});
    if(url.includes('/vorka/channel/sendText/')){
      sends++;assert.equal(JSON.parse(String(init?.body)).number,channel);
      if(uncertain)throw new Error('timeout');
      return json({key:{id:'fixture-provider-id',remoteJid:channel}});
    }
    if(url.endsWith('/rpc/finish_manual_publication')){
      const body=JSON.parse(String(init?.body));finishes.push(body);outcome=body.p_uncertain?'uncertain':'accepted';return json(null);
    }
    throw new Error('Unexpected endpoint');
  });
  const service=manualPublication(config);
  assert.equal((await service.send(owner,queueId,snapshot,false)).kind,'accepted');
  assert.equal(finishes[0].p_provider_id,'fixture-provider-id');
  uncertain=true;outcome=null;
  assert.equal((await service.send(owner,queueId,snapshot,false)).kind,'uncertain');
  await assert.rejects(service.send(owner,queueId,snapshot,false),/incerto/);
  assert.equal(sends,2);
  assert.equal(finishes[1].p_uncertain,true);
});

test('origem coletada e alteração do canal não contornam a revisão manual',async(t)=>{
  t.mock.method(globalThis,'fetch',async(input:unknown)=>{
    const url=String(input);
    if(url.includes('/rpc/'))return json(null);
    if(url.includes('/publication_queue?'))return json([{id:queueId,publication_mode:'manual',offers:{id:offerId,updated_at:updatedAt,discovery_id:'source-id'}}]);
    throw new Error('Provider must not be called');
  });
  await assert.rejects(manualPublication(config).send(owner,queueId,snapshot,false),/exclusivo/);
  await assert.rejects(manualPublication(config).send(owner,queueId,{...snapshot,channel:'outro@newsletter'},false),/mudou/);
});

test('adaptador confirma administrador e nunca troca newsletter por grupo ou telefone',async()=>{
  let role='OWNER';let sends=0;
  const socket={
    async newsletterMetadata(type:string,key:string){assert.equal(type,'invite');assert.equal(key,'FixtureInviteToken1234');return{id:channel,viewer_metadata:{role},thread_metadata:{name:{text:'Canal de fixture'}}};},
    async sendMessage(jid:string){sends++;assert.equal(jid,channel);return{key:{id:'fixture-id',remoteJid:jid}};},
  };
  const app=express();app.use(express.json());
  app.use(createVorkaChannelRouter([(req,res,next)=>{if(req.get('apikey')!=='fixture-auth')res.sendStatus(401);else next();}],()=>socket,{instance:'vorka-promo',invite:'FixtureInviteToken1234'}));
  await request(app).post('/resolve/vorka-promo').send({}).expect(401);
  const resolved=await request(app).post('/resolve/vorka-promo').set('apikey','fixture-auth').send({}).expect(200);
  assert.equal(resolved.body.id,channel);assert.equal(sends,0);
  await request(app).post('/sendText/vorka-promo').set('apikey','fixture-auth').send({number:'123@g.us',text:'fixture'}).expect(422);
  assert.equal(sends,0);
  role='SUBSCRIBER';
  await request(app).post('/sendText/vorka-promo').set('apikey','fixture-auth').send({number:channel,text:'fixture'}).expect(422);
  assert.equal(sends,0);
  role='OWNER';
  await request(app).post('/sendText/vorka-promo').set('apikey','fixture-auth').send({number:channel,text:'fixture'}).expect(201);
  assert.equal(sends,1);
  await request(app).post('/resolve/outra-instancia').set('apikey','fixture-auth').send({}).expect(422);
});

test('adaptador consulta a visão da conta quando o convite não informa a função',async()=>{
  const calls:string[]=[];let differentId=false;
  const socket={
    async newsletterMetadata(type:'invite'|'jid'){
      calls.push(type);
      return {id:type==='jid'&&differentId?'120363000000002@newsletter':channel,viewer_metadata:type==='invite'?{mute:'OFF'}:{role:'OWNER'}};
    },
    async sendMessage(){throw new Error('Lookup must not send messages');},
  };
  const app=express();app.use(express.json());
  app.use(createVorkaChannelRouter([],()=>socket,{instance:'vorka-promo',invite:'FixtureInviteToken1234'}));
  const response=await request(app).post('/resolve/vorka-promo').send({}).expect(200);
  assert.equal(response.body.id,channel);assert.deepEqual(calls,['invite','jid']);
  differentId=true;
  const rejected=await request(app).post('/resolve/vorka-promo').send({}).expect(422);
  assert.equal(rejected.body.code,'CHANNEL_ID_CHANGED');
});

test('diagnóstico do adaptador exige o JID esperado e administração, além de conexão aberta',async(t)=>{
  let checkedChannel=channel;let role='OWNER';const calls:string[]=[];
  t.mock.method(globalThis,'fetch',async(input:unknown)=>{
    const url=String(input);calls.push(url);
    if(url.includes('/instance/connectionState/'))return json({instance:{state:'open'}});
    if(url.includes('/vorka/channel/resolve/'))return json({id:checkedChannel,role});
    throw new Error('Diagnostics must not send messages');
  });
  assert.match(await checkWhatsApp(config),/canal confirmado/);
  checkedChannel='120363000000002@newsletter';
  await assert.rejects(checkWhatsApp(config),/não confirmou/);
  checkedChannel=channel;role='SUBSCRIBER';
  await assert.rejects(checkWhatsApp(config),/não confirmou/);
  assert.ok(!calls.some(url=>url.includes('sendText')));
});
