import test from 'node:test';
import assert from 'node:assert/strict';
import {forgetOperatorReferral,operatorSignupReferral,rememberOperatorReferral} from '../src/lib/operator-referral.mjs';
import {onRequestPost} from '../functions/api/operator-invite.js';

const origin='https://dz-transport.eu';
const id='11111111-1111-4111-8111-111111111111';
const token='22222222-2222-4222-8222-222222222222';
const env={
 DZ_SITE_ORIGIN:origin,DZ_OPERATOR_EMAIL_ENABLED:'true',DZ_TRANSPORT_EMAIL_ENABLED:'true',DZ_TRANSPORT_EMAIL_FROM:'test@example.invalid',
 SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',RESEND_API_KEY:'synthetic'
};
function request(contact=id,lang='en',headers={}) {
 return new Request(origin+'/api/operator-invite',{method:'POST',
  headers:{Origin:origin,Authorization:'Bearer synthetic-user-token',...headers},body:JSON.stringify({contact,lang})});
}
test('registration sends only syntactically valid personal and general referral identifiers',()=>{
 assert.deepEqual(operatorSignupReferral('#invite='+id+'&ref='+token),{dz_operator_invite:id,dz_operator_ref:token});
 assert.deepEqual(operatorSignupReferral('#invite=bad&phone=secret'),{});
});

test('a later general link keeps the personal invitation in the same signup session',()=>{
 const values=new Map();
 const storage={
  setItem:(key,value)=>values.set(key,value),getItem:key=>values.get(key),removeItem:key=>values.delete(key)
 };
 assert.deepEqual(rememberOperatorReferral(storage,'#invite='+id,0),{dz_operator_invite:id});
 assert.deepEqual(rememberOperatorReferral(storage,'#ref='+token,1),{dz_operator_invite:id,dz_operator_ref:token});
 assert.deepEqual(rememberOperatorReferral(storage,'',2),{dz_operator_invite:id,dz_operator_ref:token});
 forgetOperatorReferral(storage);
 assert.deepEqual(rememberOperatorReferral(storage,'',3),{});
});

test('operator mail uses the authenticated RPC, its canonical recipient and a stable delivery key',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  calls.push({url,options});
  return url.includes('supabase.co') ? Response.json({token,email:'recipient@example.invalid',kind:'carrier',language:'de'}) : Response.json({id:'synthetic'});
 });
 assert.equal((await onRequestPost({request:request(),env})).status,204);
 assert.equal((await onRequestPost({request:request(id,'sl'),env})).status,204);
 assert.match(calls[0].url,/operator_issue_invitation$/);
 assert.equal(calls[0].options.headers.Authorization,'Bearer synthetic-user-token');
 assert.equal(calls[0].options.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
 const [first,second]=[calls[1].options,calls[3].options];
 assert.equal(first.headers['Idempotency-Key'],second.headers['Idempotency-Key']);
 assert.equal(first.body,second.body);
 assert.deepEqual(JSON.parse(first.body).to,['recipient@example.invalid']);
 assert.match(JSON.parse(first.body).text,/de\/registrieren\/\?role=carrier#invite=/);
});

test('wrong origin, invalid IDs, and unauthorized contacts cannot cause mail',async t=>{
 const upstream=t.mock.method(globalThis,'fetch',async()=>Response.json({message:'Unavailable'},{status:403}));
 assert.equal((await onRequestPost({request:request(id,'sl',{Origin:'https://example.invalid'}),env})).status,404);
 assert.equal((await onRequestPost({request:request('wrong'),env})).status,400);
 assert.equal(upstream.mock.callCount(),0);
 assert.equal((await onRequestPost({request:request(),env})).status,403);
 assert.equal(upstream.mock.callCount(),1);
});
