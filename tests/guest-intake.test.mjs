import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cargoPublicDraft} from '../src/lib/cargo-review.mjs';
import {grouping,cargo as cargoFields} from '../src/lib/form-schema.mjs';
import {inquiryRoute} from '../src/lib/manager-route-review.mjs';
import {validateGuestInquiry} from '../src/lib/guest-intake.mjs';
import {guestIntake} from '../functions/lib/guest-intake.mjs';
import {onRequest} from '../functions/api/inquiry.js';
import {portalConfiguration} from '../src/lib/portal-config.mjs';

const fixture=()=>({
 kind:'inquiry',reference:'DZT-20261126-ABC123',language:'sl',transportCategory:'pallet',customerType:'private',
 contact:{customerType:'private',name:'Test Applicant',email:'guest@example.invalid',phone:'+38640123456',contactMethod:'email'},
 pickup:{pickupCountry:'SI',pickupCity:'Ljubljana',pickupPostal:'1000',pickupSiteType:'commercial'},
 delivery:{deliveryCountry:'DE',deliveryCity:'Berlin',deliveryPostal:'10115',deliverySiteType:'commercial'},
 cargo:{description:'Steel machine parts',palletType:'eur',stackable:'yes',loadingEquipmentAvailable:'yes',tailLift:'no',oversized:'no',regulated:'no',
  items:[{quantity:2,length:100,width:100,height:100,dimensionUnit:'cm',unitWeightKg:100,packaging:'pallet'}],weightKg:8},
 schedule:{flexible:true,urgent:false},
 additionalRequirements:{privacy:true,marketing:false}
});
const now=new Date('2026-11-26T13:00:00Z');
test('guest intake verifies each section and recalculates item totals',()=>{
 const result=validateGuestInquiry({...fixture(),role:'admin',inquiryDetails:'Untrusted summary'},now);
 assert.equal(result.cargo.weightKg,200);
 assert.equal(result.cargo.volumeM3,2);
 assert.equal(result.role,undefined);
 assert.equal(result.inquiryDetails,undefined);
 for(const corrupt of [
  data=>{data.cargo.items[0].quantity=-1;},
  data=>{data.pickup.pickupCountry='XX';},
  data=>{data.contact.email='invalid';},
  data=>{data.cargo.items[0].length=null;},
  data=>{data.additionalRequirements.privacy=false;},
  data=>{data.schedule.pickupDate='2026-02-30';},
  data=>{data.reference='not-a-reference';}
 ]) {
  const data=fixture();
  corrupt(data);
  assert.throws(()=>validateGuestInquiry(data,now));
 }
});

test('cargo content and packaged weight are required while uncertainty stays visible',()=>{
 const data=fixture();
 data.cargo.description='Wine';
 data.cargo.regulated='unknown';
 data.cargo.temperatureRequirements='Keep between 12 and 16 °C';
 data.cargo.cargoNotes='private appointment code';
 data.cargo.items.push({...data.cargo.items[0],quantity:1,packaging:'crate',unitWeightKg:25,estimated:true});
 const validated=validateGuestInquiry(data,now);
 assert.equal(validated.cargo.weightKg,225);
 assert.equal(validated.cargo.temperatureRequirements,data.cargo.temperatureRequirements);
 assert.equal(validated.additionalRequirements.manualAssessment,true);
 const preview=cargoPublicDraft(validated.cargo,1,{cargoItem:'Cargo item',cargoPerItem:'per item',cargoEstimated:'(estimated)',cargoTemperature:'Temperature requirements'});
 assert.match(preview,/Wine/);
 assert.match(preview,/Crate/);
 assert.match(preview,/Not sure/);
 assert.match(preview,/estimated/);
 assert.doesNotMatch(preview,/private appointment code/);
 for(const description of ['Paleta','2 pallets','Cargo','...']) {
  data.cargo.description=description;
  assert.throws(()=>validateGuestInquiry(data,now),/Unspecified cargo/);
 }
 data.cargo.description='Wine';
 delete data.cargo.items[0].unitWeightKg;
 assert.throws(()=>validateGuestInquiry(data,now),/Missing field/);
});

