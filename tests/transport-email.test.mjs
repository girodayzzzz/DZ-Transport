import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/transport-email-jobs.js';

const env={
 DZ_TRANSPORT_EMAIL_ENABLED:'true',DZ_TRANSPORT_EMAIL_JOB_TOKEN:'a'.repeat(32),
 SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'fixture',
 RESEND_API_KEY:'fixture',DZ_TRANSPORT_EMAIL_FROM:'DZ Transport <mail@example.invalid>'
};
const request=(origin='https://dz-transport.eu',token=env.DZ_TRANSPORT_EMAIL_JOB_TOKEN)=>new Request(
 origin+'/api/transport-email-jobs',{method:'POST',headers:{Authorization:'Bearer '+token}}
);

test('disabled, cross-origin and unauthenticated email jobs perform no upstream request',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected outbound call'));
 for(const [req,settings] of [[request(),{...env,DZ_TRANSPORT_EMAIL_ENABLED:'false'}],
  [request('https://preview.example.invalid'),env],[request('https://dz-transport.eu','invalid'),env]]) {
  assert.equal((await onRequestPost({request:req,env:settings})).status,404);
 }
});

for(const accepted of [true,false]) test('email dispatch uses the queue lease and an idempotency key, accepted='+accepted,async t=>{
 let claimed=false;
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const body=JSON.parse(options.body);
  calls.push({url,headers:options.headers,body});
  if(url.endsWith('/claim_transport_email')) {
   if(claimed) return Response.json([]);
   claimed=true;
   return Response.json([{id:'job',lease_id:'lease',event:'message',email:'fixture@example.invalid',portal:'carrier'}]);
  }
  if(url==='https://api.resend.com/emails') return Response.json({}, {status:accepted?200:503});
  return Response.json(null);
 });
 assert.equal((await onRequestPost({request:request(),env})).status,accepted?204:503);
 const mail=calls[1];
 assert.equal(mail.headers['Idempotency-Key'],'dz-alert/job');
 assert.deepEqual(mail.body.to,['fixture@example.invalid']);
 assert.match(mail.body.text,/https:\/\/dz-transport\.eu\/portal-prevozniki\//);
 assert.equal(mail.body.text.includes('fixture@example.invalid'),false);
 assert.deepEqual(calls[2].body,{p_id:'job',p_lease:'lease',p_sent:accepted});
});
