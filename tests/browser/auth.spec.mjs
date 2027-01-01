import {managerOperationsCopy} from '../../src/lib/manager-operations.ts';
import {AxeBuilder} from '@axe-core/playwright';
import {test,expect,chromium} from '@playwright/test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {authCopy} from '../../src/lib/auth-copy.ts';
import {revisionCopy} from '../../src/lib/inquiry-revision.ts';
import {notificationCopy} from '../../src/lib/notification-copy.ts';
import {portalCopy,portalTitles,statusLabels} from '../../src/lib/portal-copy.ts';
import {paymentCopy} from '../../src/lib/v8-copy.ts';
import {bookingCopy} from '../../src/lib/booking-copy.ts';
import {billingCopy} from '../../src/lib/billing-copy.ts';

const pilotBuild=process.env.DZ_PILOT_TEST_DIR;
const origin='https://portal-test.invalid';
const project='https://dz-fixture.supabase.co';
const base=(process.env.BASE_PATH||'/').replace(/\/$/,'');
const routes={
 transportTerms:'terms', login:'login',register:'register',forgot:'forgot-password',reset:'reset-password',verify:'verify-email',
 callback:'auth-callback',account:'account',logout:'logout',deletion:'account-deletion',customer:'customer-portal',
 carrier:'partner-portal',manager:'transport-manager',operator:'operator-portal',findTransport:'find-transport',claimInquiry:'link-request',load:'load',publicProfile:'profile'
};
const links=Object.fromEntries(Object.entries(routes).map(([key,path])=>[key,base+'/en/'+path+'/']));
const localizedLabels=position=>Object.fromEntries(Object.entries({...portalCopy,...portalTitles,...statusLabels,...notificationCopy,...revisionCopy,...managerOperationsCopy,...authCopy})
 .map(([key,values])=>[key,values[position]]));
const labels=localizedLabels(1);
const v7Routes={
 sl:{login:'prijava',account:'racun',logout:'odjava',customer:'portal-stranke',carrier:'portal-prevozniki',manager:'upravljanje',operator:'operaterji',findTransport:'najdi-prevoz',claimInquiry:'povezi-povprasevanje',load:'tovor',publicProfile:'profil',deletion:'izbris-racuna',forgot:'pozabljeno-geslo'},
 en:routes,
 de:{login:'anmelden',account:'konto',logout:'abmelden',customer:'kundenportal',carrier:'partnerportal',manager:'transport-manager',operator:'mitarbeiterportal',findTransport:'transporte-finden',claimInquiry:'anfrage-verknuepfen',load:'fracht',publicProfile:'profil',deletion:'kontoloeschung',forgot:'passwort-vergessen'}
};
const loadId='77100000-0000-0000-0000-000000000001';
const chatId='77100000-0000-0000-0000-000000000002';
const orderId='77100000-0000-0000-0000-000000000003';
const loadReference='Synthetic transport reference';
const user={id:'cccccccc-cccc-4ccc-bccc-cccccccccccc',email:'customer@example.invalid',
 email_confirmed_at:'2026-11-26T12:00:00Z',app_metadata:{},user_metadata:{},aud:'authenticated'};
const secret='synthetic-test-password';

function publicationPickupDate() {
 return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana'}).format(new Date(Date.now()+3*86400000));
}

function activeOfferDeadline() {
 return new Date(Date.now()+14*86400000).toISOString().slice(0,10);
}