test('guest endpoint requires approved origin, Turnstile and a confirmed database receipt',async t=>{
 const origin='https://transport.example';
 const env={
  DZ_SITE_MODE:'production',DZ_GUEST_INTAKE:'true',DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'test',DZ_IP_HASH_KEY:'x'.repeat(32),
  SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'stub'
 };
 const request=(override={})=>new Request(origin+'/api/inquiry',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12',...override},
  body:JSON.stringify({...fixture(),turnstileToken:'test-turnstile-token'})
 });
 assert.equal((await onRequest({request:request(),env:{}})).status,404);
 assert.equal((await onRequest({request:request(),env:{...env,DZ_SITE_ORIGIN:''}})).status,404);
 assert.equal((await onRequest({request:request({Origin:'https://invalid.example'}),env})).status,403);
 const unchecked=fixture();
 Object.assign(unchecked.pickup,{pickupCity:'Golnik',pickupPostal:'8311'});
 const rejectedRoute=await onRequest({request:new Request(origin+'/api/inquiry',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12'},
  body:JSON.stringify({...unchecked,turnstileToken:'test-turnstile-token'})
 }),env});
 assert.equal(rejectedRoute.status,400);
 assert.equal((await rejectedRoute.json()).field,'routeConfirmed');
 let outcome='invalid';
 let databaseCalls=0;
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(options.redirect,'manual');
  if(url.includes('siteverify') && outcome==='challengeRedirect') return new Response(null,{status:302,headers:{Location:'https://invalid.example'}});
  if(url.includes('siteverify')) return Response.json({success:outcome!=='invalid',hostname:new URL(origin).hostname,action:'guest-inquiry'});
  databaseCalls++;
  const payload=JSON.parse(options.body);
  assert.match(payload.p_network,/^[0-9a-f]{64}$/);
  assert.equal(payload.p_payload.turnstileToken,undefined);
  if(outcome==='databaseRedirect') return new Response(null,{status:302,headers:{Location:'https://invalid.example'}});
  if(outcome==='failure') return Response.json({code:'P0002'},{status:400});
  if(outcome==='missingReceipt') return Response.json(null);
  return Response.json('12345678-1234-1234-1234-123456789abc');
 });
 assert.equal((await onRequest({request:request(),env})).status,403);
 assert.equal(databaseCalls,0);
 outcome='challengeRedirect';
 assert.equal((await onRequest({request:request(),env})).status,503);
 assert.equal(databaseCalls,0);
 outcome='databaseRedirect';
 assert.equal((await onRequest({request:request(),env})).status,503);
 outcome='failure';
 assert.equal((await onRequest({request:request(),env})).status,429);
 outcome='missingReceipt';
 assert.equal((await onRequest({request:request(),env})).status,503);
 outcome='success';
 assert.deepEqual(await (await onRequest({request:request(),env})).json(),{ok:true,reference:'DZT-20261126-ABC123',requestReference:'12345678-1234-1234-1234-123456789abc'});
});

