import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/manager-confirmation-resend.js';

const origin='https://dz-transport.eu';
const account='38800000-0000-0000-0000-000000000001';
const reservation='38800000-0000-0000-0000-000000000002';
const env={
 DZ_SITE_ORIGIN:origin,SUPABASE_URL:'https://fixture.supabase.co',
 SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',SUPABASE_SECRET_KEY:'sb_secret_fixture'
};
const request=(requestOrigin=origin)=>new Request(origin+'/api/manager-confirmation-resend',{
 method:'POST',headers:{Origin:requestOrigin,Authorization:'Bearer fixture-session'},
 body:JSON.stringify({account,lang:'sl',email:'untrusted@example.invalid'})
});

test('confirmation resend uses only the database recipient and records acceptance',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const path=new URL(url).pathname;
  calls.push(path);
  const body=JSON.parse(options.body);
  if(path.endsWith('/manager_begin_confirmation_resend')) {
   assert.equal(options.headers.Authorization,'Bearer fixture-session');
   assert.deepEqual(body,{p_account:account});
   return Response.json({state:'pending',id:reservation,email:'registered@example.invalid'});
  }
  if(path==='/auth/v1/resend') {
   assert.equal(new URL(url).searchParams.get('redirect_to'),origin+'/potrditev-e-poste/');
   assert.deepEqual(body,{type:'signup',email:'registered@example.invalid'});
   return Response.json({});
  }
  assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
  assert.deepEqual(body,{p_id:reservation,p_accepted:true});
  return Response.json(null);
 });
 const response=await onRequestPost({request:request(),env});
 assert.equal(response.status,204);
 assert.equal(await response.text(),'');
 assert.deepEqual(calls,[
  '/rest/v1/rpc/manager_begin_confirmation_resend','/auth/v1/resend','/rest/v1/rpc/finish_manager_confirmation_resend'
 ]);
});

test('confirmation resend stops before delivery when origin or Manager reservation fails',async t=>{
 let reservationCalls=0;
 t.mock.method(globalThis,'fetch',async url=>{
  assert.match(new URL(url).pathname,/manager_begin_confirmation_resend$/);
  reservationCalls++;
  return reservationCalls===1 ? Response.json({message:'Unavailable'},{status:403}) : Response.json({state:'limited'});
 });
 assert.equal((await onRequestPost({request:request('https://elsewhere.invalid'),env})).status,403);
 assert.equal(reservationCalls,0);
 assert.equal((await onRequestPost({request:request(),env})).status,403);
 assert.equal((await onRequestPost({request:request(),env})).status,429);
 assert.equal(reservationCalls,2);
});
