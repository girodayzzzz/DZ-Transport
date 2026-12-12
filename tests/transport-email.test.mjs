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

test('rejected dispatches report only the reason in private logs and return an empty 404',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected outbound call'));
 const warning=t.mock.method(console,'warn',()=>{});
 const noAuthorization=new Request('https://dz-transport.eu/api/transport-email-jobs',{method:'POST'});
 for(const [req,settings,reason] of [
  [request(),{...env,DZ_TRANSPORT_EMAIL_ENABLED:'false'},'email_disabled'],
  [request('https://preview.example.invalid'),env,'unexpected_origin'],
  [request(),{...env,DZ_TRANSPORT_EMAIL_JOB_TOKEN:''},'job_token_missing_or_invalid'],
  [noAuthorization,env,'authorization_header_missing_or_invalid'],
  [request('https://dz-transport.eu','invalid'),env,'job_token_mismatch']
 ]) {
  const response=await onRequestPost({request:req,env:settings});
  assert.equal(response.status,404);
  assert.equal(await response.text(),'');
  assert.deepEqual(warning.mock.calls.at(-1).arguments,['Transport email dispatch rejected',reason]);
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
  if(url.endsWith('/claim_transport_journey_email')) return Response.json([]);
  if(url.endsWith('/portal_email_target')) return Response.json('chat-77100000-0000-0000-0000-000000000002');
  if(url==='https://api.resend.com/emails') return Response.json({}, {status:accepted?200:503});
  return Response.json(null);
 });
 assert.equal((await onRequestPost({request:request(),env})).status,accepted?204:503);
 const mail=calls.find(call=>call.url==='https://api.resend.com/emails');
 assert.equal(mail.headers['Idempotency-Key'],'dz-alert/job');
 assert.deepEqual(mail.body.to,['fixture@example.invalid']);
 assert.match(mail.body.text,/https:\/\/dz-transport\.eu\/portal-prevozniki\//);
 assert.equal(mail.body.text.includes('fixture@example.invalid'),false);
 assert.match(mail.body.text,/#chat-77100000-0000-0000-0000-000000000002$/);
 assert.deepEqual(calls.find(call=>call.url.endsWith('/finish_transport_email')).body,{p_id:'job',p_lease:'lease',p_sent:accepted});
});

test('optional route digests reuse the email dispatch and lease',async t=>{
 let claimed=false;
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const body=JSON.parse(options.body);
  calls.push({url,headers:options.headers,body});
  if(url.endsWith('/claim_transport_email')) return Response.json([]);
  if(url.endsWith('/claim_transport_journey_email')) return Response.json([]);
  if(url.endsWith('/claim_carrier_route_digest')) {
   if(claimed) return Response.json([]);
   claimed=true;
   return Response.json([{id:'route-job',lease_id:'route-lease',email:'fixture@example.invalid',
    origin_country:'SI',destination_country:'DE'}]);
  }
  return Response.json({});
 });
 const response=await onRequestPost({request:request(),env:{...env,DZ_ROUTE_DIGEST_ENABLED:'true'}});
 assert.equal(response.status,204);
 const mail=calls.find(call=>call.url==='https://api.resend.com/emails');
 assert.equal(mail.headers['Idempotency-Key'],'dz-route/route-job');
 assert.match(mail.body.subject,/SI → DE$/);
 assert.match(mail.body.text,/\/najdi-prevoz\/#saved-route$/);
 assert.deepEqual(calls.find(call=>call.url.endsWith('/finish_carrier_route_digest')).body,
  {p_id:'route-job',p_lease:'route-lease',p_sent:true});
});

test('lifecycle mails use localized record links and reuse provider keys on retry',async t=>{
 const reference='27100000-0000-0000-0000-000000000001';
 const jobs=[
  {id:'new',event:'inquiry_received',inquiry_id:reference,language:'sl'},
  {id:'registration',event:'registration_confirmed',registration_id:reference,language:'en'},
  {id:'first',event:'first_marketplace_offer',reference,language:'de'},
  {id:'matching',event:'route_nudge',load_id:reference,language:'sl'}
 ];
 const mail=[];
 const finished=[];
 let fail=true;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('/claim_transport_email')) return Response.json([]);
  if(url.endsWith('/claim_transport_journey_email')) return Response.json(jobs.length?[{
   ...jobs[0],email:'fixture@example.invalid',lease_id:fail?'first-lease':'retry-lease'
  }]:[]);
  if(url.endsWith('/finish_transport_email')) {
   const result=JSON.parse(options.body);
   finished.push(result);
   if(result.p_sent) jobs.shift();
   return Response.json(null);
  }
  assert.equal(url,'https://api.resend.com/emails');
  mail.push({key:options.headers['Idempotency-Key'],text:JSON.parse(options.body).text});
  return Response.json({}, {status:fail?503:200});
 });
 assert.equal((await onRequestPost({request:request(),env})).status,503);
 fail=false;
 assert.equal((await onRequestPost({request:request(),env})).status,204);
 assert.equal(mail[0].key,mail[1].key);
 assert.match(mail[1].text,new RegExp('/upravljanje/#manager-inquiry-'+reference+'$'));
 assert.match(mail[2].text,new RegExp('/en/transport-manager/#registration-'+reference+'$'));
 assert.match(mail[3].text,new RegExp('/de/fracht/\\?ref='+reference+'#request-offers$'));
 assert.match(mail[4].text,new RegExp('/tovor/\\?id='+reference+'$'));
 assert.deepEqual(finished.slice(0,2),[
  {p_id:'new',p_lease:'first-lease',p_sent:false},
  {p_id:'new',p_lease:'retry-lease',p_sent:true}
 ]);
});