async function setup(page,{onboarding=false,google=false,quickDeal=false,partner=false,manager=false,lang='en',v7=false,v8=false,booking=false,marketplace=false,comparison=false,followUp=false,billing=null,deliveryRole='',requestRole='',assurance='aal2',authNavigation=false,allowRefresh=false,managerPaging=false,deliveredPayment=false,claimFixture=false,workspaceFixture=false,chatRetry=false,longChat=false,noticeState={read:false},operatorFixture=null,canonicalRequest=false,publication=false,carrierApplication='',checkoutRedirect=false,actor=null,ownBid=null,finance=null,buildOverride=null,profileFixture=null,managerOperations=false,managerOverview=false,workflowLists=false,routeDistanceFixture=false,managerInbox=null,settingsFixture=false,carrierDirectory=false,carrierBusiness=false,carrierFollowUp=null,managerInquiryDirectory=false,loadRouteMismatch=false,tripFixture=""}={}) {
 const viewer=actor ?? user;
 const site=billing?'https://dz-transport.eu':origin;
 const paths=Object.fromEntries(Object.entries(v7Routes[lang]).map(([key,path])=>[key,base+'/'+(lang==='sl'?'':lang+'/')+path+'/']));
 paths.home=base+'/'+(lang==='sl'?'':lang+'/');
 const dictionary=localizedLabels(['sl','en','de'].indexOf(lang));
 const init=JSON.stringify({configuration:{url:project,key:'sb_publishable_mock',google,onboarding,quickDeal,partner,manager,operator:Boolean(operatorFixture),guestClaim:claimFixture,claimSiteKey:'fixture_turnstile_key'},labels:dictionary,links:paths});
 let profile=profileFixture;
 let publicProfile={id:loadId,name:'DZ-ABCDEFGHIJKL',visible:false};
 let rejectSettingsSave=settingsFixture;
 let operationTask=operatorFixture?.task ?? null;
 let requestedDeal=false;
 let published=['country-mismatch','expired-pickup'].includes(publication);
 let confirmed=false;
 let signupMetadata={...viewer.user_metadata};
 let cancellation=null;
 let requestCancelled=false;
 let acceptedOffer=null;
 let claimed=false;
 let committedReply=null;
 let chatFailures=0;
 let threadLength=130;
 const threadMessage=n=>({id:'77000000-0000-0000-0000-'+String(n).padStart(12,'0'),
  body:'Thread message '+n,sender_id:viewer.id,created_at:new Date(Date.UTC(2026,10,26,12,0,n)).toISOString()});
 let proof=false;
 let proofDocument;
 let deliveryRating=null;
 let deliveryConfirmed=false;
 let checkoutStarted=false;
 let followUpInquiry=null;
 let showFirstOffer=false;
 let failInquiryOnce=followUp;
 const calls=[];
 await page.route(site+'/**',async route=>{
  const url=new URL(route.request().url());
  if(operatorFixture && url.pathname===base+'/api/operator-invite') {
   calls.push({path:url.pathname,data:route.request().postDataJSON()});
   return route.fulfill({status:204});
  }
  if(billing && url.pathname==='/api/stripe/billing') {
   const data=route.request().postDataJSON();
   calls.push({path:url.pathname,data});
   if(data.action==='status') return route.fulfill({status:200,json:billing});
   return route.fulfill({status:200,json:{url:'https://checkout.stripe.com/c/pay/synthetic'}});
  }
  if(claimFixture && url.pathname==='/api/guest-claim') {
   const data=route.request().postDataJSON();
   calls.push({path:url.pathname,data});
   if(data.action==='resend') return route.fulfill({status:202,json:{ok:true}});
   if(claimed || data.token!=='9'.repeat(64) || !route.request().headers().authorization) {
    return route.fulfill({status:409,json:{ok:false}});
   }
   claimed=true;
   return route.fulfill({json:{ok:true,inquiry:loadId}});
  }
  if(checkoutRedirect && url.pathname==='/fixture-checkout/') return route.fulfill({
   contentType:'text/html',body:'<a href="'+paths.customer+'">Cancel fixture checkout</a>'
  });
  if(v8 && url.pathname==='/api/transport-payments') {
   const data=route.request().postDataJSON();
   calls.push({path:url.pathname,data});
   if(finance && data.action==='status') return route.fulfill({json:finance.balance});
   checkoutStarted=true;
   return route.fulfill({status:202,json:{payment:orderId,...(checkoutRedirect?{url:origin+'/fixture-checkout/'}:{})}});
  }
  const relative=url.pathname.slice(base.length).replace(/^\//,'');
  if(routeDistanceFixture && /^inquiry-directory\/[A-Z]{2}\.json\.gz$/.test(relative)) {
   return route.fulfill({body:await readFile((buildOverride || pilotBuild || process.env.DZ_ROUTE_TEST_DIR || 'dist')+'/'+relative),
    contentType:'application/gzip'});
  }
  if(carrierFollowUp && url.pathname==='/api/manager-confirmation-resend') {
   const data=route.request().postDataJSON();
   calls.push({path:url.pathname,data});
   carrierFollowUp.resend={requested_at:'2026-12-30T10:00:00Z',state:'accepted'};
   return route.fulfill({status:204});
  }
  if(routeDistanceFixture && url.pathname==='/api/route-distance') {
   calls.push({path:url.pathname,data:route.request().postDataJSON()});
   return route.fulfill({json:{meters:997850,seconds:36000,path:[[[14.505,46.051],[13.88,47.02],[13.405,52.52]]]}});
  }
  const asset=/^(?:brand|images)\/[\w.-]+\.(svg|webp|png|jpg)$/.exec(relative);
  if(asset) {
   const mime={svg:'image/svg+xml',webp:'image/webp',png:'image/png',jpg:'image/jpeg'};
   const body=await readFile((buildOverride || pilotBuild || process.env.DZ_ROUTE_TEST_DIR || 'dist')+'/'+relative);
   return route.fulfill({body,contentType:mime[asset[1]]});
  }
  const html=!relative || relative.endsWith('/');
  if(relative && !/^(_astro\/[^/]+\.(js|css)|(?:(?:en|de)\/)?[a-z-]*\/)$/.test(relative)) return route.fulfill({status:404});
  const file=await readFile((buildOverride || pilotBuild || process.env.DZ_ROUTE_TEST_DIR || 'dist')+'/'+relative+(html?'index.html':''),'utf8');
  if(pilotBuild && html) return route.fulfill({body:file,contentType:'text/html'});
  if(html) {
   const escaped=init.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
   const nav=JSON.stringify(JSON.parse(init).configuration).replaceAll('&','&amp;').replaceAll('"','&quot;');
   const template=authNavigation?file.replace(/data-auth-nav(?:="")?(?=[\s>])/, 'data-auth-nav="'+nav+'"'):file;
   const body=template.replace(/(data-portal="[a-zA-Z-]+")([^>]*>)/,
    '$1 data-init="'+escaped+'"$2<nav data-account-navigation></nav><p role="status" data-portal-status></p><div data-portal-body></div>');
   return route.fulfill({body,contentType:'text/html'});
  }
  return route.fulfill({body:file,contentType:relative.endsWith('.css')?'text/css':'text/javascript'});
 });
 await page.route(project+'/**',async route=>{
  const request=route.request();
  const url=new URL(request.url());
  const headers={
   'access-control-allow-origin':site,
   'access-control-allow-methods':'GET,POST,PUT,OPTIONS',
   'access-control-allow-headers':request.headers()['access-control-request-headers'] || '*'
  };
  if(request.method()==='OPTIONS') return route.fulfill({status:204,headers});
  const data=request.postDataJSON();
  calls.push({path:url.pathname,search:url.search,data});
  const respond=(json,status=200)=>route.fulfill({status,headers,json});
  const encoded=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=v7 ? encoded({alg:'HS256'})+'.'+encoded({aal:assurance,sub:viewer.id})+'.fixture' : 'fixture-access-token';
  const session={access_token:token,refresh_token:'fixture-refresh-token',
   token_type:'bearer',expires_in:3600,user:{...viewer,user_metadata:signupMetadata}};
  if(url.pathname==='/auth/v1/authorize') return route.fulfill({
   contentType:'text/html',
   body:'<a href="'+origin+links.callback+'?code=synthetic-oauth-code">Approve fixture consent</a>'
  });
  if(noticeState.managerItems && url.pathname==='/rest/v1/notifications') {
   const items=noticeState.managerItems.filter(item=>!item.read_at &&
    (url.searchParams.get('event')!=='neq.transport_message' || item.event!=='transport_message'));
   const batch=items.slice(0,Number(url.searchParams.get('limit') ?? 100));
   const range=batch.length ? '0-'+(batch.length-1) : '*';
   return route.fulfill({headers:{...headers,'access-control-expose-headers':'content-range','content-range':range+'/'+items.length},json:batch});
  }
  if(noticeState.managerItems && url.pathname.endsWith('/rpc/mark_portal_notifications_read')) {
   if(noticeState.failOnce) {
    noticeState.failOnce=false;
    return respond({code:'503',message:'Temporary failure'},503);
   }
   for(const item of noticeState.managerItems) if(item.event!=='transport_message') item.read_at=new Date().toISOString();
   return route.fulfill({status:204,headers});
  }
  if(carrierApplication && url.pathname==='/rest/v1/partner_applications') {
   const application={id:'pending-application',state:carrierApplication};
   return respond(url.searchParams.get('select')==='state' && request.headers()['accept']?.includes('application/json') ? [application] : application);
  }
  if(finance && url.pathname.endsWith('/rpc/carrier_transaction_page')) {
   const items=finance.rows.filter(row=>(!data.p_reference || (row.transport_reference ?? '').includes(data.p_reference))
    && (!data.p_from || row.created_at.slice(0,10)>=data.p_from)
    && (!data.p_to || row.created_at.slice(0,10)<=data.p_to)
    && (data.p_state==='all' || row.state===data.p_state));
   return respond(items.slice(data.p_offset,data.p_offset+data.p_limit).map(row=>({payment:row,
    transport_reference:row.transport_reference,transport_state:row.transport_state})));
  }
  if(settingsFixture && url.pathname.endsWith('/rpc/my_marketplace_profile')) return respond(publicProfile);
  if(settingsFixture && url.pathname.endsWith('/rpc/save_marketplace_profile')) {
   publicProfile={...publicProfile,visible:data.p_visible,name:data.p_visible?data.p_name:publicProfile.name};
   return respond(null);
  }
  if(settingsFixture && url.pathname.endsWith('/saved_transport_locations')) return respond([]);
  if(settingsFixture && url.pathname.endsWith('/rpc/save_customer_contact') && rejectSettingsSave) {
   rejectSettingsSave=false;
   return respond({code:'temporary'},503);
  }
  if(profileFixture && url.pathname.endsWith('/rpc/save_customer_contact')) {
   profile={...profile,display_name:data.p_name,contact_phone:data.p_phone,business_name:data.p_business_name};
   return route.fulfill({status:204,headers});
  }
  if(url.pathname.includes('/rpc/manager_message_')) {
   if(!managerInbox) return respond({code:'PGRST202'},404);
   const endpoint=url.pathname.split('/').at(-1);
   const isOwn=data.p_self===true && viewer.id===loadId;
   const isManager=data.p_self===false && manager && assurance==='aal2';
   if(!isOwn && !isManager) return respond([],200);
   if(endpoint==='manager_message_threads') return respond(managerInbox.length?[{
    account_id:loadId,name:'Fixture multi-role user',state:'open',unread:managerInbox.length
   }]:[]);
   if(data.p_account!==loadId) return respond({code:'42501'},403);
   if(endpoint==='manager_message_history') return respond([...managerInbox].reverse().map(message=>({
    ...message,mine:message.sender_role===(isManager?'admin':'account')
   })));
   if(endpoint==='manager_message_send') managerInbox.push({
    id:managerInbox.length+1,sender_role:isManager?'admin':'account',
    body:data.p_body,created_at:'2026-12-29T10:00:00Z'
   });
   return respond(null);
  }
  if(managerInquiryDirectory && url.pathname==='/rest/v1/transport_inquiries') {
   const row={id:loadId,reference:loadId,origin:'Poljane nad Škofjo Loko · 4223 · HR',
    destination:'Poljane nad Škofjo Loko · 4223 · SI',status:'awaiting_carrier_offer',created_at:'2026-12-29T10:00:00Z',
    archived_at:managerInquiryDirectory==='archived'?'2026-12-29T12:00:00Z':null};
   if(url.searchParams.get('id')==='eq.'+loadId) return respond(row);
   if(url.searchParams.get('or')?.includes('No matches')) return respond([]);
   return respond((url.searchParams.get('archived_at')==='not.is.null')===Boolean(row.archived_at)?[row]:[]);
  }
  if(carrierFollowUp && url.pathname.endsWith('/rpc/manager_carrier_follow_up_status')) {
   return respond({resend:data.p_account===orderId?carrierFollowUp.resend:null,request:data.p_account===loadId?carrierFollowUp.request:null});
  }
  if(carrierFollowUp && url.pathname.endsWith('/rpc/manager_request_carrier_data')) {
   carrierFollowUp.request={requested_at:'2026-12-30T10:01:00Z',note:data.p_note,fields:data.p_fields};
   return respond(true);
  }
  if(carrierFollowUp && url.pathname.endsWith('/rpc/my_carrier_data_request')) return respond(carrierFollowUp.request ?? null);
  if(carrierDirectory && url.pathname.endsWith('/rpc/manager_user_directory')) {
   const shared={registered_at:'2026-12-12T10:00:00Z',roles:['partner'],email_confirmed:true};
   return respond([
    {...shared,id:loadId,display_name:'Fixture Logistics',email:'multi@example.invalid',application_state:'pending',application_id:loadId},
    {...shared,id:chatId,display_name:'Fixture Missing Application',email:'missing@example.invalid'},
    {...shared,id:orderId,display_name:'Fixture Unconfirmed',email:'unconfirmed@example.invalid',email_confirmed:false}
   ]);
  }
  if(carrierBusiness && url.pathname==='/rest/v1/partner_applications') return respond(null);
  if(carrierBusiness && url.pathname.endsWith('/rpc/save_carrier_business_application')) return respond(null);
  if(carrierDirectory && url.pathname==='/rest/v1/companies') {
   const company={owner_id:loadId,name:'Fixture Transport Ltd',services:'Pallet delivery',coverage:'Slovenia and Austria',
    registration_country:'SI',registration_number:'1234567000',tax_number:'12345678',licence_number:'LIC-417',
    updated_at:'2026-12-29T10:00:00Z'};
   return respond(url.searchParams.get('owner_id')==='eq.'+loadId?company:[company]);
  }
  if(carrierDirectory && url.pathname.endsWith('/rpc/manager_carrier_offer_profiles'))
   return respond([{partner_id:loadId,profile_complete:true}]);
  if(carrierDirectory && url.pathname==='/rest/v1/transport_assignments' && url.searchParams.get('partner_id')==='eq.'+loadId)
   return respond([{transport_orders:{transport_inquiries:{
    id:orderId,reference:loadReference,origin:'Fixture pickup',destination:'Fixture delivery',status:'scheduled'
   }}}]);
  if(carrierDirectory && url.pathname.endsWith('/rpc/review_carrier_business_application')) return respond(null);
  if(url.pathname.endsWith('/rpc/manager_user_directory') && workspaceFixture) {
   if(!manager || assurance!=='aal2') return respond({code:'42501'},403);
   return respond([{id:loadId,display_name:'Fixture multi-role user',email:'multi@example.invalid',
    email_confirmed:true,registered_at:'2026-12-12T10:00:00Z',roles:['customer','partner','operator'],
    application_state:'pending',contact_phone:null}]);
  }
  if(finance && url.pathname==='/rest/v1/transport_payments') {
   const own=url.searchParams.get('partner_id')==='eq.'+viewer.id;
   const target=url.searchParams.get('id');
   return respond(target ? finance.rows.find(row=>own && 'eq.'+row.id===target) ?? null : own ? finance.rows : []);
  }
  if(finance && url.pathname==='/rest/v1/payment_activity') return respond(
   url.searchParams.get('event')==='eq.transport_invoice' && finance.invoiceId ?
    [{payment_id:finance.invoiceId,created_at:'2026-12-12T10:00:00Z'}]:[]);
  if(finance && /\/rpc\/(v8_transport_invoice|carrier_workspace_invoice)$/.test(url.pathname)) return data.p_payment===finance.invoiceId
   ? respond(Buffer.from('%PDF-fixture').toString('base64')) : respond({code:'42501'},403);
  if(finance && url.pathname.endsWith('/rpc/booking_order_cases')) return respond(finance.orders ?? []);
  if(url.pathname.endsWith('/rpc/manager_customer_directory') && workspaceFixture) {
   if(!manager || assurance!=='aal2') return respond({code:'42501'},403);
   return respond([{
    id:loadId,display_name:'Fixture Transport Client',email:'directory@example.invalid',email_confirmed:true,
    registered_at:'2026-12-12T10:00:00Z',contact_phone:null,business_name:'Fixture Logistics'
   }]);
  }
  if(url.pathname==='/rest/v1/user_roles') {
   const role=url.searchParams.get('role');
   if(role==='eq.operator' && operatorFixture) return respond(operatorFixture.approved ? {id:'approved-operator'} : null);
   if(operatorFixture && !workspaceFixture) return respond(null);
   const approved=workspaceFixture ? (manager && role==='eq.admin') || (partner && role==='eq.partner')
    : v7 || (quickDeal && role==='eq.partner');
   return respond(approved ? {id:'approved-role'} : null);
  }
  if(tripFixture && url.pathname.endsWith('/transport_request_page')) {
   const authenticated=request.headers()['authorization']==='Bearer '+token;
   return respond(authenticated && data.p_reference===loadId ? {
    id:loadId,reference:loadId,state:'scheduled',role:partner?'carrier':'customer',order_id:orderId,
    origin:'Murska Sobota',destination:'Maribor',agreed_schedule:'Monday 10:00',chat_id:chatId,
    ...(tripFixture==='failed'?{payment_id:orderId}:{})
   } : null);
  }
  if(tripFixture && url.pathname.endsWith('/booking_order_cases')) return respond([{
   order_id:orderId,inquiry_id:loadId,reference:loadId,origin:'Murska Sobota',destination:'Maribor',status:'scheduled',
   party:partner?'carrier':'customer',agreement:{schedule:'Monday 10:00',amount_minor:50000,currency:'EUR',carrier:'Fixture carrier',conditions:'Fixture terms'},cases:tripFixture==='cancellation'?[{
    id:chatId,requester_role:'customer',reason:'changed_terms',description:'Fixture date change',transport_status:'scheduled',
    state:'cancellation_pending',created_at:'2026-11-26T14:00:00Z',history:[]
   }]:[]
  }]);
  if(['review','failed'].includes(tripFixture) && url.pathname.endsWith('/transport_payments')) return respond([{
   id:orderId,inquiry_id:loadId,quote_id:loadId,kind:'quote',state:'payment_failed',gross_minor:50000,currency:'EUR',
   review_reason:tripFixture==='review'?'delivery_dispute':null,created_at:'2026-11-26T14:00:00Z'
  }]);
  if(canonicalRequest && url.pathname.endsWith('/transport_request_page')) {
   const authenticated=request.headers()['authorization']==='Bearer '+token;
   return respond(authenticated && data.p_reference===loadId ? {
    id:orderId,reference:loadId,state:'under_review',role:'customer',
    origin:'Fixture pickup',destination:'Fixture delivery',description:'Private cargo details',
    ...(noticeState.feed?{load_id:loadId,state:'awaiting_carrier_offer'}:{}),
    ...(canonicalRequest==='chat'?{id:loadId,order_id:orderId,chat_id:chatId,state:'scheduled'}:{}),
    ...(String(canonicalRequest).startsWith('closed')?{state:'cancelled',pickup_date:'2032-01-03'}:{}),
    ...(routeDistanceFixture?{load_id:loadId,origin:'Lyons House',destination:'Private Street'}:{})
   } : null);
  }
  if(operatorFixture && url.pathname.includes('/rpc/operator_')) {
   const key=url.pathname.split('/').at(-1);
   const contact={id:loadId,name:'Synthetic lead',email:'lead@example.invalid',kind:'customer',
    note:'Fixture note',next_contact:'2026-11-26',account_id:null,stage:'lead'};
   const thread={account_id:chatId,name:'Fixture customer',state:'open',unread:noticeState.read?0:1,next_task:'Schedule call',note:'Internal'};
   if(key==='operator_workspace') return respond({code:orderId,contacts:[contact],
    totals:{due:1,unverified:0,open:1,unread:thread.unread,acquired:1},accounts:[],acquisitions:[],operators:[]});
   if(key==='operator_support_threads') return respond([thread]);
   if(key==='operator_support_messages') return respond([
    ...(committedReply?[{id:2,sender_role:'operator',mine:true,body:committedReply,created_at:'2026-11-26T13:02:00Z'}]:[]),
    {id:1,sender_role:'account',mine:false,body:'Fixture support question',created_at:'2026-11-26T13:00:00Z'}
   ]);
   if(key==='operator_support_read') noticeState.read=true;
   if(key==='operator_support_send') committedReply=data.p_body;
   if(key==='operator_commissions' || key==='operator_current_rule') return respond([]);
   return respond(null);
  }
  if(!managerOverview && url.pathname.endsWith('/rpc/manager_work_page')) return respond({code:'PGRST202'},404);
  if(managerOverview) {
   const key=url.pathname.split('/').at(-1);
   const item={id:loadId,inquiry_id:loadId,reference:loadReference,origin:'Ptuj',destination:'Maribor',
    status:'new_inquiry',updated_at:'2026-12-19T10:00:00Z',submitted_at:'2026-12-19T09:00:00Z'};
   if(key==='manager_today_work') return respond({total:1,items:[managerOverview==='older-payment'
    ? {...item,id:orderId,kind:'paymentIssues',status:'payment_failed'}
    : {...item,kind:'dueTask',due_on:'2026-12-19',assignee:'Fixture manager'}]});
   if(managerOverview==='older-payment' && key==='transport_payments') {
    return respond(url.searchParams.get('id')?.includes(orderId)?[{
     id:orderId,inquiry_id:loadId,state:'payment_failed',gross_minor:10000,currency:'EUR',
     commission_minor:null,created_at:'2026-12-15T10:00:00Z',refunded_minor:0
    }]:[]);
   }
   if(managerOverview==='older-payment' && key==='v8_admin_payouts') return respond([]);
   if(key==='manager_work_page') return respond(data.p_scope==='mine'?[{...item,kind:'incoming'}]:data.p_offset?
    [{...item,kind:'corrections'}]:Array.from({length:21},(_,index)=>({...item,kind:'incoming',
     id:index===0?loadId:'77000000-0000-0000-0000-'+String(index).padStart(12,'0'),reference:'Fixture '+index})));
   if(key==='manager_case_activity') return respond({events:[
    {kind:'casePublished',at_time:'2026-12-20T13:00:00Z',state:null},
    {kind:'caseSubmitted',at_time:'2026-12-19T13:00:00Z',state:null}
   ],payments:[],reminders:{total:3,accepted:1,exhausted:1,expired:0,last_queued:'2026-12-20T16:00:00Z',last_accepted:'2026-12-20T16:01:00Z'}});
   if(key==='manager_carrier_coverage') return respond({totals:{mature:1,missed:1,first_offer_hours:null,answered_sample:0},
    routes:[{origin_country:'SI',destination_country:'AT',sample:1,missed:1}],
    categories:[{origin_country:'SI',destination_country:'AT',category:'pallet',sample:1,missed:1}],
    cases:[{...item,first_published_at:'2026-12-19T10:00:00Z',first_offer:null}]});
  }
  if(managerOperations) {
   const key=url.pathname.split('/').at(-1);
   const ticket={id:loadId,reference:loadReference,origin:'Ptuj',destination:'Maribor',status:'new_inquiry',created_at:'2026-12-19T10:00:00Z',kind:'new'};
   if(key==='manager_attention') return respond({counts:{new:1},items:!data.p_kind || ['all','new'].includes(data.p_kind)?[ticket]:[]});
   if(key==='inquiry_work_tasks') return respond(operationTask?[operationTask]:[]);
   if(key==='complete_inquiry_task') {operationTask=null;return route.fulfill({status:204,headers});}
   if(key==='manager_inquiry_task') return respond({open:operationTask,editable:true,assignees:[{id:user.id,label:'Fixture manager'}],history:[]});
   if(key==='manager_save_inquiry_task') {
    operationTask={id:chatId,inquiry_id:loadId,reference:loadReference,due_state:'upcoming',due_on:data.p_due,
     description:data.p_description,assignee:'Fixture manager',assignee_id:user.id,updated_at:'2026-12-20T12:00:00Z'};
    return respond(chatId);
   }
   if(key==='manager_carrier_response') return respond({totals:{mature:1,missed:1,first_offer_hours:null,answered_sample:0},
    routes:[{origin_country:'SI',destination_country:'AT',sample:1,missed:1}],
    cases:[{...ticket,origin:'Maribor',destination:'Graz',first_published_at:'2026-12-18T10:00:00Z',first_offer:null}]});
  }
  if(comparison==='mixed') {
   const key=url.pathname.split('/').at(-1);
   if(key==='transport_quotes' && url.searchParams.get('inquiry_id')?.includes(orderId)) return respond([{
    id:orderId,inquiry_id:orderId,opportunity_id:null,status:'sent',amount_minor:45000,currency:'EUR',valid_until:'2099-12-31'
   }]);
   if(key==='booking_offer_details' && data.p_quote===orderId) return respond({carrier:'Manager offer',conditions:'Manual terms'});
  }
  if(v7) {
   const fixtures={
    booking_commission_preview:5000,
    marketplace_loads:marketplace?[
     {load_id:loadId,category:'cargo',origin_country:'SI',destination_country:'DE',pickup_place:'SI-1159149461',test_data:false,bid_status:null},
     {load_id:chatId,category:'pallet',origin_country:'AT',destination_country:'SI',test_data:false,bid_status:'sent'}
    ]:[],
    marketplace_customer_offers:(marketplace || followUp && showFirstOffer)?[{
     id:loadId,inquiry_id:loadId,reference:loadReference,carrier:'Marketplace Carrier',amount_minor:50000,
     currency:'EUR',vat:'Included',origin:followUp?'Murska Sobota':'Pickup fixture',destination:followUp?'Maribor':'Delivery fixture',schedule:followUp?null:comparison==='dates'?'2099-12-29':'Monday',
     conditions:followUp?'Transport nur nach vorheriger schriftlicher Lieferterminbestätigung. Bei der Abholung ist eine ebenerdige Zufahrt für das Transportfahrzeug erforderlich.':'Fixture terms',valid_until:activeOfferDeadline(),status:acceptedOffer===loadId?'accepted':'sent',actionable:!acceptedOffer,
     ...(comparison?{profile:chatId}:{})
    },...(comparison?[{
     id:chatId,inquiry_id:loadId,reference:loadReference,carrier:'Second Carrier',amount_minor:40000,
     currency:'EUR',vat:'Included',origin:'Pickup fixture',destination:'Delivery fixture',schedule:comparison==='dates'?'2099-12-30':'Tuesday',
     conditions:'Second terms',valid_until:activeOfferDeadline(),status:acceptedOffer===chatId?'accepted':'sent',actionable:!acceptedOffer
    }]:[])]:[],
    marketplace_carrier_rating:{count:7,average:4.7},
    marketplace_load_detail:{category:publication?'vehicle':'pallet',origin_country:'SI',destination_country:'DE',test_data:!publication,
     published,
     ...(published?{pickup_date:['country-mismatch','expired-pickup'].includes(publication)?'2020-12-16':publicationPickupDate()}:{}),
     state:requestCancelled?'cancelled':'awaiting_carrier_offer',can_ask:requestRole==='carrier',can_bid:requestRole==='carrier' && !ownBid,
     ...(ownBid?{state:'scheduled',my_bid:ownBid}:{}),
     pickup_place:'SI-1159149461',pickup_postal:'1000',description:'Synthetic pallets',weight_kg:350,
     cargo_specs:{piece_count:'2',unit_length_cm:'120',unit_width_cm:'80',unit_height_cm:'50',pickup_equipment:'yes',delivery_access:'appointment'},
     ...(routeDistanceFixture?{pickup_city:'Ljubljana',delivery_city:'Berlin',delivery_postal:'10115'}:{}),
     ...(loadRouteMismatch?{origin_country:'SI',destination_country:'SI',pickup_place:null,pickup_city:'Golnik',
      delivery_city:'Golnik',pickup_postal:'8311',delivery_postal:'4204',length_cm:220,width_cm:100,height_cm:80,weight_kg:2500}:{})},
    marketplace_request_access:requestRole==='owner'?{
     owner:true,can_cancel:!requestCancelled,pickup_address:'Secret Lane 42',delivery_address:'Hidden Street 17'
    }:null,
    public_load_questions:[{question:'Synthetic public question',answer:'Synthetic public answer'}],
    list_load_questions:[],load_publication:published?loadId:null,
    manager_guest_details:publication?{details:{
     pickup:{pickupCity:publication==='postcode-mismatch'?'Golnik':'Murska Sobota',pickupPostal:publication==='postcode-mismatch'?'8311':'9000',pickupCountry:'SI',pickupAddress:'Private Street 42'},
     delivery:{deliveryCity:publication==='postcode-mismatch'?'Golnik':publication==='same-stop'?'Murska Sobota':'Maribor',deliveryPostal:publication==='postcode-mismatch'?'4204':publication==='same-stop'?'9000':'2000',deliveryCountry:'SI'},
     routeSources:{pickup:'directory',delivery:'manual'},
     contact:{name:'Fixture Guest',email:'guest@example.invalid',phone:'+38640123456',company:'Fixture Co'},
     cargo:{make:'Fixture',model:'Van',lengthCm:450,regulated:'unknown'},schedule:{pickupDate:publicationPickupDate()}
    }}:null,
    v8_available:v8,
    booking_offer_details:v8 ? {carrier:'Synthetic Carrier',amount_minor:50000,currency:'EUR',vat:'Fixture',
     origin:'Murska Sobota',destination:'Maribor',schedule:'Monday 10:00',conditions:'Vehicle rolls and steers',valid_until:activeOfferDeadline()} : null,
    booking_order_cases:booking?[{order_id:orderId,inquiry_id:loadId,reference:canonicalRequest==='chat'?loadId:loadReference,
     origin:'Murska Sobota',destination:'Maribor',status:deliveryRole==='carrier'||deliveredPayment?'delivered':deliveryRole?'completed':'scheduled',
     party:deliveryRole || 'customer',cases:cancellation?[cancellation]:[]}]:[],
    v8_customer_bids:[{id:loadId,inquiry_id:loadReference,amount_minor:50000,currency:'EUR',vat_treatment:'Fixture',
     valid_until:activeOfferDeadline(),status:'sent'}],
    transport_payments:checkoutStarted || deliveredPayment ? [{id:orderId,inquiry_id:loadId,quote_id:loadId,kind:'quote',state:deliveredPayment?'paid':'checkout_pending',
     delivered_at:deliveredPayment?'2026-11-26T12:00:00Z':null,
     confirmed_at:deliveryConfirmed?'2026-11-26T12:00:00Z':null,gross_minor:50000,commission_minor:5000,currency:'EUR',refunded_minor:0}]:[],
    payment_activity:[{payment_id:orderId,event:'checkout_pending',created_at:'2026-11-26T12:00:00Z'}],
    manager_counts:workspaceFixture?[{new_inquiries:1,pending_partners:1,open_offers:1,active_transports:1,completed_transports:0}]:[],
    manager_financials:[],
    portal_admin_work:workspaceFixture?[{kind:'incoming',id:loadId,reference:loadReference,updated_at:new Date().toISOString(),submitted_at:new Date(Date.now()-2.5*86400000).toISOString(),status:'under_review'}]:[],
    portal_assignment_dates:workspaceFixture?[{order_id:orderId,pickup_date:'2032-01-03',delivery_date:'2032-01-04'}]:[],
    partner_applications:carrierDirectory?[{id:loadId,applicant_id:loadId,state:'pending'}]:[{id:'application',state:'approved'}],my_carrier_plan:'basic',
    transport_inquiries:[{id:loadId,reference:loadReference,origin:publication==='country-mismatch'?'Poljane nad Škofjo Loko · 4223 · HR':publication==='postcode-mismatch'?'Golnik · 8311 · SI':'SI',
     destination:publication==='country-mismatch'?'Poljane nad Škofjo Loko · 4223 · SI':publication==='postcode-mismatch'?'Golnik · 4204 · SI':'DE',status:publication?(published?'awaiting_carrier_offer':'new_inquiry'):'scheduled',
     ...(publication?{description:'car',customer_id:null}:{})}],
    transport_orders:publication?[]:[{id:orderId,inquiry_id:loadId}],
    transport_assignments:[{order_id:orderId,instructions:'Fixture instructions'}],
    transport_status_history:[{inquiry_id:loadId,status:'scheduled',created_at:'2026-11-26T12:00:00Z'}],
    transport_conversations:[{id:chatId,order_id:orderId,reference:loadReference}],
    portal_conversation_context:workspaceFixture && !manager?[{id:chatId,order_id:orderId,reference:loadReference,
     origin:'Murska Sobota',destination:'Maribor',participant:partner?'Synthetic Customer':'Synthetic Carrier'}]:[],
    transport_inbox_latest:[{conversation_id:chatId,body:'Synthetic private message',created_at:'2026-11-26T12:00:00Z'}],
    transport_messages:[{id:workspaceFixture?loadId:undefined,body:'Synthetic private message',sender_id:viewer.id,created_at:'2026-11-26T12:00:00Z'},
     ...(committedReply?[{id:orderId,body:committedReply,sender_id:viewer.id,created_at:'2026-11-26T12:01:00Z'}]:[])],
    notifications:[{id:'notification',event:'transport_message',conversation_id:chatId,created_at:'2026-11-26T12:00:00Z',
     read_at:noticeState.read?'2026-11-26T12:02:00Z':null}],
    carrier_fees:[{id:'fee',order_id:orderId,reference:loadReference,plan:'basic',rate:7,base_minor:100000,
     fee_minor:7000,currency:'EUR',created_at:'2026-11-26T12:00:00Z',voided_at:'2026-11-26T13:00:00Z'}]
   };
   const key=url.pathname.split('/').at(-1);
   if(String(canonicalRequest).startsWith('closed')) {
    if(key==='transport_status_history') return respond([
     {inquiry_id:orderId,status:'cancelled',created_at:'2026-12-10T07:13:00Z'},
     {inquiry_id:orderId,status:'new_inquiry',created_at:'2026-11-29T20:46:00Z'}
    ]);
    if(key==='transport_quotes') return respond(canonicalRequest==='closed-offer'?[{
     id:chatId,inquiry_id:orderId,opportunity_id:null,status:'sent',amount_minor:27500,currency:'EUR',valid_until:'2099-12-31'
    }]:[]);
   }
   if(key==='transport_conversations' && canonicalRequest==='chat' && url.searchParams.has('id'))
    return respond(fixtures.transport_conversations);
   if(workflowLists) {
    if(!partner && key==='transport_inquiries') return respond([
     {...fixtures.transport_inquiries[0],reference:canonicalRequest?loadId:loadReference,origin:'Črnomelj',destination:'Ljubljana'},
     {id:chatId,reference:'Second reference',origin:'Maribor',destination:'Graz',status:'under_review'},
     {id:orderId,reference:'Archived reference',origin:'Graz',destination:'Ptuj',status:'completed'}
    ]);
    if(partner && key==='portal_assignment_dates') return respond([
     {order_id:orderId,pickup_date:'2020-12-02',delivery_date:'2032-01-04'},
     {order_id:chatId,pickup_date:'2020-12-01',delivery_date:'2032-01-04'}
    ]);
    if(partner && key==='transport_assignments') return respond([...fixtures.transport_assignments,{order_id:chatId}]);
    if(partner && key==='transport_orders') return respond([...fixtures.transport_orders,{id:chatId,inquiry_id:chatId}]);
    if(partner && key==='transport_status_history') return respond([...fixtures.transport_status_history,{inquiry_id:chatId,status:'picked_up'}]);
    if(partner && key==='transport_opportunities') return respond([
     {id:loadId,inquiry_id:loadId,summary:'Kranj to Berlin',open:true,marketplace:true},
     {id:chatId,inquiry_id:chatId,summary:'Gradec to Maribor',open:true,marketplace:true}
    ]);
    if(partner && key==='transport_quotes') return respond([
     {id:loadId,opportunity_id:loadId,status:'sent',amount_minor:26000,currency:'EUR',valid_until:'2032-01-02'},
     {id:chatId,opportunity_id:chatId,status:'withdrawn',amount_minor:46000,currency:'EUR',valid_until:'2032-01-02'}
    ]);
   }
   if(key==='transport_inquiries' && url.searchParams.get('id')?.startsWith('eq.') && manager && (workspaceFixture || publication)) return respond(fixtures.transport_inquiries[0]);
   if(longChat && key==='transport_messages') {
    const filter=url.searchParams.get('or') ?? '';
    const match=/created_at\.(gt|lt)\.([^,]+)/.exec(filter);
    let list=Array.from({length:threadLength},(_,i)=>threadMessage(i+1));
    if(match) list=list.filter(entry=>match[1]==='gt'?entry.created_at>match[2]:entry.created_at<match[2]);
    if(!match || match[1]==='lt') list.reverse();
    return respond(list.slice(0,100));
   }
   if(key==='portal_admin_marketplace_work') {
    if(!publication) return respond({code:'PGRST202'},404);
    const kind=publication==='expired-pickup'?'expiredPickup':published?'publishedWithoutOffers':'awaitingPublication';
    const reference=publication==='country-mismatch'?loadId:loadReference;
    const excluded=(data.p_kind!=='all' && data.p_kind!==kind) || (data.p_reference && data.p_reference!==reference);
    return respond(excluded?[]:[
     {kind,id:loadId,reference,status:published?'awaiting_carrier_offer':'new_inquiry',
      submitted_at:new Date(Date.now()-3*3600000).toISOString(),updated_at:new Date().toISOString()}
    ]);
   }
   if(key==='manager_confirmed_registration') return respond(manager && data.p_id===loadId?
    {id:loadId,email:'registration@example.invalid',confirmed_at:'2026-12-12T10:00:00Z'}:null);
   if(key==='manager_publication_times') return respond(publication && published?[{inquiry_id:loadId,published_at:new Date().toISOString()}]:[]);
   if(key==='manager_inquiry_metrics') return respond(publication?{submitted:1,published_sample:published?1:0,
    offer_sample:0,publish_hours:published?3:null,offer_hours:null,accepted_share:0}:null);
   if(key==='manager_route_nudge' && publication) return respond(2);
   if(key==='transport_inquiry_revision' && publication==='request-details') return respond({can_edit:false,can_request:true});
   if(key==='request_inquiry_revision' && publication==='request-details') return respond(loadId);
   if(key==='approve_publish_marketplace_request' && publication) {
    published=true;
    return respond(loadId);
   }
   if(key==='portal_notification_feed') {
    if(!noticeState.feed) return respond({code:'PGRST202'},404);
    return respond({items:noticeState.feed.slice(data.p_offset,data.p_offset+data.p_limit),
     unread:noticeState.feed.filter(row=>!row.read_at).length});
   }
   if(key==='marketplace_card_listings' || key==='marketplace_active_listings' || key==='marketplace_loads_with_dates') return respond(fixtures.marketplace_loads.map((load,index)=>({
    ...load,pickup_date:index===0?'2027-01-08':'2027-01-10',weight_kg:410,length_cm:125,saved_match:index===0,
    ...(routeDistanceFixture && index===0 ? {pickup_city:'Ljubljana',pickup_postal:'1000',delivery_city:'Berlin',delivery_postal:'10115'} : {})
   })));
   if(key==='v8_payment_action' && data.p_action==='confirm') {
    deliveryConfirmed=true;
    return route.fulfill({status:204,headers});
   }
   if(key==='delivery_order_state') return respond(deliveryRole?[{order_id:orderId,has_proof:proof,rating:deliveryRating}]:[]);
   if(key==='upload_delivery_proof') {proof=true;proofDocument=data.p_document;return route.fulfill({status:204,headers});}
   if(key==='download_delivery_proof') return respond(proofDocument);
   if(key==='rate_completed_carrier') {deliveryRating=data.p_rating;return route.fulfill({status:204,headers});}
   if(key==='transport_inquiries' && managerPaging) {
    const row=fixtures.transport_inquiries[0];
    const archived={...row,reference:'Archived transport'};
    const older={...row,reference:'Older Ljubljana transport'};
    if(url.searchParams.get('archived_at')==='not.is.null') return respond([archived]);
    if(url.searchParams.has('or') || url.searchParams.get('offset')==='20') return respond([older]);
    return respond(Array.from({length:21},(_,i)=>({...row,reference:'Recent transport '+(i+1)})));
   }
   if(followUp) {
    if(key==='submit_customer_inquiry') {
     if(failInquiryOnce) {
      failInquiryOnce=false;
      return respond({message:'Temporary development error'},503);
     }
     followUpInquiry={id:loadId,reference:loadReference,origin:data.p_origin,destination:data.p_destination};
     return respond(loadReference);
    }
    if(key==='transport_inquiries') return respond(followUpInquiry ? [
     {...followUpInquiry,status:acceptedOffer?'carrier_assigned':showFirstOffer?'offer_sent':'under_review'},
     {id:chatId,reference:'Unrelated archived fixture',origin:'Celje',destination:'Ptuj',status:'cancelled'}
    ] : []);
    if(['transport_orders','transport_conversations','booking_order_cases'].includes(key) && !acceptedOffer) return respond([]);
   }
   if(claimFixture) {
    if(key==='transport_inquiries') return respond(claimed?[{...fixtures.transport_inquiries[0],
     origin:'Fixture claimed pickup',destination:'Fixture claimed delivery',status:acceptedOffer?'carrier_assigned':'offer_sent'}]:[]);
    if(key==='transport_quotes') return respond(claimed?[{id:loadId,inquiry_id:loadId,opportunity_id:null,amount_minor:50000,currency:'EUR',
     valid_until:'2099-12-31',vat_treatment:'Fixture VAT',status:acceptedOffer?'accepted':'sent'}]:[]);
    if(key==='booking_offer_details') return respond({legacy_guest_offer:true});
    if(key==='v8_customer_bids') return respond([]);
    if(['transport_orders','transport_conversations','booking_order_cases'].includes(key) && !acceptedOffer) return respond([]);
    if(key==='accept_customer_offer') {acceptedOffer=data.p_quote;return route.fulfill({status:204,headers});}
   }
   if(Object.hasOwn(fixtures,key)) return respond(fixtures[key]);
   if(key==='request_booking_cancellation') {
    cancellation={id:loadId,reason:data.p_reason,description:data.p_detail,requester_role:'customer',state:'cancellation_pending',
     transport_status:'scheduled',created_at:'2026-11-26T12:00:00Z',history:[],claim:null};
    return respond(loadId);
   }
   if(key==='cancel_marketplace_request') {
    requestCancelled=true;
    return route.fulfill({status:204,headers});
   }
   if(key==='decide_marketplace_offer' && data.p_accept) acceptedOffer=data.p_offer;
   if(['decide_marketplace_offer','submit_marketplace_offer','ask_load_question'].includes(key)) return route.fulfill({status:204,headers});
   if(noticeState.feed && ['mark_notification_read','mark_portal_notifications_read'].includes(key)) {
    for(const item of noticeState.feed) if(key==='mark_portal_notifications_read' || item.id===data.p_notification) item.read_at=new Date().toISOString();
    return route.fulfill({status:204,headers});
   }
   if(['mark_notification_read','mark_portal_conversation_read'].includes(key)) {
    noticeState.read=true;
    return route.fulfill({status:204,headers});
   }
   if(key==='send_transport_message') {
    if(chatRetry) {
     committedReply=data.p_body;
     if(!chatFailures++) return respond({message:'Temporary network failure'},503);
    }
    return route.fulfill({status:204,headers});
   }
  }
  if(quickDeal && url.pathname==='/rest/v1/partner_applications') return respond([{id:'application',state:'approved'}]);
  if(quickDeal && url.pathname.endsWith('/rpc/my_carrier_plan')) return respond('free');
 if(quickDeal && url.pathname.endsWith('/rpc/list_quick_deals')) {
   return respond([{
    id:'fixture-deal',reference:'Fixture transport',cargo_category:'Pallets',pickup_region:'SI',delivery_region:'DE',
    status:requestedDeal?'acceptance_requested':'available',has_requested:requestedDeal,carrier_minor:45000,currency:'EUR',
    expires_at:'2026-12-03T12:00:00Z',pickup_window:'[2026-12-01,2026-12-03)',
    delivery_window:'[2026-12-04,2026-12-05)',vehicle_requirements:'Box van',weight_kg:700
   }]);
  }
  if(quickDeal && url.pathname.endsWith('/rpc/request_quick_deal')) {
   requestedDeal=true;
   return route.fulfill({status:204,headers});
  }
  if(url.pathname==='/rest/v1/profiles') {
   const bidProfile=profile ?? (requestRole==='carrier' ? {display_name:'Fixture Carrier',contact_phone:'+38640123456'} : null);
   if(url.searchParams.get('select')?.includes('business_name,contact_phone')) return respond(bidProfile?[bidProfile]:[]);
   return respond(profile ? [profile] : []);
  }
  if(url.pathname.endsWith('/rpc/choose_customer_account_type')) {
   profile={account_type:data.p_type,display_name:'',onboarding_completed_at:null};
   return route.fulfill({status:204,headers});
  }
  if(url.pathname.endsWith('/rpc/complete_free_customer_onboarding')) {
   profile={...profile,display_name:data.p_name,onboarding_completed_at:new Date().toISOString()};
   return route.fulfill({status:204,headers});
  }
  if(url.pathname==='/auth/v1/signup') {
   signupMetadata=data.data ?? {};
   return respond({user:{...viewer,user_metadata:signupMetadata},session:null});
  }
  if(url.pathname==='/auth/v1/recover') return respond({});
  if(url.pathname==='/auth/v1/resend') {
   if(data.email==='limited@example.invalid') return respond({code:'over_email_send_rate_limit'},429);
   return data.email===viewer.email ? respond({}) : respond({code:'user_not_found',message:'Provider-specific error'},400);
  }
  if(url.pathname==='/auth/v1/verify') {
   if(data.token_hash==='fixture-expired' || (data.type==='email' && confirmed))
    return respond({code:'otp_expired',message:'Token has expired'},403);
   if(data.type==='email') confirmed=true;
   return respond(session);
  }
  if(url.pathname==='/auth/v1/token') {
   return !allowRefresh && url.searchParams.get('grant_type')==='refresh_token'
    ? respond({message:'Refresh token invalid',error_code:'refresh_token_not_found'},400) : respond(session);
  }
  if(url.pathname==='/auth/v1/user') return respond({...viewer,factors:[]});
  if(url.pathname==='/auth/v1/logout') return route.fulfill({status:204,headers});
  if(url.pathname.endsWith('/marketplace_loads') || url.pathname.endsWith('/marketplace_customer_offers')) return respond([]);
  if(url.pathname.startsWith('/rest/v1/')) return respond([]);
  return respond({},404);
 });
 return {calls,dictionary,receiveOffer:()=>{showFirstOffer=true;},addThreadReplies:()=>{threadLength+=120;},open:(key,suffix='')=>page.goto(site+paths[key]+suffix)};
}

async function showDashboard(page,section) {
 await expect(page.locator('.dashboard-sections')).toBeVisible();
 await page.evaluate(id=>{window.location.hash=id;},section);
}

test('approved carrier lands on their overview with a direct route to the marketplace',async({page})=>{
 const {open}=await setup(page,{v7:true,partner:true});
 let releaseNotifications;
 const notifications=new Promise(resolve=>{releaseNotifications=resolve;});
 await page.route(url=>url.origin===project && url.pathname==='/rest/v1/notifications',async route=>{
  await notifications;
  await route.fallback();
 });
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.carrier);
 try {
  await expect(page.locator('#overview')).toBeAttached();
  await expect(page.locator('[data-portal-body]')).toHaveAttribute('aria-busy','true');
  await expect(page.locator('#overview')).toBeHidden();
 } finally {
  releaseNotifications();
 }
 const navigation=page.getByRole('navigation',{name:labels.dashboardNavigation});
 await expect(navigation.getByRole('link',{name:labels.overview})).toHaveAttribute('aria-current','location');
 await expect(page.locator('#assignments')).toBeHidden();
 await expect(navigation.getByRole('link',{name:labels.findTransport,exact:true})).toHaveAttribute('href',links.findTransport);
 const more=navigation.locator('details > summary');
 await more.press('Enter');
 await navigation.getByRole('link',{name:labels.dashboardCarrierTrips,exact:true}).press('Enter');
 await expect(navigation.locator('details')).not.toHaveAttribute('open','');
 await expect(page.locator('#assignments')).toBeVisible();
 await expect(page.locator('#overview')).toBeHidden();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('manager can page, search and filter the full inquiry queue',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,managerPaging:true});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.manager);
 await expect(page.locator('#overview')).toBeVisible();
 const nav=page.getByRole('navigation',{name:labels.dashboardNavigation});
 await nav.getByRole('link',{name:labels.dashboardManagerCarriers,exact:true}).click();
 const applications=page.locator('#application');
 await expect(applications.locator('.portal-table-cards .portal-cell-label').first()).toBeVisible();
 await expect(applications.getByRole('cell',{name:labels.approved,exact:true})).toBeVisible();
 await expect(applications.getByRole('button',{name:labels.details,exact:true})).toBeVisible();
 await page.setViewportSize({width:1440,height:900});
 await expect(applications.locator('.portal-table-cards .portal-cell-label').first()).toBeHidden();
 await expect(applications.getByRole('columnheader',{name:labels.company,exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await nav.getByRole('link',{name:labels.dashboardManagerRequests,exact:true}).click();
 const queue=page.locator('#inquiries');
 const next=queue.getByRole('button',{name:labels.dashboardNextPage});
 await expect(queue.getByText('Recent transport 20',{exact:false})).toBeVisible();
 await expect(queue.getByText('Recent transport 21',{exact:false})).toHaveCount(0);
 await next.click();
 await expect(queue.getByText('Older Ljubljana transport',{exact:false})).toBeVisible();
 await expect(next).toBeDisabled();
 await queue.getByLabel(labels.search,{exact:true}).fill('Ljubljana');
 await queue.getByRole('button',{name:labels.search,exact:true}).first().click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/transport_inquiries'))
  .map(call=>new URLSearchParams(call.search))
  .some(params=>params.get('or')?.includes('destination.ilike."%Ljubljana%"') && params.get('offset')==='0')).toBe(true);
 await expect(queue.locator('.dashboard-pager').getByRole('status')).toHaveText(labels.dashboardPage+' 1');
 await queue.getByLabel(labels.search,{exact:true}).clear();
 await queue.getByRole('combobox',{name:labels.status,exact:true}).first().selectOption('archived');
 await queue.getByRole('button',{name:labels.search,exact:true}).first().click();
 await expect(queue.getByText('Archived transport',{exact:false})).toBeVisible();
});

