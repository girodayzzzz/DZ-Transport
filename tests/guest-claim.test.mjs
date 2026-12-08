import {test} from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/guest-claim.js';

const origin='https://dz-transport.eu';
const env={DZ_SITE_MODE:'production',DZ_GUEST_CLAIM_ENABLED:'true',PUBLIC_DZ_GUEST_CLAIM:'true',DZ_TRANSPORT_EMAIL_ENABLED:'true',
 DZ_SITE_ORIGIN:origin,SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'server',
 SUPABASE_PUBLISHABLE_KEY:'publishable',RESEND_API_KEY:'mock',DZ_TRANSPORT_EMAIL_FROM:'site@example.invalid',
 DZ_IP_HASH_KEY:'x'.repeat(32),TURNSTILE_SECRET:'mock'};
const userId='18100000-0000-0000-0000-000000000001';
const inquiryId='18200000-0000-0000-0000-000000000001';
const token='9'.repeat(64);

function request(data,{changes={},headers={}}={}) {
 const jobs=[];
 const result=onRequestPost({env:{...env,...changes},waitUntil:task=>jobs.push(task),
  request:new Request(origin+'/api/guest-claim',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',
   'CF-Connecting-IP':'192.0.2.100',...headers},body:JSON.stringify(data)})});
 return {result,jobs};
}

test('resend is generic for existing and unknown requests and validates Turnstile before issuing',async t=>{
 let sent=0,issued=0;
 t.mock.method(globalThis,'fetch',async(url,{body})=>{
  if(url.includes('siteverify')) return Response.json({success:body.get('response')==='fixture',hostname:'dz-transport.eu',action:'guest-claim'});
  if(url.includes('issue_guest_inquiry_claim')) {
   issued++;
   const args=JSON.parse(body);
   assert.match(args.p_network,/^[0-9a-f]{64}$/);
   return Response.json(args.p_email==='guest@example.invalid'?{email:'guest@example.invalid',language:'en'}:null);
  }
  assert.equal(url,'https://api.resend.com/emails');
  sent++;
  return Response.json({id:'fixture'});
 });
 for(const [email,turnstileToken] of [['guest@example.invalid','fixture'],['other@example.invalid','fixture'],
  ['guest@example.invalid','invalid']]) {
  const {result,jobs}=request({action:'resend',reference:'DZT-20261126-ABC123',email,turnstileToken});
  const response=await result;
  assert.equal(response.status,202);
  assert.deepEqual(await response.json(),{ok:true});
  await Promise.all(jobs);
 }
 assert.equal(issued,2);
 assert.equal(sent,1);
});

test('redemption takes the user from verified auth and never sends the raw token to Postgres',async t=>{
 let redeem=0;
 t.mock.method(globalThis,'fetch',async(url,{headers,body})=>{
  if(url.endsWith('/auth/v1/user')) {
   assert.equal(headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
   return Response.json({id:userId,email_confirmed_at:headers.Authorization==='Bearer verified'?'fixture':null});
  }
  assert.match(url,/redeem_guest_inquiry_claim$/);
  assert.equal(headers.apikey,env.SUPABASE_SECRET_KEY);
  const input=JSON.parse(body);
  assert.equal(input.p_user,userId);
  assert.match(input.p_hash,/^[0-9a-f]{64}$/);
  assert.notEqual(input.p_hash,token);
  return Response.json(++redeem===1?inquiryId:null);
 });
 const input={action:'redeem',token,userId:'untrusted'};
 assert.equal((await request(input).result).status,401);
 assert.equal((await request(input,{headers:{Authorization:'Bearer unverified'}}).result).status,401);
 assert.equal((await request(input,{headers:{Origin:'https://unrelated.example'}}).result).status,403);
 assert.equal((await request(input,{changes:{DZ_GUEST_CLAIM_ENABLED:'false'}}).result).status,404);
 const authenticated={headers:{Authorization:'Bearer verified'}};
 assert.deepEqual(await (await request(input,authenticated).result).json(),{ok:true,inquiry:inquiryId});
 assert.equal((await request(input,authenticated).result).status,409);
});