test('revision intake uses only the authenticated account and never creates another inquiry',async t=>{
 const origin='https://transport.example';
 const id='12345678-1234-1234-1234-123456789abc';
 const user='11111111-2222-4333-8444-555555555555';
 const env={DZ_SITE_MODE:'production',DZ_GUEST_INTAKE:'true',DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'fixture',
  DZ_IP_HASH_KEY:'x'.repeat(32),SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'fixture',
  SUPABASE_PUBLISHABLE_KEY:'fixture-public'};
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.includes('siteverify')) return Response.json({success:true,hostname:'transport.example',action:'guest-inquiry'});
  if(url.endsWith('/auth/v1/user')) return Response.json({id:user,email_confirmed_at:'2026-12-20'});
  assert.match(url,/\/rpc\/submit_inquiry_revision$/);
  const input=JSON.parse(options.body);
  assert.equal(input.p_customer,user);
  assert.equal(input.p_inquiry,id);
  assert.equal(input.p_payload.revision,undefined);
  assert.equal(input.p_ref,undefined);
  calls++;
  return Response.json(id);
 });
 const request=(authenticated)=>new Request(origin+'/api/inquiry',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12',
   ...(authenticated?{Authorization:'Bearer fixture.token'}:{})},
  body:JSON.stringify({...fixture(),turnstileToken:'fixture',revision:id,customer:'untrusted'})
 });
 assert.equal((await onRequest({request:request(false),env})).status,401);
 const response=await onRequest({request:request(true),env});
 assert.equal(response.status,200);
 assert.equal((await response.json()).requestReference,id);
 assert.equal(calls,1);
});

test('an inquiry keeps its database receipt when post-save notification fails',async t=>{
 const origin='https://transport.example';
 const reference=fixture().reference;
 const requestReference='12345678-1234-1234-1234-123456789abc';
 const env={
  DZ_SITE_MODE:'production',DZ_GUEST_INTAKE:'true',DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'fixture',DZ_IP_HASH_KEY:'x'.repeat(32),
  SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'fixture'
 };
 t.mock.method(globalThis,'fetch',async url=>url.includes('siteverify')
  ? Response.json({success:true,hostname:new URL(origin).hostname,action:'guest-inquiry'})
  : Response.json(requestReference));
 const log=t.mock.method(console,'error',()=>{});
 const handle=guestIntake({
  flag:'DZ_GUEST_INTAKE',action:'guest-inquiry',validate:input=>validateGuestInquiry(input,now),rpc:'ingest_guest_inquiry',
  afterSave:()=>{throw new Error('private notification content');}
 });
 const request=new Request(origin+'/api/inquiry',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12'},
  body:JSON.stringify({...fixture(),turnstileToken:'fixture'})
 });
 const response=await handle({request,env});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,reference,requestReference});
 assert.equal(log.mock.callCount(),1);
 const {requestId,...event}=JSON.parse(log.mock.calls[0].arguments[0]);
 assert.match(requestId,/^[\da-f-]{36}$/);
 assert.deepEqual(event,{operation:'guest-inquiry',code:'post_save_unavailable'});
});

test('portal stays disabled in preview and rejects secret or placeholder keys',()=>{
 const vars={PUBLIC_DZ_PORTAL:'true',PUBLIC_SUPABASE_URL:'https://test-ref.supabase.co',PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_secret_invalid'};
 assert.equal(portalConfiguration(vars,false),null);
 assert.throws(()=>portalConfiguration(vars,true),/publishable key/);
 vars.PUBLIC_SUPABASE_PUBLISHABLE_KEY='sb_publishable_fixture';
 assert.equal(portalConfiguration(vars,true).manager,false);
});

test('guest partner handler validates the public form and uses the partner Turnstile action',async t=>{
 const {onRequest:submitPartner}=await import('../functions/api/partner-application.js');
 const {partner}=await import('../src/lib/form-schema.mjs');
 const origin='https://transport.example';
 const env={
  DZ_SITE_MODE:'pilot',DZ_GUEST_PARTNER_INTAKE:'true',DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'fixture',DZ_IP_HASH_KEY:'x'.repeat(32),
  SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'fixture'
 };
 const application=Object.fromEntries(partner.filter(field=>field.required).map(field=>[field.key,
  ({country:'SI',email:'partner@example.invalid',tel:'+38640123456'})[field.type] || 'Fixture']));
 const input={kind:'partner',reference:'DZT-20261127-TEST01',language:'de',application,
  permission:{privacy:true},turnstileToken:'fixture',role:'admin'};
 const request=(patch={})=>new Request(origin+'/api/partner-application',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12'},
  body:JSON.stringify({...input,...patch})
 });
 let action='guest-inquiry';
 let databaseCalls=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(options.redirect,'manual');
  if(url.includes('siteverify')) return Response.json({success:true,hostname:new URL(origin).hostname,action});
  databaseCalls++;
  assert.match(url,/ingest_guest_partner$/);
  const data=JSON.parse(options.body);
  assert.deepEqual(data.p_payload,{reference:input.reference,language:'de',application,permission:{privacy:true}});
  return Response.json('12345678-1234-1234-1234-123456789abc');
 });
 assert.equal((await submitPartner({request:request(),env:{...env,DZ_GUEST_PARTNER_INTAKE:false}})).status,404);
 assert.equal((await submitPartner({request:request(),env:{...env,DZ_SITE_MODE:'preview'}})).status,404);
 assert.equal((await submitPartner({request:request({permission:{privacy:false}}),env})).status,400);
 assert.equal((await submitPartner({request:request(),env})).status,403);
 assert.equal(databaseCalls,0);
 action='guest-partner';
 assert.deepEqual(await (await submitPartner({request:request(),env})).json(),{ok:true,reference:input.reference});
 assert.equal(databaseCalls,1);
});