for(const width of [320,1366]) test('workspace screenshot · Manager inquiry directory · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,manager:true,workspaceFixture:true,managerInquiryDirectory:true});
 await page.setViewportSize({width,height:900});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.dashboardManagerRequests,exact:true}).click();
 const list=page.locator('#inquiries');
 const card=list.locator('#manager-inquiry-'+loadId);
 const summary=card.locator(':scope > summary');
 await expect(summary.getByText('4223 · HR')).toBeVisible();
 await expect(summary.getByText('4223 · SI')).toBeVisible();
 await expect(summary.getByText(dictionary.awaiting_carrier_offer)).toBeVisible();
 await expect(summary.getByText(dictionary.workspaceNeedsRouteReview)).toBeVisible();
 await expect(summary.getByText('77100000…0001')).toBeVisible();
 expect(calls.some(call=>call.path.endsWith('/internal_notes'))).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-manager-inquiries-'+width+'.png')});

 await summary.press('Enter');
 await expect(card).toHaveAttribute('open','');
 const reference=card.locator('.workspace-reference').first();
 await reference.locator('summary').press('Enter');
 await expect(reference.locator('code')).toHaveText(loadId);
 await expect(card.getByRole('heading',{name:dictionary.shipmentContact})).toBeVisible();
 expect(calls.some(call=>call.path.endsWith('/internal_notes'))).toBe(true);

 const search=list.getByRole('searchbox',{name:dictionary.search,exact:true});
 await search.fill('No matches');
 await list.getByRole('button',{name:dictionary.search,exact:true}).click();
 await expect(list.getByText(dictionary.managerInquiryEmpty)).toBeVisible();
 await list.getByRole('button',{name:dictionary.managerQueueReset}).click();
 await expect(search).toHaveValue('');
 await expect(summary).toBeVisible();
});

test('direct links open archived Manager inquiries with the matching filter',async({page})=>{
 const {open,dictionary}=await setup(page,{v7:true,manager:true,workspaceFixture:true,managerInquiryDirectory:'archived'});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page.locator('#overview')).toBeVisible();
 await open('manager','#manager-inquiry-'+loadId);
 const directory=page.locator('#inquiries');
 await expect(directory.getByRole('combobox',{name:dictionary.status,exact:true}).first()).toHaveValue('archived');
 await expect(directory.locator('#manager-inquiry-'+loadId)).toHaveAttribute('open','');
});

test('registration, email confirmation, sign-out and ordinary login',async({page})=>{
 const {calls,open}=await setup(page,{onboarding:true});
 await open('register');
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByLabel('Password',{exact:true}).fill(secret);
 await page.getByLabel(labels.confirmPassword,{exact:true}).fill(secret);
 await page.getByRole('button',{name:'Register',exact:true}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.registrationNext);
 expect(calls.find(call=>call.path.endsWith('/signup')).search).toContain(encodeURIComponent(origin+links.verify));
 await page.goto(origin+links.verify+'#token_hash=fixture-email&type=email');
 await expect(page).toHaveURL(origin+links.customer);
 await page.getByRole('combobox',{name:labels.accountType,exact:true}).selectOption('private_customer');
 await page.getByRole('button',{name:labels.continueSetup,exact:true}).click();
 await page.getByLabel(labels.name,{exact:true}).fill('Synthetic Private Customer');
 await expect(page.getByLabel(labels.registeredBusinessName,{exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:labels.activateFree,exact:true}).click();
 await expect(page.locator('#overview').getByRole('heading',{name:labels.overview,exact:true})).toBeVisible();
 await open('logout');
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await expect(page).toHaveURL(origin+links.login);
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByLabel('Password',{exact:true}).fill(secret);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await expect(page.locator('#overview').getByRole('heading',{name:labels.overview,exact:true})).toBeVisible();
});

test('workspace screenshot · carrier application requires a registered business',async({page},info)=>{
 const candidate={...user,user_metadata:{dz_signup_intent:'carrier'}};
 const {open,dictionary,calls}=await setup(page,{partner:true,actor:candidate,carrierBusiness:true,carrierFollowUp:{
  request:{fields:['registration_number'],note:'Please add the registry number.',requested_at:'2026-12-30T10:01:00Z'}
 }});
 await page.setViewportSize({width:390,height:850});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(candidate.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 const application=page.locator('#my-carrier-application');
 await expect(application).toBeVisible();
 await expect(application.getByText('Please add the registry number.',{exact:true})).toBeVisible();
 await application.getByLabel(dictionary.carrierLegalName).fill('Fixture Freight');
 await application.getByLabel(dictionary.carrierRegistrationCountry).selectOption('SI');
 await application.getByLabel(dictionary.carrierTaxNumber).fill('12345678');
 await application.getByLabel(dictionary.coverage).fill('Slovenia');
 await application.getByLabel(dictionary.services).fill('Pallet transport');
 const submit=application.getByRole('button',{name:dictionary.apply,exact:true});
 await submit.click();
 expect(calls.some(call=>call.path.endsWith('/save_carrier_business_application'))).toBe(false);
 await application.getByLabel(dictionary.carrierRegistrationNumber).fill('1234567000');
 await page.screenshot({path:info.outputPath('portal-carrier-business-application-390.png')});
 await submit.click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/save_carrier_business_application'))?.data).toEqual({
  p_name:'Fixture Freight',p_country:'SI',p_registration_number:'1234567000',p_tax_number:'12345678',
  p_licence_number:null,p_coverage:'Slovenia',p_services:'Pallet transport'
 });
});

test('carrier signup requires matching passwords and records a plan preference',async({page})=>{
 const {calls,open}=await setup(page,{partner:true});
 await open('register');
 const plan=page.getByLabel(labels.preferredPlan,{exact:true});
 await expect(plan).toBeHidden();
 await open('register','?role=carrier');
 await expect(page.getByLabel(labels.registrationRole,{exact:true})).toHaveValue('carrier');
 await plan.selectOption('pro');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 const confirmation=page.getByLabel(labels.confirmPassword,{exact:true});
 await confirmation.fill('different-test-password');
 await expect(page.getByText(labels.passwordMismatch,{exact:true})).toBeVisible();
 await page.getByRole('button',{name:labels.register,exact:true}).click();
 expect(calls.some(call=>call.path.endsWith('/signup'))).toBe(false);
 await confirmation.fill(secret);
 await page.getByRole('button',{name:labels.register,exact:true}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.registrationNext);
 expect(calls.find(call=>call.path.endsWith('/signup')).data).toMatchObject({
  password:secret,data:{dz_signup_intent:'carrier',dz_preferred_plan:'pro'}
 });
 expect(calls.find(call=>call.path.endsWith('/signup')).data).not.toHaveProperty('password_confirm');
 await open('verify','#token_hash=fixture-email&type=email');
 await expect(page).toHaveURL(origin+links.account+'#my-carrier-application');
});

test('password recovery and a refused expired session',async({page})=>{
 const {calls,open}=await setup(page);
 await open('forgot');
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByRole('button',{name:'Submit',exact:true}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.mailSent);
 await page.goto(origin+links.verify+'#token_hash=fixture-recovery&type=recovery');
 await expect(page).toHaveURL(origin+links.reset);
 await page.getByLabel('Password',{exact:true}).fill(secret);
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await expect(page).toHaveURL(origin+links.login);
 expect(calls.some(call=>call.path.endsWith('/user') && call.data?.password===secret)).toBeTruthy();
 await page.evaluate(user=>{
  sessionStorage.setItem('sb-dz-fixture-auth-token',JSON.stringify({
   user,access_token:'expired',refresh_token:'expired',expires_in:1,expires_at:1,token_type:'bearer'
  }));
 },user);
 await open('customer');
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.authRequired);
 expect(calls.some(call=>call.search.includes('grant_type=refresh_token'))).toBeTruthy();
 await expect(page.getByRole('heading',{name:labels.inProgress,exact:true})).toHaveCount(0);
});

test('Google registration shares resumable business customer onboarding',async({page})=>{
 const {calls,open}=await setup(page,{onboarding:true,google:true});
 await open('register');
 await page.getByRole('button',{name:labels.google,exact:true}).click();
 const consent=page.getByRole('link',{name:'Approve fixture consent'});
 await expect(consent).toBeVisible();
 const authorize=new URL(page.url());
 expect(authorize.searchParams.get('provider')).toBe('google');
 expect(authorize.searchParams.get('redirect_to')).toBe(origin+links.callback);
 expect(authorize.searchParams.get('code_challenge_method')).toBe('s256');
 await consent.click();
 await expect(page.getByRole('heading',{name:labels.chooseAccountType})).toBeVisible();
 expect(calls.some(call=>call.search.includes('grant_type=pkce') && call.data?.auth_code==='synthetic-oauth-code')).toBeTruthy();
 await page.getByRole('combobox',{name:labels.accountType,exact:true}).selectOption('business_customer');
 await page.getByRole('button',{name:labels.continueSetup,exact:true}).click();
 await expect(page.getByRole('heading',{name:labels.completeCustomerProfile})).toBeVisible();
 await page.reload();
 await page.getByLabel(labels.name,{exact:true}).fill('Synthetic Customer');
 await page.getByLabel(labels.registeredBusinessName,{exact:true}).fill('Synthetic Transport Buyer');
 await page.getByRole('button',{name:labels.activateFree,exact:true}).click();
 await expect(page.locator('#overview').getByRole('heading',{name:labels.overview,exact:true})).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/complete_free_customer_onboarding')).data)
  .toEqual({p_name:'Synthetic Customer',p_business_name:'Synthetic Transport Buyer'});
});

test('eligible carrier filters and requests a Quick Deal',async({page})=>{
 const {calls,open}=await setup(page,{quickDeal:true});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel('Email',{exact:true}).fill(user.email);
 await page.getByLabel('Password',{exact:true}).fill(secret);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('carrier','#quickDeals');
 const deals=page.locator('article').filter({has:page.getByRole('heading',{name:labels.quickDeals})});
 await expect(deals.getByText('Fixture transport')).toBeVisible();
 await expect(deals.getByRole('cell',{name:'€450.00',exact:true})).toBeVisible();
 await expect(deals.locator('.portal-table-cards .portal-cell-label').first()).toBeVisible();
 await deals.getByRole('combobox',{name:labels.status,exact:true}).selectOption('reserved');
 await deals.getByRole('button',{name:labels.search,exact:true}).click();
 await expect(deals.getByText('Fixture transport')).toHaveCount(0);
 await deals.getByRole('combobox',{name:labels.status,exact:true}).selectOption('all');
 await deals.getByRole('button',{name:labels.search,exact:true}).click();
 await deals.locator('summary').filter({hasText:labels.quickDealRequest}).click();
 await deals.getByRole('checkbox',{name:labels.acceptFeeTerms}).check();
 await deals.getByRole('button',{name:labels.quickDealRequest,exact:true}).click();
 await expect(deals.getByRole('cell',{name:labels.acceptance_requested})).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/request_quick_deal')).data).toEqual({p_deal:'fixture-deal',p_amount:45000,p_currency:'EUR',p_plan:'free'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


for(const lang of ['sl','en','de']) test('V7 mobile portal flows · '+lang,async({page})=>{
 const {calls,open,dictionary:copy}=await setup(page,{v7:true,lang});
 await page.setViewportSize({width:390,height:844});
 await open('load','?id='+loadId);
 await expect(page.getByRole('heading',{name:copy.questions})).toBeVisible();
 await expect(page.getByText('Synthetic public answer')).toBeVisible();
 await expect(page.getByText(copy.testListing)).toBeVisible();
 await expect(page.getByRole('button',{name:copy.ask,exact:true})).toHaveCount(0);
 await open('login');
 await page.getByLabel(copy.email,{exact:true}).fill(user.email);
 await page.getByLabel(copy.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:copy.login,exact:true}).click();
 await showDashboard(page,'inProgress');
 await expect(page.getByRole('heading',{name:copy.inProgress,exact:true})).toBeVisible();
 await page.locator('summary').filter({hasText:copy.questions}).click();
 await page.getByRole('button',{name:copy.refreshQuestions}).click();
 const nav=page.getByRole('navigation',{name:copy.dashboardNavigation});
 await nav.getByRole('link',{name:copy.dashboardInbox}).click();
 await expect(page.locator('#inProgress')).toBeHidden();
 await expect(nav.getByRole('link',{name:copy.dashboardInbox})).toHaveAttribute('aria-current','location');
 await expect(page.locator('#chat .conversation-preview')).toContainText('Synthetic private message');
 const notification=page.locator('#notifications').getByRole('link',{name:loadReference});
 await notification.click();
 await expect(page.locator('[data-chat-log]').getByText('Synthetic private message')).toBeVisible();
 await expect(page.locator('#chat').getByText(copy.chatUnread+' · 1')).toBeVisible();
 await page.getByRole('button',{name:copy.chatRead}).click();
 await expect(page.getByRole('button',{name:copy.chatRead})).toBeHidden();
 expect(calls.find(call=>call.path.endsWith('/rpc/mark_notification_read')).data).toEqual({p_notification:'notification'});
 await page.getByLabel(copy.message,{exact:true}).fill('Fixture reply');
 await page.getByRole('button',{name:copy.sendMessage,exact:true}).click();
 await expect(page.getByLabel(copy.message,{exact:true})).toHaveValue('');
 expect(calls.find(call=>call.path.endsWith('/rpc/send_transport_message')).data)
  .toMatchObject({p_conversation:chatId,p_body:'Fixture reply'});
 const back=page.getByRole('link',{name:copy.chatBack});
 await expect(back).toBeVisible();
 await expect(page.locator('#notifications')).toBeHidden();
 await back.click();
 await expect(page.locator('#notifications')).toBeVisible();
 await expect(page.locator('[data-chat-log]')).toBeHidden();
 await page.locator('#chat summary').click();
 await expect(page).toHaveURL(new RegExp('#chat-'+chatId+'$'));
 await expect(page.locator('[data-chat-log]')).toBeVisible();

 await open('carrier','#view-workAll');
 await expect(page.locator('#assignments .transport-card').getByText(copy.scheduled,{exact:false})).toBeVisible();
 await expect(page.locator('#assignments').getByText(orderId,{exact:true})).toHaveCount(0);
 await expect(page.locator('.mobile-quote')).toHaveCount(0);
 await expect(page.getByRole('heading',{name:paymentCopy(['sl','en','de'].indexOf(lang)).carrierFees,exact:true})).toBeVisible();
 await expect(page.locator('#fees article').getByText(copy.feeAmount,{exact:false})).toBeVisible();
 await expect(page.locator('#fees').getByText('7 %',{exact:false})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

 await open('manager','#view-workAll');
 await expect(page.getByRole('heading',{name:copy.fees,exact:true})).toBeVisible();
 await expect(page.locator('#inquiries summary').first()).toBeVisible();
 await expect(page.getByRole('heading',{name:copy.chat,exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

for(const [index,lang] of ['sl','en','de'].entries()) test('Mobile booking cancellation · '+lang,async({page})=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,booking:true,lang});
 const copy=bookingCopy(index);
 await page.setViewportSize({width:360,height:780});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'orders');
 await page.locator('#orders').getByRole('link',{name:copy.bookingCases}).click();
 const order=page.locator('#booking-'+orderId);
 await expect(order.locator('.booking-timeline [aria-current]')).toContainText(dictionary.scheduled);
 await order.locator('summary').filter({hasText:copy.requestCancellation}).click();
 await order.locator('select[name=reason]').selectOption('changed_terms');
 await order.getByLabel(dictionary.description,{exact:true}).fill('Synthetic cancellation details');
 await order.getByRole('button',{name:copy.requestCancellation,exact:true}).click();
 await expect(order.getByRole('heading',{name:copy.cancellation_pending,exact:true})).toBeVisible();
 await expect(order.locator('.booking-timeline [aria-current]')).toContainText(dictionary.scheduled);
 await expect(order.getByText(copy.bookingCaseStatus+' · '+copy.cancellation_pending,{exact:true})).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/request_booking_cancellation')).data).toEqual({
  p_order:orderId,p_reason:'changed_terms',p_detail:'Synthetic cancellation details'
 });
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for(const [index,lang] of ['sl','en','de'].entries()) test('Live billing portal view · '+lang,async({page})=>{
 const state={plan:'free',state:'checkout',has_customer:true};
 const billing={state,purchase:true,tax:'inclusive',portal:true};
 const {open,dictionary,calls}=await setup(page,{v7:true,lang,billing});
 const copy=billingCopy(index);
 await page.setViewportSize({width:360,height:780});
 await page.route('https://checkout.stripe.com/**',route=>route.fulfill({status:200,body:'Synthetic Stripe Checkout'}));
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page.locator('#overview').getByRole('heading',{name:dictionary.overview,exact:true})).toBeVisible();
 await open('carrier','?billing=processing#billingPlans');
 const panel=page.locator('#billingPlans');
 await expect(panel.getByText(copy.billingProcessing)).toBeVisible();
 await expect(panel.getByText(copy.billingInclusive)).toBeVisible();
 await expect(panel.getByRole('button',{name:copy.billingManage})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 const pro=panel.getByRole('button',{name:copy.buy+' Pro'});
 await pro.click();
 await expect(page.getByText('Synthetic Stripe Checkout')).toBeVisible();
 expect(calls.at(-1)?.data).toMatchObject({action:'checkout',plan:'pro',language:lang});
 state.plan='basic';
 state.state='active';
 state.cancel_at_end=true;
 state.paid_until=state.period_end='2032-03-01T12:00:00Z';
 await open('carrier','#billingPlans');
 await expect(panel.getByText(new RegExp(copy.billingEnds))).toBeVisible();
 await expect(pro).toHaveCount(0);
});

test('V8 customer can select a payable bid and resume its Stripe Checkout',async({page})=>{
 const {calls,open,dictionary:copy}=await setup(page,{v7:true,v8:true,quickDeal:true,checkoutRedirect:true});
 const paymentLabels=paymentCopy(1);
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(copy.email,{exact:true}).fill(user.email);
 await page.getByLabel(copy.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:copy.login,exact:true}).click();
 await showDashboard(page,'view-workAll');
 const bids=page.locator('#payableBids');
 await expect(bids.locator('.offer-price strong')).toHaveText('€500.00');
 await expect(bids.getByRole('heading',{name:'Synthetic Carrier'})).toBeVisible();
 await bids.locator('summary').filter({hasText:'Review before payment'}).click();
 await bids.getByLabel(bookingCopy(1).bookingConfirm).check();
 await bids.getByRole('button',{name:paymentLabels.payBid}).click();
 await expect.poll(()=>calls.filter(call=>call.path==='/api/transport-payments').length).toBe(1);
 expect(calls.find(call=>call.path==='/api/transport-payments').data).toMatchObject({
  action:'checkout',kind:'quote',target:loadId
 });
 await page.getByRole('link',{name:'Cancel fixture checkout'}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await showDashboard(page,'view-workAll');
 const paymentAction=page.locator('#inProgress').getByRole('link',{name:paymentLabels.resumePayment});
 await expect(paymentAction).toHaveClass(/primary/);
 await paymentAction.click();
 const payments=page.locator('#payments');
 const summary=payments.locator('summary').filter({hasText:paymentLabels.checkout_pending});
 await expect(summary).toContainText(loadReference);
 await expect(summary).toContainText('€500.00');
 await expect(summary).not.toContainText(orderId);
 await expect(payments.locator('.payment-card-id')).toContainText(orderId);
 await expect(payments.locator('.payment-card-id')).toBeVisible();
 await payments.getByRole('button',{name:paymentLabels.resumePayment}).click();
 await expect.poll(()=>calls.filter(call=>call.path==='/api/transport-payments').length).toBe(2);
 expect(calls.filter(call=>call.path==='/api/transport-payments').at(-1).data).toMatchObject({
  action:'checkout',kind:'quote',target:loadId,request:orderId
 });
 await page.getByRole('link',{name:'Cancel fixture checkout'}).click();
 await expect(page.locator('#overview')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test('confirmation works in a new browser context and invalid links offer generic resend',async({page,browser})=>{
 const original=await setup(page);
 await original.open('register');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByLabel(labels.confirmPassword,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.register,exact:true}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.registrationNext);
 await expect(page.getByLabel(labels.email,{exact:true})).toHaveValue(user.email);

 const device=await browser.newContext({viewport:{width:390,height:844}});
 try {
  const other=await device.newPage();
  const {calls,open}=await setup(other);
  await open('verify','#token_hash=fixture-email&type=email');
  await expect(other).toHaveURL(origin+links.customer);
  await other.locator('#overview').getByRole('link',{name:labels.newInquiry,exact:true}).click();
  await expect(other.getByText(labels.inquiryAvailable)).toBeVisible();
  await showDashboard(other,'offers');
  await expect(other.getByText(labels.paymentsUnavailable)).toBeVisible();
  expect(calls.find(call=>call.path.endsWith('/verify')).data).toMatchObject({token_hash:'fixture-email',type:'email'});

  await open('verify','#token_hash=fixture-email&type=email');
  await expect(other.locator('[data-portal-status]')).toHaveText(labels.linkUnavailable);
  await open('login');
  await open('verify','#token_hash=fixture-expired&type=email');
  await expect(other.locator('[data-portal-status]')).toHaveText(labels.linkUnavailable);
  await expect(other).toHaveURL(origin+links.verify);
  for(const address of [user.email,'unrecognized@example.invalid','limited@example.invalid']){
   await other.getByLabel(labels.email,{exact:true}).fill(address);
   await other.getByRole('button',{name:labels.resendConfirmation,exact:true}).click();
   await expect(other.getByText(labels.mailSent,{exact:true})).toBeVisible();
   await expect(other.getByRole('button',{name:labels.resendConfirmation,exact:true})).toBeEnabled();
  }
  expect(calls.filter(call=>call.path.endsWith('/resend')).map(call=>call.data.type)).toEqual(['signup','signup','signup']);
 } finally {await device.close();}
});

test('signed-out account and ordinary signed-in roles cannot load protected panels',async({page})=>{
 const {calls,open}=await setup(page,{manager:true});
 await open('account');
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.authRequired);
 expect(calls.some(call=>call.path.startsWith('/rest/v1/'))).toBe(false);
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('account');
 await expect(page.getByText(user.email,{exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:labels.manager,exact:true})).toHaveCount(0);
 for(const panel of ['manager','carrier']){
  await open(panel);
  await expect(page.locator('[data-portal-status]')).toHaveText(labels.accessDenied);
  await expect(page.locator('#assignments, #overview')).toHaveCount(0);
 }
});

test('ordinary sign-in routes an approved admin to management and requires MFA',async({page})=>{
 const {open}=await setup(page,{manager:true,v7:true,assurance:'aal1',authNavigation:true});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.manager);
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.mfaRequired);
 await expect(page.locator('#overview')).toHaveCount(0);
 await open('account');
 await expect(page.getByRole('link',{name:labels.manager,exact:true})).toHaveAttribute('href',links.manager);
 await open('home');
 await page.locator('header .header-account > summary').click();
 await expect(page.locator('header').getByRole('link',{name:'Management',exact:true})).toHaveAttribute('href',links.manager);
});

for(const assurance of ['aal1','aal2']) {
 test('pilot build applies manager and carrier role gates · '+assurance,async({page})=>{
  test.skip(!pilotBuild,'Requires a local pilot build');
  const {open}=await setup(page,{v7:true,assurance});
  await open('login');
  await page.getByLabel(labels.email,{exact:true}).fill(user.email);
  await page.getByLabel(labels.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:labels.login,exact:true}).click();
  await expect(page).toHaveURL(origin+links.manager);
  if(assurance==='aal1') {
   await expect(page.locator('[data-portal-status]')).toHaveText(labels.mfaRequired);
   await expect(page.locator('#overview')).toHaveCount(0);
  } else {
   await expect(page.locator('#overview')).toBeVisible();
   await open('carrier','#assignments');
   await expect(page.locator('#assignments')).toBeVisible();
   const account=page.locator('header .header-account');
   await expect(account).toBeVisible();
   await account.locator('summary').click();
   await expect(account.getByRole('link',{name:labels.dashboardCustomerTrips,exact:true})).toBeVisible();
   await expect(account.getByRole('button',{name:labels.logout,exact:true})).toBeVisible();
   await page.goto(origin+base+'/en/partners/');
   await expect(page.getByRole('link',{name:labels.findTransport,exact:true}).first()).toHaveAttribute('href',links.findTransport);
   await page.getByRole('link',{name:'Create a carrier account',exact:true}).click();
   await expect(page.getByLabel(labels.registrationRole,{exact:true})).toHaveValue('carrier');
  }
  await open('home');
  await page.locator('header .header-account > summary').click();
  await expect(page.locator('header').getByRole('link',{name:'Management',exact:true})).toBeVisible();
  await open('account');
  await page.locator('.portal-links').getByRole('button',{name:labels.logout,exact:true}).click();
  await expect(page).toHaveURL(origin+links.login);
 });
}

for(const google of [false,true]) test('approved carrier returns to the finder after '+(google?'Google':'password')+' sign-in',async({page})=>{
 const {calls,open}=await setup(page,{v7:true,partner:true,marketplace:true,google,authNavigation:true});
 await open('findTransport');
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.finderSignInHelp);
 await expect(page.getByRole('link',{name:labels.carrierCreateAccount})).toHaveAttribute('href',links.register+'?role=carrier');
 expect(calls.some(call=>/\/marketplace_(?:active_listings|loads(?:_with_dates)?)$/.test(call.path))).toBe(false);
 await page.getByRole('link',{name:labels.carrierSignIn}).click();
 await expect(page).toHaveURL(origin+links.login+'?next=findTransport');
 if(google) {
  await page.getByRole('button',{name:labels.google}).click();
  await page.getByRole('link',{name:'Approve fixture consent'}).click();
 } else {
  await page.getByLabel(labels.email,{exact:true}).fill(user.email);
  await page.getByLabel(labels.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:labels.login,exact:true}).click();
 }
 await expect(page).toHaveURL(origin+links.findTransport);
 await expect(page.locator('#marketplaceLoads')).toBeVisible();
 await page.locator('header .header-account > summary').click();
 await expect(page.locator('header').getByRole('link',{name:labels.carrier,exact:true})).toHaveAttribute('href',links.carrier);
});

test('finder return requires an approved role and only accepts a named local destination',async({page})=>{
 const {calls,open}=await setup(page,{partner:true});
 for(const next of ['findTransport','https://other.example.invalid']) {
  await open('login','?next='+encodeURIComponent(next));
  await page.getByLabel(labels.email,{exact:true}).fill(user.email);
  await page.getByLabel(labels.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:labels.login,exact:true}).click();
  await expect(page).toHaveURL(origin+links.customer);
 }
 await open('findTransport');
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.finderApprovalHelp);
 await expect(page.getByRole('link',{name:labels.finderApplicationAction})).toHaveAttribute('href',origin+links.account+'#my-carrier-application');
 expect(calls.some(call=>/\/marketplace_(?:active_listings|loads(?:_with_dates)?)$/.test(call.path))).toBe(false);
});

test('customer and carrier see the same estimated road distance',async({page})=>{
 test.skip(process.env.PUBLIC_DZ_ROUTE_DISTANCE!=='true','Requires the route distance build flag');
 const {calls,open}=await setup(page,{v7:true,marketplace:true,requestRole:'carrier',partner:true,
  workspaceFixture:true,routeDistanceFixture:true});
 await page.goto(origin+base+'/en/inquiry/');
 for(const [side,country,town,postal] of [
  ['pickup','SI','Ljubljana','1000'],['delivery','DE','Berlin','10115']
 ]) {
  await page.locator('[name='+side+'Country]').selectOption(country);
  await page.locator('[name='+side+'City]').fill(town);
  await page.locator('[name='+side+'Postal]').fill(postal);
 }
 await page.locator('[data-group=pickup] .stop-address summary').click();
 await page.locator('[name=pickupAddress]').fill('Private Lane 12');
 const estimate='Estimated road distance · 998 km';
 await expect(page.locator('[data-step=route] [data-route-distance]')).toContainText(estimate);
 await expect(page.locator('[data-step=route] [data-route-distance]')).toContainText('Estimated driving time · 10 hr');
 await expect(page.locator('[data-inquiry-map]')).toHaveAttribute('data-route-geometry','road');
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.carrier);
 await open('load','?id='+loadId+'#submitMarketplaceOffer');
 const quote=page.locator('#submitMarketplaceOffer');
 await expect(quote.locator('.route-distance')).toContainText(estimate);
 await expect(page.locator('.load-listing-summary')).toBeHidden();
 const price=quote.locator('[data-quote-section=price]');
 const context=quote.locator('.load-quote-context');
 expect((await context.boundingBox()).x).toBeGreaterThan((await price.boundingBox()).x);
 await quote.getByRole('link',{name:labels.loadQuoteBack}).click();
 const detailMap=page.locator('.load-detail-map');
 await detailMap.locator('summary').click();
 await expect(detailMap.locator('canvas')).toHaveAttribute('data-route-geometry','road');
 await expect(detailMap).toContainText(labels.roadRouteShown);
 const requests=calls.filter(call=>call.path==='/api/route-distance');
 expect(requests).toHaveLength(2);
 expect(requests[0].data).toEqual(requests[1].data);
 expect(Object.keys(requests[0].data).sort()).toEqual(['delivery','pickup']);
 await open('findTransport');
 const board=page.locator('#marketplaceLoads');
 await expect(board.locator('.transport-card')).toHaveCount(2);
 expect(calls.filter(call=>call.path==='/api/route-distance')).toHaveLength(2);
 await board.locator('.transport-card').filter({hasText:'Berlin'}).getByRole('button',{name:labels.mapSelectRoute}).click();
 await expect(board.locator('canvas')).toHaveAttribute('data-route-geometry','road');
 await expect(board.locator('.route-distance')).toContainText(estimate);
 expect(calls.filter(call=>call.path==='/api/route-distance')).toHaveLength(3);
 await board.getByRole('button',{name:labels.mapOverview}).click();
 await expect(board.locator('.route-distance')).toBeHidden();
});

for(const width of [390,1366]) test('workspace screenshot · estimated road distance on a private transport · '+width,async({page},info)=>{
 test.skip(process.env.PUBLIC_DZ_ROUTE_DISTANCE!=='true','Requires the route distance build flag');
 await page.setViewportSize({width,height:844});
 const {calls,open}=await setup(page,{v7:true,marketplace:true,requestRole:'owner',canonicalRequest:true,
  workspaceFixture:true,routeDistanceFixture:true});
 await open('login','?request='+loadId);
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.load+'?ref='+loadId);
 const estimate=page.locator('.transport-workspace-header .route-distance');
 await expect(estimate).toContainText('Estimated road distance · 998 km');
 await expect(page.locator('.transport-workspace-header h1')).toHaveText('Ljubljana → Berlin');
 const routing=calls.filter(call=>call.path==='/api/route-distance');
 expect(routing).toHaveLength(1);
 expect(Object.keys(routing[0].data).sort()).toEqual(['delivery','pickup']);
 await page.locator('.transport-workspace-header').screenshot({path:info.outputPath('portal-transport-route-'+width+'.png')});
 const map=page.locator('.load-detail-map');
 await map.locator('summary').click();
 await expect(map.locator('canvas')).toHaveAttribute('data-route-geometry','road');
 await map.screenshot({path:info.outputPath('portal-road-map-'+width+'.png')});
});

test('carrier can filter published transports and highlight the pickup and delivery map',async({page},info)=>{
 const {calls,open}=await setup(page,{v7:true,marketplace:true,requestRole:'carrier',partner:true,workspaceFixture:true});
 await open('findTransport');
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.finderSignInHelp);
 expect(calls.some(call=>/\/marketplace_(?:active_listings|loads(?:_with_dates)?)$/.test(call.path))).toBe(false);
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.carrier);
 await page.getByRole('navigation',{name:labels.dashboardNavigation}).getByRole('link',{name:labels.findTransport,exact:true}).click();
 await expect(page).toHaveURL(origin+links.findTransport);
 const board=page.locator('#marketplaceLoads');
 await expect(board.getByRole('img',{name:labels.marketplaceMap})).toBeVisible();
 await expect(board.getByRole('heading',{name:'Ljubljana, Slovenia → Germany'})).toBeVisible();
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeVisible();
 await expect(page.getByRole('heading',{level:1,name:labels.findTransport,exact:true})).toBeVisible();
 await expect(page.locator('header .brand strong')).toHaveCount(0);
 await expect(board.getByRole('link',{name:labels.marketplaceBackToCarrier})).toHaveAttribute('href',links.carrier);
 await expect(board.getByRole('heading',{name:'Ljubljana, Slovenia → Germany'})).toBeInViewport();
 await expect(board.getByLabel(labels.pickupDateFilter)).toBeHidden();
 await page.screenshot({path:info.outputPath('portal-transport-finder-desktop.png'),animations:'disabled'});
 await board.getByRole('button',{name:labels.marketplaceMoreFilters,exact:true}).click();
 const pickupDate=board.getByLabel(labels.pickupDateFilter);
 await pickupDate.fill('2027-01-09');
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeHidden();
 await pickupDate.clear();
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeVisible();
 await expect(board.locator('.transport-card').filter({hasText:'Austria → Slovenia'}).locator('summary')).toHaveCount(0);
 await board.getByRole('searchbox',{name:labels.marketplacePickupSearch}).fill('Ljubljana');
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeHidden();
 await board.getByRole('combobox',{name:labels.pickupRadius}).selectOption('25');
 await expect(board.getByRole('heading',{name:'Ljubljana, Slovenia → Germany'})).toBeVisible();
 await board.getByRole('button',{name:labels.routeSave}).click();
 await board.getByRole('searchbox',{name:labels.marketplacePickupSearch}).clear();
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeVisible();
 await board.getByRole('button',{name:labels.routeRestore}).click();
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeHidden();
 await board.getByRole('searchbox',{name:labels.marketplacePickupSearch}).clear();
 await board.getByRole('combobox',{name:new RegExp(labels.pickupPoint)}).selectOption('SI');
 await expect(board.getByRole('heading',{name:'Austria → Slovenia'})).toBeHidden();
 await board.getByRole('button',{name:labels.mapSelectRoute,exact:true}).click();
 await expect(board.getByRole('button',{name:labels.mapOverview,exact:true})).toBeVisible();
 await board.getByRole('link',{name:'Ljubljana, Slovenia → Germany'}).click();
 await expect(page).toHaveURL(origin+links.load+'?id='+loadId);
 await expect(page.locator('.load-listing-summary')).toBeVisible();
 await page.screenshot({path:info.outputPath('portal-public-listing-desktop.png'),animations:'disabled'});
 await page.setViewportSize({width:360,height:800});
 const listing=page.locator('.load-listing-summary');
 await expect(listing.locator('.load-detail-route')).toContainText('Ljubljana');
 await expect(listing.getByRole('link',{name:labels.submitMarketplaceOffer,exact:true})).toBeInViewport();
 await listing.getByRole('button',{name:labels.loadViewRoute,exact:true}).click();
 await expect(page.locator('.load-detail-map > summary')).toBeFocused();
 await expect(page.locator('.load-detail-map')).toHaveAttribute('open','');
 await page.screenshot({path:info.outputPath('portal-public-listing-mobile.png'),animations:'disabled'});
 const offer=page.locator('#submitMarketplaceOffer');
 await expect(offer).toBeHidden();
 await page.getByRole('link',{name:labels.submitMarketplaceOffer,exact:true}).click();
 await expect(page).toHaveURL(origin+links.load+'?id='+loadId+'#submitMarketplaceOffer');
 await expect(listing).toBeHidden();
 await expect(offer.getByRole('heading',{name:labels.loadQuoteShipment})).toBeVisible();
 await expect(offer.locator('.load-quote-context')).toContainText('Ljubljana');
 const amount=offer.locator('[name="p_amount"]');
 await expect(amount).toBeFocused();
 await amount.fill('111');
 await offer.getByRole('link',{name:labels.loadQuoteBack}).click();
 await expect(listing).toBeVisible();
 await expect(offer).toBeHidden();
 await page.goBack();
 await expect(amount).toHaveValue('111');
 await expect(amount).toBeFocused();
 await expect(page.locator('.load-cargo')).toContainText('Synthetic pallets');
 await expect(page.locator('.load-cargo')).toContainText('120 × 80 × 50 cm');
 await expect(page.locator('.load-cargo')).toContainText(labels.loadAccessAppointment);
 await expect(offer.locator('form :is(input,textarea,select)').evaluateAll(fields=>fields.slice(0,3).map(field=>field.name)))
  .resolves.toEqual(['p_amount','schedule','p_valid']);
 await amount.fill('500,505');
 expect(await amount.evaluate(input=>input.validity.valid)).toBe(false);
 await amount.fill('500,50');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
 await expect(offer.locator('.load-quote-preview')).toContainText('500.50');
 await expect(offer.locator('.load-quote-preview dt').last()).toHaveText(labels.feeNet);
 await offer.locator('[name="p_vat"]').fill('VAT included');
 await offer.locator('[name="p_valid"]').fill('2027-12-31');
 await offer.locator('[name="schedule"]').fill('Monday');
 await expect(offer.locator('.offer-review-summary')).toContainText('Monday');
 await expect(offer.locator('.offer-review-summary')).toContainText('500.50');
 await offer.locator('[name="conditions"]').fill('Transport conditions');
 await offer.locator('[name="insuranceType"]').selectOption('cargo_policy');
 const pdf=Buffer.from('%PDF-fixture');
 await offer.locator('[name="insurance"]').setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:pdf});
 await offer.locator('input[type=checkbox]').check();
 await page.screenshot({path:info.outputPath('portal-inquiry-offer-mobile.png'),fullPage:true});
 await offer.getByRole('button',{name:labels.offerTransport,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/submit_marketplace_offer'))?.data)
  .toMatchObject({p_load:loadId,p_amount:50050,p_insurance_kind:'cargo_policy',p_insurance_pdf:pdf.toString('base64')});
 await expect(page.getByText(labels.loadOfferSubmitted,{exact:false})).toBeVisible();
 await expect(listing).toBeVisible();
 await expect(offer).toBeHidden();
});

test('workspace screenshot · carrier appearance follows the device and persists across quoting',async({page},info)=>{
 const {open}=await setup(page,{v7:true,marketplace:true,requestRole:'carrier',partner:true,workspaceFixture:true,settingsFixture:true});
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({colorScheme:'dark'});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.carrier);
 await open('account','#my-preferences');
 const appearance=page.getByRole('combobox',{name:'Appearance',exact:true});
 const main=page.locator('#main');
 await expect(appearance).toHaveValue('system');
 await expect(main).toHaveCSS('background-color','rgb(16, 25, 38)');
 await appearance.selectOption('light');
 await expect(main).toHaveCSS('background-color','rgb(230, 237, 243)');
 await open('findTransport');
 const board=page.locator('#marketplaceLoads');
 const listingLink=board.getByRole('link',{name:'Ljubljana, Slovenia → Germany'});
 await expect(listingLink).toBeVisible();
 await expect(main).toHaveCSS('background-color','rgb(230, 237, 243)');
 await page.screenshot({path:info.outputPath('portal-finder-light.png')});
 await open('account','#my-preferences');
 await expect(appearance).toHaveValue('light');
 await appearance.selectOption('dark');
 await page.emulateMedia({colorScheme:'light'});
 await open('findTransport');
 await expect(listingLink).toBeVisible();
 await expect(main).toHaveCSS('background-color','rgb(16, 25, 38)');
 await page.screenshot({path:info.outputPath('portal-finder-dark.png')});
 await listingLink.click();
 const listing=page.locator('.load-listing-summary');
 await expect(listing).toBeVisible();
 await expect(main).toHaveCSS('background-color','rgb(16, 25, 38)');
 await page.screenshot({path:info.outputPath('portal-listing-dark.png')});
 await listing.getByRole('link',{name:labels.submitMarketplaceOffer,exact:true}).click();
 const offer=page.locator('#submitMarketplaceOffer');
 const amount=offer.locator('[name="p_amount"]');
 await expect(amount).toBeFocused();
 await expect(amount).toHaveCSS('background-color','rgb(18, 30, 45)');
 await amount.fill('500');
 await expect(offer.locator('.load-quote-preview')).toContainText('500.00');
 await page.screenshot({path:info.outputPath('portal-quote-dark.png')});
 await open('account','#my-preferences');
 await expect(appearance).toHaveValue('dark');
 await appearance.selectOption('system');
 await expect(main).toHaveCSS('background-color','rgb(230, 237, 243)');
 await page.emulateMedia({colorScheme:'dark'});
 await expect(main).toHaveCSS('background-color','rgb(16, 25, 38)');
});

test('listing gives guests, pending carriers and incomplete carriers the appropriate next step',async({browser})=>{
 for(const state of ['guest','pending','incomplete']) {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  try {
   const {open}=await setup(page,{v7:true,marketplace:true,partner:true,requestRole:state==='incomplete'?'carrier':'',
    carrierApplication:state==='pending'?'pending':'',profileFixture:state==='incomplete'?{display_name:'Fixture Carrier'}:null});
   if(state!=='guest') {
    await open('login');
    await page.getByLabel(labels.email,{exact:true}).fill(user.email);
    await page.getByLabel(labels.password,{exact:true}).fill(secret);
    await page.getByRole('button',{name:labels.login,exact:true}).click();
    await expect(page).not.toHaveURL(origin+links.login);
   }
   await open('load','?id='+loadId);
   const actions=page.locator('.load-detail-actions');
   const label=state==='guest'?labels.loadSignInOrRegister:state==='pending'?labels.loadApplicationStatus:labels.loadActionPhone;
   const action=actions.getByRole('link',{name:label,exact:true});
   await expect(action).toBeVisible();
   await expect(actions.getByRole('link')).toHaveCount(1);
   if(state!=='guest') {
    await expect(action).toBeInViewport();
    await expect(page.locator('.load-action-reason')).toHaveText(state==='pending'?labels.loadApprovalPending:labels.loadProfilePhoneRequired);
   }
   await expect(page.locator('#submitMarketplaceOffer')).toHaveCount(0);
   await expect(page.getByRole('link',{name:labels.inquiryRevisionEdit})).toHaveCount(0);
   if(state!=='guest') {
    await action.click();
    await expect(page.getByRole('link',{name:labels.loadReturn})).toHaveAttribute('href',origin+links.load+'?id='+loadId);
    if(state==='incomplete') await expect(page.getByText(labels.loadCarrierContactHelp,{exact:true})).toBeVisible();
   }
  } finally {await page.close();}
 }
});

test('a carrier listing flags a conflicting postcode instead of showing an inferred route',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 const {open,calls}=await setup(page,{v7:true,marketplace:true,loadRouteMismatch:true});
 let release;
 const listingResponse=new Promise(resolve=>{release=resolve;});
 await page.route(url=>url.origin===project && url.pathname.endsWith('/marketplace_load_detail'),async route=>{
  await listingResponse;
  await route.fallback();
 });
 await open('load','?id='+loadId);
 try {
  await expect(page.locator('[data-portal-status]')).toHaveText(labels.loadLoading);
  await expect(page.locator('.portal-links')).toBeHidden();
  await expect(page.locator('.portal-page-hero')).toBeHidden();
 } finally {
  release();
 }
 const detail=page.locator('.request-detail');
 await expect(page.getByRole('heading',{level:1})).toHaveText('Golnik → Golnik');
 await expect(detail.locator('.load-cargo-summary')).toContainText('2,500 kg · 220 × 100 × 80 cm');
 await expect(detail.locator('.load-route-warning')).toContainText(labels.loadRoutePickupCheck);
 await expect(detail.locator('.load-route-warning')).not.toContainText(labels.loadRouteDeliveryCheck);
 await expect(detail.getByRole('button',{name:labels.loadViewRoute})).toHaveCount(0);
 await expect(detail.locator('.load-detail-map')).toHaveCount(0);
 expect(calls.some(call=>call.path==='/api/route-distance')).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.screenshot({path:info.outputPath('portal-carrier-listing-route-review.png'),animations:'disabled'});
});

test('Manager reviews and publishes a guest inquiry from the queue in one action',async({page},info)=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,publication:true});
 await page.setViewportSize({width:360,height:740});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.manager);
 await showDashboard(page,'managerWork');
 const queue=page.locator('#managerWork');
 await expect(queue.getByText(labels.awaitingPublication,{exact:false}).last()).toBeVisible();
 await queue.getByRole('button',{name:labels.publicationReview}).click();
 const drawer=page.getByRole('dialog');
 const preview=drawer.locator('article').filter({has:page.getByRole('heading',{name:labels.publicationPreview})});
 await expect(preview).toContainText('Murska Sobota');
 await expect(preview).toContainText('Maribor');
 await expect(preview).not.toContainText('Private Street 42');
 await expect(drawer.locator('.shipment-contact')).toContainText('Fixture Guest');
 await expect(drawer.getByRole('link',{name:labels.shipmentCall})).toHaveAttribute('href','tel:+38640123456');
 await expect(drawer.locator('.shipment-review')).toContainText('Not sure');
 await expect(drawer.locator('.shipment-review')).toContainText('Selected from the postal directory');
 await expect(drawer.locator('.shipment-review')).toContainText('Without postal directory selection');
 await expect(preview).toContainText('Fixture Van');
 await page.screenshot({path:info.outputPath('portal-inquiry-manager-mobile.png')});
 await drawer.locator('[name=piece_count]').fill('2');
 await drawer.locator('[name=pickup_equipment]').selectOption('yes');
 await expect(preview).toContainText(labels.loadPieceCount+' · 2');
 await drawer.locator('input[name=confirmCargo]').check();
 await drawer.getByRole('button',{name:labels.approvePublish}).dblclick();
 await expect(page.getByRole('link',{name:labels.publicationOpen}).first()).toHaveAttribute('href',links.load+'?id='+loadId);
 const writes=calls.filter(call=>call.path.endsWith('/approve_publish_marketplace_request'));
 expect(writes).toHaveLength(1);
 expect(writes[0].data).toMatchObject({p_category:'vehicle',p_origin:'SI',p_destination:'SI',
  p_details:{pickup_city:'Murska Sobota',delivery_city:'Maribor',length_cm:'450',cargo_specs:{piece_count:'2',pickup_equipment:'yes'}}});
 expect(JSON.stringify(writes[0].data)).not.toContain('Private Street 42');
 expect(writes[0].data.p_details).not.toHaveProperty('routeSources');
 await expect(queue.getByText(labels.publishedWithoutOffers,{exact:false}).last()).toBeVisible();
 await expect(page.locator('#journeyMetrics')).toContainText(labels.journeyNoData);
 await queue.getByRole('button',{name:labels.journeyNudge,exact:true}).click();
 await expect(queue.getByText(labels.journeyNudgePreview.replace('{count}','2'))).toBeVisible();
 expect(calls.filter(call=>call.path.endsWith('/manager_route_nudge') && call.data.p_send)).toHaveLength(0);
 await queue.getByRole('checkbox',{name:labels.journeyNudgeConfirm}).check();
 await queue.getByRole('button',{name:labels.journeyNudgeQueue}).evaluate(button=>{button.click();button.click();});
 await expect(queue.getByText(labels.journeyNudgeResult.replace('{count}','2'))).toBeVisible();
 expect(calls.filter(call=>call.path.endsWith('/manager_route_nudge')).map(call=>call.data.p_send)).toEqual([false,true]);
});

test('Manager requests customer details from the publication checklist',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,publication:'request-details'});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'managerWork');
 await page.locator('#managerWork').getByRole('button',{name:labels.publicationReview}).click();
 const drawer=page.getByRole('dialog');
 await drawer.getByRole('button',{name:labels.publicationRequestDetails}).click();
 const revision=drawer.locator('form[data-publication-revision]');
 await expect(revision.locator('[name=note]')).toBeFocused();
 await expect(revision.locator('[name=cargo]')).toBeChecked();
 await expect(revision.locator('[name=requirements]')).toBeChecked();
 await revision.locator('[name=note]').fill('Please confirm the cargo count and loading equipment.');
 await revision.getByRole('button',{name:labels.inquiryRevisionRequest,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/request_inquiry_revision'))?.data).toEqual({
  p_inquiry:loadId,p_fields:['cargo','requirements'],p_note:'Please confirm the cargo count and loading equipment.'
 });
 expect(calls.some(call=>call.path.endsWith('/approve_publish_marketplace_request'))).toBe(false);
});