test('V10 cargo fields are optional for older submissions and only accepted in their category',()=>{
 const data=fixture();
 const current={...data.cargo,unloadingEquipmentAvailable:'no',pickupCarryingHelp:'yes'};
 const pallet=validateGuestInquiry({...data,cargo:current},now);
 assert.equal(pallet.cargo.unloadingEquipmentAvailable,'no');
 assert.equal(pallet.cargo.pickupCarryingHelp,undefined);
 assert.equal(validateGuestInquiry(data,now).cargo.unloadingEquipmentAvailable,undefined);
 assert.throws(()=>validateGuestInquiry({...data,cargo:{...current,unloadingEquipmentAvailable:'unknown'}},now));

 const moving={...data,transportCategory:'moving',cargo:{
  description:'Used furniture',propertyType:'Apartment',volumeM3:'6',itemCount:'8',floor:'2',elevator:'yes',loadingAssistance:'no',
  deliveryFloor:'0',deliveryElevator:'no',packing:'no',assembly:'no',disassembly:'no',regulated:'no',oversized:'no',
  pickupCarryingHelp:'no',deliveryCarryingHelp:'yes',unloadingEquipmentAvailable:'yes'
 }};
 const details=validateGuestInquiry(moving,now).cargo;
 assert.equal(details.pickupCarryingHelp,'no');
 assert.equal(details.deliveryCarryingHelp,'yes');
 assert.equal(details.unloadingEquipmentAvailable,undefined);
 delete moving.cargo.pickupCarryingHelp;
 delete moving.cargo.deliveryCarryingHelp;
 assert.equal(validateGuestInquiry(moving,now).cargo.deliveryCarryingHelp,undefined);
});