test('Manager flags a matching pickup and delivery locality without modifying the submitted route',async({page})=>{
 const {open}=await setup(page,{v7:true,manager:true,publication:'same-stop'});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'managerWork');
 await page.locator('#managerWork').getByRole('button',{name:labels.publicationReview}).click();
 const drawer=page.getByRole('dialog');
 await expect(drawer.getByText(labels.shipmentRouteReview)).toBeVisible();
 await expect(drawer.locator('[name=delivery_city]')).toHaveValue('Murska Sobota');
});

test('a confirmed-registration email opens the Manager record after sign-in',async({page})=>{
 const {open}=await setup(page,{v7:true,manager:true});
 await open('manager','#registration-'+loadId);
 await page.locator('[data-portal-body]').getByRole('link',{name:labels.login,exact:true}).click();
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.manager+'#registration-'+loadId);
 await expect(page.locator('#registration-'+loadId)).toContainText('registration@example.invalid');
});

test('a first-offer email keeps its comparison anchor through sign-in',async({page})=>{
 const {open}=await setup(page,{v7:true,canonicalRequest:true});
 const destination='?ref='+loadId+'#request-offers';
 await open('load',destination);
 await page.locator('[data-portal-body]').getByRole('link',{name:labels.login,exact:true}).click();
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.load+destination);
 await expect(page.locator('#request-offers')).toBeVisible();
});

test('workspace screenshot · mobile finder starts with results and restores saved search',async({page},info)=>{
 const {open}=await setup(page,{v7:true,marketplace:true,partner:true});
 await page.setViewportSize({width:390,height:844});
 await open('login','?next=findTransport');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.findTransport);
 const board=page.locator('#marketplaceLoads');
 const disclosure=board.locator('.marketplace-filter-panel');
 const count=board.locator('.marketplace-results-count');
 const toggle=disclosure.locator('summary');
 const search=board.getByRole('searchbox',{name:labels.marketplacePickupSearch});
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 2');
 await expect(disclosure).not.toHaveAttribute('open','');
 await expect(search).toBeHidden();
 await expect(board.getByRole('heading',{name:'Ljubljana, Slovenia → Germany'})).toBeInViewport();
 await page.screenshot({path:info.outputPath('portal-transport-finder-mobile.png'),animations:'disabled'});
 await toggle.click();
 await expect(search).toBeHidden();
 await board.getByRole('button',{name:labels.marketplaceMoreFilters,exact:true}).click();
 await search.fill('Ljubljana');
 await expect(toggle).toHaveText(labels.marketplaceFilters+' (1)');
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 1');
 await board.getByRole('button',{name:labels.routeSave}).click();
 await board.getByRole('button',{name:labels.marketplaceClearFilters}).click();
 await expect(search).toHaveValue('');
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 2');
 await board.getByRole('button',{name:labels.routeRestore}).click();
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 1');
 await toggle.click();
 await board.getByRole('button',{name:labels.mapSelectRoute,exact:true}).click();
 await expect(board.getByRole('img',{name:labels.marketplaceMap})).toBeVisible();
 await board.getByRole('button',{name:labels.marketplaceList,exact:true}).click();
 await expect(board.getByRole('heading',{name:'Ljubljana, Slovenia → Germany'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 const result=board.getByRole('link',{name:'Ljubljana, Slovenia → Germany'});
 const facts=result.locator('xpath=ancestor::li').locator('.marketplace-card-details');
 await expect(facts.getByText('410 kg')).toBeVisible();
 await expect(facts.getByText(labels.requestLength)).toBeVisible();
 await expect(facts.getByText(labels.marketplaceDimensions)).toHaveCount(0);
 await result.scrollIntoViewIfNeeded();
 const before=await page.evaluate(()=>window.scrollY);
 await result.press('Enter');
 await expect(page).toHaveURL(origin+links.load+'?id='+loadId);
 await page.goBack();
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 1');
 await expect(toggle).toHaveText(labels.marketplaceFilters+' (1)');
 await expect.poll(()=>page.evaluate(value=>Math.abs(window.scrollY-value),before)).toBeLessThan(4);
 await result.press('Enter');
 await page.getByRole('link',{name:labels.finderBackToResults}).click();
 await expect(page).toHaveURL(origin+links.findTransport+'?resume=1');
 await expect(count).toHaveText(labels.marketplaceResultCount+' · 1');
 await expect(toggle).toHaveText(labels.marketplaceFilters+' (1)');
 await expect(disclosure).not.toHaveAttribute('open','');
 await expect(result).toBeInViewport();
 await toggle.click();
 await expect(search).toHaveValue('Ljubljana');
});

test('a marketplace title is a keyboard link and the listing shows only the schematic route',async({page})=>{
 const {open}=await setup(page,{v7:true,marketplace:true});
 await page.setViewportSize({width:360,height:800});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('findTransport');
 const board=page.locator('#marketplaceLoads');
 const map=board.getByRole('img',{name:labels.marketplaceMap});
 await expect(map).toBeHidden();
 await board.getByRole('button',{name:labels.marketplaceMap,exact:true}).click();
 await expect(map).toBeVisible();
 await board.getByRole('button',{name:labels.marketplaceList,exact:true}).click();
 const title=page.locator('#marketplaceLoads').getByRole('link',{name:'Ljubljana, Slovenia → Germany'});
 await title.focus();
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(origin+links.load+'?id='+loadId);
 const detail=page.locator('.request-detail');
 await expect(detail.locator('.load-detail-route')).toContainText('Ljubljana');
 await expect(detail.locator('.load-detail-route')).toContainText('Germany');
 await expect(page.getByText('Synthetic pallets')).toBeVisible();
 await expect(detail.getByRole('img')).toBeHidden();
 await detail.getByText(labels.loadRouteMap,{exact:true}).click();
 await expect(detail.getByText(labels.loadRouteNote,{exact:true})).toBeVisible();
 await expect(page.getByText('Secret Lane 42')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

for(const role of ['carrier','customer']) test('delivery completion controls · '+role,async({page})=>{
 const {calls,open}=await setup(page,{v7:true,booking:true,deliveryRole:role});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open(role,'#booking-'+orderId);
 const details=page.locator('#booking-'+orderId);
 if(role==='carrier') {
  const pdf=Buffer.from('%PDF-fixture');
  await details.locator('[name=deliveryProof]').setInputFiles({name:'delivery.pdf',mimeType:'application/pdf',buffer:pdf});
  await details.getByRole('button',{name:labels.uploadDeliveryProof}).click();
  await expect(details.getByRole('button',{name:labels.downloadDeliveryProof})).toBeVisible();
  expect(calls.find(call=>call.path.endsWith('/upload_delivery_proof')).data).toEqual({p_order:orderId,p_document:pdf.toString('base64')});
 } else {
  await details.locator('summary').filter({hasText:labels.submitCarrierRating}).click();
  await details.getByLabel(labels.carrierRating).selectOption('5');
  await details.getByRole('button',{name:labels.submitCarrierRating}).click();
  await expect(details.getByText(labels.carrierRating+' · 5/5')).toBeVisible();
  expect(calls.find(call=>call.path.endsWith('/rate_completed_carrier')).data).toEqual({p_order:orderId,p_rating:5});
 }
});

test('customer can confirm a delivered payment from the order timeline',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,v8:true,booking:true,deliveredPayment:true});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('customer','#booking-'+orderId);
 const order=page.locator('#booking-'+orderId);
 await expect(order.locator('.booking-timeline [aria-current]')).toContainText(labels.delivered);
 const next=order.locator('.booking-next');
 const confirm=paymentCopy(1).confirmDelivery;
 await next.locator('summary').getByText(confirm,{exact:true}).click();
 await next.getByRole('button',{name:confirm,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/v8_payment_action'))?.data)
  .toMatchObject({p_action:'confirm',p_payment:orderId});
 await expect(next.locator('summary').getByText(confirm,{exact:true})).toHaveCount(0);
});

test('the owner can compare offers and cancel from the private part of a request',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,marketplace:true,requestRole:'owner'});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('load','?id='+loadId);
 await expect(page.locator('#marketplaceOffers').getByRole('heading',{name:'Marketplace Carrier'})).toBeVisible();
 await expect(page.getByText(/Secret Lane 42/)).toBeVisible();
 await page.locator('#requestAddresses summary').getByText(labels.requestCancel,{exact:true}).click();
 await page.getByRole('checkbox',{name:labels.requestCancelConfirm}).check();
 await page.getByRole('button',{name:labels.requestCancel,exact:true}).click();
 await expect(page.getByText(new RegExp(labels.cancelled))).toBeVisible();
 await expect(page.getByRole('button',{name:labels.requestCancel,exact:true})).toHaveCount(0);
 expect(calls.find(call=>call.path.endsWith('/cancel_marketplace_request'))?.data).toEqual({p_load:loadId});
});

test('workspace screenshot · mobile offer comparison and confirmed booking',async({page},info)=>{
 const {open,calls}=await setup(page,{v7:true,marketplace:true,comparison:'dates',booking:true,workspaceFixture:true});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await showDashboard(page,'marketplaceOffers');
 const offers=page.locator('#marketplaceOffers');
 const cards=offers.locator('.offer-card');
 await expect(cards).toHaveCount(2);
 await expect(page.locator('.mobile-quote')).toHaveCount(0);
 await expect(cards.first().locator('.offer-price strong')).toHaveText('€500.00');
 await cards.first().scrollIntoViewIfNeeded();
 await expect(cards.first().getByText(/4.7\/5/)).toBeVisible();
 await expect(cards.first().locator('.offer-facts').getByText('Fixture terms',{exact:true})).toBeVisible();
 await expect(cards.first().locator('.offer-terms').getByText('Fixture terms',{exact:true})).toBeHidden();
 await cards.first().getByText(labels.offerDetails,{exact:true}).click();
 await expect(cards.first().locator('.offer-terms').getByText('Fixture terms',{exact:true})).toBeVisible();
 await offers.getByRole('combobox',{name:labels.offerSort}).selectOption('offerLowestFirst');
 await expect(cards.first().getByRole('heading',{name:'Second Carrier'})).toBeVisible();
 await expect(cards.first().locator('.offer-price strong')).toHaveText('€400.00');
 await offers.getByRole('combobox',{name:labels.offerSort}).selectOption('offerEarliestDate');
 await expect(cards.first().getByRole('heading',{name:'Marketplace Carrier'})).toBeVisible();
 await offers.getByRole('combobox',{name:labels.offerSort}).selectOption('offerLowestFirst');
 await offers.screenshot({path:info.outputPath('portal-offer-comparison.png'),animations:'disabled'});
 await cards.first().locator('summary').getByText(labels.accept,{exact:true}).click();
 await expect(cards.first().locator('.offer-selection-recap')).toContainText('Second Carrier');
 await expect(cards.first().locator('.offer-selection-recap')).toContainText('€400.00');
 await cards.first().getByRole('checkbox',{name:bookingCopy(1).bookingConfirm}).check();
 await cards.first().getByRole('button',{name:labels.accept,exact:true}).click();
 const booking=offers.getByRole('link',{name:labels.orderOpen,exact:true});
 await expect(booking).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/decide_marketplace_offer'))?.data).toEqual({p_offer:chatId,p_accept:true});
 await booking.click();
 await expect(page.locator('#booking-'+orderId)).toHaveAttribute('open','');
});

test('customer can choose a marketplace bid outside the legacy payable list',async({page})=>{
 const {open}=await setup(page,{v7:true,v8:true,marketplace:true,comparison:true});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await showDashboard(page,'marketplaceOffers');
 const offer=page.locator('#marketplaceOffers .offer-card').filter({has:page.getByRole('heading',{name:'Second Carrier'})});
 const accept=paymentCopy(1).payBid;
 const button=offer.getByRole('button',{name:accept,exact:true});
 await expect(button).toBeHidden();
 await offer.locator('summary').filter({hasText:'Review before payment'}).click();
 const recap=offer.locator('.offer-selection-recap');
 await expect(recap).toContainText('Second Carrier');
 await expect(recap).toContainText('€400.00');
 await expect(recap).toContainText('Included');
 await expect(recap).toContainText('Second terms');
 await expect(recap).toContainText('binding once payment is confirmed');
 await expect(offer.getByRole('button',{name:accept,exact:true})).toBeVisible();
});

test('customer can decline a directly submitted carrier offer',async({page})=>{
 const {calls,open}=await setup(page,{v7:true,marketplace:true});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'marketplaceOffers');
 const offers=page.locator('#marketplaceOffers');
 await expect(offers.getByRole('heading',{name:'Marketplace Carrier'})).toBeVisible();
 await expect(offers.getByRole('heading',{name:'Pickup fixture → Delivery fixture',exact:true})).toBeVisible();
 await offers.locator('summary').filter({hasText:labels.marketplaceReject}).click();
 await offers.getByRole('button',{name:labels.marketplaceReject,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/decide_marketplace_offer'))?.data).toEqual({p_offer:loadId,p_accept:false});
});

test('signing out in a second tab removes private information from an open request',async({page,context})=>{
 const options={v7:true,marketplace:true,requestRole:'owner',authNavigation:true};
 const {open}=await setup(page,options);
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('load','?id='+loadId);
 await expect(page.getByText(/Secret Lane 42/)).toBeVisible();
 const other=await context.newPage();
 const tab=await setup(other,options);
 await tab.open('logout');
 await other.locator('main').getByRole('button',{name:labels.logout,exact:true}).click();
 await expect(page.getByText(/Secret Lane 42/)).toHaveCount(0);
 await expect(page.getByText('Synthetic pallets')).toBeVisible();
 await expect(page.locator('header').getByRole('link',{name:labels.login,exact:true})).toBeVisible();
});

const authSessionKey='dz-sb-dz-fixture-auth-token';
const authLabels={
 sl:{management:'Upravljanje',menu:'Meni'},
 en:{management:'Management',menu:'Menu'},
 de:{management:'Verwaltung',menu:'Menü'}
};

for(const lang of ['sl','en','de']) {
 test('shared login, refresh, a new tab and cross-tab logout · '+lang,async({page,context})=>{
  const {open,dictionary}=await setup(page,{lang,authNavigation:true,manager:true});
  await page.setViewportSize({width:390,height:850});
  await open('login');
  await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
  await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
  await expect(page.getByRole('checkbox',{name:dictionary.remember})).not.toBeChecked();
  await page.getByRole('button',{name:dictionary.login,exact:true}).click();
  await expect(page).toHaveURL(new RegExp(v7Routes[lang].customer+'/$'));
  await open('home');
  await page.getByRole('button',{name:authLabels[lang].menu,exact:true}).click();
  const header=page.locator('header');
  await expect(header.getByRole('link',{name:dictionary.login,exact:true})).toBeHidden();
  await expect(header.getByRole('link',{name:authLabels[lang].management,exact:true})).toBeHidden();
  const account=header.locator('.header-actions .header-account');
  await account.locator('summary').click();
  await expect(account.getByRole('link',{name:dictionary.dashboardCustomerTrips,exact:true})).toBeVisible();
  await account.getByRole('link',{name:dictionary.accountSettingsTitle,exact:true}).click();
  await expect(page.getByText(user.email,{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByText(user.email,{exact:true})).toBeVisible();
  const second=await context.newPage();
  const tab=await setup(second,{lang,authNavigation:true});
  await tab.open('home');
  await expect(second.locator('header').locator('.header-account > summary')).toBeVisible();
  const homeTab=await context.newPage();
  const home=await setup(homeTab,{lang,authNavigation:true});
  await home.open('home');
  await expect(homeTab.locator('header').locator('.header-account > summary')).toBeVisible();
  await second.locator('header .header-account > summary').click();
  await second.locator('header').getByRole('button',{name:dictionary.logout,exact:true}).click();
  await expect(second).toHaveURL(new RegExp(v7Routes[lang].login+'/$'));
  await expect(page).toHaveURL(new RegExp(v7Routes[lang].login+'/$'));
  await expect(page.getByText(user.email,{exact:true})).toBeHidden();
  await expect(homeTab.locator('header').getByRole('link',{name:dictionary.login,exact:true})).toBeVisible();
  await tab.open('home');
  await expect(second.locator('header').getByRole('link',{name:dictionary.login,exact:true})).toBeVisible();
 });

 for(const remembered of [false,true]) test('browser restart '+(remembered?'with':'without')+' remember me · '+lang,async({launchOptions})=>{
  const profile=await mkdtemp(join(tmpdir(),'dzt-auth-browser-'));
  let persistent;
  try {
   persistent=await chromium.launchPersistentContext(profile,launchOptions);
   const page=persistent.pages()[0];
   const options={lang,authNavigation:true,allowRefresh:true};
   const {open,dictionary}=await setup(page,options);
   await open('login');
   await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
   await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
   const remember=page.getByRole('checkbox',{name:dictionary.remember});
   await expect(remember).not.toBeChecked();
   if(remembered) await remember.check();
   await page.getByRole('button',{name:dictionary.login,exact:true}).click();
   await expect(page).toHaveURL(new RegExp(v7Routes[lang].customer+'/$'));
   await persistent.close();
   persistent=await chromium.launchPersistentContext(profile,launchOptions);
   const restarted=persistent.pages()[0];
   const tab=await setup(restarted,options);
   await tab.open('home');
   const header=restarted.locator('header');
   if(remembered) {
    await expect(header.locator('.header-account > summary')).toBeVisible();
    const originalDeadline=await restarted.evaluate(key=>JSON.parse(localStorage.getItem(key)).expiresAt,authSessionKey);
    await restarted.evaluate(key=>{
     const stored=JSON.parse(localStorage.getItem(key));
     const session=JSON.parse(stored.value);
     stored.value=JSON.stringify({...session,expires_at:1});
     localStorage.setItem(key,JSON.stringify(stored));
    },authSessionKey);
    await restarted.reload();
    await expect.poll(()=>tab.calls.some(call=>call.search.includes('grant_type=refresh_token'))).toBeTruthy();
    await expect(header.locator('.header-account > summary')).toBeVisible();
    expect(await restarted.evaluate(key=>JSON.parse(localStorage.getItem(key)).expiresAt,authSessionKey)).toBe(originalDeadline);
    await restarted.clock.install();
    await restarted.reload();
    await expect(header.locator('.header-account > summary')).toBeVisible();
    await restarted.clock.fastForward(7*24*60*60*1000);
    await expect(header.getByRole('link',{name:dictionary.login,exact:true})).toBeVisible();
    expect(await restarted.evaluate(key=>localStorage.getItem(key),authSessionKey)).toBeNull();
   } else {
    await expect(header.getByRole('link',{name:dictionary.login,exact:true})).toBeVisible();
    await expect(header.locator('.header-account > summary')).toBeHidden();
   }
  } finally {
   await persistent?.close();
   await rm(profile,{recursive:true,force:true});
  }
 });
}

for(const lang of ['sl','en','de']) test('customer request receipt, first offer and private conversation · '+lang,async({page})=>{
 const {open,calls,dictionary,receiveOffer}=await setup(page,{v7:true,booking:true,lang,followUp:true});
 const bookingLabels=bookingCopy(['sl','en','de'].indexOf(lang));
 await page.setViewportSize({width:320,height:820});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'newInquiry');
 const entry=page.locator('#newInquiry');
 await entry.getByLabel(dictionary.origin,{exact:true}).fill('Murska Sobota');
 await entry.getByLabel(dictionary.destination,{exact:true}).fill('Maribor');
 await entry.getByLabel(dictionary.description,{exact:true}).fill('Development-only cargo details');
 const submit=entry.getByRole('button',{name:dictionary.submit,exact:true});
 await submit.click();
 await expect(entry.getByText(dictionary.error,{exact:true})).toBeVisible();
 await expect(entry.getByLabel(dictionary.description,{exact:true})).toHaveValue('Development-only cargo details');
 await submit.click();
 await expect(entry.getByRole('heading',{name:dictionary.inquiryReceived})).toBeFocused();
 await expect(entry.getByText('Murska Sobota → Maribor')).toBeVisible();
 await expect(entry.getByText(new RegExp(loadReference))).toBeVisible();
 const submissions=()=>calls.filter(call=>call.path.endsWith('/submit_customer_inquiry'));
 expect(submissions()).toHaveLength(2);
 expect(submissions()[0].data.p_request).toBe(submissions()[1].data.p_request);
 await entry.getByRole('link',{name:dictionary.inquiryViewRequest}).click();
 const request=page.locator('#inProgress li.transport-card').filter({hasText:'Murska Sobota → Maribor'});
 await expect(request.getByText(dictionary.requestAwaitingReview)).toBeVisible();
 await expect(request.getByRole('link',{name:dictionary.inquiryOpenChat})).toHaveCount(0);
 await page.reload();
 await expect(request.getByText(dictionary.requestAwaitingReview)).toBeVisible();
 expect(submissions()).toHaveLength(2);

 receiveOffer();
 await request.getByRole('button',{name:dictionary.inquiryRefresh}).click();
 const offersLink=request.getByRole('link',{name:dictionary.compareOfferCount.replace('{count}','1')});
 await expect(offersLink).toHaveClass(/primary/);
 await offersLink.focus();
 await page.keyboard.press('Enter');
 const offer=page.locator('#marketplaceOffers .offer-card');
 await expect(offer.getByRole('heading',{name:'Marketplace Carrier'})).toBeVisible();
 await expect(page.locator('.offer-comparison[data-inquiry-focus]')).toBeFocused();
 await expect(offer.locator('.offer-price strong')).toContainText('500');
 await expect(offer.locator('.offer-facts')).toContainText(dictionary.offerMissingValue);
 await expect(offer.locator('.offer-condition-preview')).toContainText('schriftlicher Lieferterminbestätigung');
 const details=offer.locator('.offer-terms summary');
 await details.focus();
 await page.keyboard.press('Enter');
 await expect(offer.locator('.offer-terms')).toHaveAttribute('open','');
 expect(calls.filter(call=>call.path.endsWith('/decide_marketplace_offer'))).toHaveLength(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await offer.locator('summary').getByText(dictionary.accept,{exact:true}).click();
 await offer.getByRole('checkbox',{name:bookingLabels.bookingConfirm}).check();
 await offer.getByRole('button',{name:dictionary.accept,exact:true}).click();
 const conversation=offer.getByRole('link',{name:dictionary.inquiryOpenChat});
 await expect(conversation).toBeVisible();
 await conversation.click();
 await expect(page.getByText('Synthetic private message',{exact:true})).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/decide_marketplace_offer'))?.data).toEqual({p_offer:loadId,p_accept:true});
 expect(calls.some(call=>call.path.includes('transport-payments') || call.path.includes('transport-email'))).toBe(false);
});

for(const lang of ['sl','en','de']) test('link a guest request to a signed-in account and open its conversation · '+lang,async({page})=>{
 const {open,calls,dictionary}=await setup(page,{lang,claimFixture:true,v7:true,v8:true,booking:true});
 const requestCalls=()=>calls.filter(call=>call.path==='/api/guest-claim');
 const portal=page.locator('[data-portal-body]');
 await page.setViewportSize({width:320,height:820});
 await open('claimInquiry','#claim='+'9'.repeat(64));
 await expect(portal.getByText(dictionary.claimSignIn)).toBeVisible();
 expect(new URL(page.url()).hash).toBe('');
 await page.reload();
 await expect(portal.getByText(dictionary.claimSignIn)).toBeVisible();
 expect(requestCalls()).toHaveLength(0);
 await portal.getByRole('link',{name:dictionary.login,exact:true}).click();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 const confirm=portal.getByRole('button',{name:dictionary.claimConfirm});
 await expect(confirm).toBeVisible();
 expect(requestCalls()).toHaveLength(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await confirm.focus();
 await page.keyboard.press('Enter');
 await expect(page.locator('#inProgress')).toContainText(dictionary.claimLinked);
 await expect(page.locator('#inProgress')).toContainText('Fixture claimed pickup → Fixture claimed delivery');
 await page.locator('#inProgress').getByRole('link',{name:dictionary.compareOfferCount.replace('{count}','1')}).click();
 const offer=page.locator('#offers .offer-card');
 await expect(offer.getByText(dictionary.guestManualOffer)).toBeVisible();
 await offer.locator('summary').getByText(dictionary.accept,{exact:true}).click();
 await offer.getByRole('checkbox',{name:bookingCopy(['sl','en','de'].indexOf(lang)).bookingConfirm}).check();
 await offer.getByRole('button',{name:dictionary.accept,exact:true}).click();
 await showDashboard(page,'inProgress');
 await page.locator('#inProgress').getByRole('link',{name:dictionary.inquiryOpenChat}).click();
 await expect(page.getByText('Synthetic private message',{exact:true})).toBeVisible();
 expect(requestCalls()).toHaveLength(1);
 expect(calls.some(call=>call.path==='/api/transport-payments')).toBe(false);
});

test('wrong or expired link is reported without exposing request data',async({page})=>{
 const {open,dictionary}=await setup(page,{claimFixture:true,v7:true});
 await open('claimInquiry','#claim='+'0'.repeat(64));
 await page.locator('[data-portal-body]').getByRole('link',{name:labels.login,exact:true}).click();
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await page.getByRole('button',{name:dictionary.claimConfirm}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(dictionary.claimInvalid);
 await expect(page.getByText('Fixture claimed pickup')).toHaveCount(0);
});

test('registering and verifying email returns to the explicit claim confirmation',async({page})=>{
 const {open,calls}=await setup(page,{claimFixture:true,v7:true});
 await open('claimInquiry','#claim='+'9'.repeat(64));
 await page.locator('[data-portal-body]').getByRole('link',{name:labels.register,exact:true}).click();
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByLabel(labels.confirmPassword,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.register,exact:true}).click();
 await expect(page.locator('[data-portal-status]')).toHaveText(labels.registrationNext);
 await open('verify','#token_hash=fixture-verify&type=email');
 await expect(page.getByRole('button',{name:labels.claimConfirm})).toBeVisible();
 expect(calls.filter(call=>call.path==='/api/guest-claim')).toHaveLength(0);
});

test('private portal deep link survives sign-in and reads only the displayed conversation',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,workspaceFixture:true});
 await open('customer','#chat-'+chatId);
 const signIn=page.locator('[data-portal-body]').getByRole('link',{name:labels.login});
 await expect(signIn).toHaveAttribute('href',new RegExp('record=chat-'+chatId+'$'));
 await signIn.click();
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer+'#chat-'+chatId);
 await expect(page.locator('[data-chat-log]').getByText('Synthetic private message')).toBeVisible();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/mark_portal_conversation_read'))?.data)
  .toEqual({p_conversation:chatId,p_message:loadId});
 await expect(page.locator('#notifications').getByRole('link',{name:loadReference})).toHaveCount(0);
});

test('retry after a lost response keeps the original message request key',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,workspaceFixture:true,chatRetry:true});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'chat-'+chatId);
 await page.getByLabel(labels.message,{exact:true}).fill('Preserved reply');
 await page.getByRole('button',{name:labels.sendMessage,exact:true}).click();
 await expect(page.getByText(labels.workChatSendError)).toBeVisible();
 await expect(page.getByLabel(labels.message,{exact:true})).toHaveValue('Preserved reply');
 await page.getByRole('button',{name:labels.workRetry,exact:true}).click();
 await expect(page.getByLabel(labels.message,{exact:true})).toHaveValue('');
 await expect(page.locator('[data-chat-log]').getByText('Preserved reply')).toHaveCount(1);
 const attempts=calls.filter(call=>call.path.endsWith('/send_transport_message'));
 expect(attempts).toHaveLength(2);
 expect(attempts[0].data).toEqual(attempts[1].data);
});

for(const role of ['customer','carrier','manager']) for(const viewport of ['desktop','mobile']) {
 test('workspace screenshot · '+role+' · '+viewport,async({page},testInfo)=>{
  const {open,dictionary}=await setup(page,{lang:'sl',v7:true,manager:role==='manager',partner:role==='carrier',
   marketplace:role==='customer',workspaceFixture:true,booking:true,authNavigation:true,
   noticeState:{read:false,...(role==='customer'?{feed:[{
    id:chatId,quote_id:loadId,event:'portal_offer',reference:loadId,read_at:null,
    pickup:'Murska Sobota',delivery:'Maribor',created_at:'2026-12-12T13:00:00Z'
   }]}:{})}});
  await page.setViewportSize(viewport==='desktop'?{width:1366,height:960}:{width:390,height:844});
  await open('login');
  await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
  await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:dictionary.login,exact:true}).click();
  await expect(page).toHaveURL(new RegExp(v7Routes.sl[role]+'/$'));
  await expect(page.locator('#overview')).toBeVisible();
  await expect(page.locator('#overview').getByRole('heading',{name:role==='customer'?dictionary.accountNext:dictionary.workAttention})).toBeVisible();
  if(role==='manager') {
   await expect(page.locator('#managerWork')).toContainText(loadReference);
   await expect(page.locator('#managerWork h2')).toHaveText(dictionary.workQueue);
  }
  if(role==='customer') await expect(page.locator('[data-notice-badge]')).toHaveText('1');
  if(role==='carrier') {
   const tasks=page.locator('#overview .workspace-attention');
   await expect(tasks.getByRole('link',{name:dictionary.inquiryOpenChat})).toBeVisible();
   await expect(tasks.getByRole('link',{name:dictionary.workConfirmPickup})).toHaveAttribute('href','#action-'+orderId);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport==='desktop'?1366:390);
  if(pilotBuild) {
   const audit=await new AxeBuilder({page}).include('#overview').withRules(['color-contrast']).analyze();
   expect(audit.violations).toEqual([]);
  }
  await page.screenshot({path:testInfo.outputPath('portal-'+role+'-'+viewport+'.png'),fullPage:true,animations:'disabled'});
  if(role==='carrier') {
   await page.locator('#overview .workspace-attention').getByRole('link',{name:dictionary.workConfirmPickup}).click();
   await expect(page.locator('#action-'+orderId)).toHaveAttribute('open','');
   await expect(page.locator('#action-'+orderId).getByRole('checkbox')).toBeVisible();
  }
  if(role==='manager') {
   const more=page.locator('.dashboard-sections .dashboard-more > summary');
   await more.press('Enter');
   const directory=page.getByRole('link',{name:dictionary.customerDirectory,exact:true});
   await expect(directory).toBeVisible();
   await directory.press('Enter');
   const search=page.getByRole('searchbox',{name:dictionary.customerSearch});
   await search.fill('Fixture Logistics');
   await page.locator('#customerDirectory').getByRole('button',{name:dictionary.search,exact:true}).click();
   await expect(page.locator('#customerDirectory')).toContainText('directory@example.invalid');
   const openAccount=page.getByRole('button',{name:dictionary.customerOpen,exact:true});
   await openAccount.click();
   const dialog=page.getByRole('dialog',{name:'Fixture Transport Client'});
   await expect(dialog).toContainText('Fixture Logistics');
   await expect(dialog).toContainText(dictionary.customerMissing);
   await page.screenshot({path:testInfo.outputPath('portal-customer-directory-'+viewport+'.png'),animations:'disabled'});
   await page.keyboard.press('Escape');
   await expect(search).toHaveValue('Fixture Logistics');
   await expect(openAccount).toBeFocused();
  }
  if(role==='customer') {
   await open(role,'#notifications');
   await expect(page.locator('#notifications time')).toBeVisible();
   await page.screenshot({path:testInfo.outputPath('portal-notifications-'+viewport+'.png'),fullPage:true,animations:'disabled'});
   await open(role,'#chat-'+chatId);
   const thread=page.getByRole('dialog',{name:'Synthetic Carrier'});
   await expect(thread).toBeVisible();
   await expect(thread.getByRole('log')).toContainText('Synthetic private message');
   expect(await thread.evaluate(dialog=>dialog.matches(':modal'))).toBe(viewport==='mobile');
   await page.screenshot({path:testInfo.outputPath('portal-chat-'+viewport+'.png'),fullPage:true,animations:'disabled'});
  }
 });
}

test('thread pagination and reconnect recover messages without duplicating them',async({page})=>{
 const {open,addThreadReplies}=await setup(page,{v7:true,workspaceFixture:true,longChat:true});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'chat-'+chatId);
 const thread=page.locator('[data-chat-log]');
 await expect(thread.locator('.message-bubble')).toHaveCount(100);
 await page.getByRole('button',{name:labels.workOlder}).click();
 await expect(thread.locator('.message-bubble')).toHaveCount(130);
 await expect(thread.getByText('Thread message 1',{exact:true})).toBeVisible();
 addThreadReplies();
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect(thread.locator('.message-bubble')).toHaveCount(250);
 await expect(thread.getByText('Thread message 250',{exact:true})).toHaveCount(1);
});

test('admin queue keeps its search when a record is opened and closed',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,workspaceFixture:true,manager:true,lang:'de'});
 const copy=localizedLabels(2);
 await page.setViewportSize({width:320,height:740});
 await open('login');
 await page.getByLabel(copy.email,{exact:true}).fill(user.email);
 await page.getByLabel(copy.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:copy.login,exact:true}).click();
 const queue=page.locator('#managerWork');
 await page.getByRole('link',{name:copy.workQueue,exact:true}).press('Enter');
 await queue.getByRole('button',{name:copy.managerQueueFilters}).press('Enter');
 const status=queue.locator('select[name=kind]');
 await status.selectOption('incoming');
 await queue.getByLabel(copy.reference).fill(loadReference);
 const search=queue.getByRole('button',{name:copy.search,exact:true});
 await search.click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/portal_admin_work')).at(-1)?.data)
  .toMatchObject({p_reference:loadReference,p_kind:'incoming'});
 await expect(search).toBeEnabled();
 await expect(queue.getByText('2 Tage',{exact:true})).toBeVisible();
 const action=queue.getByRole('button',{name:copy.workReviewInquiry});
 await action.focus();
 await page.keyboard.press('Enter');
 const panel=page.getByRole('dialog');
 await expect(panel).toBeVisible();
 await expect(panel).toContainText(loadReference);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.keyboard.press('Escape');
 await expect(panel).not.toBeVisible();
 await expect(queue.getByLabel(copy.reference)).toHaveValue(loadReference);
 await expect(status).toHaveValue('incoming');
 await expect(queue.getByText('2 Tage',{exact:true})).toBeVisible();
 await expect(action).toBeFocused();
});

test('open mobile inbox fits 320 px and keeps the composer inside the dialog',async({page})=>{
 const {open}=await setup(page,{v7:true,workspaceFixture:true,lang:'de'});
 const copy=localizedLabels(2);
 await page.setViewportSize({width:320,height:700});
 await open('login');
 await page.getByLabel(copy.email,{exact:true}).fill(user.email);
 await page.getByLabel(copy.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:copy.login,exact:true}).click();
 await showDashboard(page,'chat-'+chatId);
 const thread=page.getByRole('dialog',{name:'Synthetic Carrier'});
 await expect(thread).toBeVisible();
 await thread.getByRole('textbox',{name:copy.message}).focus();
 const composer=await thread.getByRole('textbox',{name:copy.message}).boundingBox();
 expect(composer.y+composer.height).toBeLessThanOrEqual(700);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await page.keyboard.press('Escape');
 await expect(thread).not.toBeVisible();
 await expect(page.locator('#chat summary')).toBeFocused();
});

test('workspace screenshot · mobile bell isolates chat and restores both quote targets through sign-in',async({page,context},info)=>{
 const makeNotice=(id,quote)=>({id,quote_id:quote,event:'portal_offer',reference:loadId,read_at:null,
  pickup:'Ljubljana',delivery:'München',created_at:'2026-12-12T13:00:00Z'});
 const first=makeNotice('77200000-0000-0000-0000-000000000001',loadId);
 const second=makeNotice('77200000-0000-0000-0000-000000000002',chatId);
 const noticeState={read:false,feed:[first,second]};
 const options={v7:true,workspaceFixture:true,authNavigation:true,marketplace:true,comparison:'mixed',
  canonicalRequest:true,requestRole:'owner',noticeState};
 const {open}=await setup(page,options);
 const login=async tab=>{
  await tab.getByLabel(labels.email,{exact:true}).fill(user.email);
  await tab.getByLabel(labels.password,{exact:true}).fill(secret);
  await tab.getByRole('button',{name:labels.login,exact:true}).click();
 };
 await page.setViewportSize({width:320,height:760});
 await open('login');
 await login(page);
 const bell=page.locator('[data-notice-bell]');
 const badge=bell.locator('[data-notice-badge]');
 await expect(badge).toHaveText('2');
 await expect(page.locator('.dashboard-sections [data-unread]')).toHaveAttribute('data-unread','1');
 await bell.locator('summary').click();
 await expect(bell.getByText('New offer for Ljubljana → München')).toHaveCount(2);
 await expect(badge).toHaveText('2');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 const target=origin+links.load+'?ref='+loadId;
 const actions=bell.getByRole('link',{name:labels.notificationOpenOffer});
 await expect(actions.nth(0)).toHaveAttribute('href',links.load+'?ref='+loadId+'#offer-'+loadId);
 await expect(actions.nth(1)).toHaveAttribute('href',links.load+'?ref='+loadId+'#offer-'+chatId);
 await actions.nth(0).click();
 await expect(page).toHaveURL(target+'#offer-'+loadId);
 await expect(page.locator('#offer-'+loadId)).toBeFocused();
 await expect(page.locator('#offer-'+chatId)).toBeVisible();
 const comparison=page.locator('#marketplaceOffers .offer-comparison');
 await expect(comparison.locator('.offer-card')).toHaveCount(3);
 await page.screenshot({path:info.outputPath('portal-mobile-offer-comparison.png')});
 await expect(comparison.getByRole('heading',{name:'Manager offer'})).toBeVisible();
 await expect(page.locator('.customer-journey-status')).toContainText('Published');
 const other=await context.browser().newContext();
 try {
  const signedOut=await other.newPage();
  const {open:visit}=await setup(signedOut,options);
  await visit('load','?ref='+loadId+'#offer-'+chatId);
  await signedOut.locator('[data-portal-body]').getByRole('link',{name:labels.login,exact:true}).click();
  await login(signedOut);
  await expect(signedOut).toHaveURL(target+'#offer-'+chatId);
  await expect(signedOut.locator('#offer-'+chatId)).toBeFocused();
 } finally {await other.close();}
 await open('customer','#notifications');
 const history=page.locator('#notifications');
 await history.getByRole('button',{name:labels.markRead}).first().click();
 await expect(badge).toHaveText('1');
 await history.getByRole('button',{name:labels.notificationMarkAll}).click();
 await expect(badge).toBeHidden();
 await expect(history.getByRole('link',{name:labels.notificationOpenOffer})).toHaveCount(2);
 await expect(page.locator('.dashboard-sections [data-unread]')).toHaveAttribute('data-unread','1');
 expect(noticeState.read).toBe(false);
});

test('reading a notification updates the counter in a second tab without a refresh',async({page,context})=>{
 const noticeState={read:false};
 const fixture={v7:true,workspaceFixture:true,noticeState};
 const {open}=await setup(page,fixture);
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'notifications');
 const second=await context.newPage();
 const tab=await setup(second,fixture);
 await tab.open('customer','#notifications');
 const badge=second.locator('.dashboard-sections [data-unread]');
 await expect(badge).toHaveAttribute('data-unread','1');
 await page.locator('#notifications').getByRole('button',{name:labels.markRead}).click();
 await expect(badge).toHaveAttribute('data-unread','');
});

for(const [lang,device] of [['sl','desktop'],['en','desktop'],['de','mobile']]) {
 test('workspace screenshot · operator · '+lang+' · '+device,async({page},testInfo)=>{
  const {open,dictionary,calls}=await setup(page,{lang,operatorFixture:{approved:true}});
  await page.setViewportSize(device==='mobile'?{width:320,height:760}:{width:1366,height:900});
  await open('login');
  await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
  await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:dictionary.login,exact:true}).click();
  await expect(page).toHaveURL(new RegExp(v7Routes[lang].operator+'/$'));
  await expect(page.getByRole('link',{name:'1 '+dictionary.opToday})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(device==='mobile'?320:1366);
  await page.screenshot({path:testInfo.outputPath('portal-operator-'+lang+'-'+device+'.png'),fullPage:true});
  const audit=await new AxeBuilder({page}).include('.operator-dashboard').withRules(['color-contrast']).analyze();
  expect(audit.violations).toEqual([]);

  const nav=page.getByRole('navigation',{name:dictionary.operator,exact:true});
  await nav.getByRole('link',{name:dictionary.opContacts,exact:true}).click();
  await expect(page.getByRole('heading',{name:'Synthetic lead',exact:true})).toBeVisible();
  await page.getByRole('button',{name:dictionary.opInvite,exact:true}).click();
  await expect(page.getByText(dictionary.opInviteSent)).toBeVisible();

  await nav.getByRole('link',{name:dictionary.workspaceOperatorReferrals,exact:true}).click();
  await expect(page.getByRole('textbox',{name:dictionary.opCarrier,exact:true})).toHaveValue(new RegExp('role=carrier#ref='+orderId+'$'));
  await nav.getByRole('link',{name:dictionary.workspaceOperatorActivity,exact:true}).click();
  await page.getByRole('button',{name:/Fixture customer/}).click();
  await expect(page.getByRole('log')).toContainText('Fixture support question');
  await page.getByLabel(dictionary.message,{exact:true}).fill('Fixture operator reply');
  await page.getByRole('button',{name:dictionary.opSend}).click();
  await expect.poll(()=>calls.find(call=>call.path.endsWith('/operator_support_send'))?.data.p_body).toBe('Fixture operator reply');
  await expect(page.getByRole('log')).toContainText('Fixture operator reply');
  await page.screenshot({path:testInfo.outputPath('portal-operator-support-'+lang+'-'+device+'.png'),fullPage:true});
 });
}

for(const role of ['customer','carrier']) test('operator referral reaches '+role+' registration metadata',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{partner:true,operatorFixture:{approved:false}});
 await open('register','?role='+role+'#invite='+chatId);
 await expect(page.getByText(dictionary.operatorReferralHelp)).toBeVisible();
 await open('register','?role='+role+'#ref='+orderId);
 await expect(page.getByText(dictionary.operatorReferralHelp)).toBeVisible();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByLabel(dictionary.confirmPassword,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.register,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/signup'))?.data.data).toMatchObject({
  dz_signup_intent:role,dz_operator_invite:chatId,dz_operator_ref:orderId
 });
});

for(const width of [320,1280]) test('workspace screenshot · operator and sign-in entry · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{operatorFixture:{approved:true}});
 await page.setViewportSize({width,height:900});
 await open('operator');
 const entry=page.locator('.operator-entry-shell');
 await expect(entry.getByRole('heading',{name:dictionary.operatorEntryTitle})).toBeVisible();
 await expect(entry.getByRole('link',{name:dictionary.support})).toBeVisible();
 await expect(entry.getByRole('link',{name:dictionary.login})).toHaveAttribute('href',links.login+'?next=operator');
 expect(calls.some(call=>call.path.endsWith('/operator_workspace'))).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await page.screenshot({path:info.outputPath('portal-operator-entry-'+width+'.png')});
 await entry.getByRole('link',{name:dictionary.login}).click();
 await expect(page.getByRole('heading',{name:dictionary.login,exact:true})).toBeVisible();
 if(pilotBuild) await expect(page.getByRole('link',{name:dictionary.forgot,exact:true})).toBeVisible();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 const password=page.getByLabel(dictionary.password,{exact:true});
 await password.fill(secret);
 await page.getByRole('button',{name:dictionary.showPassword,exact:true}).click();
 await expect(password).toHaveAttribute('type','text');
 await page.getByRole('button',{name:dictionary.hidePassword,exact:true}).click();
 await expect(password).toHaveAttribute('type','password');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 await password.clear();
 await page.getByLabel(dictionary.email,{exact:true}).clear();
 await password.blur();
 await page.mouse.move(0,0);
 await page.screenshot({path:info.outputPath('portal-sign-in-'+width+'.png')});
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await password.fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.operator);
 await expect.poll(()=>calls.some(call=>call.path.endsWith('/operator_workspace'))).toBe(true);
});

for(const lang of ['sl','de']) test('localized operator entry and sign-in fit 320 px · '+lang,async({page})=>{
 const {open,dictionary}=await setup(page,{lang,operatorFixture:{approved:true}});
 await page.setViewportSize({width:320,height:900});
 await open('operator');
 const entry=page.locator('.operator-entry-shell');
 await expect(entry.getByRole('heading',{name:dictionary.operatorEntryTitle})).toBeVisible();
 await entry.getByRole('link',{name:dictionary.login}).click();
 await expect(page.getByRole('button',{name:dictionary.showPassword})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

test('a signed-in account without an operator role cannot open the operator workspace',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{operatorFixture:{approved:false}});
 await open('login','?next=operator');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('operator');
 await expect(page.locator('[data-portal-status]')).toHaveText(dictionary.accessDenied);
 expect(calls.some(call=>call.path.endsWith('/operator_workspace'))).toBe(false);
});

test('unpublished request reference survives sign-in and keeps the private details scoped',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{canonicalRequest:true,lang:'de'});
 await page.setViewportSize({width:320,height:780});
 await open('load','?ref='+loadId);
 await expect(page.getByText('Private cargo details')).toHaveCount(0);
 await page.locator('[data-portal-body]').getByRole('link',{name:dictionary.login}).click();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(new RegExp('/de/fracht/\\?ref='+loadId+'$'));
 await expect(page.getByText('Private cargo details')).toBeVisible();
 await expect(page.getByRole('link',{name:dictionary.requestBackToTrips,exact:true})).toHaveAttribute('href',new RegExp('#request-'+orderId+'$'));
 expect(calls.filter(call=>call.path.endsWith('/transport_request_page')).map(call=>call.data.p_reference)).toEqual([loadId,loadId]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});


for(const role of ['customer','carrier']) test('workspace screenshot · trip issue from signed-out link · '+role,async({page},info)=>{
 const {open,dictionary}=await setup(page,{v7:true,workspaceFixture:true,partner:role==='carrier',tripFixture:'cancellation'});
 const width=role==='customer'?320:1366;
 await page.setViewportSize({width,height:900});
 await open('load','?ref='+loadId+'#trip-cancellation');
 await expect(page.getByText('Fixture date change')).toHaveCount(0);
 await page.locator('[data-portal-body]').getByRole('link',{name:dictionary.login}).click();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.load+'?ref='+loadId+'#trip-cancellation');
 const issue=page.locator('#requestDetails .trip-issue');
 await expect(issue).toContainText(bookingCopy(1).changed_terms);
 await expect(issue).toContainText(dictionary.workCarrierNext);
 await expect(page.locator('#requestDetails .button.primary')).toHaveText(dictionary.tripReviewCase);
 await expect(page.locator('#trip-cancellation')).toBeFocused();
 await expect(page.locator('[data-portal=load]')).not.toHaveAttribute('data-load-pending','');
 await expect(page.getByText('Fixture date change')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-trip-'+role+'.png'),fullPage:true});
});

for(const mode of ['failed','review']) test('trip payment only offers Checkout when retry is available · '+mode,async({page})=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,v8:true,tripFixture:mode});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('load','?ref='+loadId+'#request-payment');
 const detail=page.locator('#requestDetails');
 const resume=detail.getByRole('button',{name:paymentCopy(1).resumePayment});
 await expect(detail.locator('.trip-issue')).toContainText(mode==='failed'?dictionary.tripPaymentRetry:dictionary.tripPaymentReview);
 if(mode==='failed') {
  await resume.click();
  await expect.poll(()=>calls.find(call=>call.path.endsWith('/api/transport-payments'))?.data).toMatchObject({action:'checkout'});
 } else {
  await expect(resume).toHaveCount(0);
  await expect(detail.getByRole('link',{name:dictionary.tripReviewPayment})).toBeVisible();
 }
});