test('a guest receipt survives provider failure and email is independent of the intake response',async t=>{
 const origin='https://dz-transport.eu';
 const env={DZ_SITE_MODE:'production',DZ_GUEST_INTAKE:'true',DZ_GUEST_CLAIM_ENABLED:'true',PUBLIC_DZ_GUEST_CLAIM:'true',DZ_TRANSPORT_EMAIL_ENABLED:'true',
  DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'fixture',DZ_IP_HASH_KEY:'x'.repeat(32),SUPABASE_URL:'https://test-ref.supabase.co',
  SUPABASE_SECRET_KEY:'stub',SUPABASE_PUBLISHABLE_KEY:'fixture',RESEND_API_KEY:'fixture',DZ_TRANSPORT_EMAIL_FROM:'fixture@example.invalid'};
 const context=patch=>({env:{...env,...patch},waitUntil:promise=>background.push(promise),
  request:new Request(origin+'/api/inquiry',{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.12'},
   body:JSON.stringify({...fixture(),language:'de',turnstileToken:'fixture'})})});
 const background=[];
 let sent,issued;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.includes('siteverify')) return Response.json({success:true,hostname:'dz-transport.eu',action:'guest-inquiry'});
  if(url.includes('ingest_guest_inquiry')) return Response.json('12345678-1234-1234-1234-123456789abc');
  if(url.includes('issue_guest_inquiry_claim')) {
   issued=JSON.parse(options.body);
   return Response.json({email:'guest@example.invalid',language:'de'});
  }
  assert.equal(url,'https://api.resend.com/emails');
  sent=JSON.parse(options.body);
  return new Response(null,{status:503});
 });
 const receipt=await onRequest(context());
 assert.deepEqual(await receipt.json(),{ok:true,reference:'DZT-20261126-ABC123',requestReference:'12345678-1234-1234-1234-123456789abc',claimAvailable:true});
 await Promise.all(background);
 assert.deepEqual(sent.to,['guest@example.invalid']);
 const link=new URL(sent.text.split('\n').at(-1));
 assert.equal(link.pathname,'/de/anfrage-verknuepfen/');
 assert.equal(link.search,'');
 const token=new URLSearchParams(link.hash.slice(1)).get('claim');
 assert.match(token,/^[0-9a-f]{64}$/);
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
 assert.deepEqual(issued,{p_reference:'DZT-20261126-ABC123',p_email:'guest@example.invalid',p_hash:hash,p_network:null});
 await onRequest(context({DZ_SITE_MODE:'pilot'}));
 await onRequest(context({DZ_TRANSPORT_EMAIL_ENABLED:'false'}));
 assert.equal(background.length,1);
});

test('structured intake attaches a confirmed account from authorization, never from the form',async t=>{
 const origin='https://transport.example';
 const env={DZ_SITE_MODE:'pilot',DZ_GUEST_INTAKE:'true',DZ_SITE_ORIGIN:origin,TURNSTILE_SECRET:'fixture',
  DZ_IP_HASH_KEY:'x'.repeat(32),SUPABASE_URL:'https://test-ref.supabase.co',SUPABASE_SECRET_KEY:'service',
  SUPABASE_PUBLISHABLE_KEY:'public'};
 const account='27000000-0000-0000-0000-000000000001';
 let confirmed=false;
 let saved=0;
 let rpcInstalled=true;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.includes('siteverify')) return Response.json({success:true,hostname:new URL(origin).hostname,action:'guest-inquiry'});
  if(url.endsWith('/auth/v1/user')) {
   assert.deepEqual(options.headers,{apikey:'public',Authorization:'Bearer confirmed.fixture'});
   return Response.json({id:account,email_confirmed_at:confirmed?'2026-11-26T12:00:00Z':null});
  }
  assert.match(url,/\/ingest_account_inquiry$/);
  assert.equal(options.headers.apikey,'service');
  const args=JSON.parse(options.body);
  assert.equal(args.p_customer,account);
  assert.equal(args.p_payload.customer_id,undefined);
  if(!rpcInstalled) return Response.json({code:'PGRST202',message:'Private provider details'},{status:404});
  saved++;
  return Response.json('12345678-1234-1234-1234-123456789abc');
 });
 const request=(headers={Authorization:'Bearer confirmed.fixture'})=>new Request(origin+'/api/inquiry',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',
  'CF-Connecting-IP':'192.0.2.12',...headers},
  body:JSON.stringify({...fixture(),turnstileToken:'fixture',customer_id:'27000000-0000-0000-0000-000000000002'})});
 assert.equal((await onRequest({request:request(),env})).status,401);
 assert.equal(saved,0);
 confirmed=true;
 const withoutKey=await onRequest({request:request(),env:{...env,SUPABASE_PUBLISHABLE_KEY:''}});
 assert.equal(withoutKey.status,503);
 const diagnosis=await withoutKey.json();
 assert.equal(diagnosis.code,'auth_configuration');
 assert.match(diagnosis.requestId,/^[a-f0-9-]{36}$/);
 const expired=await onRequest({request:request({'X-DZT-Account':'1'}),env});
 assert.equal(expired.status,401);
 assert.equal((await expired.json()).code,'session');
 rpcInstalled=false;
 const missing=await onRequest({request:request(),env});
 assert.equal(missing.status,503);
 const failure=await missing.json();
 assert.deepEqual(Object.keys(failure).sort(),['code','ok','requestId']);
 assert.equal(failure.code,'intake_rpc_missing');
 assert.equal(saved,0);
 rpcInstalled=true;
 const response=await onRequest({request:request(),env});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,reference:'DZT-20261126-ABC123',
  requestReference:'12345678-1234-1234-1234-123456789abc',accountSubmission:true});
 assert.equal(saved,1);
});