for(const width of [320,1366]) test('workspace screenshot · cancelled request shows only available actions · '+width,async({page},info)=>{
 const hasOffers=width>320;
 const {open}=await setup(page,{v7:true,workspaceFixture:true,canonicalRequest:hasOffers?'closed-offer':'closed'});
 await page.setViewportSize({width,height:820});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('load','?ref='+loadId+(hasOffers?'#offer-'+chatId:''));
 const detail=page.locator('#requestDetails');
 await expect(detail.getByRole('heading',{name:'Fixture pickup → Fixture delivery',level:1})).toBeVisible();
 await expect(detail.getByText(labels.cancelled,{exact:true})).toBeVisible();
 await expect(detail.getByRole('heading',{name:labels.requestCargoDescription})).toBeVisible();
 await expect(detail.getByRole('link',{name:labels.requestBackToTrips})).toBeVisible();
 await expect(page.locator('.portal-links')).toBeHidden();
 await expect(detail.getByRole('link',{name:labels.workOwnRecord})).toHaveCount(0);
 const timeline=page.locator('.request-record-history li');
 await expect(timeline).toHaveCount(2);
 await expect(timeline.first()).toContainText(labels.new_inquiry);
 await expect(timeline.last()).toContainText(labels.cancelled);
 const offers=page.locator('#marketplaceOffers');
 await expect(offers.getByText(labels.workOfferCount+' · 0')).toHaveCount(0);
 if(hasOffers) {
  const historical=offers.locator('#offer-'+chatId);
  await expect(historical).toBeFocused();
  await expect(historical.locator('.offer-price strong')).toHaveText('€275.00');
  await expect(historical.getByText(labels.accept,{exact:true})).toHaveCount(0);
 } else await expect(offers.getByText(labels.requestClosedNoOffers)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-closed-request-'+width+'.png'),fullPage:true});
 if(pilotBuild) {
  const repeat=detail.getByRole('link',{name:labels.repeatInquiry});
  await expect(repeat).toHaveClass('button primary');
  await expect(detail.locator('.actions .button.primary')).toHaveCount(1);
  await expect(repeat).toHaveAttribute('href',new RegExp('/en/inquiry/\\?repeat='+orderId+'$'));
 }
});

for(const width of [320,1366]) test('a transport request opens and sends messages in its own conversation · '+width,async({page},info)=>{
 const {open,calls}=await setup(page,{v7:true,workspaceFixture:true,booking:true,canonicalRequest:'chat'});
 await page.setViewportSize({width,height:780});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await showDashboard(page,'notifications');
 await page.locator('#notifications').getByRole('link',{name:loadReference}).click();
 await expect(page).toHaveURL(origin+links.load+'?ref='+loadId+'#chat-'+chatId);
 const chat=page.locator('#chat');
 await expect(chat.getByRole('dialog')).toBeVisible();
 await expect(chat.getByRole('log')).toContainText('Synthetic private message');
 await chat.getByLabel(labels.message,{exact:true}).fill('Message on the request');
 await chat.getByRole('dialog').getByRole('link',{name:labels.chatBack}).click();
 await expect(chat.getByRole('dialog')).toBeHidden();
 await chat.locator('summary').click();
 await expect(chat.getByLabel(labels.message,{exact:true})).toHaveValue('Message on the request');
 await expect(chat.getByRole('button',{name:labels.sendMessage,exact:true})).toBeInViewport({ratio:.99});
 await chat.getByRole('dialog').screenshot({path:info.outputPath('portal-transport-chat-'+width+'.png')});
 await chat.getByRole('button',{name:labels.sendMessage,exact:true}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/send_transport_message'))?.data)
  .toMatchObject({p_conversation:chatId,p_body:'Message on the request'});
});

test('workspace account menu switches between approved roles with the keyboard',async({page})=>{
 const {open,dictionary}=await setup(page,{lang:'de',v7:true,manager:true,partner:true,workspaceFixture:true,authNavigation:true});
 await page.setViewportSize({width:320,height:760});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 const managerNav=page.getByRole('navigation',{name:dictionary.dashboardNavigation});
 await expect(managerNav.getByRole('link',{name:dictionary.overview,exact:true})).toHaveAttribute('aria-current','location');
 await expect(page.locator('#overview')).toBeVisible();
 await expect(page.locator('#managerWork')).toBeHidden();
 const account=page.locator('header .header-account');
 const summary=account.locator('summary');
 await summary.focus();
 await expect(summary).toBeFocused();
 await summary.press('Enter');
 await expect(account.getByRole('link',{name:dictionary.carrier,exact:true})).toBeVisible();
 await expect(account.getByRole('link',{name:dictionary.dashboardCustomerTrips,exact:true})).toBeVisible();
 if(!pilotBuild) await expect(account.locator('[data-auth-destination="operator"]')).toBeHidden();
 await page.keyboard.press('Escape');
 await expect(summary).toBeFocused();
 await expect(account).not.toHaveAttribute('open','');
 await summary.press('Enter');
 await account.getByRole('link',{name:dictionary.carrier,exact:true}).press('Enter');
 const nav=page.getByRole('navigation',{name:dictionary.dashboardNavigation});
 await expect(nav.getByRole('link',{name:dictionary.findTransport,exact:true})).toBeVisible();
 const more=nav.locator('summary');
 await more.press('Enter');
 await expect(nav.getByRole('link',{name:dictionary.carrierFinance,exact:true})).toBeVisible();
 await expect(nav.locator('details').getByRole('link',{name:dictionary.workAll,exact:true})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(more).toBeFocused();
 await expect(nav.locator('details')).not.toHaveAttribute('open','');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for(const width of [320,1366]) test('workspace screenshot · public carrier showcase · '+width,async({page},info)=>{
 const {open,dictionary}=await setup(page);
 await page.setViewportSize({width,height:900});
 await page.route(project+'/rest/v1/rpc/marketplace_public_profile',route=>route.fulfill({json:{
  name:'Fixture Logistics',carrier:true,completed_customer:0,completed_carrier:19
 }}));
 await page.route(project+'/rest/v1/rpc/marketplace_carrier_rating',route=>route.fulfill({json:{average:4.8,count:8}}));
 await page.route(project+'/rest/v1/rpc/carrier_public_showcase',route=>route.fulfill({json:{
  services:'Pallet delivery and collections',coverage:'Slovenia and Austria',fleet:'Two trucks with tail lifts',photos:[]
 }}));
 await open('publicProfile','?id='+loadId);
 const profile=page.locator('.carrier-public-profile');
 await expect(profile.getByRole('heading',{name:'Fixture Logistics'})).toBeVisible();
 await expect(profile.getByText(dictionary.publicProfileCarrier)).toBeVisible();
 await expect(profile).toContainText('4.8/5 (8)');
 await expect(profile).toContainText('Two trucks with tail lifts');
 await expect(page.locator('[data-portal-status]')).toBeEmpty();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-carrier-showcase-'+width+'.png'),fullPage:true});
});

test('carrier application status opens the account section after signing in',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{partner:true,carrierApplication:'pending'});
 await open('account','#my-carrier-application');
 const login=page.locator('[data-portal-body]').getByRole('link',{name:dictionary.login,exact:true});
 await expect(login).toHaveAttribute('href',origin+links.login+'?next=carrierApplication');
 await login.click();
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.account+'#my-carrier-application');
 await expect(page.locator('#my-carrier-application')).toContainText(dictionary.carrierApplicationPending);
 expect(calls.some(call=>call.path.endsWith('/marketplace_card_listings'))).toBe(false);
});

test('pending carrier sees the application state and no marketplace actions',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,workspaceFixture:true,authNavigation:true,carrierApplication:'pending'});
 await page.setViewportSize({width:390,height:844});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.customer);
 await open('carrier');
 await expect(page.getByText(dictionary.carrierReviewPending)).toBeVisible();
 await expect(page.getByRole('link',{name:dictionary.dashboardApprovalStatus})).toHaveAttribute('href',origin+links.account+'#my-carrier-application');
 await expect(page.getByRole('link',{name:dictionary.support,exact:true}).first()).toBeVisible();
 await expect(page.locator('header .header-account [data-auth-destination="carrier"]')).toBeHidden();
 await expect(page.locator('.dashboard-sections')).toHaveCount(0);
 expect(calls.some(call=>call.path.endsWith('/marketplace_card_listings'))).toBe(false);
});

test('two approved carrier accounts opening a closed listing only see their own quote',async({browser})=>{
 const offers=[
  {id:loadId,status:'accepted',amount_minor:50000,conditions:'Only the first carrier sees these terms'},
  {id:chatId,status:'other_bid_accepted',amount_minor:40000,conditions:'Only the second carrier sees these terms'}
 ];
 for(const [index,bid] of offers.entries()) {
  const context=await browser.newContext({viewport:{width:390,height:844}});
  try {
   const page=await context.newPage();
   const actor={...user,id:bid.id,email:'carrier-'+index+'@example.invalid'};
   const {open,calls}=await setup(page,{actor,v7:true,partner:true,workspaceFixture:true,
    requestRole:'carrier',ownBid:{...bid,currency:'EUR',schedule:'Monday',valid_until:'2032-01-03'}});
   await open('login');
   await page.getByLabel(labels.email,{exact:true}).fill(actor.email);
   await page.getByLabel(labels.password,{exact:true}).fill(secret);
   await page.getByRole('button',{name:labels.login,exact:true}).click();
   await expect(page).toHaveURL(origin+links.carrier);
   await open('load','?id='+loadId+'#offer-'+bid.id);
   const offer=page.locator('#offer-'+bid.id);
   await expect(offer).toBeFocused();
   await expect(offer).toContainText(labels[bid.status]);
   await expect(offer.locator('.offer-price strong')).toHaveText(index===0?'€500.00':'€400.00');
   await expect(offer.locator('.offer-facts').getByText(bid.conditions)).toBeVisible();
   await expect(page.getByText(offers[1-index].conditions)).toHaveCount(0);
   await expect(page.locator('#submitMarketplaceOffer')).toHaveCount(0);
   expect(calls.some(call=>call.path.endsWith('/marketplace_customer_offers'))).toBe(false);
  } finally {await context.close();}
 }
});

for(const width of [320,1366]) test('workspace screenshot · carrier finance · '+width,async({page},testInfo)=>{
 const copy=paymentCopy(1);
 const fixtureId='77100000-0000-0000-0000-000000000008';
 const foreign='77100000-0000-0000-0000-000000000009';
 const common={kind:'quote',gross_minor:50000,currency:'EUR',commission_minor:3500,refunded_minor:0,created_at:'2026-12-12T08:30:00Z'};
 const finance={
  balance:{connected:true,transfers:true,payouts:true,requirements:[],schedule:'manual',available:width===320?0:12500,pending:null,
   history:['pending','paid','canceled'].map((status,index)=>({id:'payout-'+index,status,date:1797069600+index,currency:'eur',amount:10000+index*5000}))},
  rows:[
   {...common,id:loadId,inquiry_id:loadId,state:'paid',settled_at:'2026-12-12T11:00:00Z',delivered_at:'2026-12-12T10:00:00Z'},
   {...common,id:fixtureId,inquiry_id:chatId,state:'refunded',commission_minor:null,refunded_minor:50000,delivered_at:'2026-12-12T09:00:00Z'}
  ],
  orders:[{order_id:orderId,inquiry_id:loadId,reference:'DZ-001',origin:'Ljubljana',destination:'Maribor',status:'completed',party:'carrier',cases:[]},
   {order_id:fixtureId,inquiry_id:chatId,reference:'DZ-002',origin:'Koper',destination:'Celje',status:'cancelled',party:'carrier',cases:[]}],
  invoiceId:loadId
 };
 const {open,calls,dictionary}=await setup(page,{v7:true,v8:true,partner:true,workspaceFixture:true,finance});
 await page.setViewportSize({width,height:860});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 const nav=page.getByRole('navigation',{name:dictionary.dashboardNavigation});
 if(width===320) await nav.locator('summary').click();
 await nav.getByRole('link',{name:dictionary.carrierFinance,exact:true}).click();
 const payout=page.locator('#payoutActivity');
 await expect(payout.locator('.carrier-balance dd')).toHaveText([width===320?'€0.00':'€125.00',copy.carrierBalanceMissing]);
 await expect(payout.locator('summary').filter({hasText:copy.payoutRequest})).toHaveCount(width===320?0:1);
 const ledger=page.locator('#payments table');
 await expect(ledger.locator('tbody tr')).toHaveCount(2);
 await expect(ledger.getByRole('link',{name:/Ljubljana.*Maribor/})).toHaveAttribute('href','#booking-'+orderId);
 await expect(ledger.locator('tbody tr').first()).toContainText('€35.00');
 await expect(ledger.locator('tbody tr').first()).toContainText(copy.carrierTransferRecorded);
 await expect(ledger.locator('tbody tr').last()).toContainText(copy.refunded);
 await expect(ledger.locator('tbody tr').last()).toContainText(dictionary.cancelled);
 await expect(ledger.locator('tbody tr').last()).toContainText(copy.carrierBalanceMissing);
 await payout.getByText(copy.carrierPayoutHistory,{exact:true}).click();
 const transfers=payout.getByRole('table');
 await expect(transfers.getByText(copy.pending,{exact:true})).toBeVisible();
 await expect(transfers.getByText(copy.carrierPayoutPaid,{exact:true})).toBeVisible();
 await expect(transfers.getByText(copy.canceled,{exact:true})).toBeVisible();
 const invoices=page.locator('#carrierDocuments');
 const download=invoices.getByRole('button',{name:copy.invoiceDownload});
 await expect(download).toHaveCount(1);
 const received=page.waitForEvent('download');
 await download.click();
 expect((await received).suggestedFilename()).toBe('transport-invoice-'+loadId+'.pdf');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:testInfo.outputPath('portal-carrier-finance-'+width+'.png'),fullPage:true});
 await open('carrier','#payment-'+foreign);
 await page.reload();
 await expect(page.locator('[data-portal-status]')).toHaveText(dictionary.workMissing);
 expect(calls.filter(call=>call.path.endsWith('/transport_payments'))
  .every(call=>new URLSearchParams(call.search).get('partner_id')==='eq.'+user.id)).toBe(true);
 expect(calls.filter(call=>call.path.endsWith('/carrier_workspace_invoice')).map(call=>call.data.p_payment)).toEqual([loadId]);
});

test('carrier finance handles a disconnected account with no transactions or issued documents',async({page})=>{
 const copy=paymentCopy(1);
 const {open,dictionary}=await setup(page,{v7:true,v8:true,partner:true,workspaceFixture:true,
  finance:{balance:{connected:false},rows:[]}});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.carrierFinance,exact:true}).click();
 await expect(page.locator('#payoutActivity .carrier-balance dd')).toHaveText([copy.carrierBalanceMissing,copy.carrierBalanceMissing]);
 await expect(page.getByText(copy.carrierBalanceDisconnected)).toBeVisible();
 await expect(page.getByText(copy.carrierTransactionsEmpty)).toBeVisible();
 await expect(page.getByText(copy.carrierDocumentsEmpty)).toBeVisible();
});

test('workspace screenshot · Manager sends a private message and the account replies',async({page,browser},info)=>{
 const managerInbox=[];
 const admin=await setup(page,{v7:true,workspaceFixture:true,manager:true,managerInbox});
 await admin.open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await page.getByRole('link',{name:labels.userDirectory,exact:true}).click();
 await page.locator('#userDirectory').getByRole('button',{name:labels.customerOpen}).click();
 await page.getByRole('button',{name:labels.managerPrivateMessage}).click();
 const inbox=page.locator('#managerPrivateMessages');
 await expect(inbox).toBeVisible();
 await inbox.getByLabel(labels.message,{exact:true}).fill('Private fixture from Manager');
 await inbox.getByRole('button',{name:labels.opSend}).click();
 await expect(inbox.getByRole('log')).toContainText('Private fixture from Manager');
 await inbox.screenshot({path:info.outputPath('portal-manager-private-message.png')});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try {
  const recipient=await context.newPage();
  const account=await setup(recipient,{v7:true,workspaceFixture:true,actor:{...user,id:loadId},managerInbox});
  await account.open('login');
  await recipient.getByLabel(labels.email,{exact:true}).fill(user.email);
  await recipient.getByLabel(labels.password,{exact:true}).fill(secret);
  await recipient.getByRole('button',{name:labels.login,exact:true}).click();
  await recipient.locator('.dashboard-sections').getByRole('link',{name:new RegExp(labels.dashboardInbox)}).click();
  const support=recipient.locator('#managerPrivateMessages');
  await support.getByRole('button',{name:new RegExp(labels.managerPrivateSupport)}).click();
  await expect(support.getByRole('log')).toContainText('Private fixture from Manager');
  await support.getByLabel(labels.message,{exact:true}).fill('Private fixture reply');
  await support.getByRole('button',{name:labels.opSend}).click();
  await expect(support.getByRole('log')).toContainText('Private fixture reply');
  await expect(inbox.getByRole('log')).toContainText('Private fixture reply',{timeout:12000});
 } finally {await context.close();}
});

for(const width of [320,1366]) test('workspace screenshot · all users directory · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,workspaceFixture:true,manager:true});
 await page.setViewportSize({width,height:850});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.userDirectory,exact:true}).press('Enter');
 const directory=page.locator('#userDirectory');
 await directory.getByLabel(dictionary.directoryRole).selectOption('partner');
 await directory.getByRole('button',{name:dictionary.search,exact:true}).click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/manager_user_directory')).at(-1)?.data.p_role).toBe('partner');
 await expect(directory.getByText('multi@example.invalid')).toHaveCount(1);
 await expect(directory.getByText(dictionary.operator,{exact:false}).last()).toBeVisible();
 await expect(directory.getByText(dictionary.directoryCarrierState+' · '+dictionary.pending,{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-users-'+width+'.png'),fullPage:true});
});

for(const width of [320,1366]) test('workspace screenshot · Manager profiles explain missing carrier approval · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,workspaceFixture:true,manager:true,carrierDirectory:true});
 await page.setViewportSize({width,height:850});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.userDirectory,exact:true}).press('Enter');
 const directory=page.locator('#userDirectory');
 const accountButton=(title)=>directory.getByRole('listitem').filter({has:page.getByRole('heading',{name:title,exact:true})})
  .getByRole('button',{name:dictionary.customerOpen});
 const missing=accountButton('Fixture Missing Application');
 await missing.click();
 let profile=page.getByRole('dialog',{name:'Fixture Missing Application'});
 await expect(profile.getByText(dictionary.directorySubmitApplication)).toBeVisible();
 await expect(profile.getByRole('button',{name:dictionary.directoryCopyApplication})).toBeVisible();
 await expect(profile.getByRole('link',{name:dictionary.openCarrierApplication})).toHaveCount(0);
 await page.keyboard.press('Escape');
 await expect(missing).toBeFocused();
 await accountButton('Fixture Unconfirmed').click();
 profile=page.getByRole('dialog',{name:'Fixture Unconfirmed'});
 await expect(profile.getByText(dictionary.directoryConfirmEmailFirst)).toBeVisible();
 await expect(profile.getByRole('button',{name:dictionary.directoryCopyVerification})).toBeVisible();
 await expect(profile.getByRole('link',{name:dictionary.openCarrierApplication})).toHaveCount(0);
 await page.keyboard.press('Escape');
 await accountButton('Fixture Logistics').click();
 profile=page.getByRole('dialog',{name:'Fixture Logistics'});
 await expect(profile.getByText('Slovenia and Austria')).toBeVisible();
 await expect(profile.getByText('Pallet delivery')).toBeVisible();
 await expect(profile.getByText('1234567000',{exact:true})).toBeVisible();
 await expect(profile.getByText('LIC-417',{exact:true})).toBeVisible();
 await expect(profile.getByText(dictionary.offerProfileComplete,{exact:true})).toBeVisible();
 expect(await profile.evaluate(dialog=>dialog.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-manager-carrier-profile-'+width+'.png')});
 await profile.getByRole('button',{name:dictionary.directoryAssignments}).click();
 await expect(profile.getByText('Fixture pickup → Fixture delivery')).toBeVisible();
 await profile.getByRole('button',{name:dictionary.overview,exact:true}).click();
 await profile.getByRole('link',{name:dictionary.openCarrierApplication}).click();
 await expect(profile).toBeHidden();
 const review=page.locator('#application-'+loadId+' details[data-carrier-review]');
 await expect(review).toHaveAttribute('open','');
 const decision=review.getByRole('combobox',{name:dictionary.status});
 await expect(decision).toHaveValue('');
 await decision.selectOption('approved');
 await review.getByRole('checkbox').check();
 await review.getByRole('button',{name:dictionary.directorySaveDecision}).click();
 await expect.poll(()=>calls.find(call=>call.path.endsWith('/review_carrier_business_application'))?.data)
  .toEqual({p_application:loadId,p_state:'approved',p_company_updated_at:'2026-12-29T10:00:00Z'});
});

test('workspace screenshot · Manager follows up and approves from a carrier profile',async({page},info)=>{
 const followUp={};
 const {open,dictionary,calls}=await setup(page,{v7:true,workspaceFixture:true,manager:true,carrierDirectory:true,carrierFollowUp:followUp});
 await page.setViewportSize({width:390,height:850});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.userDirectory,exact:true}).click();
 const list=page.locator('#userDirectory');
 const profileButton=(title)=>list.getByRole('listitem').filter({has:page.getByRole('heading',{name:title,exact:true})})
  .getByRole('button',{name:dictionary.customerOpen});
 await profileButton('Fixture Unconfirmed').click();
 let profile=page.getByRole('dialog',{name:'Fixture Unconfirmed'});
 let next=profile.locator('.directory-follow-up');
 await next.locator('summary').filter({hasText:dictionary.carrierResendConfirmation}).click();
 await next.getByRole('checkbox',{name:dictionary.carrierConfirmResend}).check();
 await next.getByRole('button',{name:dictionary.carrierResendConfirmation,exact:true}).click();
 await expect(next.getByText(dictionary.carrierResendLast,{exact:false})).toBeVisible();
 expect(calls.find(item=>item.path==='/api/manager-confirmation-resend')?.data).toEqual({account:orderId,lang:'en'});
 await page.keyboard.press('Escape');

 await profileButton('Fixture Logistics').click();
 profile=page.getByRole('dialog',{name:'Fixture Logistics'});
 next=profile.locator('.directory-follow-up');
 await next.locator('summary').filter({hasText:dictionary.carrierRequestData}).click();
 await next.getByRole('checkbox',{name:dictionary.carrierRegistrationNumber}).check();
 await next.getByLabel(dictionary.carrierRequestNote).fill('Confirm the updated registry number.');
 await next.getByRole('button',{name:dictionary.carrierRequestData,exact:true}).click();
 await expect(next.getByText(dictionary.carrierRequestWaiting,{exact:true})).toBeVisible();
 expect(calls.find(item=>item.path.endsWith('/manager_request_carrier_data'))?.data).toMatchObject({
  p_account:loadId,p_fields:['registration_number'],p_note:'Confirm the updated registry number.'
 });
 await page.screenshot({path:info.outputPath('portal-manager-carrier-follow-up-390.png')});
 await next.locator('summary').filter({hasText:dictionary.carrierApproveProfile}).click();
 await next.getByRole('checkbox',{name:dictionary.carrierBusinessConfirm}).check();
 await next.getByRole('button',{name:dictionary.carrierApproveProfile,exact:true}).click();
 await expect.poll(()=>calls.find(item=>item.path.endsWith('/review_carrier_business_application'))?.data)
  .toEqual({p_application:loadId,p_state:'approved',p_company_updated_at:'2026-12-29T10:00:00Z'});
 await expect(page.locator('[data-portal-status]')).toHaveText(dictionary.carrierApprovedProfile);
});

for(const width of [320,390,1366]) for(const before of [false,true]) test('workspace screenshot · personal profile · '+(before?'before':'after')+' · '+width,async({page},info)=>{
 test.slow();
 const baseline=process.env.DZ_ACCOUNT_BASELINE;
 test.skip(before && !baseline,'Requires a baseline build from the target branch');
 const {open,dictionary}=await setup(page,{v7:true,workspaceFixture:true,lang:'de',buildOverride:before?baseline:null,
  profileFixture:{display_name:'Beispiel Transportkunde',account_type:'business_customer',business_name:'Beispiel Logistik',contact_phone:'+38640123456'}});
 await page.setViewportSize({width,height:850});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(/kundenportal\/$/,{timeout:15000});
 await expect(page.locator('#overview')).toBeVisible({timeout:15000});
 await page.screenshot({path:info.outputPath('portal-account-'+(before?'before':'after')+'-'+width+'.png'),fullPage:true});
 await open('account','#my-profile');
 const details=page.locator('#my-profile');
 const phone=details.getByLabel(dictionary.accountPhone);
 await expect(phone).toBeVisible();
 await expect(phone).toHaveValue('+38640123456');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-profile-'+(before?'before':'after')+'-'+width+'.png'),fullPage:true});
 if(!before) {
  await phone.fill('incorrect');
  await details.getByRole('button',{name:dictionary.accountSavePersonal,exact:true}).click();
  expect(await phone.evaluate(input=>input.validity.valid)).toBe(false);
  await phone.fill('+38640123457');
  await details.getByRole('button',{name:dictionary.accountSavePersonal,exact:true}).click();
  await expect(details.getByText(dictionary.accountContactSaved)).toBeVisible();
  await page.reload();
  await expect(phone).toHaveValue('+38640123457');
 }
});

for(const [lang,width] of [['sl',320],['en',390],['de',1366]]) {
 test('workspace screenshot · account settings preserve the active panel and form draft · '+lang,async({page},info)=>{
  const {open,dictionary}=await setup(page,{lang,v7:true,workspaceFixture:true,settingsFixture:true,
   profileFixture:{display_name:'Fixture Customer',contact_phone:'+38640123456'}});
  await page.setViewportSize({width,height:844});
  await open('account','#my-security');
  await expect(page.locator('#my-profile')).toHaveCount(0);
  await page.locator('[data-portal-body]').getByRole('link',{name:dictionary.login,exact:true}).click();
  await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
  await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:dictionary.login,exact:true}).click();
  await expect(page).toHaveURL(/#my-security$/);
  const nav=page.locator('.account-section-links');
  const menu=page.locator('.account-settings-menu');
  async function choose(label) {
   if(width<850 && await menu.getAttribute('open')===null) await menu.locator('summary').press('Enter');
   await nav.getByRole('link',{name:label,exact:true}).press('Enter');
  }
  const profile=page.locator('#my-profile');
  await expect(nav.locator('a[href="#my-security"]')).toHaveAttribute('aria-current','location');
  await expect(profile).toBeHidden();
  await expect(page.locator('#my-security').getByRole('link',{name:dictionary.deletion})).toBeVisible();
  await page.reload();
  await expect(page.locator('#my-security')).toBeVisible();
  if(width<850) {
   const trigger=menu.locator('summary');
   await trigger.press('Enter');
   await trigger.press('Escape');
   await expect(menu).not.toHaveAttribute('open','');
   await expect(trigger).toBeFocused();
  }
  await choose(dictionary.accountPersonal);
  await expect(profile.getByRole('heading')).toBeFocused();
  const phone=profile.getByLabel(dictionary.accountPhone);
  await phone.fill('+38640123457');
  await choose(dictionary.savedLocations);
  await expect(page.locator('#my-saved-locations')).toContainText(dictionary.accountSavedLocationsEmpty);
  await expect(profile).toBeHidden();
  await page.goBack();
  await expect(phone).toHaveValue('+38640123457');
  await page.goForward();
  await expect(page.locator('#my-saved-locations')).toBeVisible();
  await choose(dictionary.accountPersonal);
  const save=profile.getByRole('button',{name:dictionary.accountSavePersonal});
  await save.click();
  await expect(profile.getByText(dictionary.error,{exact:true})).toBeVisible();
  await expect(phone).toHaveValue('+38640123457');
  await save.click();
  await expect(profile.getByText(dictionary.accountContactSaved)).toBeVisible();
  await choose(dictionary.accountPublicIdentity);
  const visibility=page.locator('#my-public-profile');
  await expect(visibility.getByText(dictionary.accountGeneratedName)).toBeVisible();
  await expect(visibility.getByText(dictionary.accountProfilePrivate,{exact:true})).toBeVisible();
  await expect(visibility.getByRole('link',{name:dictionary.accountViewPublic})).toHaveCount(0);
  await visibility.getByLabel(dictionary.publicProfileName).fill('Fixture Public Profile');
  await visibility.getByLabel(dictionary.publicProfileEnable).check();
  await visibility.getByRole('button',{name:dictionary.accountSavePublic}).click();
  await expect(visibility.getByRole('link',{name:dictionary.accountViewPublic})).toBeVisible();
  await expect(visibility.getByText(dictionary.accountProfilePublished,{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({path:info.outputPath('portal-settings-public-'+lang+'.png'),fullPage:true});
 });
}

test('carrier queries earlier transactions with date and state filters and retains a page after reload',async({page})=>{
 const payment=paymentCopy(1);
 const rows=Array.from({length:21},(_,i)=>({
  id:'77100000-0000-0000-0000-'+String(100+i).padStart(12,'0'),inquiry_id:loadId,kind:'quote',currency:'EUR',
  gross_minor:50000,commission_minor:3500,refunded_minor:0,state:'paid',created_at:'2026-12-12T10:00:00Z',transport_reference:'Current-'+i
 }));
 rows.push({...rows[0],id:'77100000-0000-0000-0000-000000000091',created_at:'2025-06-10T10:00:00Z',state:'refunded',refunded_minor:50000,transport_reference:'Earlier-car'});
 const {open,dictionary,calls}=await setup(page,{v7:true,v8:true,partner:true,workspaceFixture:true,finance:{rows,balance:{connected:false}}});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await page.getByRole('link',{name:dictionary.carrierFinance,exact:true}).click();
 const panel=page.locator('#payments');
 await panel.getByRole('button',{name:dictionary.dashboardNextPage,exact:true}).click();
 const table=panel.locator('table');
 await expect(table).toContainText('Earlier-car');
 await page.reload();
 await expect(table).toContainText('Earlier-car');
 const filter=panel.locator('form.carrier-finance-filters');
 await filter.locator('[name=reference]').fill('Earlier-car');
 await filter.getByLabel(payment.financeFrom).fill('2025-06-10');
 await filter.getByLabel(payment.financeTo).fill('2025-06-10');
 await filter.getByLabel(dictionary.status).selectOption('refunded');
 await filter.getByRole('button',{name:dictionary.search,exact:true}).click();
 await expect(table.locator('tbody tr')).toHaveCount(1);
 await expect(table).toContainText('Earlier-car');
 expect(calls.filter(call=>call.path.endsWith('/carrier_transaction_page')).at(-1)?.data)
  .toMatchObject({p_reference:'Earlier-car',p_from:'2025-06-10',p_to:'2025-06-10',p_state:'refunded',p_offset:0});
 await filter.getByRole('button',{name:payment.financeReset}).click();
 await expect(table.locator('tbody tr')).toHaveCount(20);
});


test('Manager can mark all notifications as read, including beyond the visible page',async({page})=>{
 const managerItems=Array.from({length:101},(_,index)=>({
  id:'notice-'+index,event:'status_changed',created_at:'2026-12-20T10:00:00Z',read_at:null
 }));
 const chat={...managerItems[0],id:chatId,event:'transport_message'};
 const {open,dictionary,calls}=await setup(page,{v7:true,manager:true,workspaceFixture:true,
  noticeState:{managerItems:[...managerItems,chat],failOnce:true}});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'notifications');
 const panel=page.locator('#notifications');
 const all=panel.getByRole('button',{name:dictionary.notificationMarkAll});
 await expect(panel.locator('.workspace-notifications > li')).toHaveCount(100);
 const notificationNav=page.locator('.dashboard-sections a[href="#view-workMessages"]');
 await expect(notificationNav).toHaveAttribute('data-unread','101');
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/mark_portal_notifications_read')).length).toBe(0);
 await all.click();
 await expect(panel.getByRole('status')).toHaveText(dictionary.notificationMarkFailed);
 await expect(all).toBeEnabled();
 await all.click();
 await expect(panel.getByText(dictionary.notificationNoUnread)).toBeVisible();
 await expect(all).toBeHidden();
 await expect(notificationNav).toHaveAttribute('data-unread','');
 await expect(page.locator('#overview').getByRole('link',{name:dictionary.workUnread})).toHaveCount(0);
 expect(managerItems.every(item=>item.read_at)).toBe(true);
 expect(chat.read_at).toBeNull();
 await page.reload();
 await expect(panel.getByText(dictionary.notificationNoUnread)).toBeVisible();
});

test('signed-out Manager shows a localized entry without querying private data and preserves a record link',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{lang:'de',v7:true,manager:true,workspaceFixture:true});
 await page.setViewportSize({width:320,height:800});
 await open('manager','#manager-inquiry-'+loadId);
 const entry=page.locator('.manager-entry');
 await expect(entry.getByRole('heading',{name:dictionary.managerEntryTitle})).toBeVisible();
 await expect(entry.getByRole('link',{name:dictionary.login})).toHaveJSProperty('href',
  origin+base+'/de/anmelden/?next=manager&record=manager-inquiry-'+loadId);
 await expect(page.locator('#managerWork')).toHaveCount(0);
 expect(calls.some(call=>call.path.startsWith('/rest/v1/'))).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Manager opens the dedicated queue, searches by reference and resets the filters',async({page})=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,manager:true,workspaceFixture:true,publication:true});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 const queue=page.locator('#managerWork');
 await expect(page.locator('#overview')).toBeVisible();
 await expect(queue).toBeHidden();
 await page.locator('#overview').getByRole('link',{name:dictionary.managerOpenQueue}).click();
 await expect(page.locator('.dashboard-sections').getByRole('link',{name:dictionary.workQueue})).toHaveAttribute('aria-current','location');
 await page.setViewportSize({width:390,height:850});
 const filters=queue.locator('form.manager-queue-filters');
 const filterToggle=queue.getByRole('button',{name:dictionary.managerQueueFilters});
 await expect(filters).toBeHidden();
 await filterToggle.press('Enter');
 await expect(filterToggle).toHaveAttribute('aria-expanded','true');
 await filters.getByLabel(dictionary.reference,{exact:true}).fill('not-found');
 await filters.getByLabel(dictionary.managerQueueSort).selectOption('recent');
 await filters.getByRole('button',{name:dictionary.search,exact:true}).click();
 await expect(queue.locator('.manager-queue-status')).toHaveText(dictionary.managerQueueEmpty);
 expect(calls.filter(call=>call.path.endsWith('/portal_admin_marketplace_work')).at(-1)?.data).toMatchObject({p_reference:'not-found'});
 await filters.getByRole('button',{name:dictionary.managerQueueReset}).click();
 await expect(queue.locator('.manager-queue-cards > li')).toHaveCount(1);
 await expect(filters.getByLabel(dictionary.managerQueueSort)).toHaveValue('oldest');
 await expect(filters.getByLabel(dictionary.reference,{exact:true})).toBeEmpty();
});

test('Manager can open an older payment from today’s actions',async({page})=>{
 const {open,dictionary}=await setup(page,{v7:true,v8:true,workspaceFixture:true,manager:true,managerOverview:'older-payment'});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'overview');
 const opener=page.locator('.manager-today').getByRole('button',{name:dictionary.workReviewPayment});
 await expect(page.locator('#payment-'+orderId)).toHaveCount(0);
 await opener.click();
 const payment=page.getByRole('dialog').locator('#payment-'+orderId);
 await expect(payment).toBeVisible();
 await expect(payment).toContainText(paymentCopy(1).payment_failed);
 await expect(payment.locator('summary').filter({hasText:paymentCopy(1).paymentCancel})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(opener).toBeFocused();
});

for(const width of [320,1366]) test('workspace screenshot · manager priority queue and coverage · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{v7:true,workspaceFixture:true,manager:true,managerOverview:true});
 await page.setViewportSize({width,height:900});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'overview');
 const today=page.locator('.manager-today');
 await expect(today.getByRole('heading',{name:dictionary.managerTodayHeading})).toBeVisible();
 await expect(today.getByText('Fixture manager',{exact:false})).toBeVisible();
 await page.screenshot({path:info.outputPath('portal-manager-priority-'+width+'.png'),fullPage:true});
 const opener=today.getByRole('button',{name:dictionary.managerOpenInquiry});
 await opener.focus();
 await opener.press('Enter');
 const panel=page.getByRole('dialog');
 await expect(panel.getByRole('heading',{name:dictionary.caseOverview,exact:true})).toBeVisible();
 await expect(panel.getByText(dictionary.caseReminderAccepted,{exact:true})).toBeVisible();
 await expect(panel.locator('.manager-case-events')).toContainText(dictionary.casePublished);
 await page.keyboard.press('Escape');
 await expect(opener).toBeFocused();
 await showDashboard(page,'managerWork');
 const queue=page.locator('#managerWork');
 await expect(queue.locator('.manager-queue-cards > li')).toHaveCount(20);
 await queue.getByRole('button',{name:dictionary.dashboardNextPage}).click();
 await expect(queue.locator('.manager-queue-cards > li')).toHaveCount(1);
 expect(calls.filter(call=>call.path.endsWith('/manager_work_page')).at(-1)?.data.p_offset).toBe(20);
 if(width===320) await queue.getByRole('button',{name:dictionary.managerQueueFilters}).click();
 await queue.getByLabel(dictionary.managerQueueScope).selectOption('mine');
 await queue.getByRole('button',{name:dictionary.search,exact:true}).click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/manager_work_page')).at(-1)?.data)
  .toMatchObject({p_scope:'mine',p_offset:0});
 await showDashboard(page,'view-managerReports');
 const report=page.locator('#managerResponse');
 await expect(report.getByRole('heading',{name:dictionary.managerCoverageTitle})).toBeVisible();
 await report.getByRole('button',{name:/Show listings.*Pallets/}).click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/manager_carrier_coverage')).at(-1)?.data)
  .toMatchObject({p_category:'pallet',p_origin:'SI',p_destination:'AT'});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

for(const width of [320,390,1366]) test('workspace screenshot · manager operations · '+width,async({page},info)=>{
 const {open,dictionary,calls}=await setup(page,{lang:width===320?'de':width===390?'en':'sl',v7:true,workspaceFixture:true,manager:true,managerOperations:true});
 await page.setViewportSize({width,height:900});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'overview');
 const overview=page.locator('#overview');
 const attention=page.locator('#managerAttention');
 await expect(attention.getByRole('heading',{name:dictionary.managerNextAction})).toBeVisible();
 const category=attention.getByRole('button',{name:dictionary.managerNewItems+' · 1'});
 await category.click();
 await expect(category).toHaveAttribute('aria-pressed','true');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-manager-operations-'+width+'.png'),fullPage:true});
 await overview.getByRole('link',{name:dictionary.managerOpenQueue}).click();
 await expect(page.locator('#managerWork .manager-queue-cards > li')).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.screenshot({path:info.outputPath('portal-manager-queue-'+width+'.png'),fullPage:true});
 await showDashboard(page,'overview');
 const action=attention.getByRole('article').filter({hasText:'Ptuj → Maribor'}).getByRole('button',{name:dictionary.managerOpenInquiry});
 await action.focus();
 await page.keyboard.press('Enter');
 const panel=page.getByRole('dialog');
 await expect(panel).toBeVisible();
 await expect(panel).toContainText(loadReference);
 await panel.getByLabel(dictionary.managerTaskAssignee).selectOption(user.id);
 await panel.getByLabel(dictionary.managerTaskDescription).fill('Confirm loading access');
 await panel.getByLabel(dictionary.managerTaskDeadline).fill('2026-12-31');
 await panel.getByRole('button',{name:dictionary.managerTaskSave}).click();
 await expect(panel.getByRole('button',{name:dictionary.managerTaskComplete})).toBeVisible();
 expect(calls.find(call=>call.path.endsWith('/manager_save_inquiry_task')).data).toMatchObject({p_inquiry:loadId,p_assignee:user.id,p_version:null});
 await page.keyboard.press('Escape');
 await expect(panel).toBeHidden();
 await expect(category).toHaveAttribute('aria-pressed','true');
 await expect(action).toBeFocused();
 await overview.getByRole('link',{name:dictionary.managerTasks,exact:true}).click();
 const tasks=page.locator('#managerTasks');
 await expect(tasks.getByRole('heading',{name:'Confirm loading access'})).toBeVisible();
 const taskOpen=tasks.getByRole('button',{name:dictionary.managerOpenInquiry});
 await taskOpen.click();
 await expect(panel).toBeVisible();
 await expect(panel.getByLabel(dictionary.managerTaskDescription)).toHaveValue('Confirm loading access');
 await page.keyboard.press('Escape');
 await expect(taskOpen).toBeFocused();
 await showDashboard(page,'view-managerReports');
 const reports=page.locator('#managerResponse');
 await expect(reports.getByRole('heading',{name:dictionary.managerResponse})).toBeVisible();
 await reports.getByRole('button',{name:new RegExp(dictionary.managerResponseCases)}).click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/manager_carrier_response')).at(-1)?.data).toMatchObject({p_origin:'SI',p_destination:'AT'});
 const reportOpen=reports.getByRole('button',{name:dictionary.managerOpenInquiry});
 await reportOpen.click();
 await expect(panel).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(reportOpen).toBeFocused();
});


test('operator only sees the assigned inquiry task and can complete it',async({page})=>{
 const task={id:chatId,reference:loadReference,inquiry_id:null,due_state:'today',due_on:'2026-12-20',
  description:'Confirm pickup time',assignee:'Fixture operator',updated_at:'2026-12-20T12:00:00Z'};
 const {open,dictionary,calls}=await setup(page,{operatorFixture:{approved:true,task},managerOperations:true});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.operator);
 await page.evaluate(()=>{location.hash='managerTasks';});
 const panel=page.locator('#managerTasks');
 await expect(panel.getByRole('heading',{name:task.description})).toBeVisible();
 await expect(panel.getByText(loadReference,{exact:false})).toBeVisible();
 await expect(panel.getByRole('button',{name:dictionary.managerOpenInquiry})).toHaveCount(0);
 await panel.getByRole('button',{name:dictionary.managerTaskComplete}).click();
 await expect(panel.getByRole('heading',{name:task.description})).toHaveCount(0);
 expect(calls.find(call=>call.path.endsWith('/complete_inquiry_task')).data).toEqual({p_task:task.id,p_version:task.updated_at});
});


for(const role of ['customer','carrier']) for(const width of [320,1366]) {
 test('workspace screenshot · dashboard overview · '+role+' · '+width,async({page},info)=>{
  const carrier=role==='carrier';
  const {open,dictionary}=await setup(page,{lang:width===320?'de':'sl',v7:true,workspaceFixture:true,
   partner:carrier,booking:true,workflowLists:true,authNavigation:true});
  await page.setViewportSize({width,height:820});
  await open('login');
  await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
  await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
  await page.getByRole('button',{name:dictionary.login,exact:true}).click();
  const overview=page.locator('#overview');
  const nav=page.getByRole('navigation',{name:dictionary.dashboardNavigation});
  await expect(overview.locator('.dashboard-overview-heading').getByRole('link',{
   name:carrier?dictionary.findTransport:dictionary.newInquiry
  })).toBeVisible();
  await expect(overview.locator(carrier?'.dashboard-next-stop':'.dashboard-active-trips')).toBeVisible();
  if(carrier) {
   await expect(overview.locator('.dashboard-next-stop')).toHaveAttribute('data-overdue','');
   await expect(overview.locator('.dashboard-next-stop a')).toHaveAttribute('href',/#assignment-|\?ref=/);
  }
  if(width===320) {
   await expect(nav.locator(':scope > a')).toHaveCount(4);
   const more=nav.locator('summary');
   await more.press('Enter');
   await expect(nav.getByRole('link',{name:carrier?dictionary.carrierFinance:dictionary.myContactProfile,exact:true})).toBeVisible();
   await page.keyboard.press('Escape');
   await expect(more).toBeFocused();
   await expect(nav.locator('details')).not.toHaveAttribute('open','');
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
  await page.screenshot({path:info.outputPath('portal-dashboard-'+role+'-'+width+'.png')});
 });
}

test('workspace screenshot · customer filters loaded inquiries and can open a filtered-out record link',async({page},info)=>{
 const {open,dictionary}=await setup(page,{lang:'sl',v7:true,workspaceFixture:true,workflowLists:true});
 await page.setViewportSize({width:320,height:820});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'view-myInquiries');
 const panel=page.locator('#inProgress');
 const search=panel.getByRole('searchbox',{name:dictionary.workspaceListSearch});
 await search.fill('crnomelj ljubljana');
 await expect(panel.locator('#request-'+loadId)).toBeVisible();
 await expect(panel.locator('#request-'+chatId)).toBeHidden();
 await expect(page.locator('#pastTransports')).toContainText('Archived reference');
 await page.screenshot({path:info.outputPath('portal-customer-filters.png'),fullPage:true});
 await search.fill('missing');
 await expect(panel.getByRole('status')).toHaveText(dictionary.workspaceListNoResults);
 await panel.getByRole('button',{name:dictionary.workspaceListReset}).click();
 await expect(search).toBeFocused();
 await panel.getByRole('combobox',{name:dictionary.status,exact:true}).selectOption('under_review');
 await expect(panel.locator('#request-'+loadId)).toBeHidden();
 await showDashboard(page,'request-'+loadId);
 await expect(panel.locator('#request-'+loadId)).toBeFocused();
 await expect(panel.getByRole('combobox',{name:dictionary.status,exact:true})).toHaveValue('');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('returning from a request restores the dashboard filter and keyboard focus',async({page})=>{
 const {open,dictionary}=await setup(page,{v7:true,workspaceFixture:true,workflowLists:true,canonicalRequest:true});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'view-myInquiries');
 const panel=page.locator('#inProgress');
 const search=panel.getByRole('searchbox',{name:dictionary.workspaceListSearch});
 await search.fill('crnomelj');
 const request=panel.locator('#request-'+loadId);
 const details=request.locator('a[href*="?ref="]').first();
 await details.press('Enter');
 await expect(page).toHaveURL(new RegExp('ref='+loadId));
 await page.goBack();
 await expect(page).toHaveURL(/#view-myInquiries$/);
 await expect(search).toHaveValue('crnomelj');
 await expect(panel.locator('#request-'+chatId)).toBeHidden();
 await expect(details).toBeFocused();
});

test('workspace screenshot · carrier retains overdue stops and filters offers and assignments',async({page},info)=>{
 const {open,dictionary}=await setup(page,{lang:'de',v7:true,workspaceFixture:true,partner:true,booking:true,workflowLists:true});
 await page.setViewportSize({width:390,height:820});
 await open('login');
 await page.getByLabel(dictionary.email,{exact:true}).fill(user.email);
 await page.getByLabel(dictionary.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:dictionary.login,exact:true}).click();
 await showDashboard(page,'overview');
 const schedule=page.locator('#workSchedule');
 await expect(schedule.getByRole('heading',{name:dictionary.workOverdue})).toBeVisible();
 await expect(schedule.locator('time[datetime^="2020"]')).toHaveCount(1);
 await expect(schedule.locator('time[datetime="2020-12-02"]')).toBeVisible();
 await expect(schedule.locator('time[datetime="2032-01-04"]')).toHaveCount(2);
 await page.screenshot({path:info.outputPath('portal-carrier-overdue.png'),fullPage:true});
 await showDashboard(page,'view-workOffers');
 const offers=page.locator('#offers');
 await offers.getByRole('searchbox',{name:dictionary.workspaceOfferSearch}).fill('berlin');
 await expect(offers.locator('#offer-'+loadId)).toBeVisible();
 await expect(offers.locator('#offer-'+chatId)).toBeHidden();
 await showDashboard(page,'offer-'+chatId);
 await expect(offers.locator('#offer-'+chatId)).toBeVisible();
 await showDashboard(page,'view-workTransports');
 const assignments=page.locator('#assignments');
 await assignments.getByRole('combobox',{name:dictionary.status,exact:true}).selectOption('picked_up');
 await expect(assignments.locator('#assignment-'+chatId)).toBeVisible();
 await expect(assignments.locator('#assignment-'+orderId)).toBeHidden();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});


test('workspace screenshot · carrier uploads a photo as one PDF and keeps invalid photos local',async({page},info)=>{
 const {calls,open}=await setup(page,{v7:true,booking:true,deliveryRole:'carrier',partner:true,workspaceFixture:true});
 await page.setViewportSize({width:390,height:850});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await expect(page).toHaveURL(origin+links.carrier);
 await open('carrier','#booking-'+orderId);
 const details=page.locator('#booking-'+orderId);
 const file=details.locator('[name=deliveryProof]');
 const upload=details.getByRole('button',{name:labels.uploadDeliveryProof});
 await file.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('invalid')});
 await upload.click();
 await expect(details.getByText(labels.deliveryEvidencePhotoError)).toBeVisible();
 expect(calls.filter(call=>call.path.endsWith('/upload_delivery_proof'))).toHaveLength(0);
 const png=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=460;canvas.height=600;
  const context=canvas.getContext('2d');
  context.fillStyle='#fff';
  context.fillRect(0,0,460,600);
  context.fillStyle='#162d4d';
  context.font='28px sans-serif';
  context.fillText('Synthetic delivery receipt',20,70);
  return canvas.toDataURL().split(',')[1];
 });
 await file.setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await page.screenshot({path:info.outputPath('portal-delivery-photo.png'),animations:'disabled'});
 await upload.click();
 const download=details.getByRole('button',{name:labels.downloadDeliveryProof});
 await expect(download).toBeVisible();
 const uploads=calls.filter(call=>call.path.endsWith('/upload_delivery_proof'));
 expect(uploads).toHaveLength(1);
 expect(uploads[0].data.p_order).toBe(orderId);
 const pdf=Buffer.from(uploads[0].data.p_document,'base64');
 const source=pdf.toString('latin1');
 expect(pdf.length).toBeLessThan(2*1024*1024);
 expect(source).toMatch(/^%PDF-1\.4/);
 expect(source).toContain('/Count 1');
 expect(source).toMatch(/\/Width 460 \/Height 600/);
 const offset=Number(/startxref\n(\d+)/.exec(source)[1]);
 expect(source.slice(offset,offset+4)).toBe('xref');
 const delivered=page.waitForEvent('download');
 await download.click();
 const downloaded=await delivered;
 const path=info.outputPath('delivery-proof.pdf');
 await downloaded.saveAs(path);
 expect(await readFile(path)).toEqual(pdf);
});

test('workspace screenshot · Manager queue separates stops, opens the full reference and keeps actions',async({page},info)=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,publication:'country-mismatch'});
 await page.setViewportSize({width:320,height:820});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'managerWork');
 const card=page.locator('#managerWork .manager-queue-cards > li');
 await expect(card).toHaveCount(1);
 await expect(card.getByRole('heading')).toHaveText('Poljane nad Škofjo Loko · HR → SI');
 await expect(card.locator('.manager-queue-route')).toContainText('4223 · HR');
 await expect(card.locator('.manager-queue-route')).toContainText('4223 · SI');
 await expect(card.getByText(labels.workspaceQueueLocationCheck)).toBeVisible();
 await expect(card.locator('time[datetime="2020-12-16"]')).toBeVisible();
 await expect(card.getByText(labels.workspaceQueuePickupPast)).toBeVisible();
 const reference=card.locator('.workspace-reference');
 await expect(reference.locator('code')).toBeHidden();
 await reference.locator('summary').click();
 await expect(reference.locator('code')).toHaveText(loadId);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await card.screenshot({path:info.outputPath('portal-manager-published-queue.png'),animations:'disabled'});
 const reviewFilter=page.locator('#managerWork').getByRole('button',{name:labels.workspaceNeedsRouteReview,exact:true});
 await reviewFilter.click();
 await expect(reviewFilter).toHaveAttribute('aria-pressed','true');
 await expect(card).toHaveCount(1);
 await expect(card.getByRole('button',{name:labels.journeyNudge})).toHaveCount(0);
 expect(calls.some(call=>call.path.endsWith('/manager_route_nudge'))).toBe(false);
 const review=card.getByRole('button',{name:labels.workspaceReviewRoute});
 await review.click();
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.getByRole('dialog')).toContainText(labels.workspaceQueueLocationCheck);
 await page.keyboard.press('Escape');
 await expect(review).toBeFocused();
 await expect(reviewFilter).toHaveAttribute('aria-pressed','true');
});


test('workspace screenshot · Manager resolves a postal mismatch before publication',async({page},info)=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,publication:'postcode-mismatch'});
 await page.setViewportSize({width:390,height:840});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'managerWork');
 const card=page.locator('#managerWork .manager-queue-cards > li');
 await expect(card).toContainText('Kostanjevica na Krki');
 await card.getByRole('button',{name:labels.workspaceReviewRoute}).click();
 const drawer=page.getByRole('dialog');
 await drawer.locator('[data-marketplace-publication] > summary').click();
 const publish=drawer.getByRole('button',{name:labels.approvePublish});
 const check=drawer.getByRole('checkbox',{name:labels.workspaceConfirmRoute});
 await expect(check).toBeVisible();
 const checklist=drawer.locator('.manager-publication-checks');
 await expect(checklist.getByRole('heading',{name:labels.managerPublicationChecklist})).toBeVisible();
 await checklist.getByRole('button',{name:/Kostanjevica na Krki/}).click();
 await expect(drawer.locator('[name=pickup_postal]')).toBeFocused();
 await drawer.locator('input[name=confirmCargo]').check();
 await publish.click();
 expect(calls.filter(call=>call.path.endsWith('/approve_publish_marketplace_request'))).toHaveLength(0);
 await page.screenshot({path:info.outputPath('portal-manager-route-review.png')});
 await drawer.locator('[name=pickup_postal]').fill('4204');
 await expect(check).toBeHidden();
 await publish.click();
 await expect.poll(()=>calls.filter(call=>call.path.endsWith('/approve_publish_marketplace_request')).length).toBe(1);
 expect(calls.find(call=>call.path.endsWith('/approve_publish_marketplace_request')).data.p_details.pickup_postal).toBe('4204');
});


test('Manager can review an expired pickup without notifying carriers',async({page})=>{
 const {open,calls}=await setup(page,{v7:true,manager:true,publication:'expired-pickup'});
 await open('login');
 await page.getByLabel(labels.email,{exact:true}).fill(user.email);
 await page.getByLabel(labels.password,{exact:true}).fill(secret);
 await page.getByRole('button',{name:labels.login,exact:true}).click();
 await showDashboard(page,'managerWork');
 const queue=page.locator('#managerWork');
 await queue.locator('[name=kind]').selectOption('expiredPickup');
 await queue.getByRole('button',{name:labels.search,exact:true}).click();
 const card=queue.locator('.manager-queue-cards > li');
 await expect(card).toContainText(labels.expiredPickup);
 await expect(card).toContainText(labels.workspaceQueuePickupPast);
 await expect(card.getByRole('button',{name:labels.journeyNudge})).toHaveCount(0);
 await card.getByRole('button',{name:labels.workspaceReviewDate}).click();
 await expect(page.getByRole('dialog').locator('.manager-publication-checks')).toContainText(labels.managerPublicationDatePast);
 expect(calls.some(call=>call.path.endsWith('/manager_route_nudge'))).toBe(false);
});