test('intake requires confirmation for each changed route and records it privately',()=>{
 for(const [pickup,delivery,kind] of [
  [['Golnik','8311','SI'],['Golnik','4204','SI'],'postcode'],
  [['Poljane nad Škofjo Loko','4223','HR'],['Poljane nad Škofjo Loko','4223','SI'],'country']
 ]) {
  const data=fixture();
  const stop=([town,postal,country])=>({town,postal,country});
  const set=(name,values)=>{
   const {town,postal,country}=stop(values);
   Object.assign(data[name],{[name+'City']:town,[name+'Postal']:postal,[name+'Country']:country});
  };
  set('pickup',pickup);
  set('delivery',delivery);
  assert.throws(()=>validateGuestInquiry(data,now),{field:'routeConfirmed'});
  data.routeReview=inquiryRoute(data.pickup,data.delivery).fingerprint;
  const result=validateGuestInquiry(data,now);
  assert.equal(result.routeReview.confirmed,true);
  assert.equal(result.routeReview.issues[0].kind,kind);
  assert.deepEqual(result.pickup,data.pickup);
  data.pickup.pickupAddress='Synthetic depot';
  assert.throws(()=>validateGuestInquiry(data,now),{field:'routeConfirmed'});
  set('delivery',['Ljubljana','1000','DE']);
  if(kind==='postcode') assert.throws(()=>validateGuestInquiry(data,now),{field:'routeConfirmed'});
  set('pickup',['Golnik','4204','SI']);
  set('delivery',['Golnik','4204','SI']);
  assert.equal(validateGuestInquiry(data,now).routeReview,undefined);
  set('delivery',['Unlisted settlement','9999','SI']);
  assert.equal(validateGuestInquiry(data,now).routeReview,undefined);
 }
});


test('vehicle and machinery require a concrete description on direct intake',()=>{
 for(const category of ['car','machinery']) {
  const input={...fixture(),transportCategory:category,cargo:{regulated:'no',oversized:'no'}};
  for(const field of cargoFields[grouping[category]].filter(field=>field.required && field.key!=='description')) {
   input.cargo[field.key]=field.options[0]?.[0] ?? (field.type==='year'?'2018':['number','integer'].includes(field.type)?'10':'Synthetic detail');
  }
  assert.throws(()=>validateGuestInquiry(input,now),{field:'description'});
  input.cargo.description='Paleta';
  assert.throws(()=>validateGuestInquiry(input,now),{field:'description'});
  input.cargo.description=category==='car'?'Classic Ford coupe':'Press with steel bed';
  assert.equal(validateGuestInquiry(input,now).cargo.description,input.cargo.description);
 }
});


test('directory provenance is recorded only for a matching postal entry',()=>{
 const input=fixture();
 input.routeSources={pickup:'directory',delivery:'directory'};
 const result=validateGuestInquiry(input,now);
 assert.deepEqual(result.routeSources,{pickup:'directory',delivery:'manual'});
});
