import {carrierBusinessColumns,carrierBusinessComplete,carrierBusinessFields} from './carrier-business';
import {mountManagerMessages} from './operator-portal';
import {asset} from './routes';
import {countryDirectoryLoader,inquiryDirectoryPoint} from './inquiry-directory.mjs';
import {routeDistanceEnabled,showRouteDistance,type RoutePreview} from './route-distance-client';
import {offerScheduleDate} from './offer-schedule.mjs';
import {managerRouteIssues,pickupLeadDays,readManagerStop} from './manager-route-review.mjs';
import {shortWorkspaceReference,workspaceReference} from './workspace-reference';
import {deliveryPhotoToPdf} from './delivery-photo';
import {mountWorkspaceListFilter} from './workspace-list-filter';
import {mountInquiryTaskEditor,mountInquiryTasks,mountManagerAttention,mountManagerResponse,mountManagerToday,mountManagerCaseActivity} from './manager-operations';
import {revisionFields,type InquiryRevision} from './inquiry-revision';
import {cargoContents,cargoPublicDraft,concreteCargo} from './cargo-review.mjs';
import {phoneValid} from './form-core.mjs';
import {mountCustomerDirectory} from './customer-directory';
import {mountNotificationHistory,notificationFeedAvailable} from './portal-notifications';
import {elapsedLabel} from './workspace-time';
import {recordUuid,requestPageHref} from './request-reference.mjs';
import {isWorkspaceRecord,workspaceUnread,requestWorkspaceTarget} from './workspace-links.mjs';
import type {SupabaseClient} from '@supabase/supabase-js';
import {cargo,cargoItem,companyFields,consents,countries as inquiryCountries,customer as customerFields,grouping,location,oversized,partner as partnerFields,recurringFields,regulated,schedule,temperature,types} from './form-schema.mjs';
import type {Field} from './portal';
import {paymentCopy} from './v8-copy';
import {bookingCopy} from './booking-copy';
import {billingCopy,carrierPlans,type CarrierPlan} from './billing-copy';
import {mountDashboardNavigation} from './dashboard-navigation';
import {workspacePanel} from './workspace-panel';
import {countryPlaces,drawInquiryMap,drawTransportMap,nearbyPlace,placeName,placeSearchKey,approximateTown,type MapRoute} from './marketplace-map';

type Context = {
 client:SupabaseClient;
 page:string;
 body:HTMLElement;
 labels:Record<string,string>;
 form:(parent:HTMLElement,fields:Field[],caption:string,perform:(values:FormData)=>Promise<void>)=>HTMLFormElement;
 show:(message:string)=>void;
 el:<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>HTMLElementTagNameMap[K];
 unwrap:<T>(response:{data:T;error:unknown})=>T;
 userId:string;
 quickDeal?:boolean;
 claimedInquiry?:string;
 loadUrl:string;
 transportTermsUrl?:string;
 profileUrl:string;
 preferredPlan?:CarrierPlan;
 requestId?:string;
 requestReference?:string;
 managerUrl?:string;
 loginUrl?:string;
 claimUrl?:string;
 customerUrl?:string;
 carrierUrl?:string;
 findTransportUrl?:string;
 operatorUrl?:string;
 inquiryUrl?:string;
 accountUrl?:string;
 verifyUrl?:string;
 bidIdentity?:{emailConfirmed:boolean;phone?:string};
};
type Row = Record<string,string|number|boolean|null>;
type Columns = [string,string][];
type WorkItem={inquiryId?:Row[string];href:string;label:string;caption?:string;detail?:string;since?:Row[string];next?:string};
type BookingOrder = {
 order_id:string; inquiry_id:string; reference:string; origin:string; destination:string; status:string;
 party:'customer'|'carrier'|'admin'; agreement:Row|null; accepted_at:string|null; transfer_review:boolean;
 customer_payment_state:string|null; refunded_minor:number|null; commission_deadline:string|null;
 cases:BookingCase[];
};
type BillingState = {
 plan:'free'|'basic'|'pro'; subscription_plan:'basic'|'pro'|null; state:string;
 paid_until:string|null; period_end:string|null; cancel_at_end:boolean; has_customer:boolean;
};
type BillingStatus = {state:BillingState; purchase:boolean; tax:'inclusive'|'exclusive'|null; portal:boolean};
type BookingCase = {
 id:string; requester_role:string; reason:string; description:string; transport_status:string; state:string;
 responsible:string|null; created_at:string; history:{action:string;detail:string;created_at:string}[];
 claim:{id:string;state:string;amount_minor:number;currency:string;request_reason:string;decision_reason:string|null;adjustment:string|null}|null;
};

export async function mountDashboard({client,page,body,labels,form,show,el,unwrap,userId,quickDeal,claimedInquiry,loadUrl,transportTermsUrl,profileUrl,preferredPlan,requestId:loadId,requestReference:loadReference,customerUrl,carrierUrl,managerUrl,loginUrl,claimUrl,findTransportUrl,inquiryUrl,operatorUrl,accountUrl,verifyUrl,bidIdentity}:Context) {
 const text=(key:string)=>labels[key] || key;
 let updateNavigation: (()=>void) | undefined;
 let stopChat: (()=>void) | undefined;
 let stopPrivateInbox: (()=>void) | undefined;
 const chatDrafts=new Map<Row[string],string>();
 const chatPositions=new Map<Row[string],number>();
 let syncChatView: ((target:HTMLDetailsElement|null)=>void) | undefined;
 let reloadNotifications: (()=>Promise<void>) | undefined;
 let workspaceItems:WorkItem[]=[];
 let loadDirectory:ReturnType<typeof mountCustomerDirectory>|undefined;
 let loadUserDirectory:(()=>void)|undefined;
 const requestReferences=new Map<Row[string],string>();
 const carrierInquiryLinks=new Map<Row[string],string>();
 const noticeBase='id,event,read_at,created_at,conversation_id';
 const noticeColumns=noticeBase+',inquiry_id,payment_id,target_state,message_id,quote_id';
 const mobileChat=window.matchMedia('(max-width:760px)');
 let offerRatingObserver: IntersectionObserver | undefined;
 const offerRatings=new Map<string,Promise<{average:number;count:number}|null>>();
 let requestLinks:Row[]=[];
 const language=['sl','en','de'].indexOf(document.documentElement.lang);
 const v8Labels=paymentCopy(language);
 Object.assign(v8Labels, {in_transit:labels.in_transit || v8Labels.in_transit});
 labels={...labels,...v8Labels,...bookingCopy(language),...billingCopy(language)};
 let paymentsEnabled=false;
 let noticeHub=false;
 let paymentRows:Row[]=[];
 let bookingOrders:BookingOrder[]=[];
 const inquiryFields=new Map([...customerFields,...location('pickup'),...location('delivery'),...Object.values(cargo).flat(),
  ...cargoItem,...companyFields,...recurringFields,...schedule,...consents,regulated,oversized,temperature].map(field=>[field.key,field]));
 const cell=(key:string,value:Row[string])=>{
  if(value===null || value===undefined) return '—';
  if(['created_at','updated_at','expires_at','eligible_until','requested_at','reserved_until'].includes(key)) return new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'}).format(new Date(String(value)));
  if(key==='pickup_window' || key==='delivery_window') {
   const match=/^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(String(value));
   if(match) {
    const [first,last]=match.slice(1).map(day=>new Date(day));
    last.setUTCDate(last.getUTCDate()-1);
    const formatter=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'});
    return formatter.formatRange(first,last);
   }
  }
  if(['status','state','event'].includes(key)) return text(String(value));
  return String(value);
 };
 const financeStates=['all','checkout_pending','payment_failed','expired','paid','refund_pending','partially_refunded','refunded','cancelled'];
 const financeStorage='dz-carrier-finance:'+userId;
 const financePageSize=20;
 const financeDefaults={reference:'',from:'',to:'',state:'all',page:0};
 let finance={...financeDefaults};
 if(page==='carrier') try {
  const stored=JSON.parse(sessionStorage.getItem(financeStorage) ?? 'null');
  const date=(value:unknown)=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)?value:'';
  if(stored) finance={
   reference:typeof stored.reference==='string'?stored.reference.slice(0,120):'',
   from:date(stored.from),to:date(stored.to),state:financeStates.includes(stored.state)?stored.state:'all',
   page:Number.isSafeInteger(stored.page) && stored.page>=0?stored.page:0
  };
 } catch {}
 let financeMore=false;
 let financeError=false;
 let financeLegacy=false;
 let financePageIds=new Set<Row[string]>();
 const filtersActive=()=>Boolean(finance.reference || finance.from || finance.to || finance.state!=='all');
 const paymentColumns='id,inquiry_id,quote_id,kind,state,gross_minor,currency,plan,rate,commission_minor,vat_minor,processor_fee_minor,terms,refunded_minor,delivered_at,confirmed_at,review_reason,settled_at,delivery_dispute,card_dispute,superseded,created_at';
 const rows=async (table:string,columns:string)=>{
  return unwrap(await client.from(table).select(columns).order('created_at',{ascending:false}).limit(100)) as unknown as Row[];
 };
 const relatedRows=async (table:string,columns:string,key:string,ids:string[])=>{
  if(!ids.length) return [];
  return unwrap(await client.from(table).select(columns).in(key,ids).order('created_at',{ascending:false}).limit(1000)) as unknown as Row[];
 };
 const managerFilter={term:'',status:'all',page:0};
 const managerQueue={reference:'',kind:'all',sort:'oldest',scope:'all',page:0};
 const isRoleDashboard=page==='customer' || page==='carrier';
 const listFilters=new Map<string,{term:string;status:string}>();
 const returnKey='dz-dashboard-return:'+userId;
 const returnState=window.history.state?.dzDashboard;
 const sameDashboard=returnState?.account===userId && returnState.page===page;
 const returning=performance.getEntriesByType('navigation').some(entry=>(entry as PerformanceNavigationTiming).type==='back_forward');
 if(isRoleDashboard && sameDashboard) {
  for(const [id,state] of Object.entries(returnState.filters ?? {})) {
   const filter=state as {term?:unknown;status?:unknown}|null;
   if(typeof filter?.term==='string' && typeof filter.status==='string') listFilters.set(id,{term:filter.term,status:filter.status});
  }
 }
 let restorePosition=returning && sameDashboard && Number.isFinite(returnState.scroll);
 function restoreDashboardPosition() {
  if(!restorePosition) return;
  restorePosition=false;
  requestAnimationFrame(()=>{
   const origin=typeof returnState.record==='string' ? document.getElementById(returnState.record) : null;
   const anchor=origin && Array.from(origin.querySelectorAll<HTMLAnchorElement>('a[href]')).find(link=>link.href===returnState.destination);
   if(anchor && anchor.getClientRects().length) anchor.focus({preventScroll:true});
   window.scrollTo(0,returnState.scroll);
  });
 }
 if(isRoleDashboard) body.addEventListener('click',event=>{
  if(event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const anchor=event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
  if(!anchor || anchor.target || anchor.origin!==window.location.origin
   || (anchor.pathname===window.location.pathname && anchor.search===window.location.search)) return;
  const record=anchor.closest<HTMLElement>('.transport-card[id]');
  window.history.replaceState({...window.history.state,dzDashboard:{
   account:userId,page,filters:Object.fromEntries(listFilters),scroll:window.scrollY,record:record?.id,destination:anchor.href
  }},'');
  if(anchor.pathname===new URL(loadUrl,window.location.origin).pathname) {
   try {
    sessionStorage.setItem(returnKey,JSON.stringify({from:window.location.pathname,to:anchor.pathname+anchor.search}));
   } catch {}
  }
 });
 function linkBackToDashboard(parent:HTMLElement,home:string,fragment:string,label:string) {
  const anchor=link(parent,home+fragment,label);
  anchor.className='button secondary';
  if(!document.referrer) return;
  const previous=new URL(document.referrer);
  try {
   const source=JSON.parse(sessionStorage.getItem(returnKey) ?? 'null');
   if(source?.from!==new URL(home,window.location.origin).pathname || previous.origin!==window.location.origin
    || previous.pathname!==source.from || source.to!==window.location.pathname+window.location.search) return;
   anchor.addEventListener('click',event=>{
    if(event.button!==0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    sessionStorage.removeItem(returnKey);
    window.history.back();
   });
  } catch {}
 }
 let pendingQueueRecord:{id:string;title:string}|undefined;
 let openQueueRecord: (()=>void) | undefined;
 let pendingManagerInquiry='';
 const profileReturnKey='dz-profile-return:'+window.location.pathname+window.location.search;
 function restoreOfferPosition() {
  try {
   const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
   const stored=sessionStorage.getItem(profileReturnKey);
   sessionStorage.removeItem(profileReturnKey);
   if(navigation?.type==='back_forward' && stored!==null && Number.isFinite(Number(stored))) {
    requestAnimationFrame(()=>window.scrollTo(0,Number(stored)));
   }
  } catch {}
 }
 const rpc=async (name:string,args:Record<string,unknown>)=>unwrap(await client.rpc(name,args));
 async function marketplaceRows(name:string,fallback?:string):Promise<Row[]> {
  const results:Row[]=[];
  for(let offset=0;;offset+=100) {
   const response=await client.rpc(name,{p_offset:offset});
   // Allow an automatic Pages deployment while the new Supabase migration is pending.
   if(offset===0 && response.error?.code==='PGRST202') return fallback ? marketplaceRows(fallback,fallback==='marketplace_active_listings'?'marketplace_loads_with_dates':fallback==='marketplace_loads_with_dates'?'marketplace_loads':undefined) : [];
   const batch=unwrap(response) as Row[];
   results.push(...batch);
   if(batch.length<100) return results;
  }
 }
 const field=(name:string,label:string,extra:Partial<Field>={}):Field=>({name,label:text(label),max:250,...extra});
 const options=(values:string[]):[string,string][]=>values.map(value=>[value,text(value)]);
 const cargoSpecLabels={
  piece_count:'loadPieceCount',unit_length_cm:'loadUnitLength',unit_width_cm:'loadUnitWidth',
  unit_height_cm:'loadUnitHeight',pickup_equipment:'loadPickupEquipment',delivery_equipment:'loadDeliveryEquipment',
  pickup_access:'loadPickupAccess',delivery_access:'loadDeliveryAccess'
 } as const;
 const cargoSpecKeys=Object.keys(cargoSpecLabels) as (keyof typeof cargoSpecLabels)[];
 const accessOptions=[['limited','loadAccessLimited'],['appointment','loadAccessAppointment'],['no_truck','loadAccessNoTruck']] as const;
 const cargoSpecOptions=(key:keyof typeof cargoSpecLabels):[string,string][]|undefined=>
  key.endsWith('_equipment') ? options(['yes','no','unknown']) :
  key.endsWith('_access') ? accessOptions.map(([value,label])=>[value,labels[label]]) : undefined;
 const cargoSpecFields=()=>cargoSpecKeys.map(key=>{
  const choices=cargoSpecOptions(key);
  return field(key,cargoSpecLabels[key],choices ? {optional:true,options:[['','—'],...choices]} :
   {optional:true,type:'number',min:key==='piece_count'?1:.01,max:key==='piece_count'?9999:10000,step:key==='piece_count'?1:.01});
 });
 const cargoSpecValue=(key:keyof typeof cargoSpecLabels,value:unknown)=>{
  const choices=cargoSpecOptions(key);
  if(choices) return choices.find(([code])=>code===value)?.[1];
  if((typeof value==='number' || typeof value==='string') && Number.isFinite(Number(value)) && Number(value)>0)
   return new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:2}).format(Number(value));
 };

 const section=(key:string)=>{
  const article=el('article');
  article.id=key;
  article.append(el('h2',text(key==='overview' ? ({customer:'workCustomer',carrier:'workCarrier',manager:'workManager'} as Record<string,string>)[page] ?? key : key==='managerWork' ? 'workQueue' : key)));
  body.append(article);
  return article;
 };
 const countsPanel=(parent:HTMLElement,counts:[string,Row[string]][])=>{
  const list=el('dl');
  list.className='dashboard-counts';
  const destinations: Record<string,string> = {
   inProgress:'inProgress',openOffers:page==='customer'?'marketplaceOffers':page==='manager'?'inquiries':'offers',
   pastTransports:'pastTransports',marketplaceLoads:'marketplaceLoads',opportunities:'opportunities',
   offers:'offers',assignments:'assignments',newInquiry:'inquiries',activeTransports:'inquiries',
   completed:'inquiries',pendingPartners:'application',workActiveTrips:'assignments',workPickup:'workSchedule',workDelivery:'workSchedule'
  };
  for(const [label,value] of counts) {
   const item=el('div');
   const name=el('dt');
   const target=destinations[label];
   if(label==='marketplaceLoads' && findTransportUrl) link(name,findTransportUrl,label);
   else if(target) link(name,'#'+target,label).dataset.dashboardTarget=target;
   else name.textContent=text(label);
   item.append(name,el('dd',cell('count',value)));
   list.append(item);
  }
  parent.append(list);
 };
 const table=(parent:HTMLElement,data:Row[],columns:Columns,actions?:(parent:HTMLElement,row:Row)=>void,mobileCards=false,
  renderers?:Record<string,(value:string,row:Row)=>HTMLElement>)=>{
  if(!data.length) {parent.append(el('p',labels.empty));return;}
  const wrapper=el('div');
  wrapper.className=mobileCards?'portal-table portal-table-cards':'portal-table';
  const grid=el('table');
  const header=grid.createTHead();
  const head=header.insertRow();
  if(mobileCards) {
   grid.setAttribute('role','table');
   header.setAttribute('role','rowgroup');
   head.setAttribute('role','row');
  }
  for(const label of [...columns.map(([,label])=>text(label)),...(actions?[labels.update]:[])]) {
   const th=el('th',label);
   th.scope='col';
   if(mobileCards) th.setAttribute('role','columnheader');
   head.append(th);
  }
  const list=grid.createTBody();
  if(mobileCards) list.setAttribute('role','rowgroup');
  for(const row of data) {
   const tr=list.insertRow();
   if(mobileCards) tr.setAttribute('role','row');
   for(const [key,label] of columns) {
    const td=tr.insertCell();
    const value=cell(key,row[key]);
    if(mobileCards) {
     td.setAttribute('role','cell');
     const caption=el('span',text(label));
     caption.className='portal-cell-label';
     caption.setAttribute('aria-hidden','true');
     td.append(caption,renderers?.[key]?.(value,row) ?? el('span',value));
    } else if(renderers?.[key]) td.append(renderers[key](value,row));
    else td.textContent=value;
   }
   if(actions) {
    const td=tr.insertCell();
    if(mobileCards) {
     td.setAttribute('role','cell');
     td.className='portal-cell-actions';
    }
    actions(td,row);
   }
  }
  wrapper.append(grid);
  parent.append(wrapper);
 };
 const statusTone=(status:string)=>{
  if(['completed','paid','approved','accepted','delivered'].includes(status)) return 'done';
  if(['cancelled','rejected','payment_failed','card_dispute','delivery_dispute','expired','offerExpired'].includes(status)) return 'issue';
  if(['pending','new_inquiry','under_review','customer_accepted','checkout_pending','sent','offer_sent','refund_pending'].includes(status)) return 'action';
  if(['carrier_assigned','scheduled','picked_up','in_transit'].includes(status)) return 'active';
  return 'neutral';
 };
 const cards=(parent:HTMLElement,data:Row[],heading:(row:Row)=>string,columns:Columns,actions?:(parent:HTMLElement,row:Row)=>void,detailHref?:(row:Row)=>string)=>{
  if(!data.length) {parent.append(el('p',labels.empty));return;}
  const list=el('ul');
  list.className='transport-cards';
  if(isRoleDashboard && ['inProgress','pastTransports','assignments','offers'].includes(parent.id)) list.classList.add('dashboard-records');
  for(const row of data) {
   const card=el('li');
   card.className='transport-card';
   const title=el('h3',heading(row));
   if(detailHref) {
    title.replaceChildren();
    const anchor=el('a',heading(row));
    anchor.href=detailHref(row);
    title.append(anchor);
    card.classList.add('transport-card-link');
    card.addEventListener('click',event=>{
     if(event.target instanceof Element && !event.target.closest('a,button,input,textarea,select,label,summary,form')
      && !window.getSelection()?.toString()) anchor.click();
    });
   }
   card.append(title);
   if(row.status) {
    const status=el('p',cell('status',row.status));
    status.className='transport-status';
    status.dataset.tone=statusTone(String(row.status));
    card.append(status);
   }
   const details=el('dl');
   for(const [key,label] of columns) {
    if(row[key]===null || row[key]===undefined) continue;
    const pair=el('div');
    pair.append(el('dt',text(label)),el('dd',cell(key,row[key])));
    details.append(pair);
   }
   if(details.childElementCount) card.append(details);
   actions?.(card,row);
   list.append(card);
  }
  parent.append(list);
  return list;
 };
 function filterCards(panel:HTMLElement,list:HTMLUListElement|undefined,data:Row[],search:(row:Row)=>Row[string][],searchLabel=labels.workspaceListSearch) {
  const state=listFilters.get(panel.id) ?? {term:'',status:''};
  listFilters.set(panel.id,state);
  mountWorkspaceListFilter(panel,list,data.map(row=>({status:row.status==null?null:String(row.status),search:search(row).filter(Boolean).join(' ')})),labels,state,searchLabel);
 }
 const action=(parent:HTMLElement,key:string,fields:Field[],run:(data:FormData)=>Promise<void>)=>{
  const details=el('details');
  details.append(el('summary',text(key)));
  const editor=form(details,fields,text(key),async data=>{
   await run(data);
   await refresh();
  });
  parent.append(details);
  return editor;
 };
 const read=(data:FormData,key:string)=>String(data.get(key) ?? '');
 const amountFields=[
  field('p_amount','amount',{type:'number',min:1,max:1000000000}),
  field('p_currency','currency',{options:options(['EUR','CHF','GBP'])}),
  field('p_vat','vat'),
  field('p_valid','valid',{type:'date'})
 ];
 const money=(data:FormData)=>({
  p_amount:Number(read(data,'p_amount')),p_currency:read(data,'p_currency'),
  p_vat:read(data,'p_vat'),p_valid:read(data,'p_valid')
 });
 const quoteColumns:Columns=[['inquiry_id','inquiries'],['status','status'],['amount_minor','amount'],['currency','currency'],['vat_treatment','vat'],['valid_until','valid']];
 const orderColumns:Columns=[['id','reference'],['inquiry_id','inquiries']];
 const historyColumns:Columns=[['inquiry_id','inquiries'],['status','status'],['created_at','date']];
 const partnerSteps:Record<string,string>={scheduled:'picked_up',picked_up:'in_transit',in_transit:'delivered'};
 const carrierActionLabel:Record<string,string>={picked_up:'workConfirmPickup',in_transit:'workStartTransport',delivered:'workConfirmCarrierDelivery'};
 const openCase=(entry:BookingCase)=>!['cancellation_approved','cancellation_rejected'].includes(entry.state);
 const managerSteps:Record<string,string>={new_inquiry:'under_review',under_review:'awaiting_carrier_offer',
  offer_prepared:'offer_sent',carrier_assigned:'scheduled',delivered:'completed',...partnerSteps};
 let inquiryRequest:{key:string;fingerprint:string}|undefined;
 let receipt:{reference:string;route:string}|undefined;


 const paymentRequests=new Map<string,{fingerprint:string;id:string}>();
 function requestId(key:string,payload:unknown) {
  const fingerprint=JSON.stringify(payload);
  const previous=paymentRequests.get(key);
  if(previous && previous.fingerprint===fingerprint) return previous.id;
  const id=crypto.randomUUID();
  paymentRequests.set(key,{fingerprint,id});
  return id;
 }
 async function paymentAPI(input:Record<string,unknown>) {
  const {data,error}=await client.auth.getSession();
  if(error || !data.session) throw new Error(labels.error);
  const response=await fetch('/api/transport-payments',{
   method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
   body:JSON.stringify({...input,language:document.documentElement.lang})
  });
  if(!response.ok) throw new Error(labels.error);
  return response.json();
 }
 async function checkout(kind:string,target:string|null,details?:Record<string,unknown>,existing?:string) {
  const result=await paymentAPI({action:'checkout',kind,target,details,request:existing || requestId(kind+target,details)});
  if(result.url) window.location.assign(result.url);
  else {
   await refresh();
   show(labels.paymentPending);
  }
 }
 const euroAmount=(name:string,min=.01,max=999999.99)=>field(name,'euroAmount',{type:'number',min,max,step:.01});
 const inCents=(data:FormData,name:string)=>Math.round(Number(read(data,name))*100);
 const asMoney=(amount:unknown)=>typeof amount==='number' ? new Intl.NumberFormat(document.documentElement.lang,{
  style:'currency',currency:'EUR'
 }).format(amount/100) : '—';

 const offerCurrent=(row:Row)=>row.status==='sent' && typeof row.valid_until==='string'
  && row.valid_until>=new Date().toISOString().slice(0,10);
 const descriptionText=(value:Row[string])=>typeof value==='string' && value.trim() ? value : labels.offerMissingValue;
 const priceText=(row:Row)=>typeof row.amount_minor==='number' && /^[A-Z]{3}$/.test(String(row.currency))
  ? bookingMoney(row.amount_minor,row.currency) : labels.offerMissingValue;

 function offerSummary(parent:HTMLElement,row:Row) {
  parent.classList.add('offer-card');
  const price=el('p',labels.bookingTotal);
  price.className='offer-price';
  price.append(el('strong',priceText(row)));
  const facts=el('dl');
  facts.className='offer-facts';
  const date=typeof row.valid_until==='string' ? new Date(row.valid_until+'T00:00:00Z') : null;
  const valid=date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'}).format(date) : labels.offerMissingValue;
  const conditions=descriptionText(row.conditions);
  for(const [key,value] of [['bookingSchedule',descriptionText(row.schedule)],['valid',valid],
   ['bookingTerms',conditions.length>160 ? conditions.slice(0,157)+'…' : conditions]]) {
   const fact=el('div');
   if(key==='bookingTerms') fact.className='offer-condition-preview';
   fact.append(el('dt',labels[key]),el('dd',value));
   facts.append(fact);
  }
  parent.append(price,facts);
 }

 function offerTerms(parent:HTMLElement,offer:Row,compact=true) {
  const details=el('details');
  details.className='offer-terms';
  details.append(el('summary',labels.offerDetails));
  showBookingTerms(details,offer,compact);
  parent.append(details);
  return details;
 }

 function offerAcceptance(parent:HTMLElement,terms:HTMLDetailsElement,key:string,run:()=>Promise<void>,offer?:Row) {
  const payable=key==='payBid';
  const confirm=action(parent,key,[field('confirm','bookingConfirm',{type:'checkbox'})],run).closest('details')!;
  if(payable) confirm.querySelector('summary')!.textContent=labels.offerReviewBeforePayment;
  if(offer) {
   const recap=el('section');
   recap.className='offer-selection-recap';
   recap.append(el('h4',labels.offerSelectionRecap));
   const facts=el('dl');
   for(const [caption,value] of [
    [labels.bookingSeller,descriptionText(offer.carrier)],
    [labels.bookingTotal,priceText(offer)],
    [labels.vat,descriptionText(offer.vat)],
    [labels.pickupPoint,descriptionText(offer.origin)],
    [labels.deliveryPoint,descriptionText(offer.destination)],
    [labels.bookingSchedule,descriptionText(offer.schedule)],
    [labels.bookingTerms,descriptionText(offer.conditions)]
   ]) facts.append(el('dt',caption),el('dd',value));
   recap.append(facts,el('p',labels.bookingContract),el('p',labels[payable?'offerPaymentReservation':'offerNextConfirm']));
   if(transportTermsUrl) link(recap,transportTermsUrl,'offerCancellationInfo');
   confirm.querySelector('form')?.before(recap);
  }
  confirm.addEventListener('toggle',()=>{if(confirm.open) terms.open=true;});
 }

 function offerGroups(panel:HTMLElement,offers:Row[],heading:(row:Row)=>string,
  render:(parent:HTMLElement,row:Row)=>void,groupId?:(id:Row[string])=>string|undefined,sortPrices=false,showHeading=true) {
   const groups=new Map<Row[string],Row[]>();
   for(const offer of offers) {
    const group=groups.get(offer.inquiry_id) ?? [];
    group.push(offer);
    groups.set(offer.inquiry_id,group);
   }
   if(!groups.size) panel.append(el('p',labels.empty));
   for(const [id,group] of groups) {
    const comparison=el('section');
    comparison.className='offer-comparison';
    const anchor=groupId?.(id);
    if(anchor) {comparison.id=anchor;comparison.tabIndex=-1;comparison.dataset.inquiryFocus='';}
    if(showHeading) comparison.append(el('h3',[group[0].origin,group[0].destination].filter(Boolean).join(' → ') || String(group[0].reference)));
    const offerList=el('div');
    cards(offerList,group.map(row=>row.status==='sent' && !offerCurrent(row)?{...row,status:'offerExpired'}:row),heading,[],(card,row)=>{
     card.id='offer-'+row.id;
     card.tabIndex=-1;
     render(card,row);
    });
    if(sortPrices && group.length>1) {
     const label=el('label');
     const sort=el('select');
     const dates=group.map(row=>offerScheduleDate(row.schedule));
     const modes=['offerSort','offerLowestFirst','offerHighestFirst'];
     if(dates.filter(Boolean).length>1) modes.push('offerEarliestDate');
     for(const key of modes) {
      const option=el('option',labels[key]);
      option.value=key;
      sort.append(option);
     }
     label.append(el('span',labels.offerSort),sort);
     label.className='offer-sort-control';
     const sortHelp=el('p');
     sortHelp.className='offer-sort-help';
     sortHelp.setAttribute('role','status');
     comparison.append(label,sortHelp);
     const entries=Array.from(offerList.querySelectorAll('.transport-card'));
     const sortKey='dz-offer-sort:'+window.location.pathname+window.location.search+':'+id;
     const applySort=()=>{
      const direction=sort.value==='offerLowestFirst' ? 1 : -1;
      const indexes=group.map((_,index)=>index);
      if(sort.value!=='offerSort') indexes.sort((a,b)=>{
       if(sort.value==='offerEarliestDate') return (dates[a] ?? '9999-99-99').localeCompare(dates[b] ?? '9999-99-99');
       const left=group[a],right=group[b];
       return String(left.currency).localeCompare(String(right.currency)) ||
        Number(typeof right.amount_minor==='number')-Number(typeof left.amount_minor==='number') ||
        direction*(Number(left.amount_minor)-Number(right.amount_minor));
      });
      sortHelp.textContent=sort.value==='offerEarliestDate'?labels.offerDateSortHelp:
       sort.value==='offerSort'?labels.offerDefaultSortHelp:labels.offerCurrencySortHelp;
      sortHelp.hidden=!sortHelp.textContent;
      const list=entries[0]?.parentElement;
      for(const index of indexes) list?.append(entries[index]);
     };
     try {
      const saved=sessionStorage.getItem(sortKey);
      if(saved && modes.includes(saved)) sort.value=saved;
     } catch {}
     applySort();
     sort.addEventListener('change',()=>{
      try {sessionStorage.setItem(sortKey,sort.value);} catch {}
      applySort();
     });
    }
    comparison.append(offerList);
    panel.append(comparison);
   }
 }

 function marketplaceOfferCards(panel:HTMLElement,marketplace:Row[],orders:Row[],direct=false,confirmedOrderUrl?:string,
  groupId?:(id:Row[string])=>string|undefined,payableTargets=new Map<Row[string],string>()) {
   offerGroups(panel,marketplace,row=>String(row.carrier || labels.offerCarrierMissing),
    (parent,row)=>renderMarketplaceOffer(parent,row,orders,direct,confirmedOrderUrl,payableTargets),groupId,true,!direct);
 }
 function renderMarketplaceOffer(parent:HTMLElement,row:Row,orders:Row[],direct:boolean,confirmedOrderUrl?:string,
  payableTargets=new Map<Row[string],string>()) {
    offerSummary(parent,row);
    if(profileUrl && row.profile) {
     const profile=link(parent,profileUrl+'?id='+row.profile,'publicProfile');
     profile.addEventListener('click',()=>{
      try {
       sessionStorage.setItem(profileReturnKey,String(window.scrollY));
       const target=new URL(window.location.href);
       target.hash='offer-'+row.id;
       sessionStorage.setItem('dzt-offer-profile-return',JSON.stringify({profile:row.profile,href:target.href}));
      } catch {}
     });
     const rating=el('span');
     rating.className='offer-rating';
     rating.dataset.offerProfile=String(row.profile);
     profile.after(rating);
     offerRatingObserver ??= new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.isIntersecting) {
       offerRatingObserver?.unobserve(entry.target);
       const target=entry.target as HTMLElement;
       const id=target.dataset.offerProfile!;
       let pending=offerRatings.get(id);
       if(!pending) {
        pending=Promise.resolve(client.rpc('marketplace_carrier_rating',{p_profile:id})).then(({data,error})=>{
         if(error) offerRatings.delete(id);
         return data ?? null;
        },()=>{
         offerRatings.delete(id);
         return null;
        });
        offerRatings.set(id,pending);
       }
       void pending.then(result=>{
        if(result?.count) {
         const average=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1}).format(result.average);
         target.textContent=labels.carrierRating+' · '+average+'/5 ('+result.count+')';
        }
       });
      }
     },{rootMargin:'120px'});
     offerRatingObserver.observe(rating);
    }
    const terms=offerTerms(parent,row);
    if(row.insurance_kind && ['sent','accepted'].includes(String(row.status))) {
     parent.append(el('p',text(String(row.insurance_kind))),el('p',labels.insuranceHelp));
     form(parent,[],labels.insuranceDownload,async()=>{
      const encoded=await rpc('marketplace_insurance_document',{p_bid:row.id}) as string|null;
      if(!encoded) throw new Error(labels.error);
      download('insurance-'+row.id+'.pdf',Uint8Array.from(atob(encoded),value=>value.charCodeAt(0)),'application/pdf');
     });
    }
    if(row.status==='accepted') {
     const order=orders.find(order=>order.inquiry_id===row.inquiry_id);
     if(order && bookingOrders.some(booking=>booking.order_id===order.id)) bookingLink(parent,String(order.id),'orderOpen');
     else if(confirmedOrderUrl) link(parent,confirmedOrderUrl,'orderOpen').className='button secondary';
     if(order) chatLink(parent,order.id,'inquiryOpenChat')?.classList.add('button','primary');
    }
    if(!row.actionable || !offerCurrent(row)) return;
    const payable=payableTargets.get(row.id);
    if(paymentsEnabled && !direct && payable) link(parent,'#'+payable,'payableBids');
    // Marketplace offers are paginated independently of the legacy payable-bid list.
    if(!paymentsEnabled || row.currency==='EUR' && (direct || !payable)) {
     offerAcceptance(parent,terms,paymentsEnabled?'payBid':'accept',async()=>{
      if(paymentsEnabled) await checkout('quote',String(row.id));
      else await rpc('decide_marketplace_offer',{p_offer:row.id,p_accept:true});
     },row);
    }
    action(parent,'marketplaceReject',[],async()=>{
     await rpc('decide_marketplace_offer',{p_offer:row.id,p_accept:false});
    });
 }

 function renderManualOffer(parent:HTMLElement,row:Row,hasPayment:boolean) {
  offerSummary(parent,row);
  const details=row.carrier ? offerTerms(parent,row,false) : undefined;
  if(!offerCurrent(row) || hasPayment) return;
  if(row.legacy_guest_offer===true) {
   parent.append(el('p',labels.guestManualOffer));
   action(parent,'accept',[field('confirm','bookingConfirm',{type:'checkbox'})],async()=>{
    await rpc('accept_customer_offer',{p_quote:row.id});
   });
   return;
  }
  if(paymentsEnabled) return;
  if(details) offerAcceptance(parent,details,'accept',async()=>{
   await rpc('accept_customer_offer',{p_quote:row.id});
  },row);
  else if(row.legacy_quick_deal) {
   parent.append(el('p',labels.acceptHelp));
   action(parent,'accept',[],async()=>{await rpc('accept_customer_offer',{p_quote:row.id});});
  } else parent.append(el('p',labels.offerMissingTerms));
 }

 function renderPayableOffer(parent:HTMLElement,row:Row,hasPayment:boolean) {
  offerSummary(parent,row);
  if(!row.carrier) {parent.append(el('p',labels.offerMissingTerms));return;}
  const details=offerTerms(parent,row,false);
  if(hasPayment) return;
  parent.append(el('p',labels.bookingCheckout));
  if(offerCurrent(row)) offerAcceptance(parent,details,'payBid',async()=>checkout('quote',String(row.id)),row);
 }

 async function renderPrivateRequestOffers(request:Row,publishedOffers:Row[],readOnly:boolean) {
  const [manualRows,bids]=await Promise.all([
   relatedRows('transport_quotes','id,inquiry_id,opportunity_id,status,amount_minor,currency,vat_treatment,valid_until','inquiry_id',[String(request.id)]),
   paymentsEnabled ? rpc('v8_customer_bids',{}) as Promise<Row[]> : []
  ]);
  const publishedIds=new Set(publishedOffers.map(row=>row.id));
  const payable=bids.filter(row=>row.inquiry_id===request.reference && !publishedIds.has(row.id));
  const payableIds=new Set(payable.map(row=>row.id));
  const manual=manualRows.filter(row=>row.opportunity_id===null
   && (readOnly?row.status!=='draft':['sent','accepted'].includes(String(row.status)))
   && !payableIds.has(row.id) && !publishedIds.has(row.id));
  const prepare=(rows:Row[]):Promise<Row[]>=>Promise.all(rows.map(async row=>{
   const terms=await rpc('booking_offer_details',{p_quote:row.id}) as Row|null;
   return {...terms,...row,vat:row.vat_treatment,inquiry_id:request.id,reference:request.reference};
  }));
  const [manualOffers,payableOffers]=await Promise.all([prepare(manual),prepare(payable)]);
  const allOffers:Row[]=[...publishedOffers,...manualOffers,...payableOffers].map(row=>({...row,inquiry_id:request.id}));
  const validCount=readOnly ? 0 : new Set(allOffers.filter(offerCurrent).map(row=>row.id)).size;
  const panel=section('marketplaceOffers');
  panel.classList.add('request-record-section');
  const heading=panel.querySelector('h2')!;
  heading.id='request-offers';
  heading.tabIndex=-1;
  if(readOnly) heading.textContent=labels.requestQuoteHistory;
  else if(validCount) panel.append(el('p',labels.workOfferCount+' · '+validCount));
  if(!allOffers.length) {
   if(readOnly) {
    panel.classList.add('request-offers-empty');
    heading.classList.add('sr-only');
   }
   panel.append(el('p',readOnly?labels.requestClosedNoOffers:requestOpen(request.state)?labels.inquiryWaiting:labels.noMoreOffers));
   return validCount;
  }
  const orderUrl=customerUrl && request.order_id ? customerUrl+'#booking-'+request.order_id : undefined;
  offerGroups(panel,allOffers,row=>String(row.carrier || labels.offerCarrierMissing),(parent,row)=>{
   if(publishedIds.has(row.id)) renderMarketplaceOffer(parent,readOnly?{...row,actionable:false}:row,[],true,orderUrl);
   else if(payableIds.has(row.id)) renderPayableOffer(parent,row,readOnly || Boolean(request.payment_id));
   else renderManualOffer(parent,row,readOnly || Boolean(request.payment_id));
  },undefined,true,false);
  return validCount;
 }

 function dashboardHeading(overview:HTMLElement,href:string,label:string) {
  const header=el('header');
  header.className='dashboard-overview-heading';
  header.append(overview.querySelector('h2')!);
  link(header,href,label).className='button primary';
  overview.prepend(header);
 }

 function overviewDistance(parent:HTMLElement,inquiryId:Row[string],origin?:Row[string],destination?:Row[string]) {
  if(!routeDistanceEnabled) return;
  const listing=requestLinks.find(entry=>entry.inquiry_id===inquiryId)?.load_id;
  const stops=typeof origin==='string' && typeof destination==='string'
   ? [readManagerStop(origin),readManagerStop(destination)] : [];
  if(!recordUuid(listing) && (stops.length!==2 || !stops.every(stop=>stop.country))) return;
  const badge=routeDistanceBadge();
  parent.append(badge);
  const observer=new IntersectionObserver(async entries=>{
   if(!entries.some(entry=>entry.isIntersecting)) return;
   observer.disconnect();
   if(recordUuid(listing)) {
    const {data}=await client.rpc('marketplace_load_detail',{p_load:listing});
    if(!data || !parent.isConnected) return;
    mountWorkspaceDistance([badge],listingStops(data as Row));
   } else if(parent.isConnected) mountWorkspaceDistance([badge],stops);
  });
  observer.observe(parent);
 }

 async function customer() {
  const [inquiries,quotes,orders,history,profiles,marketplace]=await Promise.all([
   unwrapQuery('transport_inquiries','id,reference,origin,destination,status,created_at','customer_id',userId),
   rows('transport_quotes','id,inquiry_id,opportunity_id,status,amount_minor,currency,vat_treatment,valid_until'),
   rows('transport_orders','id,inquiry_id'),
   rows('transport_status_history','inquiry_id,status,created_at'),
   unwrapQuery('profiles','display_name','id',userId),marketplaceRows('marketplace_customer_offers')
  ]);
  const destination=window.location.hash.slice(1);
  const targetInquiry=claimedInquiry || (isWorkspaceRecord(destination) && destination.startsWith('request-') ? destination.slice(8) : '');
  if(targetInquiry && !inquiries.some(row=>row.id===targetInquiry)) {
   const {data}=await client.from('transport_inquiries').select('id,reference,origin,destination,status,created_at')
    .eq('customer_id',userId).eq('id',targetInquiry).maybeSingle();
   if(data) inquiries.unshift(data);
  }
  const visible=new Map(inquiries.map(row=>[row.id,row.reference]));
  for(const [id,reference] of visible) if(typeof reference==='string' && recordUuid(reference)) requestReferences.set(id,reference);
  const refs=new Map(inquiries.map(row=>[row.reference,row]));
  const requests=new Map(inquiries.map(row=>[row.id,'request-'+row.id]));
  const claimed=requests.get(claimedInquiry ?? '');
  if(claimed) window.history.replaceState(null,'','#'+claimed);
  const activePayments=new Map<Row[string],Row>();
  for(const payment of paymentRows) {
   if(!payment.superseded && ['checkout_pending','payment_failed'].includes(String(payment.state))) {
    if(!activePayments.has(payment.inquiry_id)) activePayments.set(payment.inquiry_id,payment);
   }
  }
  const linkId=(kind:string,id:Row[string])=>requests.has(id) ? requests.get(id)+'-'+kind : undefined;
  const related=(items:Row[]):Row[]=>items.filter(row=>visible.has(row.inquiry_id))
   .map(row=>({...row,inquiry_id:visible.get(row.inquiry_id) ?? null}));
  const manual=quotes.filter(row=>row.opportunity_id===null && row.status!=='draft'
   && !(row.status==='accepted' && marketplace.some(offer=>offer.inquiry_id===row.inquiry_id && offer.status==='accepted')));
  const bids=paymentsEnabled ? await rpc('v8_customer_bids',{}) as Row[] : [];
  const terms=new Map(await Promise.all(
   [...manual.filter(row=>['sent','accepted'].includes(String(row.status))),...bids].map(async row=>
    [row.id,await rpc('booking_offer_details',{p_quote:row.id}) as Row|null] as const)
  ));
  const attachTerms=(row:Row,inquiry:Row|undefined):Row=>({
   reference:inquiry?.reference ?? row.inquiry_id,origin:inquiry?.origin ?? null,destination:inquiry?.destination ?? null,
   ...terms.get(row.id),...row,vat:row.vat_treatment,...(inquiry?{inquiry_id:inquiry.id}:{})
  });
  const manualOffers=manual.map(row=>attachTerms(row,inquiries.find(inquiry=>inquiry.id===row.inquiry_id)));
  // v8_customer_bids exposes the reference in its inquiry_id field.
  const payableOffers=bids.map(row=>attachTerms(row,refs.get(row.inquiry_id)));
  const payableTargets=new Map(payableOffers.flatMap(row=>{
   const target=linkId('payable',row.inquiry_id);
   return target ? [[row.id,target] as const] : [];
  }));
  const pendingOffers=[...new Set([
   ...manualOffers.filter(offerCurrent),
   ...marketplace.filter(row=>row.actionable && offerCurrent(row)),
   ...payableOffers.filter(offerCurrent)
  ].filter(row=>!activePayments.has(row.inquiry_id)).map(row=>row.id))].length;
  const overview=section('overview');
  overview.classList.add('customer-overview');
  overview.querySelector('h2')!.textContent=labels.overview;
  dashboardHeading(overview,inquiryUrl ?? '#newInquiry','newInquiry');
  const recent=el('section');
  recent.className='account-recent';
  recent.append(el('h3',labels.accountRecent));
  const latest=new Map<Row[string],Row>();
  for(const event of history) if(!latest.has(event.inquiry_id)) latest.set(event.inquiry_id,event);
  const activeOrders=new Set(orders.map(order=>order.inquiry_id));
  const activeTrips=inquiries.filter(row=>activeOrders.has(row.id)
   && !['completed','cancelled'].includes(String(row.status)));
  const featured=new Set(activeTrips.slice(0,3).map(row=>row.id));
  const recentInquiries=inquiries.filter(row=>!featured.has(row.id)).sort((a,b)=>String(latest.get(b.id)?.created_at ?? b.created_at ?? '').localeCompare(String(latest.get(a.id)?.created_at ?? a.created_at ?? ''))).slice(0,3);
  if(!recentInquiries.length) recent.append(el('p',labels.empty));
  else {
   const list=el('ul');
   for(const record of recentInquiries) {
    const item=el('li');
    const event=latest.get(record.id);
    item.append(el('strong',[record.origin,record.destination].filter(Boolean).join(' → ') || labels.reference),
     el('span',text(String(record.status))));
    const date=event?.created_at ?? record.created_at;
    if(date) {
     const time=el('time',cell('created_at',date));
     time.dateTime=String(date);
     item.append(time);
    }
    const href=typeof record.reference==='string' && recordUuid(record.reference) ? requestPageHref(loadUrl,record.reference) : '#'+requests.get(record.id);
    link(item,href,'details');
    list.append(item);
   }
   recent.append(list);
  }
  const active=el('section');
  active.className='dashboard-active-trips';
  active.append(el('h3',labels.workActiveTrips));
  if(!activeTrips.length) active.append(el('p',labels.dashboardActiveEmpty));
  else {
   const list=el('ul');
   list.className='dashboard-trip-list';
   for(const row of activeTrips.slice(0,3)) {
    const item=el('li');
    const order=orders.find(order=>order.inquiry_id===row.id);
    const booking=bookingOrders.find(booking=>booking.order_id===order?.id);
    const href=recordUuid(row.reference)?requestPageHref(loadUrl,row.reference):'#'+requests.get(row.id);
    const stops=[readManagerStop(row.origin),readManagerStop(row.destination)];
    item.append(el('h4',stops.map(stop=>stop.town).filter(Boolean).join(' → ') || labels.dashboardCustomerTrips));
    appendRequestStatus(item,row.status);
    if(row.reference) item.append(workspaceReference(labels.reference,String(row.reference)));
    const schedule=booking?.agreement?.schedule;
    if(schedule) item.append(el('p',labels.bookingSchedule+' · '+schedule));
    overviewDistance(item,row.id,row.origin,row.destination);
    const conversation=conversations.find(chat=>chat.order_id===order?.id);
    const delivery=paymentRows.some(payment=>payment.inquiry_id===row.id && canConfirmDelivery(payment,booking));
    const payment=activePayments.get(row.id);
    const issue=tripIssue(booking,payment ?? paymentRows.find(entry=>entry.inquiry_id===row.id && !entry.superseded),'customer');
    const target=recordUuid(row.reference)?href+'#request-payment'
     : payment?'#payment-'+payment.id:booking?'#booking-'+booking.order_id:href;
    if(!issue && (delivery || payment)) link(item,target,delivery?'confirmDelivery':'resumePayment').className='button primary';
    else if(!issue && conversation) link(item,recordUuid(row.reference)?href+'#chat-'+conversation.id:'#chat-'+conversation.id,'inquiryOpenChat').className='button primary';
    else link(item,href,'dashboardTrackDelivery').className='button primary';
    list.append(item);
   }
   active.append(list);
  }
  const activity=el('div');
  activity.className='dashboard-overview-activity';
  activity.append(active,recent);
  overview.append(activity);
  countsPanel(overview,[
   ['inProgress',inquiries.filter(row=>!['completed','cancelled'].includes(String(row.status))).length],
   ['openOffers',pendingOffers],['pastTransports',inquiries.filter(row=>['completed','cancelled'].includes(String(row.status))).length]
  ]);
  const start=section('newInquiry');
  start.append(el('p',labels.inquiryAvailable));
  if(receipt) {
   const result=el('div');
   result.className='notice';
   const headline=el('h3',labels.inquiryReceived);
   headline.tabIndex=-1;
   headline.dataset.customerReceipt='';
   result.append(headline,el('p',labels.receipt+' '+receipt.reference),el('p',receipt.route),el('p',labels.inquiryReceiptInfo));
   const request=refs.get(receipt.reference);
   if(recordUuid(receipt.reference)) link(result,requestPageHref(loadUrl,receipt.reference),'inquiryViewRequest').className='button primary';
   else if(request) link(result,'#'+requests.get(request.id),'inquiryViewRequest').className='button primary';
   start.append(result);
  }
  if(inquiryUrl) link(start,inquiryUrl,'newInquiry').className='button primary';
  else form(start,[field('p_name','name',{max:120,optional:true,value:String(profiles[0]?.display_name ?? '')}),field('p_origin','origin'),field('p_destination','destination'),field('p_description','description',{type:'textarea',max:4000})],labels.submit,async data=>{
   const args={p_name:read(data,'p_name'),p_origin:read(data,'p_origin'),p_destination:read(data,'p_destination'),p_description:read(data,'p_description')};
   const fingerprint=JSON.stringify(args);
   if(inquiryRequest?.fingerprint!==fingerprint) inquiryRequest={fingerprint,key:crypto.randomUUID()};
   const reference=String(await rpc('submit_customer_inquiry',{...args,p_request:inquiryRequest.key}));
   receipt={reference,route:[args.p_origin,args.p_destination].filter(Boolean).join(' → ')};
   inquiryRequest=undefined;
   // Show the receipt even if the form was opened from another dashboard view.
   window.history.replaceState(null,'','#newInquiry');
   await refresh();
   body.querySelector<HTMLElement>('[data-customer-receipt]')?.focus();
  });
  const readyOffers=new Set([...marketplace.filter(row=>row.actionable),...manualOffers,...payableOffers].filter(offerCurrent).map(row=>row.inquiry_id));
  const needsAction=(id:Row[string])=>activePayments.has(id) || readyOffers.has(id) ||
   paymentRows.some(payment=>payment.inquiry_id===id && canConfirmDelivery(payment,
    bookingOrders.find(booking=>booking.inquiry_id===id)));
  const prioritizedInquiries=[...inquiries].sort((left,right)=>Number(needsAction(right.id))-Number(needsAction(left.id)));
  for(const [key,archived] of [['inProgress',false],['pastTransports',true]] as const) {
   const panel=section(key);
   const entries=(archived?inquiries:prioritizedInquiries).filter(row=>['completed','cancelled'].includes(String(row.status))===archived);
   const list=cards(panel,entries,row=>[row.origin,row.destination].filter(Boolean).join(' → ') || shortWorkspaceReference(String(row.reference)),[],(parent,row)=>{
    parent.id=requests.get(row.id)!;
    parent.tabIndex=-1;
    parent.dataset.inquiryFocus='';
    if(row.reference) parent.append(workspaceReference(labels.workspaceInquiryRef,String(row.reference)));
    const changed=latest.get(row.id)?.created_at ?? row.created_at;
    if(changed) {
     const when=el('time',cell('created_at',changed));
     when.dateTime=String(changed);
     when.className='request-updated';
     parent.append(when);
    }
    if(claimed && row.id===claimedInquiry) {
     const confirmation=el('p',labels.claimLinked);
     confirmation.className='notice';
     confirmation.setAttribute('role','status');
     parent.prepend(confirmation);
    }
    const controls=el('div');
    controls.className='customer-request-actions';
    parent.append(controls);
    const order=orders.find(order=>order.inquiry_id===row.id);
    const booking=bookingOrders.find(item=>item.order_id===order?.id);
    const payment=activePayments.get(row.id);
    if(booking?.agreement?.schedule) controls.before(el('p',labels.bookingSchedule+' · '+String(booking.agreement.schedule)));
    const offerTarget=[
     ['marketplace',marketplace],['manual',manualOffers],['payable',payableOffers]
    ] as const;
    const target=offerTarget.find(([,offers])=>offers.some(offer=>offer.inquiry_id===row.id && offerCurrent(offer)));
    const count=new Set(offerTarget.flatMap(([,offers])=>offers.filter(offer=>offer.inquiry_id===row.id && offerCurrent(offer)).map(offer=>offer.id))).size;
    controls.before(el('p',labels.offers+' · '+count));
    const paid=paymentRows.find(payment=>!payment.superseded && payment.inquiry_id===row.id
     && !['checkout_pending','payment_failed','expired'].includes(String(payment.state)));
    if(paid) controls.before(el('p',labels.customerPaymentState+' · '+text(String(paid.state))));
    const delivery=paymentRows.find(payment=>payment.inquiry_id===row.id && canConfirmDelivery(payment,booking));
    const requestHref=typeof row.reference==='string' && recordUuid(row.reference) ? requestPageHref(loadUrl,row.reference) : '';
    const issue=tripIssue(booking,payment ?? paid,'customer');
    if(issue) {
     const issueWrap=el('div');
     renderTripIssue(issueWrap,issue);
     controls.before(issueWrap);
    } else if(booking && row.status==='delivered' && !delivery) controls.before(el('p',labels.tripWaitForDelivery));
    else if(booking && ['scheduled','picked_up','in_transit'].includes(String(row.status)))
     controls.before(el('p',labels.tripWaitForCarrier));
    const taskRoute=[readManagerStop(row.origin).town,readManagerStop(row.destination).town].filter(Boolean).join(' → ');
    if(delivery && booking && !issue) workspaceItems.push({
     inquiryId:row.id,href:requestHref ? requestHref+'#request-payment' : '#booking-'+booking.order_id,
     label:'confirmDelivery',detail:taskRoute || String(row.reference),since:delivery.delivered_at,next:'workCustomerNext'
    });

    const waiting=!archived && !order && !target &&
     ['new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent'].includes(String(row.status));
    if(issue?.type==='case' && booking) {
     if(requestHref) link(controls,requestHref+'#trip-cancellation','tripReviewCase');
     else bookingLink(controls,booking.order_id,'tripReviewCase');
    } else if(issue?.type==='review' && (payment ?? paid)) {
     const attention=(payment ?? paid)!;
     link(controls,requestHref && booking ? requestHref+'#request-payment' : '#payment-'+attention.id,'tripReviewPayment');
    } else if(payment && !archived) {
     const href=requestHref ? requestHref+'#request-payment' : '#payment-'+payment.id;
     workspaceItems.push({inquiryId:row.id,href,label:'resumePayment',detail:taskRoute || String(row.reference),since:payment.created_at,next:'workCustomerNext'});
     link(controls,href,'resumePayment');
    } else if(delivery && booking && !archived) {
     bookingLink(controls,booking.order_id,'confirmDelivery');
    } else if(!archived && !order && target) {
     const href=requestHref ? requestHref+'#request-offers' : '#'+linkId(target[0],row.id);
     workspaceItems.push({inquiryId:row.id,href:requestHref ? requestHref+'#request-offers' : href,label:'inquiryReviewOffers',
      caption:labels.compareOfferCount?.replace('{count}',String(count)),detail:taskRoute || String(row.reference),next:'workCustomerNext'});
     link(controls,href,'inquiryReviewOffers').textContent=labels.compareOfferCount?.replace('{count}',String(count)) ?? labels.inquiryReviewOffers;
    } else if(order) {
     if(requestHref) link(controls,requestHref,'orderOpen');
     else chatLink(controls,order.id,'inquiryOpenChat');
    } else if(waiting) {
     controls.before(el('p',labels[row.status==='awaiting_carrier_offer'?'requestAwaitingOffers':'requestAwaitingReview']));
     workspaceItems.push({href:requestHref || '#'+parent.id,label:'workWaitingForOffer',
      detail:[row.origin,row.destination].filter(Boolean).join(' → '),since:row.created_at,
      next:row.status==='awaiting_carrier_offer'?'workCarrierNext':'workManagerNext'});
    }
    const primary=controls.querySelector('a');
    if(booking && issue?.type!=='case') bookingLink(controls,booking.order_id,'tripAgreementAndDocuments');
    if(!requestHref || !Array.from(controls.querySelectorAll('a')).some(anchor=>anchor.getAttribute('href')?.startsWith(requestHref)))
     requestDetailLink(controls,row.id,row.reference);
    const mainAction=primary ?? controls.querySelector('a');
    if(mainAction) markTripPrimary(mainAction);
    else if(waiting) {
     const reload=el('button',labels.inquiryRefresh);
     reload.type='button';
     reload.className='button primary';
     reload.addEventListener('click',async()=>{
      reload.disabled=true;
      window.history.replaceState(null,'','#'+parent.id);
      await refresh();
     });
     controls.append(reload);
    }
    if(order && !primary?.hash.startsWith('#chat-')) chatLink(controls,order.id);
    if(archived && inquiryUrl) repeatInquiryLink(controls,String(row.id));
    questionPanel(parent,String(row.id),true,false);
   });
   filterCards(panel,list,entries,row=>[row.origin,row.destination,row.reference]);
  }
  if(marketplace.length) marketplaceOfferCards(section('marketplaceOffers'),
   marketplace.map(row=>activePayments.has(row.inquiry_id)?{...row,actionable:false}:row),orders,false,undefined,
   id=>linkId('marketplace',id),payableTargets);
  const offers=section('offers');
  if(!manualOffers.length && !marketplace.length && !payableOffers.length) offers.append(el('p',labels.offersAfterReview));
  if(!paymentsEnabled) offers.append(el('p',labels.paymentsUnavailable));
  if(manualOffers.length) offerGroups(offers,manualOffers,row=>String(row.carrier || labels.offerCarrierMissing),
   (parent,row)=>renderManualOffer(parent,row,activePayments.has(row.inquiry_id)),id=>linkId('manual',id),true);
  if(paymentsEnabled) {
   offerGroups(section('payableBids'),payableOffers,row=>String(row.carrier || labels.offerCarrierMissing),
    (parent,row)=>renderPayableOffer(parent,row,activePayments.has(row.inquiry_id)),id=>linkId('payable',id),true);
   if(quickDeal) {
    const panel=section('payQuickDeal');
    panel.append(el('p',labels.quickDealRegions));
    form(panel,[
     field('origin','origin'),field('destination','destination'),field('description','description',{type:'textarea',max:4000}),
     field('category','cargo',{max:120}),euroAmount('amount',.5),
     field('pickupStart','quickDealPickupFrom',{type:'date'}),field('pickupEnd','quickDealPickupTo',{type:'date'}),
     field('deliveryStart','quickDealDeliveryFrom',{type:'date'}),field('deliveryEnd','quickDealDeliveryTo',{type:'date'}),
     field('vehicle','quickDealVehicle',{max:500}),field('weight','quickDealWeight',{type:'number',min:.01,max:1000000,step:.01}),
     field('dimensions','quickDealDimensions',{max:500}),field('vat','vat'),field('requirements','quickDealRequirements',{max:1500})
    ],labels.payQuickDeal,async data=>{
     await checkout('quick_deal',null,{
      ...Object.fromEntries(data.entries()),amount:inCents(data,'amount'),
      pickup:'['+read(data,'pickupStart')+','+read(data,'pickupEnd')+']',
      delivery:'['+read(data,'deliveryStart')+','+read(data,'deliveryEnd')+']'
     });
    });
   }
  }
  table(section('orders'),related(orders),orderColumns,(parent,row)=>{
   chatLink(parent,row.id);
   if(bookingOrders.some(item=>item.order_id===row.id)) bookingLink(parent,String(row.id));
  });
  table(section('history'),related(history),historyColumns);
 }

 const dealColumns:Columns=[
  ['reference','reference'],['cargo_category','cargo'],['pickup_region','origin'],['delivery_region','destination'],
  ['status','status'],['price_display','quickDealPayout'],['expires_at','valid']
 ];
 const pricedDeal=(deal:Row)=>({...deal,price_display:bookingMoney(deal.carrier_minor,deal.currency)});
 const dealDetails:Columns=[
  ['pickup_window','origin'],['delivery_window','destination'],['vehicle_requirements','quickDealVehicle'],
  ['weight_kg','quickDealWeight'],['dimensions','quickDealDimensions'],['vat_treatment','vat'],
  ['conditions','quickDealConditions'],['eligibility_requirements','quickDealRequirements']
 ];
 function showDealDetails(parent:HTMLElement,row:Row) {
  const details=el('details');
  details.append(el('summary',labels.details));
  const list=el('dl');
  for(const [key,label] of dealDetails) {
   list.append(el('dt',text(label)),el('dd',cell(key,row[key])));
  }
  details.append(list);
  parent.append(details);
 }

 async function carrierDeals() {
  const deals=await rpc('list_quick_deals',{}) as Row[];
  const panel=section('quickDeals');
  panel.append(el('p',labels.quickDealHelp));
  const listings=el('div');
  form(panel,[field('status','status',{options:options(['all','available','acceptance_requested','reserved'])})],
   labels.search,async data=>display(read(data,'status')));
  panel.append(listings);
  display('all');
  function display(status:string) {
   listings.replaceChildren();
   table(listings,deals.filter(row=>status==='all' || row.status===status).map(pricedDeal),dealColumns,(parent,row)=>{
    showDealDetails(parent,row);
    const questions=el('details');
    questions.append(el('summary',labels.questions));
    form(questions,[],labels.details,async()=>{
     const inquiry=await rpc('quick_deal_load',{p_deal:row.id}) as string|null;
     if(!inquiry) throw new Error(labels.error);
     questions.replaceChildren(el('summary',labels.questions));
     renderQuestions(questions,inquiry,false,true);
    });
    parent.append(questions);
    if(['available','reserved','acceptance_requested'].includes(String(row.status))) {
     showFee(parent,Number(row.carrier_minor),String(row.currency),carrierPlan);
     action(parent,row.has_requested ? 'acceptFeeTerms' : 'quickDealRequest',[acceptTerms],async()=>{
      const payable=paymentsEnabled && await rpc('v8_is_quick_deal',{p_deal:row.id});
      if(payable) await rpc('v8_accept_quick_deal',{p_deal:row.id,p_amount:row.carrier_minor,p_plan:carrierPlan});
      else await rpc('request_quick_deal',{p_deal:row.id,p_amount:row.carrier_minor,p_currency:row.currency,p_plan:carrierPlan});
     });
    }
   },true);
  }
 }

 function draftDeal(parent:HTMLElement,inquiry:Row) {
  parent.append(el('p',labels.quickDealSafeSummary));
  action(parent,'quickDealCreate',[
   field('p_category','cargo',{max:120}),field('p_pickup_region','origin',{max:120}),field('p_delivery_region','destination',{max:120}),
   field('pickupStart','quickDealPickupFrom',{type:'date'}),field('pickupEnd','quickDealPickupTo',{type:'date'}),
   field('deliveryStart','quickDealDeliveryFrom',{type:'date'}),field('deliveryEnd','quickDealDeliveryTo',{type:'date'}),
   field('p_vehicle','quickDealVehicle',{max:500}),field('p_weight_kg','quickDealWeight',{type:'number',min:.01,max:1000000,step:.01}),
   field('p_dimensions','quickDealDimensions',{max:500}),field('p_carrier_minor','quickDealPrice',{type:'number',min:1}),
   field('p_currency','currency',{options:options(['EUR','CHF','GBP'])}),field('p_vat','vat'),
   field('p_conditions','quickDealConditions',{type:'textarea',max:1500,optional:true}),
   field('p_requirements','quickDealRequirements',{type:'textarea',max:1500}),field('p_expires_at','valid',{type:'datetime-local'})
  ],async data=>{
   const args=Object.fromEntries([...data].filter(([key])=>key.startsWith('p_')));
   await rpc('draft_quick_deal',{
    ...args,p_inquiry:inquiry.id,p_expires_at:new Date(read(data,'p_expires_at')).toISOString(),
    p_weight_kg:Number(read(data,'p_weight_kg')),p_carrier_minor:Number(read(data,'p_carrier_minor')),
    p_pickup:'['+read(data,'pickupStart')+','+read(data,'pickupEnd')+']',
    p_delivery:'['+read(data,'deliveryStart')+','+read(data,'deliveryEnd')+']'
   });
  });
 }

 function manageDeal(parent:HTMLElement,deal:Row,order:Row|undefined,partners:[string,string][],managedPayment=false) {
  table(parent,[pricedDeal(deal)],dealColumns,undefined,true);
  showDealDetails(parent,deal);
  if(!['draft','available','acceptance_requested','reserved'].includes(String(deal.status))) return;
  parent.append(el('p',labels.quickDealHelp));
  if(deal.status==='reserved') {
   const carrier=partners.find(([id])=>id===deal.reserved_partner)?.[1];
   if(carrier) parent.append(el('p',carrier+' · '+cell('reserved_until',deal.reserved_until)));
  }
  if(deal.status==='draft' && !managedPayment) {
   action(parent,'quickDealPublish',[],async()=>{await rpc('publish_quick_deal',{p_deal:deal.id});});
  }
  if(partners.length) action(parent,'quickDealAttest',[
   field('partner','partner',{options:partners}),field('until','valid',{type:'datetime-local'})
  ],async data=>{
   await rpc('attest_quick_deal_eligibility',{p_deal:deal.id,p_partner:read(data,'partner'),
    p_eligible_until:new Date(read(data,'until')).toISOString()});
  });
  if(deal.status!=='draft' && !managedPayment) {
   const requests=el('div');
   form(parent,[],labels.quickDealRequests,async()=>{
    const candidates=await rpc('quick_deal_requests',{p_deal:deal.id}) as Row[];
    requests.replaceChildren();
    table(requests,candidates,[['company_name','company'],['eligible_until','valid'],['requested_at','date']],(cell,row)=>{
     action(cell,'quickDealReserve',[],async()=>{await rpc('reserve_quick_deal',{p_deal:deal.id,p_partner:row.partner_id});});
    });
   });
   parent.append(requests);
  }
  if(!managedPayment && deal.status==='reserved' && order) {
   action(parent,'quickDealAssign',[field('instructions','instructions',{type:'textarea',max:4000})],async data=>{
    await rpc('assign_quick_deal',{p_deal:deal.id,p_order:order.id,p_instructions:read(data,'instructions'),p_contract_confirmed:true});
   });
  }
  if(!managedPayment) action(parent,'quickDealCancel',[],async()=>{await rpc('cancel_quick_deal',{p_deal:deal.id});});
 }

 async function billingAPI(input:Record<string,unknown>) {
  const {data,error}=await client.auth.getSession();
  if(error || !data.session) throw new Error(labels.billingUnavailable);
  const response=await fetch('/api/stripe/billing',{
   method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
   body:JSON.stringify({...input,language:document.documentElement.lang})
  });
  if(!response.ok) throw new Error(labels.billingUnavailable);
  return response.json();
 }

 async function billingPanel() {
  const panel=section('billingPlans');
  panel.querySelector('h2')!.textContent=labels.carrierPlan;
  const live=window.location.origin==='https://dz-transport.eu';
  const result:BillingStatus|null=live ? await billingAPI({action:'status'}).catch(()=>null) : null;
  const state=result?.state ?? await rpc('my_carrier_billing',{}).catch(()=>null) as BillingState|null;
  if(state?.plan) carrierPlan=state.plan;
  const current=carrierPlans.find(([plan])=>plan===carrierPlan);
  if(current) panel.append(el('p',labels.carrierCurrentRate+' · '+text(carrierPlan)+' · '+current[2]+' %'));
  if(live && !result) panel.append(el('p',labels.billingUnavailable));
  if(state?.state) panel.append(el('p',[labels.feePlan,text(carrierPlan),text('billing_'+state.state)]
   .concat(state.subscription_plan && state.subscription_plan!==state.plan ? [text(state.subscription_plan)] : []).join(' · ')));
  if(state?.paid_until) {
   const caption=Date.parse(state.paid_until)>Date.now()?labels.billingPaidUntil:labels.billingPaidEnded;
   panel.append(el('p',caption+' · '+cell('created_at',state.paid_until)));
  }
  if(state?.cancel_at_end && state.period_end) {
   panel.append(el('p',labels.billingEnds+' · '+cell('created_at',state.period_end)));
  } else if(state?.state==='active' && state.period_end) {
   panel.append(el('p',labels.billingRenews+' · '+cell('created_at',state.period_end)));
  }
  if(new URLSearchParams(window.location.search).get('billing')==='processing' && carrierPlan==='free'
   && !['past_due','canceled','unpaid','incomplete_expired'].includes(state?.state ?? '')) {
   const message=el('p',labels.billingProcessing);
   message.setAttribute('role','status');
   panel.append(message);
  }
  if(result?.tax) panel.append(el('p',result.tax==='inclusive'?labels.billingInclusive:labels.billingExclusive));
  if(!result?.purchase) panel.append(el('p',labels.billingDisabled));
  const active=state?.state;
  const canStart=Boolean(result?.purchase && carrierPlan==='free'
   && (!active || ['free','checkout','canceled','incomplete_expired'].includes(active)));
  const currency=new Intl.NumberFormat(document.documentElement.lang,{style:'currency',currency:'EUR'});
  if(preferredPlan) panel.append(el('p',labels.preferredPlan+' · '+text(preferredPlan)));
  for(const [plan,amount,commission] of carrierPlans) {
   panel.append(el('h3',text(plan)),el('p',[currency.format(amount)+' '+labels.billingMonth,commission+' % '+labels.billingCommission].join(' · ')));
   if(plan!=='free' && canStart) form(panel,[],labels.buy+' '+text(plan),async()=>{
    const session=await billingAPI({action:'checkout',plan});
    window.location.assign(session.url);
   });
  }
  if(result?.portal) {
   panel.append(el('p',labels.billingManageHelp));
   const documents=body.querySelector<HTMLElement>('#carrierDocuments') ?? section('carrierDocuments');
   const openBillingPortal=async()=>{
    const session=await billingAPI({action:'portal'});
    window.location.assign(session.url);
   };
   form(documents,[],labels.carrierSubscriptionInvoices,openBillingPortal);
   form(panel,[],labels.billingManage,openBillingPortal);
  }
 }

 function bidForm(parent:HTMLElement,id:string,published=false,renewalRevision?:string,transportSummary?:HTMLElement) {
  const details=el(published?'div':'details');
  const caption=renewalRevision?labels.inquiryRevisionRenew:published ? labels.offerTransport : labels.submit;
  if(published) {
   parent.classList.add('load-quote-panel');
   details.className='load-quote-editor';
  } else details.append(el('summary',caption),el('p',labels.bindingBid),el('p',labels.billingOfferRate));
  let previewedPrice='';
  let listingClosed=false;
  const basePriceFields=paymentsEnabled ? [field('p_amount','amount',{type:'number',min:50,max:99999999}),
   field('p_currency','currency',{options:options(['EUR'])}),...amountFields.slice(2)] : amountFields;
  const priceFields=published ? [field('p_amount','loadQuoteAmount',{max:14}),...basePriceFields.slice(1)] : basePriceFields;
  const quoteAmount=(data:FormData)=>{
   const value=read(data,'p_amount');
   if(!published) return Number(value);
   const match=/^(\d+)(?:[.,](\d{1,2}))?$/.exec(value.trim());
   return match ? Number(match[1])*100+Number((match[2] ?? '').padEnd(2,'0')) : NaN;
  };
  const min=basePriceFields[0].min ?? 1;
  const max=basePriceFields[0].max ?? 1000000000;
  const validAmount=(amount:number)=>Number.isSafeInteger(amount) && amount>=min && amount<=max;
  const insuranceType=field('insuranceType','insuranceType',{options:options(['carrier_liability','cargo_policy'])});
  const submissionStatus=el('p');
  submissionStatus.setAttribute('role','status');
  const schedule=field('schedule',published?'loadQuotePickup':'bookingSchedule',{max:500});
  const [amountField,currencyField,vatField,validityField]=priceFields;
  const quoteFields=published ? [amountField,schedule,validityField,currencyField,vatField] : [...priceFields,schedule];
  const quote=form(details,[...quoteFields,
   field('conditions','bookingTerms',{type:'textarea',max:1500}),...(published?[insuranceType]:[]),acceptTerms],caption,async data=>{
   if(listingClosed) return;
   const amount=quoteAmount(data);
   if(previewedPrice!==amount+':'+read(data,'p_currency')) throw Error(labels.error);
   const attachment=data.get('insurance');
   const insurance=published && attachment instanceof File && attachment.size
    ? {p_insurance_kind:read(data,'insuranceType'),p_insurance_pdf:await encodePdf(attachment)} : {};
   submissionStatus.textContent='';
   try {
    await rpc(renewalRevision?'renew_marketplace_offer':published?'submit_marketplace_offer':'submit_booking_offer',
     {...(published?{p_load:id}:{p_opportunity:id}),...(renewalRevision?{p_revision:renewalRevision}:{}),...insurance,...money(data),p_amount:amount,p_plan:carrierPlan,
     p_schedule:read(data,'schedule'),p_conditions:read(data,'conditions')});
   } catch(error) {
    if(!published) throw error;
    const {data:listing,error:statusError}=await client.rpc('marketplace_load_detail',{p_load:id});
    submissionStatus.textContent=labels.offerSubmissionRetry;
    if(!statusError && (!listing || !requestOpen(listing.state))) {
     listingClosed=true;
     submissionStatus.prepend(labels.noMoreOffers+' ');
     const submit=quote.querySelector<HTMLButtonElement>('button[type="submit"]');
     // Keep the text fields available for copying while preventing another submission to this closed listing.
     if(submit) submit.hidden=true;
    }
    return;
   }
   if(published && window.location.hash==='#submitMarketplaceOffer')
    window.history.replaceState(window.history.state,'','#load-summary');
   await refresh();
   if(published) {
    const own=body.querySelector('.load-own-quote [id^="offer-"]');
    const receipt=el('p',labels.loadOfferSubmitted+' ');
    receipt.setAttribute('role','status');
    if(own) link(receipt,'#'+own.id,'journeyYourOffer');
    body.prepend(receipt);
    receipt.tabIndex=-1;
    receipt.focus();
   }
  });
  const preview=el('div');
  preview.setAttribute('aria-live','polite');
  const amountInput=quote.querySelector<HTMLInputElement>('[name="p_amount"]')!;
  if(published) {
   quote.className='load-quote-form';
   preview.className='load-quote-preview';
   amountInput.inputMode='decimal';
   amountInput.placeholder=labels.loadQuoteExample;
  }
  const terms=quote.querySelector('label.portal-checkbox');
  terms?.before(preview);
  const review=el('dl');
  if(published) {
   review.className='offer-review-summary';
   review.setAttribute('aria-label',labels.offerReviewHeading);
   review.hidden=true;
   const reviewPanel=el('section');
   reviewPanel.className='load-quote-review';
   reviewPanel.hidden=true;
   reviewPanel.append(el('h3',labels.offerReviewHeading),review);
   preview.after(reviewPanel);
   quote.append(submissionStatus);
   quote.addEventListener('input',()=>{
    const data=new FormData(quote);
    review.replaceChildren();
    const amount=quoteAmount(data);
    if(validAmount(amount)) {
     const item=el('div');
     item.append(el('dt',labels.loadQuoteAmount),el('dd',new Intl.NumberFormat(document.documentElement.lang,{
      style:'currency',currency:read(data,'p_currency')
     }).format(amount/100)));
     review.append(item);
    }
    for(const [name,label] of [['schedule','loadQuotePickup'],['p_valid','valid']]) {
     const value=read(data,name).trim();
     if(!value) continue;
     const item=el('div');
     item.append(el('dt',labels[label]),el('dd',name==='p_valid'
      ? new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'))
      : value));
     review.append(item);
    }
    review.hidden=reviewPanel.hidden=!review.childElementCount;
   });
  }
  if(published) {
   const makeGroup=(key:string,caption:string,names:string[])=>{
    const group=el('fieldset');
    group.className='load-quote-group';
    group.dataset.quoteSection=key;
    group.append(el('legend',labels[caption]));
    for(const name of names) {
     const label=quote.querySelector('[name="'+name+'"]')?.closest('label');
     if(label) group.append(label);
    }
    return group;
   };
   const priceGroup=makeGroup('price','loadQuotePriceGroup',['p_amount','schedule','p_valid','p_currency','p_vat']);
   const termsGroup=makeGroup('terms','loadQuoteTermsGroup',['conditions','insuranceType']);
   const insurance=el('label',labels.insuranceDocument);
   const file=el('input');
   file.type='file';
   file.name='insurance';
   file.accept='application/pdf';
   insurance.append(file);
   termsGroup.append(insurance);
   const agreement=el('div');
   agreement.className='load-quote-agreement';
   agreement.append(el('p',labels.bindingBid));
   if(terms) agreement.append(terms);
   quote.querySelector('button')?.before(agreement);
   quote.prepend(priceGroup,termsGroup);
   if(transportSummary) quote.prepend(transportSummary);
  }
  function renderFeeIntroduction() {
   if(!published) return;
   preview.append(el('h3',labels.loadQuotePreviewTitle));
  }
  renderFeeIntroduction();
  if(published) preview.append(el('p',labels.loadQuoteFeePrompt));
  let revision=0;
  const updatePreview=async()=>{
   const current=++revision;
   const data=new FormData(quote);
   const amount=quoteAmount(data);
   const currency=read(data,'p_currency');
   preview.replaceChildren();
   renderFeeIntroduction();
   previewedPrice='';
   const valid=validAmount(amount);
   if(published) amountInput.setCustomValidity(!amountInput.value || valid?'':labels.loadQuoteInvalid);
   if(!valid) {
    if(published) preview.append(el('p',labels.loadQuoteFeePrompt));
    return;
   }
   if(published) preview.append(el('p',labels.loadQuoteCalculating));
   try {
    const fee=Number(await rpc('booking_commission_preview',{p_amount:amount,p_plan:carrierPlan}));
    if(current===revision) {
     preview.replaceChildren();
     renderFeeIntroduction();
     showFee(preview,amount,currency,carrierPlan,fee,published);
     if(published) preview.append(el('p',labels.billingOfferRate));
     previewedPrice=amount+':'+currency;
    }
   } catch {
    if(current===revision) {
     preview.replaceChildren();
     renderFeeIntroduction();
     preview.append(el('p',labels.error));
    }
   }
  };
  quote.addEventListener('input',event=>{
   if(event.target instanceof HTMLInputElement && event.target.name==='p_amount') void updatePreview();
   if(event.target instanceof HTMLSelectElement && event.target.name==='p_currency') void updatePreview();
  });
  parent.append(details);
 }

 const finderReturnKey='dz-marketplace-return:'+userId;
 function finderReturnState() {
  try {return JSON.parse(sessionStorage.getItem(finderReturnKey) ?? 'null');}
  catch {return null;}
 }

 async function marketplaceBoard(loads:Row[]) {
  const panel=section('marketplaceLoads');
  panel.querySelector('h2')?.classList.add('sr-only');
  if(carrierUrl) link(panel,carrierUrl,'marketplaceBackToCarrier').className='marketplace-back';
  if(!loads.length) {
   const empty=el('p',labels.marketplaceNoPublished);
   empty.className='marketplace-empty';
   panel.append(empty);
   return;
  }
  const countries=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});
  const country=(code:Row[string])=>countries.of(String(code)) ?? String(code);
  const mapRoutes:MapRoute[]=loads.map(row=>({origin:String(row.origin_country),destination:String(row.destination_country),
   pickup:row.pickup_place ? String(row.pickup_place) : undefined,
   delivery:row.delivery_place ? String(row.delivery_place) : undefined}));
  const endpoint=(code:string,place?:string)=>[placeName(place),country(code)].filter(Boolean).join(', ');
  const routeName=(route:MapRoute,row:Row)=>
   [row.pickup_city || placeName(route.pickup),country(route.origin)].filter(Boolean).join(', ')+' → '+
   [row.delivery_city || placeName(route.delivery),country(route.destination)].filter(Boolean).join(', ');
  const filters=el('div');
  filters.className='marketplace-filters';
  const select=(caption:string,choices:[string,string][])=>{
   const label=el('label',caption);
   const input=el('select');
   for(const [value,title] of [['',labels.marketplaceAll],...choices]) {
    const option=el('option',title);
    option.value=value;
    input.append(option);
   }
   label.append(input);
   filters.append(label);
   return input;
  };
  const countryOptions=inquiryCountries
   .map(code=>[code,country(code)] as [string,string]).sort((a,b)=>a[1].localeCompare(b[1]));
  const origin=select(labels.pickupPoint,countryOptions);
  const destination=select(labels.deliveryPoint,countryOptions);
  const category=select(labels.cargo,['vehicle','pallet','cargo','moving','express','special']
   .map(value=>[value,text(value)]));
  const inputFilter=(caption:string,type:'search'|'date'='search')=>{
   const label=el('label',caption);
   const input=el('input');
   input.type=type;
   label.append(input);
   filters.append(label);
   return input;
  };
  const pickup=inputFilter(labels.marketplacePickupSearch);
  const delivery=inputFilter(labels.marketplaceDeliverySearch);
  const pickupDate=inputFilter(labels.pickupDateFilter,'date');
  pickupDate.closest('label')!.hidden=loads.length>0 && !loads.some(load=>Object.hasOwn(load,'pickup_date'));
  const radius=(caption:string)=>select(caption,[25,50,100,200].map(km=>[String(km),String(km)+' km']));
  const pickupRadius=radius(labels.pickupRadius);
  const deliveryRadius=radius(labels.deliveryRadius);
  const storageKey='dz-marketplace-filters:'+userId;
  const filterControls=[origin,destination,category,pickup,delivery,pickupRadius,deliveryRadius,pickupDate];
  const saved=el('div');
  saved.className='marketplace-saved';
  const saveButton=el('button',labels.routeSave);
  const loadButton=el('button',labels.routeRestore);
  const feedback=el('span');
  feedback.setAttribute('role','status');
  saveButton.type=loadButton.type='button';
  saveButton.className=loadButton.className='button secondary';
  saved.append(saveButton,loadButton,feedback);
  let savedFilters:unknown=null;
  try {savedFilters=JSON.parse(localStorage.getItem(storageKey) ?? 'null');} catch {}
  const restoreFilters=(state:unknown)=>{
   if(!Array.isArray(state) || state.length!==filterControls.length || !state.every(value=>typeof value==='string')) return;
   filterControls.forEach((control,index)=>{control.value=state[index];});
  };
  loadButton.disabled=!savedFilters;
  const digestEnabled=import.meta.env.PUBLIC_DZ_ROUTE_DIGEST==='true';
  const email=el('input');
  email.type='checkbox';
  if(digestEnabled) {
   const preference=el('label',labels.routeAlert);
   preference.prepend(email);
   saved.append(preference,el('p',labels.routeAlertHelp));
   if(window.location.hash==='#saved-route') {
    const {data}=await client.rpc('carrier_route_digest');
    if(data?.filters) savedFilters=data.filters;
    restoreFilters(savedFilters);
    email.checked=data?.enabled===true;
   } else {
    void client.rpc('carrier_route_digest').then(({data})=>{
     if(data?.filters) {
      savedFilters=data.filters;
      loadButton.disabled=false;
     }
     email.checked=data?.enabled===true;
    });
   }
  }
  loadButton.disabled=!savedFilters;
  saveButton.addEventListener('click',async()=>{
   saveButton.disabled=true;
   try {
    const values=filterControls.map(control=>control.value.trim());
    if(digestEnabled) {
     const matchingPlaces=(code:string,place:string,radius:string)=>{
      const search=placeSearchKey(place);
      if(!search) return null;
      return countryPlaces(code).filter(([id,name])=>radius
       ? nearbyPlace(code,id,search,Number(radius)) : placeSearchKey(name).includes(search)).map(([id])=>id);
     };
     const from=email.checked ? matchingPlaces(origin.value,pickup.value,pickupRadius.value) : null;
     const to=email.checked ? matchingPlaces(destination.value,delivery.value,deliveryRadius.value) : null;
     if(email.checked && (!origin.value || !destination.value || from?.length===0 || to?.length===0)) {
      feedback.textContent=labels.routeAlertRegion;
      return;
     }
     await rpc('save_carrier_route_digest',{p_filters:values,p_enabled:email.checked,
      p_pickup:from,p_delivery:to,p_pickup_by:pickupDate.value || null});
    }
    try {localStorage.setItem(storageKey,JSON.stringify(values));} catch {}
    savedFilters=values;
    loadButton.disabled=false;
    feedback.textContent=labels[digestEnabled?'routeAlertSaved':'routeStored'];
   } catch {feedback.textContent=labels.error;}
   finally {saveButton.disabled=false;}
  });
  loadButton.addEventListener('click',()=>{
   restoreFilters(savedFilters);
   if(advancedControls.some(control=>control.value.trim())) setAdvanced(true);
   filter();
  });
  const filterPanel=el('details');
  filterPanel.className='marketplace-filter-panel';
  filterPanel.open=window.matchMedia('(min-width:1100px)').matches;
  const filterToggle=el('summary',labels.marketplaceFilters);
  const clear=el('button',labels.marketplaceClearFilters);
  clear.type='button';
  clear.className='button secondary';
  const advanced=el('div');
  advanced.id='marketplace-advanced';
  advanced.className='marketplace-filters marketplace-advanced';
  const advancedControls=[pickup,delivery,pickupDate,pickupRadius,deliveryRadius];
  for(const control of advancedControls) advanced.append(control.closest('label')!);
  const more=el('button',labels.marketplaceMoreFilters);
  more.type='button';
  more.className='button secondary';
  more.setAttribute('aria-controls',advanced.id);
  const setAdvanced=(open:boolean)=>{
   advanced.hidden=!open;
   more.setAttribute('aria-expanded',String(open));
  };
  setAdvanced(false);
  more.addEventListener('click',()=>setAdvanced(advanced.hidden));
  const controls=el('div');
  controls.className='marketplace-filter-actions';
  controls.append(more,clear);
  filterPanel.append(filterToggle,filters,controls,advanced,saved);
  const count=el('p');
  count.className='marketplace-results-count';
  count.setAttribute('role','status');
  const toolbar=el('div');
  toolbar.className='marketplace-toolbar';
  toolbar.append(count);
  panel.append(toolbar,filterPanel);
  const map=el('canvas');
  map.width=800;
  map.height=500;
  map.className='marketplace-map';
  map.setAttribute('role','img');
  map.setAttribute('aria-label',labels.marketplaceMap);
  const caption=el('p',labels.marketplaceMapHelp);
  caption.setAttribute('aria-live','polite');
  const resetMap=el('button',labels.mapOverview);
  resetMap.type='button';
  resetMap.className='button secondary';
  const results=el('div');
  results.className='marketplace-results';
  const empty=el('div');
  empty.className='marketplace-empty';
  const emptyMessage=el('p',labels.noMatchingTransports);
  emptyMessage.setAttribute('role','status');
  const resetEmpty=el('button',labels.marketplaceClearFilters);
  resetEmpty.type='button';
  resetEmpty.className='button secondary';
  empty.append(emptyMessage,resetEmpty);
  let selected:MapRoute|undefined;
  let selection=0;
  let selectedPreview:Parameters<RoutePreview>|undefined;
  let selectedDistance=routeDistanceBadge();
  const mapDistance=el('div');
  mapDistance.append(selectedDistance);
  const resetSelection=()=>{
   selection++;
   selected=undefined;
   selectedPreview=undefined;
   selectedDistance.hidden=true;
  };
  const renderMap=()=>{
   const visible=mapRoutes.filter((_,index)=>!cardsList[index].hidden);
   if(selected && !visible.includes(selected)) resetSelection();
   if(selectedPreview) {
    const [start,end,path]=selectedPreview;
    if(!drawInquiryMap(map,start,end,path ?? null)) drawTransportMap(map,[],undefined);
    map.dataset.routeGeometry=path ? 'road' : 'points';
   } else {
    drawTransportMap(map,visible,selected);
    delete map.dataset.routeGeometry;
   }
   const description=selected ? labels.pickupPoint+' '+endpoint(selected.origin,selected.pickup)+' · '+labels.deliveryPoint+' '+endpoint(selected.destination,selected.delivery) : labels.marketplaceMapHelp;
   const source=selectedPreview && (selectedPreview[2] ? labels.roadRouteShown : selectedPreview[3] ? labels.roadRouteMissing : labels.roadRoutePending);
   caption.textContent=[description,source].filter(Boolean).join(' · ');
   resetMap.hidden=!selected;
  };
  const formatMeasures=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:2});
  const measure=(value:Row[string])=>typeof value==='number' && value>0 ? formatMeasures.format(value) : '';
  let cardIndex=0;
  cards(results,loads,row=>routeName(mapRoutes[cardIndex],row),[],(parent,row)=>{
   const route=mapRoutes[cardIndex++];
   const details=el('dl');
   details.className='marketplace-card-details';
   const dimensions=[row.length_cm,row.width_cm,row.height_cm].map(measure);
   const fullDimensions=dimensions.every(Boolean);
   const weight=measure(row.weight_kg);
   for(const [label,value] of [
    ['requestPickupDate',row.pickup_date && cell('pickup_date',row.pickup_date)],
    ['requestDeliveryDate',row.delivery_date && cell('delivery_date',row.delivery_date)],
    ['cargo',text(String(row.category))],
    ['requestWeight',weight && weight+' kg'],
    ['marketplaceDimensions',fullDimensions && dimensions.join(' × ')+' cm'],
    ['requestLength',!fullDimensions && dimensions[0]],
    ['requestWidth',!fullDimensions && dimensions[1]],
    ['requestHeight',!fullDimensions && dimensions[2]]
   ] as const) {
    if(!value) continue;
    const fact=el('div');
    fact.append(el('dt',labels[label]),el('dd',String(value)));
    details.append(fact);
   }
   parent.append(details);
   if(row.bid_status || row.test_data) {
    const status=el('p',[row.bid_status ? (row.bid_status==='sent'?labels.finderOfferExists:text(String(row.bid_status))) : '',
     row.test_data?labels.testListing:''].filter(Boolean).join(' · '));
    status.className='transport-status';
    if(row.bid_status) status.dataset.tone=statusTone(String(row.bid_status));
    parent.insertBefore(status,details);
   }
   const age=elapsedLabel(row.published_at,document.documentElement.lang,true);
   if(age) {
    const published=el('p',labels.marketplacePublished+' · '+age);
    published.className='marketplace-card-age';
    parent.append(published);
   }
   const showRoute=el('button',labels.mapSelectRoute);
   showRoute.type='button';
   showRoute.className='button secondary';
   showRoute.addEventListener('click',()=>{
    resetSelection();
    selected=route;
    if(routeDistanceEnabled) {
     const current=selection;
     const destinations=listingStops(row);
     selectedPreview=[approximateTown(destinations[0].country,destinations[0].town),
      approximateTown(destinations[1].country,destinations[1].town)];
     selectedDistance=routeDistanceBadge();
     mapDistance.replaceChildren(selectedDistance);
     mountWorkspaceDistance([selectedDistance],destinations,(...preview)=>{
      if(current!==selection) return;
      selectedPreview=preview;
      renderMap();
     });
    }
    setView('map');
    renderMap();
    caption.scrollIntoView({block:'nearest'});
   });
   parent.append(showRoute);
  },row=>loadUrl+'?id='+row.load_id);
  const cardsList=Array.from(results.querySelectorAll<HTMLElement>('.transport-card'));
  const filter=()=>{
   const pickupQuery=placeSearchKey(pickup.value);
   const deliveryQuery=placeSearchKey(delivery.value);
   const matches=(code:string,place:string|undefined,city:Row[string],query:string,radius:string)=>
    !query || (radius && place ? nearbyPlace(code,place,query,Number(radius)) : placeSearchKey(String(city || placeName(place) || '')).includes(query));
   cardsList.forEach((card,index)=>{
    const row=loads[index];
    const route=mapRoutes[index];
    card.hidden=Boolean((origin.value && origin.value!==row.origin_country) ||
     (destination.value && destination.value!==row.destination_country) ||
     (category.value && category.value!==row.category) ||
     (pickupDate.value && (!row.pickup_date || String(row.pickup_date)>pickupDate.value)) ||
     !matches(route.origin,route.pickup,row.pickup_city,pickupQuery,pickupRadius.value) ||
     !matches(route.destination,route.delivery,row.delivery_city,deliveryQuery,deliveryRadius.value));
   });
   const visibleCount=cardsList.filter(card=>!card.hidden).length;
   const activeCount=filterControls.filter(control=>!control.closest('label')?.hidden && control.value.trim()).length;
   filterToggle.textContent=activeCount ? labels.marketplaceFilters+' ('+activeCount+')' : labels.marketplaceFilters;
   const advancedCount=advancedControls.filter(control=>!control.closest('label')?.hidden && control.value.trim()).length;
   more.textContent=advancedCount ? labels.marketplaceMoreFilters+' ('+advancedCount+')' : labels.marketplaceMoreFilters;
   clear.disabled=activeCount===0;
   feedback.textContent='';
   count.textContent=labels.marketplaceResultCount+' · '+visibleCount;
   empty.hidden=visibleCount>0;
   renderMap();
  };
  filterPanel.addEventListener('input',filter);
  const resetFilters=()=>{
   for(const control of filterControls) control.value='';
   filter();
   filterToggle.focus();
  };
  clear.addEventListener('click',resetFilters);
  resetEmpty.addEventListener('click',resetFilters);
  resetMap.addEventListener('click',()=>{resetSelection();renderMap();});
  const board=el('div');
  board.className='marketplace-board';
  const views=el('div');
  views.className='marketplace-view';
  const listButton=el('button',labels.marketplaceList);
  const mapButton=el('button',labels.marketplaceMap);
  const setView=(view:'list'|'map')=>{
   board.dataset.view=view;
   listButton.setAttribute('aria-pressed',String(view==='list'));
   mapButton.setAttribute('aria-pressed',String(view==='map'));
  };
  listButton.className=mapButton.className='button secondary';
  listButton.type=mapButton.type='button';
  listButton.addEventListener('click',()=>setView('list'));
  mapButton.addEventListener('click',()=>setView('map'));
  views.append(listButton,mapButton);
  setView('list');
  const mapPanel=el('div');
  mapPanel.className='marketplace-map-panel';
  mapPanel.append(map,caption,mapDistance,resetMap);
  results.append(empty);
  board.append(mapPanel,results);
  toolbar.append(views);
  panel.append(board);
  const rememberResults=()=>{
   const state={
    user:userId,filters:filterControls.map(control=>control.value),scroll:scrollY,
    view:board.dataset.view,open:filterPanel.open,advanced:!advanced.hidden
   };
   history.replaceState({...history.state,marketplace:state},'');
   return state;
  };
  const returning=new URLSearchParams(window.location.search).get('resume')==='1';
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  const previous=navigation?.type==='back_forward' ? history.state?.marketplace : returning ? finderReturnState() : null;
  if(previous?.user===userId) {
   restoreFilters(previous.filters);
   setView(previous.view==='map'?'map':'list');
   filterPanel.open=previous.open===true;
   setAdvanced(previous.advanced===true);
   if(Number.isFinite(previous.scroll)) requestAnimationFrame(()=>scrollTo(0,previous.scroll));
  }
  results.addEventListener('click',event=>{
   if(!(event.target instanceof Element)) return;
   const anchor=event.target.closest('a');
   if(!anchor) return;
   const listing=new URL(anchor.href).searchParams.get('id');
   if(!recordUuid(listing)) return;
   const state=rememberResults();
   try {sessionStorage.setItem(finderReturnKey,JSON.stringify({...state,listing}));}
   catch {}
  });
  // Save the current history entry even when navigating away via the browser or header.
  window.addEventListener('pagehide',rememberResults,{once:true});
  filter();
 }

 async function carrierOpportunities() {
  const query=await client.from('transport_opportunities').select('id,inquiry_id,summary,open,marketplace').eq('partner_id',userId).order('created_at',{ascending:false}).limit(100);
  if(query.error?.code==='42703') return unwrapQuery('transport_opportunities','id,inquiry_id,summary,open','partner_id',userId);
  return unwrap(query) as unknown as Row[];
 }

 async function carrier() {
  const [applications,companies,opportunities,quotes,assignments,orders,history]=await Promise.all([
   unwrapQuery('partner_applications','id,state','applicant_id',userId),
   unwrapQuery('companies','name,services,coverage','owner_id',userId),
   carrierOpportunities(),
   rows('transport_quotes','id,opportunity_id,status,amount_minor,currency,vat_treatment,valid_until'),
   unwrapQuery('transport_assignments','order_id,instructions','partner_id',userId),
   rows('transport_orders','id,inquiry_id'),
   rows('transport_status_history','inquiry_id,status,created_at')
  ]);
  const panel=section('application');
  table(panel,applications,[['state','status']]);
  const company=section('company');
  table(company,companies,[['name','company'],['services','services'],['coverage','coverage']]);
  if(applications[0]?.state!=='approved') {
   const overview=section('overview');
   overview.classList.add('carrier-overview');
   body.prepend(overview);
   if(applications[0]?.state) appendRequestStatus(overview,applications[0].state);
   if(accountUrl && applications[0]?.state) {
    link(overview,accountUrl+'#my-carrier-application','dashboardApprovalStatus').className='button primary';
   }
   return;
  }
  if(accountUrl) link(company,accountUrl+'#my-carrier-showcase','carrierShowcase').className='button secondary';
  const readiness=await client.rpc('carrier_offer_profile_ready');
  if(readiness.data===false && accountUrl) {
   panel.append(el('p',labels.inquiryRevisionProfileHelp));
   link(panel,accountUrl+'#my-profile','loadCompleteProfile').className='button secondary';
  }
  const marketplace=await marketplaceRows('marketplace_card_listings','marketplace_active_listings');
  const submitted=quotes.filter(row=>opportunities.some(opportunity=>opportunity.id===row.opportunity_id));
  const response=submitted.length?await client.rpc('my_marketplace_bid_links',{p_bids:submitted.map(row=>row.id)}):null;
  const bidLinks=new Map((Array.isArray(response?.data)?response.data as Row[]:[]).map(row=>[row.bid_id,row]));
  const statusFor=(row:Row)=>bidLinks.get(row.id)?.bid_state ?? (row.status==='sent' && !offerCurrent(row)?'offerExpired':row.status);
  const overview=section('overview');
  overview.classList.add('carrier-overview');
  if(findTransportUrl) dashboardHeading(overview,findTransportUrl,'findTransport');
  const schedule=await client.rpc('portal_assignment_dates',{p_orders:assignments.map(row=>row.order_id)});
  const dates=new Map((Array.isArray(schedule.data)?schedule.data as Row[]:[]).map(row=>[row.order_id,row]));
  const currentAssignments=assignments.map(row=>{
   const order=orders.find(item=>item.id===row.order_id);
   const booking=bookingOrders.find(item=>item.order_id===row.order_id);
   const chat=conversations.find(item=>item.order_id===row.order_id);
   const reference=booking?.reference ?? chat?.reference ?? null;
   const shortReference=typeof reference==='string' ? shortWorkspaceReference(reference) : reference;
   const status=history.find(item=>order && item.inquiry_id===order.inquiry_id)?.status ?? booking?.status ?? null;
   const route=[booking?.origin ?? chat?.origin,booking?.destination ?? chat?.destination].filter(Boolean).join(' → ');
   return {...row,order_id:row.order_id,inquiryId:order?.inquiry_id ?? null,route,reference:shortReference,requestReference:reference,status,...dates.get(row.order_id)};
  });
  const assignedInquiries=[...new Set(currentAssignments.flatMap(row=>row.inquiryId?[String(row.inquiryId)]:[]))];
  const assignedPaymentResult=paymentsEnabled && assignedInquiries.length ? await client.from('transport_payments')
   .select('id,inquiry_id,state,review_reason,delivery_dispute,card_dispute')
   .eq('partner_id',userId).in('inquiry_id',assignedInquiries).eq('superseded',false)
   .order('created_at',{ascending:false}).limit(100) : null;
  const assignedPayments=assignedPaymentResult?.data ?? [];
  const activeOrders=currentAssignments.filter(row=>row.status && !['completed','cancelled'].includes(String(row.status)));
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana'}).format(new Date());
  const events=activeOrders.flatMap(row=>[['pickup_date','requestPickupDate'],['delivery_date','requestDeliveryDate']]
   .flatMap(([key,label])=>{
    const date=String(dates.get(row.order_id)?.[key] ?? '');
    const passed=key==='pickup_date' ? ['picked_up','in_transit','delivered'].includes(String(row.status)) : row.status==='delivered';
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && !passed ? [{date,label,row}] : [];
   })).sort((a,b)=>a.date.localeCompare(b.date));
  countsPanel(overview,[['marketplaceLoads',marketplace.length],['opportunities',opportunities.filter(row=>row.open && !row.marketplace).length],
   ['offers',submitted.length],['workActiveTrips',activeOrders.length],['workPickup',events.filter(event=>event.label==='requestPickupDate').length],['workDelivery',events.filter(event=>event.label==='requestDeliveryDate').length]]);
  body.prepend(overview);
  const next=events[0];
  const nextStop=el('section');
  nextStop.className='dashboard-next-stop';
  nextStop.append(el('h3',labels.nextCarrierStop));
  if(next) {
   const {row,date,label}=next;
   const target=recordUuid(row.requestReference)
    ? requestPageHref(loadUrl,row.requestReference) : '#assignment-'+row.order_id;
   const dateLabel=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date));
   const when=el('time',dateLabel);
   when.dateTime=date;
   nextStop.append(el('strong',String(row.route || row.reference || labels.transportAssignment)));
   if(date<today) nextStop.dataset.overdue='';
   nextStop.append(el('p',[labels[label],date<today ? labels.dashboardStopOverdue : ''].filter(Boolean).join(' · ')),when);
   overviewDistance(nextStop,row.inquiryId);
   link(nextStop,target,'orderOpen').className='button secondary';
  } else nextStop.append(el('p',labels.dashboardNoScheduledStop));
  overview.append(nextStop);
  const agenda=section('workSchedule');
  agenda.className='workspace-schedule';
  const scheduleHeading=agenda.querySelector('h2');
  if(scheduleHeading) scheduleHeading.textContent=labels.carrierToday;
  const overdue=events.filter(event=>event.date<today);
  if(overdue.length) agenda.classList.add('workspace-schedule-overdue');
  for(const [heading,items] of [['workOverdue',overdue],['workToday',events.filter(event=>event.date===today)],['workLater',events.filter(event=>event.date>today)]] as const) {
   if(heading==='workOverdue' && !items.length) continue;
   agenda.append(el('h3',labels[heading]));
   if(!items.length) {agenda.append(el('p',labels.empty));continue;}
   const list=el('ul');
   for(const {date,label,row} of items) {
    const item=el('li');
    const when=el('time',new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date)));
    when.dateTime=date;
    const destination=typeof row.requestReference==='string' && recordUuid(row.requestReference)
     ? requestPageHref(loadUrl,row.requestReference) : '#assignment-'+row.order_id;
    const target=link(item,destination,label);
    target.textContent=[text(label),row.route || row.reference || labels.transportAssignment].join(' · ');
    item.prepend(when,' · ');
    list.append(item);
   }
   agenda.append(list);
  }
  const unscheduled=activeOrders.filter(row=>{
   if(row.status==='delivered') return false;
   const field=['picked_up','in_transit'].includes(String(row.status)) ? 'delivery_date' : 'pickup_date';
   return !/^\d{4}-\d{2}-\d{2}$/.test(String(dates.get(row.order_id)?.[field] ?? ''));
  });
  if(unscheduled.length) {
   agenda.append(el('h3',labels.dashboardDateUnknown));
   const list=el('ul');
   for(const row of unscheduled) {
    const item=el('li');
    const href=recordUuid(row.requestReference) ? requestPageHref(loadUrl,row.requestReference) : '#assignment-'+row.order_id;
    link(item,href,'orderOpen').textContent=String(row.route || row.reference || labels.transportAssignment);
    list.append(item);
   }
   agenda.append(list);
  }
  if(findTransportUrl) {
   const saved=marketplace.filter(load=>load.saved_match && !load.bid_status).slice(0,3);
   if(saved.length) {
    const marketplacePanel=section('marketplaceLoads');
    marketplacePanel.querySelector('h2')!.textContent=labels.savedRouteLoads;
    const regions=new Intl.DisplayNames(document.documentElement.lang,{type:'region'});
    cards(marketplacePanel,saved,row=>[
     row.pickup_city || regions.of(String(row.origin_country)),
     row.delivery_city || regions.of(String(row.destination_country))
    ].join(' → '),[['pickup_date','requestPickupDate']],undefined,row=>loadUrl+'?id='+row.load_id);
   }
  }
  carrierPlan=String(await rpc('my_carrier_plan',{}));
  await billingPanel();
  if(quickDeal) await carrierDeals();
  const available=section('opportunities');
  const open=opportunities.filter(row=>row.open && !row.marketplace);
  const results=el('div');
  const renderOpportunityActions=(parent:HTMLElement,row:Row)=>{
   questionPanel(parent,String(row.inquiry_id),false,true);
   if(!submitted.some(quote=>quote.opportunity_id===row.id)) {
    bidForm(parent,String(row.id));
   }
  };
  if(open.length) {
   const search=el('input');
   search.type='search';
   search.id='transport-search';
   const label=el('label',labels.searchTransports);
   label.htmlFor=search.id;
   label.append(search);
   available.append(label);
   cards(results,open,row=>String(row.summary || row.id),[],renderOpportunityActions);
   const opportunityCards=Array.from(results.querySelectorAll<HTMLElement>('.transport-cards > li'));
   const empty=el('p',labels.noMatchingTransports);
   empty.hidden=true;
   empty.setAttribute('role','status');
   results.append(empty);
   search.addEventListener('input',()=>{
    const term=search.value.trim().toLocaleLowerCase();
    for(const [index,card] of opportunityCards.entries()) {
     card.hidden=!String(open[index].summary || open[index].id).toLocaleLowerCase().includes(term);
    }
    empty.hidden=opportunityCards.some(card=>!card.hidden);
   });
  } else results.append(el('p',labels.empty));
  available.append(results);
  for(const offer of submitted.filter(row=>statusFor(row)==='sent' && offerCurrent(row) && String(row.valid_until)<=new Date(Date.now()+2*86400000).toISOString().slice(0,10))) {
   const load=bidLinks.get(offer.id)?.load_id;
   const href=recordUuid(load) ? loadUrl+'?id='+load+'#offer-'+offer.id : '#offer-'+offer.id;
   workspaceItems.push({href,label:'workOfferExpiring',detail:[priceText(offer),labels.valid+' '+offer.valid_until].join(' · ')});
  }
  const offerPanel=section('offers');
  const offerHeading=(row:Row)=>String(opportunities.find(item=>item.id===row.opportunity_id)?.summary || labels.offers);
  const ownOffers=submitted.map(row=>({...row,amountDisplay:priceText(row),status:statusFor(row)}));
  const offerList=cards(offerPanel,ownOffers,offerHeading,
   [['amountDisplay','amount'],['vat_treatment','vat'],['valid_until','valid']],(parent,row)=>{
   parent.id='offer-'+row.id;
   const listing=bidLinks.get(row.id)?.load_id;
   if(recordUuid(listing)) markTripPrimary(link(parent,loadUrl+'?id='+listing+'#offer-'+row.id,'notificationOpenOffer'));
   else if(row.status==='sent') action(parent,'withdrawBooking',[],async()=>{await rpc('withdraw_booking_offer',{p_bid:row.id});});
  });
  filterCards(offerPanel,offerList,ownOffers,row=>[offerHeading(row)],labels.workspaceOfferSearch);
  const panelAssignments=section('assignments');
  panelAssignments.classList.add('assignment-panel');
  const assignmentList=cards(panelAssignments,currentAssignments,row=>String(row.route || labels.transportAssignment),[
   ['pickup_date','requestPickupDate'],['delivery_date','requestDeliveryDate'],['instructions','instructions']
  ],(parent,row)=>{
   parent.id='assignment-'+row.order_id;
   if(row.requestReference) parent.append(workspaceReference(labels.workspaceTransportRef,String(row.requestReference)));
   if(row.inquiryId) carrierInquiryLinks.set(row.inquiryId,'#'+parent.id);
   const controls=el('div');
   controls.className='assignment-links';
   const booking=bookingOrders.find(item=>item.order_id===row.order_id);
   const requestHref=typeof row.requestReference==='string' && recordUuid(row.requestReference)
    ? requestPageHref(loadUrl,row.requestReference) : '';
   if(row.inquiryId && requestHref) requestReferences.set(row.inquiryId,String(row.requestReference));
   if(booking?.agreement?.schedule) parent.append(el('p',labels.bookingSchedule+' · '+String(booking.agreement.schedule)));
   const payment=assignedPayments.find(item=>item.inquiry_id===row.inquiryId);
   const issue=tripIssue(booking,payment,'carrier');
   renderTripIssue(parent,issue);
   const next=partnerSteps[String(row.status)];
   if(issue?.type==='case' && booking) {
    markTripPrimary(requestHref?link(controls,requestHref+'#trip-cancellation','tripReviewCase')
     :bookingLink(controls,booking.order_id,'tripReviewCase'));
   } else if(issue?.type==='review' || issue?.type==='resume') {
    if(requestHref) markTripPrimary(link(controls,requestHref,'workViewProgress'));
    else if(booking) markTripPrimary(bookingLink(controls,booking.order_id,'workViewProgress'));
    else if(payment) markTripPrimary(link(controls,'#payment-'+payment.id,'tripReviewPayment'));
   } else if(next && row.inquiryId) {
    const href=requestHref ? requestHref+'#request-payment' : '#action-'+row.order_id;
    workspaceItems.push({inquiryId:row.inquiryId,href,label:carrierActionLabel[next],detail:[row.route,row.reference].filter(Boolean).join(' · '),
     since:history.find(event=>event.inquiry_id===row.inquiryId && event.status===row.status)?.created_at,next:'workCarrierNext'});
    const update=carrierStatusAction(controls,String(row.inquiryId),next);
    update.closest('details')!.id='action-'+row.order_id;
    markTripPrimary(update.closest('details')?.querySelector('summary'));
    update.prepend(el('p',labels.nextTransportStatus+' · '+text(next)));
   } else if(booking) {
    if(row.status==='delivered') parent.append(el('p',labels.tripWaitForDelivery));
    markTripPrimary(requestHref?link(controls,requestHref,'workViewProgress'):bookingLink(controls,booking.order_id,'orderOpen'));
   }
   if(row.inquiryId && !controls.querySelector('a.trip-primary')) requestDetailLink(controls,row.inquiryId,row.requestReference);
   if(!controls.querySelector('.trip-primary')) markTripPrimary(controls.querySelector('a'));
   if(booking && issue?.type!=='case') bookingLink(controls,booking.order_id,'tripAgreementAndDocuments');
   chatLink(controls,row.order_id);
   if(controls.childElementCount) parent.append(controls);
   if(row.inquiryId) questionPanel(parent,String(row.inquiryId),false,false);
  });
  filterCards(panelAssignments,assignmentList,currentAssignments,row=>[row.route,row.reference,row.requestReference]);
 }

 function carrierStatusAction(parent:HTMLElement,id:string,next:string) {
  return action(parent,carrierActionLabel[next],[field('confirm',next,{type:'checkbox'})],async()=>{
   await rpc('advance_transport',{p_inquiry:id,p_next:next});
  });
 }

 async function manager() {
  const [applications,financials,stats,deletions,quickDeals]=await Promise.all([
   rows('partner_applications','id,applicant_id,state,created_at,updated_at,business_reviewed_at'),
   rpc('manager_financials',{}),
   rpc('manager_counts',{}),
   rows('account_deletion_requests','user_id,created_at'),
   quickDeal ? rpc('list_quick_deals',{}) as Promise<Row[]> : []
  ]);
  const applicationTarget=/^application-([a-f0-9-]{36})$/i.exec(pendingQueueRecord?.id ?? window.location.hash.slice(1))?.[1];
  if(applicationTarget && !applications.some(row=>row.id===applicationTarget)) {
   const {data}=await client.from('partner_applications').select('id,applicant_id,state,created_at,updated_at,business_reviewed_at')
    .eq('id',applicationTarget).maybeSingle();
   if(data) applications.unshift(data);
  }
  const overview=section('overview');
  const inboxPanel=section('managerPrivateMessages');
  const privateInbox=await mountManagerMessages({client,body,labels,form,el,show},inboxPanel,true);
  if(!privateInbox) inboxPanel.remove();
  stopPrivateInbox=privateInbox?.dispose;
  const privateMessage=privateInbox ? (id:string,name:string)=>{
   window.location.hash='managerPrivateMessages';
   privateInbox.start(id,name);
  } : undefined;
  loadDirectory=mountCustomerDirectory({client,panel:section('customerDirectory'),labels,form,privateMessage});
  loadUserDirectory=mountCustomerDirectory({client,panel:section('userDirectory'),labels,form,users:true,supportUrl:operatorUrl,accountUrl,verifyUrl,privateMessage,onCarrierApproved:async()=>{
   await refresh();
   show(labels.carrierApprovedProfile);
  }});
  if(window.location.origin==='https://dz-transport.eu') {
   const results=el('div');
   results.setAttribute('aria-live','polite');
   form(overview,[],labels.billingVerify,async()=>{
    const data=await billingAPI({action:'verify'}) as {verified:boolean;purchaseSwitch:boolean;errors:string[]};
    results.replaceChildren(el('p',data.purchaseSwitch?labels.billingSwitchOn:labels.billingSwitchOff));
    if(data.verified) results.append(el('p',labels.billingVerified));
    else for(const error of data.errors) results.append(el('p',error));
   });
   overview.append(results);
  }
  const counts=(stats as Row[])[0];
  const overviewActions=el('div');
  overviewActions.className='manager-overview-actions';
  if(counts) {
   countsPanel(overview,[
   ['newInquiry',counts.new_inquiries],['openOffers',counts.open_offers],['activeTransports',counts.active_transports],
   ['completed',counts.completed_transports],['pendingPartners',counts.pending_partners]
   ]);
  }
  if(Array.isArray(financials) && financials.length) {
   const finance=el('details');
   finance.append(el('summary',labels.managerOverviewFinance));
   table(finance,financials as Row[],[['currency','currency'],['revenue_minor','revenue'],['carrier_minor','carrierCost'],
    ['expenses_minor','expenses'],['profit_minor','profit'],['margin_percent','margin']]);
   overview.append(finance);
  }
  const applicantIds=applications.map(row=>row.applicant_id).filter(recordUuid) as string[];
  const companies=await relatedRows('companies','owner_id,name,services,coverage,updated_at,'+carrierBusinessColumns,'owner_id',applicantIds);
  const partnerOptions=applications.filter(row=>row.state==='approved' && row.applicant_id)
   .map(row=>[String(row.applicant_id),String(companies.find(company=>company.owner_id===row.applicant_id)?.name ?? row.applicant_id)] as [string,string]);
  const profiles=applicantIds.length?await client.rpc('manager_carrier_offer_profiles',{p_users:applicantIds}):null;
  const readiness=new Map((Array.isArray(profiles?.data)?profiles.data:[]).map(row=>[row.partner_id,row.profile_complete]));
  table(section('application'),applications.map(row=>({
   ...row,...companies.find(company=>company.owner_id===row.applicant_id),
   offerProfile:readiness.has(row.applicant_id)?labels[readiness.get(row.applicant_id)?'offerProfileComplete':'offerProfileIncomplete']:null
  })),
   [['name','company'],['services','services'],['coverage','coverage'],['state','status'],['offerProfile','offerProfileState'],['created_at','date']],(actionsCell,row)=>{
    const parent=el('div');
    parent.id='application-'+row.id;
    actionsCell.append(parent);
    if(!row.applicant_id) {
     const details=el('div');
     form(parent,[],labels.details,async()=>{
      const receipt=await rpc('manager_guest_partner_details',{p_application:row.id}) as {
       reference:string;application:Record<string,string>;permission:{privacy:boolean}
      }|null;
      details.replaceChildren();
      if(!receipt) {details.append(el('p',labels.empty));return;}
      details.append(el('p',labels.reference+' '+receipt.reference));
      const list=el('dl');
      for(const field of [...partnerFields,consents[0]]) {
       const value=field.key==='privacy' ? labels[receipt.permission.privacy?'yes':'no'] : receipt.application[field.key];
       if(value) list.append(el('dt',field.labels[language]),el('dd',value));
      }
      details.append(list);
     });
     parent.append(details);
    }
    if(row.applicant_id && row.name) action(parent,'save',[
     field('services','services',{max:500,value:String(row.services)}),
     field('coverage','coverage',{max:500,value:String(row.coverage)})
    ],async data=>{
     await rpc('update_company_coverage',{p_owner:row.applicant_id,p_services:read(data,'services'),p_coverage:read(data,'coverage')});
    });
    if(row.applicant_id) {
     const company=companies.find(entry=>entry.owner_id===row.applicant_id);
     const complete=carrierBusinessComplete(company);
     const review=el('details');
     review.dataset.carrierReview='';
     review.append(el('summary',labels.directoryReviewApplication));
     const facts=el('dl');
     if(company?.name) facts.append(el('dt',labels.carrierLegalName),el('dd',String(company.name)));
     for(const [key,label] of carrierBusinessFields) {
      facts.append(el('dt',labels[label]),el('dd',String(company?.[key] || labels.customerMissing)));
     }
     review.append(facts);
     if(!complete) review.append(el('p',labels.carrierBusinessNeedsDetails));
     if(row.business_reviewed_at) review.append(el('p',labels.carrierBusinessReviewed+' · '+cell('created_at',row.business_reviewed_at)));
     const choices:[string,string][]=[['',labels.directoryReviewChoice],...options(complete?['approved','rejected','suspended']:['rejected','suspended'])];
     const feedback=el('p');
     feedback.setAttribute('role','status');
     form(review,[field('state','status',{options:choices}),field('confirm','carrierBusinessConfirm',{type:'checkbox'})],labels.directorySaveDecision,async data=>{
      feedback.textContent='';
      const result=await client.rpc('review_carrier_business_application',{
       p_application:row.id,p_state:read(data,'state'),p_company_updated_at:company?.updated_at ?? null
      });
      if(result.error?.code==='40001') {feedback.textContent=labels.carrierBusinessChanged;return;}
      unwrap(result);
      await refresh();
     });
     review.append(feedback);
     parent.append(review);
    }
   },true);
  const panel=section('inquiries');
  const queue=section('managerWork');
  const queueIntro=el('p',labels.managerQueueIntro);
  queueIntro.className='manager-queue-intro';
  queue.append(queueIntro);
  const workResults=el('div');
  const queueStatus=el('p');
  queueStatus.setAttribute('role','status');
  queueStatus.className='manager-queue-status';
  const drawer=workspacePanel(body,labels.workClose,'workspace-drawer');
  const issueText=(issue:ReturnType<typeof managerRouteIssues>[number])=>issue.kind==='country' ? labels.workspaceQueueLocationCheck
   : labels[issue.side!]+ ' · '+issue.postal+' · '+labels.workspaceRoutePostcodeWarning.replace('{town}',issue.towns!.join(' / '));
  const operationUI={client,labels,el,form};
  let drawerVersion=0;
  let drawerInvoker:HTMLElement|undefined;
  async function openManagerPayment(id:string,title:string,trigger:HTMLElement) {
   const version=++drawerVersion;
   let payment=document.getElementById('payment-'+id);
   if(!payment) {
    const [row]=await relatedRows('transport_payments',paymentColumns,'id',[id]);
    const target=document.getElementById('payments');
    if(!row || !target) throw Error(labels.workMissing);
    if(version!==drawerVersion) return;
    payment=document.getElementById('payment-'+id) ?? renderPaymentCard(target,row,new Map());
   }
   if(version!==drawerVersion) return;
   if(!drawer.content.contains(trigger)) drawerInvoker=trigger;
   drawer.open(title,payment,drawerInvoker);
  }
  async function openManagedInquiry(id:string,title:string,trigger:HTMLElement,focus?:string) {
   const version=++drawerVersion;
   const query=await client.from('transport_inquiries')
    .select('id,reference,origin,destination,status,contact_email,contact_name,description,archived_at,customer_id,updated_at')
    .eq('id',id).maybeSingle();
   const record=unwrap(query) as Row|null;
   if(!record) throw Error(labels.workMissing);
   const data=await inquiryRecords([record]);
   if(version!==drawerVersion) return;
   drawerInvoker=trigger;
   drawer.open(title,undefined,trigger);
   const details=inquiryCard(record);
   details.id='drawer-inquiry-'+record.id;
   drawer.content.append(details);
   renderInquiry(details,record,...data);
   details.open=true;
   if(focus==='publication') {
    const publication=details.querySelector<HTMLDetailsElement>('[data-marketplace-publication]');
    if(publication) publication.open=true;
   } else if(focus) {
    details.dataset.initialSection=focus;
    const target=details.querySelector<HTMLElement>('[data-inquiry-section="'+focus+'"]');
    if(target && !target.hidden) target.scrollIntoView({block:'start'});
   }
  }
  openQueueRecord=()=>{
   const request=pendingQueueRecord;
   pendingQueueRecord=undefined;
   if(!request) return;
   const node=document.getElementById(request.id);
   if(node) drawer.open(request.title,node);
   else show(labels.workMissing);
  };
  const queryWorkPage=(kind:string,reference:string,scope:string,sort:string,pos:number)=>client.rpc('manager_work_page',{
   p_kind:kind==='routeReview'?'all':kind,p_reference:reference.trim(),p_sort:sort,p_scope:scope,p_offset:pos*20,p_payments:paymentsEnabled
  });
  const firstWork=await queryWorkPage(managerQueue.kind,managerQueue.reference,managerQueue.scope,managerQueue.sort,managerQueue.page);
  const pagedWork=!firstWork.error && Array.isArray(firstWork.data);
  const workResponse=pagedWork?firstWork:await client.rpc('portal_admin_marketplace_work',{
   p_kind:managerQueue.kind==='routeReview'?'all':managerQueue.kind,p_reference:managerQueue.reference.trim()
  });
  const marketplaceApproval=!workResponse.error;
  const workRpc=marketplaceApproval?'portal_admin_marketplace_work':'portal_admin_work';
  const refreshQueue=()=>loadWork(managerQueue.kind,managerQueue.reference,managerQueue.sort,managerQueue.scope,managerQueue.page);
  const workForm=form(queue,[field('reference','reference',{optional:true,max:60,value:managerQueue.reference}),
   field('kind','status',{value:managerQueue.kind,options:['all','incoming',...(marketplaceApproval?['awaitingPublication','publishedWithoutOffers','expiredPickup']:[]),
    ...(pagedWork?['corrections','awaitingCustomer']:[]),'routeReview','applications','allocation',
    ...(paymentsEnabled?['paymentIssues',...(pagedWork?['checkoutWaiting']:[])]:[])].map(value=>[value,value==='routeReview'?labels.workspaceNeedsRouteReview:text(value)])}),
   ...(pagedWork?[field('scope','managerQueueScope',{value:managerQueue.scope,options:[
    ['all',labels.all],['mine',labels.managerQueueMine],['unassigned',labels.managerQueueUnassigned],['customer',labels.managerQueueCustomer]
   ]})]:[]),
   field('sort','managerQueueSort',{value:managerQueue.sort,options:options(['managerQueueOldest','managerQueueRecent'])
    .map(([value,label])=>[value==='managerQueueRecent'?'recent':'oldest',label])})],
   labels.search,async data=>loadWork(read(data,'kind'),read(data,'reference'),read(data,'sort'),read(data,'scope') || 'all',0));
  workForm.className='manager-queue-filters';
  const reviewFilter=el('button',labels.workspaceNeedsRouteReview);
  reviewFilter.type='button';
  reviewFilter.className='button secondary';
  reviewFilter.setAttribute('aria-pressed',String(managerQueue.kind==='routeReview'));
  reviewFilter.addEventListener('click',()=>{
   const selection=workForm.elements.namedItem('kind') as HTMLSelectElement;
   selection.value=managerQueue.kind==='routeReview'?'all':'routeReview';
   workForm.requestSubmit();
  });
  const reset=el('button',labels.managerQueueReset);
  reset.type='button';
  reset.className='button secondary';
  const setQueueFields=(kind:string,reference:string,sort:string)=>{
   (workForm.elements.namedItem('kind') as HTMLSelectElement).value=kind;
   (workForm.elements.namedItem('reference') as HTMLInputElement).value=reference;
   (workForm.elements.namedItem('sort') as HTMLSelectElement).value=sort;
  };
  reset.addEventListener('click',()=>{
   setQueueFields('all','','oldest');
   const scope=workForm.elements.namedItem('scope');
   if(scope instanceof HTMLSelectElement) scope.value='all';
   workForm.requestSubmit();
  });
  workForm.querySelector('button')?.after(reset);
  const queueControls=el('div');
  queueControls.className='manager-queue-controls';
  const filterToggle=el('button',labels.managerQueueFilters);
  filterToggle.type='button';
  filterToggle.className='button secondary manager-queue-filter-toggle';
  filterToggle.setAttribute('aria-expanded','false');
  workForm.id='manager-queue-filters';
  filterToggle.setAttribute('aria-controls',workForm.id);
  workForm.dataset.managerFiltersCollapsed='';
  filterToggle.addEventListener('click',()=>{
   const collapsed=workForm.toggleAttribute('data-manager-filters-collapsed');
   filterToggle.setAttribute('aria-expanded',String(!collapsed));
  });
  queueControls.append(reviewFilter,filterToggle);
  workForm.before(queueControls);
  const queuePager=el('div');
  queuePager.className='dashboard-pager';
  queuePager.hidden=true;
  const queueBack=el('button',labels.dashboardPreviousPage);
  const queueMore=el('button',labels.dashboardNextPage);
  queueBack.type=queueMore.type='button';
  queueBack.className=queueMore.className='button secondary';
  const moveWorkPage=(offset:number)=>void loadWork(managerQueue.kind,managerQueue.reference,managerQueue.sort,managerQueue.scope,managerQueue.page+offset);
  queueBack.addEventListener('click',()=>moveWorkPage(-1));
  queueMore.addEventListener('click',()=>moveWorkPage(1));
  queuePager.append(queueBack,queueMore);
  workForm.after(queueStatus,workResults,queuePager);
  const pageSize=20;
  const records=el('div');
  records.className='manager-inquiry-list';
  const pager=el('div');
  pager.className='dashboard-pager';
  const position=el('p');
  position.setAttribute('role','status');
  const previous=el('button',labels.dashboardPreviousPage);
  const nextPage=el('button',labels.dashboardNextPage);
  previous.type=nextPage.type='button';
  previous.className=nextPage.className='button secondary';
  pager.append(previous,position,nextPage);
  let pageBusy=false;
  let hasNext=false;
  const filter=form(panel,[field('search','search',{type:'search',optional:true,max:120,value:managerFilter.term}),field('status','status',{
   value:managerFilter.status,options:options(['all','archived',...Object.keys(labels).filter(key=>key in managerSteps ||
    ['awaiting_carrier_offer','offer_sent','customer_accepted','completed','cancelled'].includes(key))])
  })],labels.search,async data=>{
   await display(read(data,'search').trim(),read(data,'status'),0);
  });
  filter.className='directory-filters manager-inquiry-filters';
  const resetInquiryFilter=el('button',labels.managerQueueReset);
  resetInquiryFilter.type='button';
  resetInquiryFilter.className='button secondary';
  const searchInput=filter.elements.namedItem('search') as HTMLInputElement;
  const statusInput=filter.elements.namedItem('status') as HTMLSelectElement;
  resetInquiryFilter.addEventListener('click',()=>{
   searchInput.value='';
   statusInput.value='all';
   filter.requestSubmit();
  });
  filter.querySelector('button')?.after(resetInquiryFilter);
  const switchPage=(offset:number)=>void display(managerFilter.term,managerFilter.status,managerFilter.page+offset)
   .catch(()=>{position.textContent=labels.error;});
  previous.addEventListener('click',()=>switchPage(-1));
  nextPage.addEventListener('click',()=>switchPage(1));
  filter.after(records,pager);
  const target=window.location.hash.slice(1);
  if(isWorkspaceRecord(target) && target.startsWith('manager-inquiry-')) pendingManagerInquiry ||=target.slice(16);
  if(isWorkspaceRecord(target) && target.startsWith('registration-')) {
   const {data}=await client.rpc('manager_confirmed_registration',{p_id:target.slice(13)});
   if(data?.id) {
    const registration=section('journeyRegistration');
    const record=el('dl');
    record.id=target;
    record.append(el('dt',labels.email),el('dd',String(data.email)),
     el('dt',labels.journeyRegistration),el('dd',cell('created_at',data.confirmed_at)));
    registration.append(record);
   }
  }
  if(pendingManagerInquiry) {
   const {data}=await client.from('transport_inquiries').select('reference,archived_at').eq('id',pendingManagerInquiry).maybeSingle();
   pendingManagerInquiry='';
   if(data) {
    Object.assign(managerFilter,{term:data.reference,status:data.archived_at?'archived':'all',page:0});
    searchInput.value=managerFilter.term;
    statusInput.value=managerFilter.status;
   }
  }
  await display(managerFilter.term,managerFilter.status,managerFilter.page);
  let queueObserver:IntersectionObserver|undefined;
  let queueVersion=0;
  const today=el('section');
  overview.querySelector('h2')?.after(today);
  const attention=el('article');
  attention.id='managerAttention';
  overview.after(attention);
  const taskPanel=section('managerTasks');
  const taskList=el('div');
  taskPanel.append(taskList);
  const refreshTasks=()=>mountInquiryTasks(taskList,operationUI,openManagedInquiry);
  const report=section('managerResponse');
  const metricsRequest=client.rpc('manager_inquiry_metrics',{p_days:30});
  const [metrics]=await Promise.all([
   metricsRequest,
   marketplaceApproval ? loadWork(managerQueue.kind,managerQueue.reference,managerQueue.sort,managerQueue.scope,managerQueue.page,workResponse) : refreshQueue(),
   mountManagerToday(today,operationUI,openManagedInquiry,openManagerPayment,paymentsEnabled),
   mountManagerAttention(attention,operationUI,openManagedInquiry,created=>elapsedLabel(created,document.documentElement.lang,true) || labels.marketplaceUnderHour),
   refreshTasks(),
   mountManagerResponse(report,operationUI,openManagedInquiry)
  ]);
  if(!queue.hidden) link(overviewActions,'#managerWork','managerOpenQueue').className='button primary';
  if(!attention.childElementCount) attention.remove();
  if(taskList.childElementCount) link(overviewActions,'#managerTasks','managerTasks').className='button secondary';
  else taskPanel.remove();
  if(!metrics.error && metrics.data) {
   const panel=section('journeyMetrics');
   overview.after(panel);
   const results=el('dl');
   results.className='dashboard-counts';
   const number=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1});
   const percent=new Intl.NumberFormat(document.documentElement.lang,{style:'percent',maximumFractionDigits:1});
   const render=(data:Row)=>{
    results.replaceChildren();
    for(const [key,value] of [
     ['journeySubmissions',number.format(Number(data.submitted))],
     ['journeyToPublication',data.publish_hours==null?labels.journeyNoData:number.format(Number(data.publish_hours))+' h · '+data.published_sample+'/'+data.submitted],
     ['journeyToOffer',data.offer_hours==null?labels.journeyNoData:number.format(Number(data.offer_hours))+' h · '+data.offer_sample+'/'+data.submitted],
     ['journeyAcceptanceRate',data.accepted_share==null?labels.journeyNoData:percent.format(Number(data.accepted_share))]
    ]) {
     const item=el('div');
     item.append(el('dt',labels[key]),el('dd',value));
     results.append(item);
    }
   };
   form(panel,[field('days','journeyPeriod',{value:'30',options:[7,30,90].map(days=>
    [String(days),new Intl.NumberFormat(document.documentElement.lang,{style:'unit',unit:'day',unitDisplay:'long'}).format(days)])})],
    labels.search,async data=>render(await rpc('manager_inquiry_metrics',{p_days:Number(read(data,'days'))}) as Row));
   panel.append(results);
   render(metrics.data as Row);
  }
  if(report.hidden) report.remove();
  if(!report.hidden || body.querySelector('#journeyMetrics')) link(overviewActions,'#view-managerReports','managerReports').className='button secondary';
  if(!today.childElementCount) today.remove();
  if(overviewActions.childElementCount) (today.isConnected?today:overview.querySelector('h2'))?.after(overviewActions);
  async function loadWork(kind:string,reference:string,sort:string,scope:string,pos:number,initial?:typeof workResponse) {
   if(pos<0) return;
   const version=++queueVersion;
   queueBack.disabled=queueMore.disabled=true;
   queueStatus.textContent=labels.working;
   workResults.setAttribute('aria-busy','true');
   const response=initial ?? (pagedWork?await queryWorkPage(kind,reference,scope,sort,pos)
    :await client.rpc(workRpc,{p_kind:kind==='routeReview'?'all':kind,p_reference:reference.trim()}));
   if(version!==queueVersion) return;
   if(response.error) {
    if(response.error.code==='PGRST202') {queue.hidden=true;return;}
    workResults.removeAttribute('aria-busy');
    queueBack.disabled=managerQueue.page===0;
    queueMore.disabled=false;
    queueStatus.textContent=labels.error;return;
   }
   const entries=Array.isArray(response.data) ? response.data as Row[] : [];
   const data=pagedWork?entries.slice(0,20):entries;
   const publications=data.filter(row=>['publishedWithoutOffers','expiredPickup'].includes(String(row.kind))).map(row=>row.id);
   const inquiryRows=data.filter(row=>['incoming','awaitingPublication','publishedWithoutOffers','expiredPickup','allocation','corrections','awaitingCustomer'].includes(String(row.kind)));
   const [publicationTimes,routes]=await Promise.all([
    publications.length ? client.rpc('manager_publication_times',{p_inquiries:publications}) : null,
    relatedRows('transport_inquiries','id,origin,destination,description','id',inquiryRows.map(row=>String(row.id)))
   ]).catch(()=>[null,null] as const);
   const published=new Map((Array.isArray(publicationTimes?.data) ? publicationTimes.data as Row[] : []).map(row=>[row.inquiry_id,row.published_at]));
   if(version!==queueVersion) return;
   workResults.removeAttribute('aria-busy');
   if(!routes) {queueStatus.textContent=labels.error;return;}
   Object.assign(managerQueue,{kind,reference,sort,scope,page:pos});
   reviewFilter.setAttribute('aria-pressed',String(kind==='routeReview'));
   queueObserver?.disconnect();
   workResults.replaceChildren();
   const byId=new Map(routes.map(row=>[row.id,row]));
   const routeIssues=new Map(routes.map(row=>[row.id,managerRouteIssues(readManagerStop(row.origin),readManagerStop(row.destination))]));
   const flagged=(id:Row[string])=>(routeIssues.get(id)?.length ?? 0)>0;
   const records=data.filter(row=>(paymentsEnabled || row.kind!=='paymentIssues') && (kind!=='routeReview' || flagged(row.id)));
   const format=new Intl.NumberFormat(document.documentElement.lang);
   queuePager.hidden=!pagedWork || (pos===0 && entries.length<=20);
   queueBack.disabled=pos===0;
   queueMore.disabled=entries.length<=20;
   queueStatus.textContent=pagedWork && (records.length || pos>0 || entries.length>20)
    ? labels.managerQueuePage.replace('{page}',format.format(pos+1)).replace('{count}',format.format(records.length))+
     (!records.length && kind==='routeReview'?' '+labels.managerQueueEmptyRoutePage:'')
    : records.length?labels.managerQueueResults.replace('{count}',format.format(records.length))
     :labels[kind==='routeReview'?'workspaceRouteReviewEmpty':'managerQueueEmpty'];
   if(!records.length) return;
   if(data.length===50) workResults.append(el('p',labels.managerQueueLimit));
   const showDate=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'});
   const previews=queueObserver=new IntersectionObserver(entries=>{
    for(const entry of entries) {
     if(!entry.isIntersecting) continue;
     previews.unobserve(entry.target);
     const target=entry.target.querySelector<HTMLElement>('[data-inquiry]');
     if(!target) continue;
     const publishedListing=async()=>{
      if(target.dataset.offerQueue!=='true') return null;
      const id=await rpc('load_publication',{p_inquiry:target.dataset.inquiry});
      return typeof id==='string' ? await rpc('marketplace_load_detail',{p_load:id}) as Row|null : null;
     };
     void Promise.allSettled([
      client.rpc('manager_guest_details',{p_inquiry:target.dataset.inquiry}),publishedListing()
     ]).then(([submission,listing])=>{
      if(!target.isConnected) return;
      const {cargo,schedule}=submission.status==='fulfilled' ? submission.value.data?.details ?? {} : {};
      const publication=listing.status==='fulfilled' ? listing.value : null;
      const pickupDate=String(target.dataset.offerQueue==='true' ? publication?.pickup_date ?? '' : schedule?.pickupDate ?? '');
      if(/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) {
       const pickup=new Date(pickupDate+'T00:00:00Z');
       if(!Number.isNaN(pickup.valueOf())) {
        const date=el('time',showDate.format(pickup));
        date.dateTime=pickupDate;
        const line=el('p',labels.requestPickupDate+' · ');
        line.append(date);
        target.append(line);
        const days=pickupLeadDays(pickupDate);
        if(days!==null && target.dataset.offerQueue==='true') {
         const card=target.closest('.transport-card');
         const reminder=card?.querySelector<HTMLFormElement>('[data-route-reminder]');
         if(reminder && days<0) reminder.hidden=true;
         if(days>=0) {
          const period=new Intl.NumberFormat(document.documentElement.lang,{style:'unit',unit:'day',unitDisplay:'long'}).format(days);
          const timing=el('p',days===0?labels.managerPickupToday:labels.managerPickupIn.replace('{days}',period));
          if(days<=2) {
           timing.className='manager-queue-warning';
           if(days>0) timing.textContent=labels.managerPickupSoon+' · '+period;
          }
          target.append(timing);
         } else {
          target.append(el('p',labels.workspaceQueuePickupPast));
          const review=card?.querySelector<HTMLButtonElement>('[data-review-inquiry]');
          if(review && !flagged(target.dataset.inquiry!)) review.textContent=labels.workspaceReviewDate;
         }
        }
       }
      }
      const missing=[];
      if(!cargoContents(cargo)) missing.push(labels.loadCargoDetails);
      if(Array.isArray(cargo?.items) && cargo.items.some((item:Record<string,unknown>)=>!(Number(item.unitWeightKg)>0))) missing.push(labels.requestWeight);
      if(cargo?.regulated==='unknown') missing.push(inquiryFields.get('regulated')!.labels[language]);
      if(missing.length) target.append(el('p',labels.publicationMissing+' '+missing.join(', ')));
      target.hidden=!target.childElementCount;
     }).catch(()=>{});
    }
   });
   const workCards=cards(workResults,records
    .sort((a,b)=>{
     const time=(row:Row)=>Date.parse(String(row.submitted_at ?? row.updated_at)) || Number.MAX_SAFE_INTEGER;
     const recent=(row:Row)=>Date.parse(String(row.updated_at)) || 0;
     if(pagedWork) return 0;
     return Number(flagged(b.id))-Number(flagged(a.id)) ||
      (sort==='recent'?recent(b)-recent(a):time(a)-time(b)) || String(a.id).localeCompare(String(b.id));
    })
   .map(row=>{
     const publicationQueue=['awaitingPublication','publishedWithoutOffers','expiredPickup'].includes(String(row.kind));
     const shortWait=Date.now()-Date.parse(String(row.submitted_at))<3600000;
     const wait=publicationQueue && shortWait ? labels.marketplaceUnderHour
      : elapsedLabel(row.submitted_at,document.documentElement.lang,true) || '—';
     const publishedWait=['publishedWithoutOffers','expiredPickup'].includes(String(row.kind))
      ? elapsedLabel(published.get(row.id),document.documentElement.lang,true) || labels.journeyNoData : null;
     const responsible=flagged(row.id) || row.kind==='expiredPickup' ? labels.manager : publicationQueue ? labels[row.kind==='publishedWithoutOffers'?'carrier':'manager'] : null;
     return {...row,wait,publishedWait,responsible};
    }),
    row=>{
     const route=byId.get(row.id);
     if(!route) return text(String(row.kind));
     const origin=readManagerStop(route.origin),destination=readManagerStop(route.destination);
     if(origin.country && destination.country && origin.country!==destination.country
      && placeSearchKey(origin.town)===placeSearchKey(destination.town))
      return origin.town+' · '+origin.country+' → '+destination.country;
     return origin.town+' → '+destination.town;
    },[['wait','workWaitingSince'],['publishedWait','journeySincePublication'],['updated_at','workUpdated']],(parent,row)=>{
    const isPayment=['paymentIssues','checkoutWaiting'].includes(String(row.kind));
    const key=row.kind==='expiredPickup'?'workspaceReviewDate':flagged(row.id)?'workspaceReviewRoute':row.kind==='applications'?'workReviewApplication':isPayment?'workReviewPayment':row.kind==='allocation'?'assign':row.kind==='awaitingPublication'?'publicationReview':row.kind==='corrections'?'managerReviewCorrection':'workReviewInquiry';
    const open=el('button',labels[key]);
    open.type='button';
    open.dataset.reviewInquiry='';
    open.className='button primary';
    const route=byId.get(row.id);
    const heading=parent.querySelector('h3')!;
    const flags=el('div');
    flags.className='manager-queue-flags';
    if(flagged(row.id)) {
     const marker=el('span',labels.workspaceNeedsRouteReview);
     marker.className='manager-route-review-tag';
     flags.append(marker);
    }
    if(route || isPayment) flags.append(el('span',text(String(row.kind))));
    const badge=parent.querySelector('.transport-status');
    if(badge) flags.append(badge);
    heading.before(flags);
    const header=el('div');
    header.className='manager-queue-context';
    if(row.responsible) header.append(el('p',labels.journeyNextActor+' · '+row.responsible));
    if(row.assignee || row.due_on) header.append(el('p',[row.assignee || labels.managerTaskUnassigned,
     row.due_on?showDate.format(new Date(String(row.due_on)+'T00:00:00Z')):null].filter(Boolean).join(' · ')));
    if(row.kind==='awaitingCustomer' || row.kind==='checkoutWaiting') header.append(el('p',labels.workCustomerNext));
    const refLabel=row.kind==='applications' ? labels.application : isPayment ? labels.workspaceTransportRef : labels.workspaceInquiryRef;
    header.append(workspaceReference(refLabel,String(row.reference)));
    heading.after(header);
    parent.toggleAttribute('data-route-review',flagged(row.id));
    if(route) {
     const category=types.find(type=>type[0]===route.description)?.[language+1];
     const origin=readManagerStop(route.origin),destination=readManagerStop(route.destination);
     const stops=el('dl');
     stops.className='manager-queue-route';
     for(const [location,label] of [[origin,'origin'],[destination,'destination']] as const) {
      const area=el('div');
      area.append(el('dt',labels[label]),el('dd',[location.town,location.postal,location.country].filter(Boolean).join(' · ')));
      stops.append(area);
     }
     header.after(stops);
     const warnings=el('div');
     for(const issue of routeIssues.get(row.id) ?? []) {
      const warning=el('p',issueText(issue));
      warning.className='manager-queue-warning';
      warnings.append(warning);
     }
     if(warnings.childElementCount) stops.after(warnings);
     if(category) header.prepend(el('p',category));
     const extra=el('div');
     extra.className='manager-queue-extra';
     extra.hidden=true;
     extra.dataset.inquiry=String(row.id);
     extra.dataset.offerQueue=String(['publishedWithoutOffers','expiredPickup'].includes(String(row.kind)));
     parent.append(extra);
     previews.observe(parent);
    }
    const actions=el('div');
    actions.className='manager-queue-actions';
    open.addEventListener('click',async()=>{
     open.disabled=true;
     try {
      if(isPayment) await openManagerPayment(String(row.id),labels[key]+' · '+shortWorkspaceReference(String(row.reference)),open);
      else if(row.kind==='applications') {
       const id='application-'+row.id;
       const target=document.getElementById(id);
       if(target) drawer.open(labels[key]+' · '+shortWorkspaceReference(String(row.reference)),target,open);
       else {
        pendingQueueRecord={id,title:labels[key]+' · '+shortWorkspaceReference(String(row.reference))};
        await refresh();
       }
      } else {
       await openManagedInquiry(String(row.id),labels[key]+' · '+shortWorkspaceReference(String(row.reference)),open,row.kind==='expiredPickup'?'publication':flagged(row.id)?'cargo':row.kind==='awaitingPublication'?'publication':row.kind==='corrections'?'revision':undefined);
      }
     } catch {show(labels.error);}
     finally {open.disabled=false;}
    });
    actions.append(open);
    parent.append(actions);
    if(row.kind==='publishedWithoutOffers' && published.has(row.id) && !flagged(row.id)) {
     const delivery=el('div');
     const countText=(key:string,count:number)=>labels[key].replace('{count}',String(count));
     const notify=form(actions,[],labels.journeyNudge,async()=>{
      const count=Number(await rpc('manager_route_nudge',{p_inquiry:row.id,p_send:false}));
      delivery.replaceChildren(el('p',countText('journeyNudgePreview',count)));
      if(!count) return;
      form(delivery,[field('confirm','journeyNudgeConfirm',{type:'checkbox'})],labels.journeyNudgeQueue,async()=>{
       const queued=Number(await rpc('manager_route_nudge',{p_inquiry:row.id,p_send:true}));
       const result=el('p',countText('journeyNudgeResult',queued));
       result.setAttribute('role','status');
       delivery.replaceChildren(result);
      });
     });
     // The queue RPC already excludes closed listings. The nudge RPC rechecks
     // eligibility before previewing or enqueueing, including after a date changes.
     notify.dataset.routeReminder='';
     notify.querySelector('button')!.className='button secondary';
     parent.append(delivery);
    }
   });
   workCards?.classList.add('manager-queue-cards');
  }
  async function display(term:string,status:string,pageNumber:number) {
   if(pageBusy || pageNumber<0) return;
   pageBusy=true;
   previous.disabled=nextPage.disabled=true;
   try {
    let query=client.from('transport_inquiries')
     .select('id,reference,origin,destination,status,archived_at,created_at')
     .order('created_at',{ascending:false}).order('id',{ascending:false});
    query=status==='archived' ? query.not('archived_at','is',null) : query.is('archived_at',null);
    if(status!=='all' && status!=='archived') query=query.eq('status',status);
    if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(term)) query=query.eq('reference',term);
    else if(term) {
     const escaped=term.replace(/[\\"]/g,'\\$&').replace(/[%_*]/g,'\\\\$&');
     const pattern='"%'+escaped+'%"';
     query=query.or(['origin','destination','contact_email','contact_name'].map(field=>field+'.ilike.'+pattern).join(','));
    }
    const result=unwrap(await query.range(pageNumber*pageSize,pageNumber*pageSize+pageSize)) as unknown as Row[];
    const matches=result.slice(0,pageSize);
    Object.assign(managerFilter,{term,status,page:pageNumber});
    hasNext=result.length>pageSize;
    position.textContent=labels.dashboardPage+' '+String(pageNumber+1);
    records.replaceChildren();
    if(!matches.length) records.append(el('p',labels.managerInquiryEmpty));
    for(const row of matches) {
     const card=inquiryCard(row);
     card.id='manager-inquiry-'+row.id;
     const feedback=el('p');
     feedback.setAttribute('role','status');
     card.append(feedback);
     const loadDetails=async()=>{
      if(!card.open || card.dataset.recordLoaded) return;
      card.dataset.recordLoaded='true';
      feedback.textContent=labels.working;
      try {
       const record=unwrap(await client.from('transport_inquiries')
        .select('id,reference,origin,destination,status,contact_email,contact_name,description,archived_at,customer_id,updated_at')
        .eq('id',row.id).maybeSingle()) as Row|null;
       if(!record) throw Error(labels.workMissing);
       const data=await inquiryRecords([record]);
       if(!card.isConnected) return;
       renderInquiry(card,record,...data);
       feedback.remove();
      } catch {
       feedback.textContent=labels.error;
       delete card.dataset.recordLoaded;
      }
     };
     card.addEventListener('toggle',()=>void loadDetails());
     records.append(card);
    }
   } finally {
    pageBusy=false;
    previous.disabled=managerFilter.page===0;
    nextPage.disabled=!hasNext;
   }
  }
  async function inquiryRecords(matches:Row[]) {
   const ids=matches.map(row=>String(row.id));
   const [quotes,orders,notes,scopedPayments]=await Promise.all([
    relatedRows('transport_quotes','id,inquiry_id,opportunity_id,status,amount_minor,currency,vat_treatment,valid_until','inquiry_id',ids),
    relatedRows('transport_orders','id,inquiry_id','inquiry_id',ids),
    relatedRows('internal_notes','inquiry_id,body,created_at','inquiry_id',ids),
    paymentsEnabled ? relatedRows('transport_payments',paymentColumns,'inquiry_id',ids) : []
   ]);
   const previewable=paymentsEnabled ? [] : quotes.filter(quote=>quote.opportunity_id && quote.status==='sent'
    && matches.some(inquiry=>inquiry.id===quote.inquiry_id && inquiry.customer_id && inquiry.status==='awaiting_carrier_offer'));
   const [costs,carrierOfferEntries,assignments]=await Promise.all([
    relatedRows('quote_costs','quote_id,carrier_minor,expenses_minor','quote_id',quotes.map(quote=>String(quote.id))),
    Promise.all(previewable.map(async row=>[row.id,await rpc('booking_offer_details',{p_quote:row.id}) as Row|null] as const)),
    relatedRows('transport_assignments','order_id,partner_id','order_id',orders.map(order=>String(order.id)))
   ]);
   const carrierOffers=new Map(carrierOfferEntries);
   return [quotes,orders,notes,scopedPayments,costs,carrierOffers,assignments] as const;
  }
  async function managerRevision(panel:HTMLElement,row:Row,render:(target:HTMLElement,details?:Record<string,Record<string,unknown>>)=>void) {
   const {data,error}=await client.rpc('transport_inquiry_revision',{p_inquiry:row.id});
   const revision=data as InquiryRevision|null;
   if(error || !revision || (!revision.can_request && !revision.latest)) return;
   panel.hidden=false;
   panel.className='transport-card shipment-review-panel';
   panel.append(el('h3',labels.inquiryRevision));
   const latest=revision.latest;
   if(latest && ['requested','submitted'].includes(latest.state)) panel.dataset.awaitingCustomer='';
   if(latest) {
    appendRevisionHistory(panel,revision);
    for(const text of [latest.request_note,latest.decision_note]) if(text) panel.append(el('p',text));
    if(latest.proposal && latest.state==='submitted') {
     const publication=panel.parentElement?.querySelector<HTMLElement>('[data-marketplace-publication]');
     if(publication) publication.hidden=true;
     const comparison=el('details');
     comparison.open=true;
     comparison.append(el('summary',labels.inquiryRevisionProposal));
     const groups=el('div');
     groups.className='shipment-review';
     render(groups,latest.proposal);
     comparison.append(groups);
     if(latest.previous) {
      const diff=el('dl');
      diff.className='manager-revision-changes';
      const answers=(value:unknown)=>typeof value==='boolean'?labels[value?'yes':'no']:value==null || value===''?labels.customerMissing:String(value);
      for(const group of ['pickup','delivery','cargo','schedule']) {
       const before=latest.previous[group] ?? {};
       const after=latest.proposal[group] ?? {};
       const compare=(old:Record<string,unknown>,updated:Record<string,unknown>,prefix='')=>{
        for(const key of new Set([...Object.keys(old),...Object.keys(updated)])) {
         const field=inquiryFields.get(key);
         if(!field || old[key]===updated[key]) continue;
         const value=(entry:unknown)=>field.options.find(option=>option[0]===entry)?.[language+1] ?? answers(entry);
         if(value(old[key])===value(updated[key])) continue;
         const entry=el('div');
         entry.append(el('dt',prefix+field.labels[language]),el('dd',labels.managerBefore+' · '+value(old[key])),el('dd',labels.managerAfter+' · '+value(updated[key])));
         diff.append(entry);
        }
       };
       compare(before,after);
       const oldItems=Array.isArray(before.items)?before.items:[];
       const newItems=Array.isArray(after.items)?after.items:[];
       for(let index=0;index<Math.max(oldItems.length,newItems.length);index++)
        compare(oldItems[index] ?? {},newItems[index] ?? {},labels.cargoItem+' '+(index+1)+' · ');
      }
      if(diff.childElementCount) panel.append(el('h4',labels.managerChanges),diff);
     }
     panel.append(comparison,el('p',labels.inquiryRevisionRepublish));
     action(panel,'inquiryRevisionApprove',[field('confirm','review',{type:'checkbox'})],async()=>{
      await rpc('decide_inquiry_revision',{p_revision:latest.id,p_approve:true});
     });
    }
    if(latest.previous) {
     const previous=el('details');
     previous.append(el('summary',labels.inquiryRevisionPrevious));
     const groups=el('div');
     groups.className='shipment-review';
     render(groups,latest.previous);
     previous.append(groups);
     panel.append(previous);
    }
    if(['requested','submitted'].includes(latest.state)) {
     action(panel,'inquiryRevisionReject',[field('reason','inquiryRevisionDecision',{type:'textarea',max:1200})],async values=>{
      await rpc('decide_inquiry_revision',{p_revision:latest.id,p_approve:false,p_note:read(values,'reason')});
     });
    }
   }
   if(revision.can_request) {
    if(!row.customer_id) panel.append(el('p',labels.inquiryRevisionGuest));
    const draft=action(panel,'inquiryRevisionRequest',[
     ...revisionFields.map(key=>field(key,'revisionField_'+key,{type:'checkbox',optional:true})),
     field('note','inquiryRevisionReason',{type:'textarea',max:1200})
    ],async values=>{
     const fields=revisionFields.filter(key=>values.has(key));
     if(!fields.length) throw Error(labels.inquiryRevisionFieldsMissing);
     await rpc('request_inquiry_revision',{p_inquiry:row.id,p_fields:fields,p_note:read(values,'note')});
    });
    draft.dataset.publicationRevision='';
   }
  }

  function inquiryCard(row:Row) {
   const details=el('details');
   details.className='manager-inquiry-record';
   const summary=el('summary');
   const route=el('span');
   route.className='manager-inquiry-route';
   const origin=readManagerStop(row.origin);
   const destination=readManagerStop(row.destination);
   for(const [stop,label] of [[origin,'origin'],[destination,'destination']] as const) {
    const endpoint=el('span');
    endpoint.append(el('small',labels[label]),el('strong',stop.town || '—'));
    if(stop.postal || stop.country) endpoint.append(el('small',[stop.postal,stop.country].filter(Boolean).join(' · ')));
    route.append(endpoint);
   }
   const facts=el('span');
   facts.className='manager-inquiry-meta';
   facts.append(el('span',shortWorkspaceReference(String(row.reference))));
   if(typeof row.created_at==='string') {
    const date=el('time',new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium'}).format(new Date(row.created_at)));
    date.dateTime=row.created_at;
    facts.append(date);
   }
   const flags=el('span');
   flags.className='manager-inquiry-flags';
   const state=String(row.status);
   const status=el('span',text(state));
   status.className='transport-status';
   status.dataset.tone=statusTone(state);
   flags.append(status);
   if(row.archived_at) {
    const archived=el('span',labels.archived);
    archived.className='transport-status';
    flags.append(archived);
   }
   if(managerRouteIssues(origin,destination).length) {
    const warning=el('span',labels.workspaceNeedsRouteReview);
    warning.className='manager-route-review-tag';
    flags.append(warning);
   }
   summary.append(route,facts,flags);
   details.append(summary);
   return details;
  }

  function renderInquiry(details:HTMLDetailsElement,row:Row,quotes:Row[],orders:Row[],notes:Row[],scopedPayments:Row[],costs:Row[],
   carrierOffers:Map<Row[string],Row|null>,assignments:Row[]) {
    details.append(workspaceReference(labels.workspaceInquiryRef,String(row.reference)));
    type Receipt={reference:string;details:Record<string,Record<string,unknown>>};
    let receiptRequest:Promise<Receipt|null>|undefined;
    const getReceipt=()=>receiptRequest ??= Promise.resolve(client.rpc('manager_guest_details',{p_inquiry:row.id}))
     .then(response=>unwrap(response) as Receipt|null).catch(error=>{receiptRequest=undefined;throw error;});
    const contact=el('section');
    contact.className='transport-card shipment-contact';
    const contactTitle=el('h3',labels.shipmentContact);
    const contactBody=el('div');
    contact.append(contactTitle,contactBody);
    const review=el('div');
    review.className='shipment-review';
    const jump=el('div');
    jump.className='manager-inquiry-jump';
    const cargoPanel=el('section');
    cargoPanel.dataset.inquirySection='cargo';
    for(const issue of managerRouteIssues(readManagerStop(row.origin),readManagerStop(row.destination))) {
     const warning=el('p',issueText(issue));
     warning.className='notice';
     cargoPanel.append(warning);
    }
    cargoPanel.append(contact,review);
    const caseOverview=el('section');
    caseOverview.className='manager-case-overview';
    caseOverview.hidden=true;
    caseOverview.dataset.inquirySection='case';
    details.append(jump,caseOverview,cargoPanel);
    function jumpTo(panel:HTMLElement,key:string) {
     const button=el('button',labels[key]);
     button.type='button';
     button.className='button secondary';
     button.hidden=panel.hidden;
     button.addEventListener('click',()=>panel.scrollIntoView({block:'start'}));
     jump.append(button);
     return button;
    }
    jumpTo(cargoPanel,'managerDetailsCargo');
    const contactCard=(receipt:Receipt|null,account?:Row)=>{
     const submitted=receipt?.details.contact;
     const name=submitted?.name || row.contact_name;
     const mail=submitted?.email || row.contact_email;
     const phone=submitted?.phone;
     const company=submitted?.company;
     contactBody.replaceChildren(el('p',labels[row.customer_id?'shipmentRegistered':'shipmentGuest']));
     const facts=el('dl');
     for(const [key,value] of [['reference',receipt?.reference || row.reference],['name',name],['email',mail],['accountPhone',phone],['company',company]]) {
      facts.append(el('dt',labels[String(key)]),el('dd',String(value || labels.customerMissing)));
     }
     contactBody.append(facts);
     const links=el('div');
     links.className='load-detail-actions';
     if(typeof phone==='string' && phoneValid(phone)) link(links,'tel:'+phone.replace(/[^+\d]/g,''),'shipmentCall');
     if(typeof mail==='string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) link(links,'mailto:'+encodeURIComponent(mail),'shipmentEmail');
     if(account?.email && recordUuid(row.customer_id)) {
      const open=el('button',labels.customerOpen);
      open.type='button';
      open.className='button secondary';
      open.addEventListener('click',()=>{
       details.closest('dialog')?.close();
       window.location.hash='customerDirectory';
       void loadDirectory?.({id:String(row.customer_id),email:String(account.email)});
      });
      links.append(open);
      if(String(account.email).toLowerCase()!==String(mail ?? '').toLowerCase()
       || (phone && account.contact_phone && String(account.contact_phone).replace(/\D/g,'')!==String(phone).replace(/\D/g,''))
       || (company && account.business_name && account.business_name!==company))
       contactBody.append(el('p',labels.shipmentAccountDiffers));
     }
     if(links.childElementCount) contactBody.append(links);
    };
    const revisionPanel=el('section');
    revisionPanel.hidden=true;
    revisionPanel.dataset.inquirySection='revision';
    details.append(revisionPanel);
    const revisionJump=jumpTo(revisionPanel,'inquiryRevision');
    const taskPanel=el('section');
    taskPanel.dataset.inquirySection='task';
    taskPanel.className='manager-module';
    taskPanel.hidden=true;
    details.append(taskPanel);
    const taskJump=jumpTo(taskPanel,'managerTask');
    const showTask=async()=>{
     taskPanel.replaceChildren();
     taskPanel.hidden=!(await mountInquiryTaskEditor(taskPanel,operationUI,String(row.id),async()=>{
      await Promise.all([showTask(),refreshTasks()]);
     }));
     taskJump.hidden=taskPanel.hidden;
    };
    function renderShipmentData(target:HTMLElement,source?:Record<string,Record<string,unknown>>) {
    for(const [key,label] of [['pickup','origin'],['delivery','destination'],['cargo','cargo'],['schedule','schedule']]) {
     const data=source?.[key];
     if(!data) continue;
     const block=el('section');
     block.append(el('h3',labels[label]));
     const locationSource=source?.routeSources?.[key];
     if(locationSource==='directory' || locationSource==='manual') {
      block.append(el('p',labels[locationSource==='directory'?'routeSourceDirectory':'routeSourceManual']));
     }
     const facts=el('dl');
     const append=(name:string,value:unknown)=>{
      const field=inquiryFields.get(name);
      if(!field || value==null || value==='') return;
      const option=field.options.find(candidate=>candidate[0]===value);
      const answer=typeof value==='boolean'?labels[value?'yes':'no']:option?.[language+1] ?? String(value);
      facts.append(el('dt',field.labels[language]),el('dd',answer));
     };
     for(const [name,value] of Object.entries(data)) {
      if(name==='items' && Array.isArray(value)) for(const [index,item] of value.entries()) {
       facts.append(el('dt',labels.cargoItem),el('dd',String(index+1)));
       for(const [key,value] of Object.entries(item)) append(key,value);
      } else append(name,value);
     }
     block.append(facts);
     target.append(block);
    }
    }
    const loadContact=async()=>{
     if(!details.open || review.dataset.loaded) return;
     review.dataset.loaded='true';
     contactCard(null);
     void showTask().then(()=>{
      if(details.dataset.initialSection==='task' && !taskPanel.hidden) taskPanel.scrollIntoView({block:'start'});
     });
     try {
      const receipt=await getReceipt();
      contactCard(receipt);
      const pickup=receipt?.details.pickup;
      const delivery=receipt?.details.delivery;
      if(pickup?.pickupCity && pickup.pickupPostal && delivery && pickup.pickupCountry===delivery.deliveryCountry
       && placeSearchKey(String(pickup.pickupCity))===placeSearchKey(String(delivery.deliveryCity))
       && pickup.pickupPostal===delivery.deliveryPostal) review.append(el('p',labels.shipmentRouteReview));
      if(receipt?.details.routeReview?.confirmed===true) review.append(el('p',labels.managerRouteCustomerChecked));
      renderShipmentData(review,receipt?.details);
      await managerRevision(revisionPanel,row,renderShipmentData);
      revisionJump.hidden=revisionPanel.hidden;
      details.dispatchEvent(new Event('publication-revision-ready'));
      if(details.dataset.initialSection==='revision' && !revisionPanel.hidden) revisionPanel.scrollIntoView({block:'start'});
      if(recordUuid(row.customer_id)) {
       const registration=await client.rpc('manager_confirmed_registration',{p_id:row.customer_id});
       if(registration.data?.email) {
        const {data}=await client.rpc('manager_customer_directory',{p_search:registration.data.email,p_limit:10});
        contactCard(receipt,(Array.isArray(data)?data.find(entry=>entry.id===row.customer_id):undefined) ?? registration.data);
       }
      }
     } catch {
      review.replaceChildren(el('p',labels.error));
      delete review.dataset.loaded;
     }
    };
    questionPanel(details,String(row.id),true,false);
    const historyPanel=el('section');
    historyPanel.dataset.inquirySection='history';
    historyPanel.append(el('h3',labels.managerDetailsHistory));
    details.append(historyPanel);
    table(historyPanel,notes.filter(note=>note.inquiry_id===row.id),[['body','notes'],['created_at','date']]);
    const loadHistory=async()=>{
     if(!details.open || historyPanel.dataset.loaded) return;
     historyPanel.dataset.loaded='true';
     try {
      if(await mountManagerCaseActivity(caseOverview,historyPanel,operationUI,String(row.id),
       paymentsEnabled?openManagerPayment:undefined)) return;
      const rows=await relatedRows('transport_status_history','inquiry_id,status,created_at','inquiry_id',[String(row.id)]);
      if(rows.length) table(historyPanel,rows,[['status','status'],['created_at','date']]);
     } catch {delete historyPanel.dataset.loaded;}
    };
    const loadSections=()=>{void loadContact();void loadHistory();};
    details.addEventListener('toggle',loadSections);
    loadSections();
    const inquiryQuotes=quotes.filter(quote=>quote.inquiry_id===row.id);
    const pricing=inquiryQuotes.map(quote=>{
     const cost=costs.find(cost=>cost.quote_id===quote.id);
     if(!cost) return quote;
     const amount=BigInt(Number(quote.amount_minor));
     const profit=amount-BigInt(Number(cost.carrier_minor))-BigInt(Number(cost.expenses_minor));
     const hundredths=((profit<0n ? -profit : profit)*10000n+amount/2n)/amount;
     const margin=(profit<0n ? '-' : '')+String(hundredths/100n)+'.'+String(hundredths%100n).padStart(2,'0');
     return {...quote,...cost,profit:String(profit),margin};
    });
    const offersPanel=el('section');
    offersPanel.dataset.inquirySection='offers';
    offersPanel.append(el('h3',labels.offers));
    details.append(offersPanel);
    jumpTo(offersPanel,'offers');
    jumpTo(historyPanel,'managerDetailsHistory');
    table(offersPanel,pricing,[...quoteColumns.slice(1),['carrier_minor','carrierCost'],['expenses_minor','expenses'],['profit','profit'],['margin','margin']]);
    const sent=inquiryQuotes.find(quote=>quote.opportunity_id===null && quote.status==='sent');
    if(sent && row.customer_id===null) {
     action(details,'guestAcceptance',[field('evidence','evidence',{type:'textarea',min:12,max:4000})],async data=>{
      await rpc('record_guest_acceptance',{p_quote:sent.id,p_evidence:read(data,'evidence')});
     });
    }
    action(historyPanel,'note',[field('body','notes',{type:'textarea',max:4000})],async data=>{
     unwrap(await client.from('internal_notes').insert({inquiry_id:row.id,body:read(data,'body')}));
    });
    const chosen=inquiryQuotes.find(quote=>quote.status==='accepted');
    if(chosen) details.append(el('p',labels.accepted+' · '+priceText(chosen)));
    const current=String(row.status);
    const payment=scopedPayments.find(entry=>entry.inquiry_id===row.id && entry.state!=='expired' && !entry.superseded);
    const next=payment ? [] : [managerSteps[current],...(!bookingOrders.some(item=>item.inquiry_id===row.id && (item.agreement || item.cases.length)) && !['delivered','completed','cancelled'].includes(current) ? ['cancelled'] : [])].filter(Boolean);
    const order=orders.find(order=>order.inquiry_id===row.id);
    const booking=bookingOrders.find(item=>item.order_id===order?.id);
    const assignment=assignments.find(entry=>entry.order_id===order?.id);
    const assigned=partnerOptions.find(([id])=>id===assignment?.partner_id)?.[1];
    if(assigned) details.append(el('p',labels.partner+' · '+assigned));
    if(booking) bookingLink(details,booking.order_id);
    const deal=quickDeals.find(deal=>deal.reference===row.reference);
    const activeDeal=deal && ['available','acceptance_requested','reserved'].includes(String(deal.status));
    const managedQuickDeal=Boolean(payment?.kind==='quick_deal');
    if(deal) manageDeal(details,deal,order,partnerOptions,managedQuickDeal);
    const approval=marketplaceApproval && (!deal || deal.status==='cancelled') && !payment && !order && !row.archived_at
     && ['new_inquiry','under_review','awaiting_carrier_offer'].includes(current);
    if(approval || current==='awaiting_carrier_offer' && (!deal || (managedQuickDeal && payment?.state==='paid'))) {
     const countries=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});
     const countryOptions=inquiryCountries
      .map(code=>[code,countries.of(code) ?? code] as [string,string]);
     const publicFields:[string,string,Partial<Field>][]=[
      ['summary','requestPublicSummary',{type:'textarea',max:1500}],
      ['pickup_city','requestPickupCity',{max:80}],['delivery_city','requestDeliveryCity',{max:80}],
      ['pickup_postal','requestPickupPostal',{max:12}],['delivery_postal','requestDeliveryPostal',{max:12}],
      ['length_cm','requestLength',{type:'number',min:0.01,max:100000,step:0.01}],
      ['width_cm','requestWidth',{type:'number',min:0.01,max:100000,step:0.01}],
      ['height_cm','requestHeight',{type:'number',min:0.01,max:100000,step:0.01}],
      ['weight_kg','requestWeight',{type:'number',min:0.01,max:1000000,step:0.01}],
      ['pickup_date','requestPickupDate',{type:'date'}],['delivery_date','requestDeliveryDate',{type:'date'}]
     ];
     const editor=el('details');
     editor.dataset.marketplacePublication='';
     const heading=el('summary',labels[approval?'publicationReview':'publishLoad']);
     editor.append(heading);
     details.append(editor);
     const fields=el('fieldset');
     fields.disabled=approval;
     let publishedId:string|undefined;
     const publicationRouteIssues=(data:FormData)=>managerRouteIssues(
      {town:placeName(read(data,'pickup')) || read(data,'pickup_city'),postal:read(data,'pickup_postal'),country:read(data,'origin')},
      {town:placeName(read(data,'delivery')) || read(data,'delivery_city'),postal:read(data,'delivery_postal'),country:read(data,'destination')}
     );
     const publicationDates=(pickup:string,delivery:string)=>{
      if((pickupLeadDays(pickup) ?? 0)<0) return {field:'pickup_date',message:labels.managerPublicationDatePast};
      if((pickupLeadDays(delivery) ?? 0)<0) return {field:'delivery_date',message:labels.managerPublicationDatePast};
      if(pickup && delivery && delivery<pickup) return {field:'delivery_date',message:labels.managerPublicationDateOrder};
      return null;
     };
     const publishing=form(fields,[
      field('visibility','publishChoice',{options:options(['privateListing','publicListing'])}),
      field('category','cargo',{options:[['','—'],...options(['vehicle','pallet','cargo','moving','express','special'])]}),
      field('origin','origin',{options:[['','—'],...countryOptions]}),field('pickup','pickupPlace',{options:[['',labels.countryOnly]],optional:true}),
      field('destination','destination',{options:[['','—'],...countryOptions]}),field('delivery','deliveryPlace',{options:[['',labels.countryOnly]],optional:true}),
      field('test','listingType',{options:options(approval?['liveListing','testListing']:['testListing','liveListing'])}),
      ...publicFields.map(([key,label,settings])=>field(key,label,{...settings,optional:true})),
      ...cargoSpecFields(),
      field('clearPhotos','requestClearPhotos',{type:'checkbox',optional:true}),
      ...(approval?[field('confirmCargo','shipmentReviewLegacy',{type:'checkbox'}),field('confirmRoute','workspaceConfirmRoute',{type:'checkbox',optional:true})]:[])
     ],labels[approval?'approvePublish':'publishLoad'],async data=>{
      if(read(data,'visibility')==='publicListing' && revisionPanel.hasAttribute('data-awaiting-customer')) return;
      const args={p_inquiry:row.id,p_category:read(data,'category'),p_origin:read(data,'origin'),
       p_destination:read(data,'destination'),p_test:read(data,'test')==='testListing',p_published:read(data,'visibility')==='publicListing'};
      const p_details:Record<string,string|string[]|Record<string,string>>=Object.fromEntries(publicFields.map(([key])=>[key,read(data,key)]));
      p_details.cargo_specs=Object.fromEntries(cargoSpecKeys.map(key=>[key,read(data,key)]).filter(([,value])=>value));
      if(String(p_details.summary).length>1500) throw Error(labels.shipmentSummaryLimit);
      if(approval && !concreteCargo(p_details.summary)) throw Error(labels.publicationMissing+' '+labels.loadCargoDetails);
      if(publicationDates(String(p_details.pickup_date),String(p_details.delivery_date))) return;
      const images=data.getAll('photos').filter((file):file is File=>file instanceof File && file.size>0);
      if(images.length>3) throw Error(labels.error);
      if(images.length || data.has('clearPhotos')) p_details.photos=await Promise.all(images.map(requestPhoto));
      const params={...args,p_pickup:read(data,'pickup') || null,p_delivery:read(data,'delivery') || null,p_details};
      if(approval && !publishedId) {
       if(publicationRouteIssues(data).length && !data.has('confirmRoute')) return;
       const {p_published:_,...reviewed}=params;
       const id=await rpc('approve_publish_marketplace_request',reviewed);
       await refresh();
       const notice=el('p',labels.publicationComplete+' ');
       notice.setAttribute('role','status');
       link(notice,loadUrl+'?id='+String(id),'publicationOpen');
       body.prepend(notice);
       notice.tabIndex=-1;
       notice.focus();
      } else {
       await rpc('publish_marketplace_request',params);
       await refresh();
      }
     });
     editor.append(fields);
     const submit=publishing.querySelector('button')!;
     const photos=el('label',labels.requestPhoto);
     const upload=el('input');
     upload.type='file';
     upload.name='photos';
     upload.accept='image/jpeg,image/png,image/webp';
     upload.multiple=true;
     photos.append(upload);
     publishing.prepend(el('p',labels.requestPublicReview));
     submit.before(photos);
     for(const [countryField,placeField] of [['origin','pickup'],['destination','delivery']]) {
      const country=publishing.elements.namedItem(countryField);
      const place=publishing.elements.namedItem(placeField);
      if(!(country instanceof HTMLSelectElement) || !(place instanceof HTMLSelectElement)) continue;
      const update=()=>{
       place.replaceChildren(new Option(labels.countryOnly,''));
       for(const [id,name] of countryPlaces(country.value)) place.add(new Option(name,id));
      };
      country.addEventListener('change',update);
      update();
     }
     const preview=el('article');
     preview.className='transport-card';
     submit.before(preview);
     const previewImages=el('div');
     previewImages.className='request-photos';
     let publishedPhotos:string[]=[];
     const updatePhotos=()=>{
      previewImages.replaceChildren();
      for(const [index,file] of Array.from(upload.files ?? []).slice(0,3).entries()) {
       const image=el('img');
       image.alt=labels.cargo+' '+String(index+1);
       image.src=URL.createObjectURL(file);
       image.onload=image.onerror=()=>URL.revokeObjectURL(image.src);
       previewImages.append(image);
      }
      if(!upload.files?.length && !clearPhotos.checked) for(const [index,photo] of publishedPhotos.entries()) {
       const image=el('img');
       image.alt=labels.cargo+' '+String(index+1);
       image.src='data:image/jpeg;base64,'+photo;
       previewImages.append(image);
      }
     };
     const clearPhotos=publishing.querySelector<HTMLInputElement>('[name=clearPhotos]')!;
     upload.addEventListener('change',updatePhotos);
     clearPhotos.addEventListener('change',updatePhotos);
     const input=(name:string)=>publishing.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
     const specs=el('fieldset');
     specs.className='publication-cargo-specs';
     specs.append(el('legend',labels.loadSpecGroup));
     input(cargoSpecKeys[0]).closest('label')?.before(specs);
     for(const key of cargoSpecKeys) specs.append(input(key).closest('label')!);
     const visibility=input('visibility');
     if(approval) input('summary').required=true;
     const routeConfirmation=approval ? publishing.querySelector<HTMLInputElement>('[name=confirmRoute]') : null;
     const routeWarning=el('p',labels.workspaceNeedsRouteReview);
     routeWarning.className='manager-queue-warning';
     const checklist=el('div');
     checklist.className='manager-publication-checks';
     editor.insertBefore(checklist,fields);
     let lastRoute='';
     const renderPreview=()=>{
      const endpoint=(town:string,postal:string,place:string,country:string)=>
       [placeName(input(place).value) || input(town).value.trim(),input(postal).value.trim(),
        input(country).value && countries.of(input(country).value)].filter(Boolean).join(', ') || '—';
      preview.replaceChildren(el('h3',labels.publicationPreview),el('p',
       endpoint('pickup_city','pickup_postal','pickup','origin')+' → '+endpoint('delivery_city','delivery_postal','delivery','destination')));
      if(input('category').value) preview.append(el('p',text(input('category').value)));
      for(const [key,label] of publicFields.filter(([key])=>key==='summary' || key.endsWith('_date') || key.endsWith('_cm') || key==='weight_kg')) {
       if(input(key).value.trim()) preview.append(el('p',labels[label]+' · '+input(key).value.trim()));
      }
      for(const key of cargoSpecKeys) {
       const value=cargoSpecValue(key,input(key).value);
       if(value) preview.append(el('p',labels[cargoSpecLabels[key]]+' · '+value));
      }
      if(routeConfirmation) {
       const fingerprint=['pickup','delivery','pickup_city','pickup_postal','delivery_city','delivery_postal','origin','destination']
        .map(name=>input(name).value).join('·');
       if(fingerprint!==lastRoute) routeConfirmation.checked=false;
       lastRoute=fingerprint;
       const issues=publicationRouteIssues(new FormData(publishing));
       const needsReview=issues.length>0;
       routeConfirmation.required=needsReview;
       routeConfirmation.closest('label')!.hidden=!needsReview;
       if(needsReview) {
        routeWarning.textContent=issues.map(issueText).join(' ');
        preview.append(routeWarning);
       }
      }
      preview.append(previewImages);
      checklist.replaceChildren();
      const awaitingCustomer=revisionPanel.hasAttribute('data-awaiting-customer') && visibility.value==='publicListing';
      if(!publishing.hasAttribute('aria-busy')) submit.disabled=awaitingCustomer;
      if(awaitingCustomer) checklist.append(el('p',labels.publicationAwaitCustomer));
      const dateIssue=publicationDates(input('pickup_date').value,input('delivery_date').value);
      for(const key of ['pickup_date','delivery_date']) {
       (input(key) as HTMLInputElement).setCustomValidity(dateIssue?.field===key?dateIssue.message:'');
      }
      if(approval || dateIssue) {
       const missing=approval && !publishedId ? [['category','cargo'],['origin','origin'],['destination','destination'],['summary','requestPublicSummary']]
        .filter(([key])=>!input(key).value.trim()).map(([key,label])=>({field:key,message:labels[label]})) : [];
       if(approval && input('summary').value.trim() && !concreteCargo(input('summary').value)) missing.push({field:'summary',message:labels.loadCargoDetails});
       if(dateIssue) missing.push(dateIssue);
       const reviews=publicationRouteIssues(new FormData(publishing)).map(issue=>({
        field:issue.kind==='country'?'destination':issue.side==='origin'?'pickup_postal':'delivery_postal',message:issueText(issue)
       }));
       const recommended=approval ? [
        ...(!input('pickup').value && !input('pickup_city').value.trim() ? [['pickup_city','requestPickupCity','route']] : []),
        ...(!input('delivery').value && !input('delivery_city').value.trim() ? [['delivery_city','requestDeliveryCity','route']] : []),
        ...[['pickup_postal','requestPickupPostal','route'],['delivery_postal','requestDeliveryPostal','route'],
         ['pickup_date','requestPickupDate','schedule'],['weight_kg','requestWeight','cargo'],
         ['piece_count','loadPieceCount','cargo'],['pickup_equipment','loadPickupEquipment','requirements'],
         ['delivery_equipment','loadDeliveryEquipment','requirements']].filter(([key])=>!input(key).value.trim())
       ] : [];
       const suggestions=recommended.map(([field,label])=>({field,message:labels[label]}));
       if(missing.length || reviews.length || suggestions.length) {
        checklist.append(el('h3',labels.managerPublicationChecklist));
        for(const [caption,entries] of [[labels.managerPublicationRequired,missing],[labels.managerPublicationReview,reviews],
         [labels.publicationOptionalDetails,suggestions]] as const) {
         if(!entries.length) continue;
         const group=el('section');
         group.append(el('h4',caption));
         for(const entry of entries) {
          const edit=el('button',entry.message);
          edit.type='button';
          edit.className='text-button';
          edit.addEventListener('click',()=>input(entry.field).focus());
          group.append(edit);
         }
         checklist.append(group);
        }
        const draft=revisionPanel.querySelector<HTMLFormElement>('[data-publication-revision]');
        if(draft) {
         const revise=el('button',labels.publicationRequestDetails);
         revise.type='button';
         revise.className='button secondary';
         revise.addEventListener('click',()=>{
          const groups=new Set(recommended.map(([, ,group])=>group));
          if(reviews.length || missing.some(entry=>['origin','destination'].includes(entry.field))) groups.add('route');
          if(dateIssue) groups.add('schedule');
          if(missing.some(entry=>['category','summary'].includes(entry.field))) groups.add('cargo');
          if(!draft.querySelector('input[type=checkbox]:checked')) for(const group of groups) {
           const control=draft.elements.namedItem(group);
           if(control instanceof HTMLInputElement) control.checked=true;
          }
          const disclosure=draft.closest('details')!;
          disclosure.open=true;
          disclosure.scrollIntoView({block:'start'});
          draft.querySelector('textarea')?.focus({preventScroll:true});
         });
         checklist.append(revise);
        }
       }
      }
     };
     publishing.addEventListener('input',renderPreview);
     publishing.addEventListener('change',renderPreview);
     details.addEventListener('publication-revision-ready',()=>{if(editor.dataset.loaded) renderPreview();});
     editor.addEventListener('toggle',async()=>{
      if(!editor.open || editor.dataset.loaded) return;
      const feedback=el('p',labels.working);
      feedback.setAttribute('role','status');
      editor.insertBefore(feedback,fields);
      try {
       const id=await rpc('load_publication',{p_inquiry:row.id});
       const saved=id ? await rpc('marketplace_load_detail',{p_load:id}) as (Row & {photos?:string[];cargo_specs?:Record<string,string|number>})|null : null;
       const set=(name:string,value:unknown)=>{
        if(typeof value!=='string' && typeof value!=='number') return;
        const element=input(name);
        element.value=String(value);
        if(element instanceof HTMLSelectElement) element.dispatchEvent(new Event('change'));
       };
       if(saved?.published) {
        publishedId=String(id);
        publishedPhotos=saved.photos ?? [];
        updatePhotos();
        heading.textContent=submit.textContent=labels.publishLoad;
        link(editor,loadUrl+'?id='+publishedId,'publicationOpen');
        set('visibility','publicListing');set('category',saved.category);set('test',saved.test_data?'testListing':'liveListing');
        set('origin',saved.origin_country);set('destination',saved.destination_country);
        set('pickup',saved.pickup_place);set('delivery',saved.delivery_place);
        for(const [key] of publicFields) set(key,saved[key==='summary'?'description':key]);
        for(const key of cargoSpecKeys) set(key,saved.cargo_specs?.[key]);
       } else if(approval) {
        const receipt=await getReceipt();
        const category=String(row.description);
        const knownType=types.find(type=>type[0]===category);
        const group=grouping[category as keyof typeof grouping];
        set('category',category==='express'?'express':group==='machinery'?'special':group==='general'?'cargo':group);
        const draft=cargoPublicDraft(receipt?.details.cargo,language,labels);
        set('summary',draft || (row.customer_id && !knownType && concreteCargo(row.description) ? row.description : undefined));
        if(draft.length>1500) editor.insertBefore(el('p',labels.shipmentSummaryLimit),fields);
        for(const [prefix,country] of [['pickup','origin'],['delivery','destination']]) {
         const place=receipt?.details[prefix];
         const submittedRoute=String(row[country] ?? '').trim();
         const routeCountry=inquiryCountries.includes(submittedRoute.toUpperCase()) ? submittedRoute.toUpperCase() : undefined;
         set(country,place?.[prefix+'Country'] ?? routeCountry);
         set(prefix+'_city',place?.[prefix+'City']);
         set(prefix+'_postal',place?.[prefix+'Postal']);
         const city=place?.[prefix+'City'];
         if(typeof city==='string') {
          const match=countryPlaces(input(country).value).find(([,name])=>placeSearchKey(name)===placeSearchKey(city));
          if(match) set(prefix,match[0]);
         }
        }
        const cargo=receipt?.details.cargo;
        const items=Array.isArray(cargo?.items)?cargo.items:undefined;
        const item=items?.length===1?items[0]:undefined;
        if(items?.length && items.every(line=>Number(line.quantity)>0 && Number.isInteger(Number(line.quantity)))) {
         const pieces=items.reduce((total,line)=>total+Number(line.quantity),0);
         if(pieces<=9999) set('piece_count',pieces);
        }
        if(item && !item.estimated) for(const key of ['length','width','height']) {
         const value=Number(item[key])*(item.dimensionUnit==='m'?100:1);
         if(value>0 && value<=10000) set('unit_'+key+'_cm',value);
        }
        set('pickup_equipment',cargo?.loadingEquipmentAvailable);
        set('delivery_equipment',cargo?.unloadingEquipmentAvailable);
        for(const [key,source] of [['length','lengthCm'],['width','widthCm'],['height','heightCm']]) {
         const value=cargo?.[source] ?? (item ? Number(item[key])*(item.dimensionUnit==='m'?100:1) : undefined);
         if(Number(value)>0) set(key+'_cm',value);
        }
        const weight=cargo?.totalWeightKg ?? items?.reduce((sum,item)=>sum+Number(item.quantity)*Number(item.unitWeightKg),0);
        if(Number(weight)>0) set('weight_kg',weight);
        if(receipt?.details.schedule?.flexible!==true) {
         set('pickup_date',receipt?.details.schedule?.pickupDate);
         set('delivery_date',receipt?.details.schedule?.deliveryDate);
        }
        set('visibility','publicListing');
        input('summary').required=true;
        const visibilityLabel=visibility.closest('label');
        if(visibilityLabel) visibilityLabel.hidden=true;
       }
       editor.dataset.loaded='true';
       feedback.remove();
      } catch {
       feedback.textContent=labels.error;
       delete editor.dataset.loaded;
       feedback.remove();
       show(labels.error);
       if(approval) return;
      }
      fields.disabled=false;
      renderPreview();
     });
     if(quickDeal && !deal && !payment && current==='awaiting_carrier_offer') draftDeal(details,row);
    }
    if(next.length) action(details,'update',[field('next','status',{options:options(next)})],async data=>{
     await rpc('advance_transport',{p_inquiry:row.id,p_next:read(data,'next')});
    });
    if(!payment && !booking?.agreement && order && partnerOptions.length && ['customer_accepted','carrier_assigned','scheduled'].includes(current)) {
     action(details,'proposeFeeTerms',[field('partner','partner',{options:partnerOptions})],async data=>{
      await rpc('propose_carrier_fee_terms',{p_order:order.id,p_partner:read(data,'partner')});
     });
     if(['carrier_assigned','scheduled'].includes(current)) action(details,'replaceCarrier',[
      field('partner','partner',{options:partnerOptions}),field('instructions','instructions',{type:'textarea',max:4000}),
      field('reason','reason',{max:500})
     ],async data=>{await rpc('replace_transport_carrier',{p_order:order.id,p_partner:read(data,'partner'),
      p_instructions:read(data,'instructions'),p_reason:read(data,'reason')});});
    }
    if(current==='awaiting_carrier_offer' && !payment) {
     if(partnerOptions.length && !activeDeal) action(details,'invite',[
      field('partner','partner',{options:partnerOptions}),field('summary','description',{type:'textarea',max:1500})
     ],async data=>{await rpc('invite_partner',{p_inquiry:row.id,p_partner:read(data,'partner'),p_summary:read(data,'summary')});});
     const structured=inquiryQuotes.map(item=>({id:String(item.id),offer:carrierOffers.get(item.id)}))
      .filter(item=>item.offer?.carrier);
     if(!paymentsEnabled && row.customer_id && !activeDeal && structured.length) {
      for(const item of structured) {
       const candidate=el('div');
       showBookingTerms(candidate,item.offer!);
       action(candidate,'prepareBooking',[],async()=>{await rpc('prepare_booking_offer',{p_bid:item.id});});
       details.append(candidate);
      }
     } else if(!row.customer_id || activeDeal) action(details,'prepare',[...amountFields,field('carrier','carrierCost',{type:'number'}),field('expenses','expenses',{type:'number'})],async data=>{
      await rpc('prepare_customer_offer',{p_inquiry:row.id,...money(data),p_carrier:Number(read(data,'carrier')),p_expenses:Number(read(data,'expenses'))});
     });
    }
    if(!payment && current==='customer_accepted' && order && partnerOptions.length && !activeDeal) {
     action(details,'assign',[field('partner','partner',{options:partnerOptions}),field('instructions','instructions',{type:'textarea',max:4000}),field('confirm','assign',{type:'checkbox'})],async data=>{
      await rpc('assign_transport',{p_order:order.id,p_partner:read(data,'partner'),p_instructions:read(data,'instructions')});
     });
    }
    if(['completed','cancelled'].includes(current) && !row.archived_at) {
     action(details,'archive',[],async()=>{await rpc('archive_inquiry',{p_inquiry:row.id});});
    }
  }
  table(section('deletion'),deletions,[['user_id','reference'],['created_at','date']]);
 }


 let carrierPlan='free';
 let conversations:Row[]=[];
 const acceptTerms=field('accepted','acceptFeeTerms',{type:'checkbox'});
 const link=(parent:HTMLElement,href:string,label:string)=>{
  const anchor=el('a',text(label));
  anchor.href=href;
  parent.append(anchor);
  return anchor;
 };
 function bookingLink(parent:HTMLElement,id:string,label='bookingCases') {
  const href='#booking-'+id;
  const anchor=link(parent,href,label);
  anchor.addEventListener('click',()=>{
   const item=document.getElementById(href.slice(1));
   if(item instanceof HTMLDetailsElement) item.open=true;
  });
  return anchor;
 }
 function chatLink(parent:HTMLElement,orderId:Row[string],label='chat') {
  const chat=conversations.find(row=>row.order_id===orderId);
  if(chat) return link(parent,'#chat-'+chat.id,label);
 }
 function showFee(parent:HTMLElement,amount:number,currency:string,plan:string,calculatedFee?:number,itemized=false) {
  if(!Number.isSafeInteger(amount) || !['EUR','CHF','GBP'].includes(currency)) return;
  const rate=({free:10,basic:7,pro:5} as Record<string,number>)[plan];
  if(!rate) return;
  const fee=calculatedFee ?? Math.floor((amount*rate+50)/100);
  const format=new Intl.NumberFormat(document.documentElement.lang,{style:'currency',currency});
  if(itemized) {
   parent.append(el('p',text(plan)+' · '+rate+' %'));
   const amounts=el('dl');
   for(const [label,value] of [[labels.feeBase,amount],[labels.feeAmount,fee],[labels.feeNet,amount-fee]] as const) {
    const row=el('div');
    row.append(el('dt',label),el('dd',format.format(value/100)));
    amounts.append(row);
   }
   parent.append(amounts);
   return;
  }
  parent.append(el('p',[
   text(plan)+' · '+rate+' %',labels.feeBase+' '+format.format(amount/100),
   labels.feeAmount+' '+format.format(fee/100),labels.feeNet+' '+format.format((amount-fee)/100)
  ].join(' · ')));
 }
 function questionPanel(parent:HTMLElement,inquiry:string,canReply:boolean,canAsk:boolean) {
  const details=el('details');
  details.append(el('summary',labels.questions));
  parent.append(details);
  renderQuestions(details,inquiry,canReply,canAsk);
 }
 function renderQuestions(parent:HTMLElement,inquiry:string,canReply:boolean,canAsk:boolean) {
  const contents=el('div');
  const askPanel=el('div');
  askPanel.hidden=true;
  form(parent,[],labels.refreshQuestions,async()=>{
   const [questions,publication]=await Promise.all([
    rpc('list_load_questions',{p_inquiry:inquiry}) as Promise<Row[]>,
    rpc('load_publication',{p_inquiry:inquiry}) as Promise<string|null>
   ]);
   contents.replaceChildren();
   askPanel.hidden=Boolean(publication);
   if(publication) link(contents,loadUrl+'?id='+publication,'publicListing');
   if(!questions.length) contents.append(el('p',labels.empty));
   for(const row of questions) {
    const record=el('article');
    record.append(el('h3',String(row.question)));
    if(row.answer) record.append(el('p',String(row.answer)));
    if(canReply && !row.hidden) {
     if(row.public_submission) record.append(el('p',labels.publicQuestionHelp));
     action(record,'reply',[field('body','answer',{type:'textarea',max:1500})],async data=>{
      await rpc('answer_load_question',{p_question:row.id,p_body:read(data,'body')});
     });
    }
    if(page==='manager') {
     const choices=['hideQuestion',...(row.public_submission ? ['publishQuestion'] : []),
      ...(row.public_submission && row.question_public && row.answer ? ['publishAnswer'] : [])];
     action(record,'moderation',[field('moderation','moderation',{options:options(choices)})],async data=>{
      await rpc('moderate_load_question',{p_question:row.id,p_action:read(data,'moderation')});
     });
    }
    contents.append(record);
   }
  });
  parent.append(contents);
  if(canAsk) {
   askPanel.append(el('p',labels.privateQuestionHelp));
   const result=el('p');
   result.setAttribute('role','status');
   const ask=form(askPanel,[field('body','question',{type:'textarea',max:1000})],labels.ask,async data=>{
    await rpc('ask_load_question',{p_load:inquiry,p_public:false,p_body:read(data,'body')});
    ask.reset();
    result.textContent=labels.questionReceived;
   });
   askPanel.append(result);
   parent.append(askPanel);
  }
 }
 function chatPanel(initialNotifications:Row[],onlyConversation?:string) {
  const panel=section('chat');
  if(onlyConversation) panel.classList.add('transport-request-chat');
  const noConversations=el('p',labels.empty);
  panel.append(noConversations);
  const cardsById = new Map<Row[string], {
   details:HTMLDetailsElement;thread:HTMLDialogElement;log:HTMLElement;badge:HTMLElement;preview:HTMLElement;read:HTMLFormElement;load:()=>Promise<void>;
  }>();
  const latest = new Map<Row[string],Row>();
  const list=el('div');
  list.className='conversation-list';
  const emptyThread=el('p',labels.workChooseConversation);
  emptyThread.className='conversation-placeholder';
  panel.append(list,emptyThread);
  const emptyInbox=()=>{
   noConversations.hidden=cardsById.size>0;
   list.hidden=emptyThread.hidden=!cardsById.size;
  };
  let selected:HTMLDetailsElement|null=null;
  function showThread(target:HTMLDetailsElement|null) {
   selected=target;
   for(const [id,{details,thread,log}] of cardsById.entries()) {
    if(details===target && details.open && !panel.hidden) {
     if(!thread.open) {
      if(mobileChat.matches) thread.showModal();
      else thread.show();
      const position=chatPositions.get(id);
      if(position!==undefined) log.scrollTop=position;
     }
    } else {
     if(thread.open) chatPositions.set(id,log.scrollTop);
     thread.close();
     details.open=false;
    }
   }
  }
  syncChatView=showThread;
  const modeChanged=()=>{
   const current=selected && [...cardsById.values()].find(card=>card.details===selected);
   if(current) {
    current.thread.close();
    showThread(selected);
   }
  };
  mobileChat.addEventListener('change',modeChanged);
  const channel=typeof BroadcastChannel==='undefined' ? undefined : new BroadcastChannel('dz-portal-'+userId);
  let messages = initialNotifications;
  const overview=body.querySelector<HTMLElement>('#overview');
  const shortcut=overview ? link(overview,'#chat','chat') : null;
  if(shortcut) shortcut.className='button secondary';
  const renderUnread=(entries:Row[])=>{messages=entries;showUnread();};
  function showUnread() {
   let total=0;
   for(const [id,card] of cardsById) {
    const unread=messages.filter(item=>item.event==='transport_message' && item.conversation_id===id && !item.read_at).length;
    total+=unread;
    card.badge.textContent=unread ? labels.chatUnread+' · '+unread : '';
    card.read.hidden=!unread;
   }
   if(shortcut) shortcut.textContent=total ? labels.chat+' · '+total : labels.chat;
  }
  function setLatest(id:Row[string],message:Row) {
   const prior=latest.get(id);
   if(prior && String(prior.created_at)>String(message.created_at)) return;
   latest.set(id,message);
   const preview=cardsById.get(id)?.preview;
   if(preview) preview.textContent=labels.chatLatest+' · '+cell('created_at',message.created_at)+' · '+String(message.body).replace(/\s+/g,' ').slice(0,110);
  }
  async function loadPreviews() {
   const refreshed=await client.rpc('portal_conversation_context');
   if(!panel.isConnected) return;
   if(Array.isArray(refreshed.data)) for(const row of refreshed.data as Row[]) {
    if((!onlyConversation || row.id===onlyConversation) && !cardsById.has(row.id)) {
     if(!conversations.some(existing=>existing.id===row.id)) conversations.unshift(row);
     addConversation(row);
    }
   }
   const ids=[...cardsById.keys()].map(String);
   if(!ids.length) return;
   const access=await client.from('transport_conversations').select('id').in('id',ids);
   if(access.error || !panel.isConnected) return;
   const available=new Set((access.data ?? []).map(row=>row.id));
   for(const [id,card] of cardsById) if(!available.has(String(id))) {
    card.thread.close();
    card.details.remove();
    cardsById.delete(id);
    chatDrafts.delete(id);
    chatPositions.delete(id);
    latest.delete(id);
    conversations=conversations.filter(row=>row.id!==id);
    for(const anchor of body.querySelectorAll<HTMLAnchorElement>('a[href="#chat-'+id+'"]')) anchor.remove();
    if(window.location.hash==='#chat-'+id) show(labels.workMissing);
   }
   emptyInbox();
   if(!cardsById.size) return;
   showUnread();
   const {data}=await client.rpc('transport_inbox_latest',{p_conversations:[...cardsById.keys()]});
   if(!Array.isArray(data) || !panel.isConnected) return;
   for(const message of data as Row[]) setLatest(message.conversation_id,message);
   const ordered=[...cardsById.entries()].sort(([a],[b])=>{
    const checked=(id:Row[string])=>latest.get(id)?.created_at ?? '';
    return String(checked(b)).localeCompare(String(checked(a)));
   });
   if(ordered.every(([,card],index)=>list.children[index]===card.details)) return;
   if(!panel.contains(document.activeElement) && !ordered.some(([,card])=>card.details.open))
    for(const [,card] of ordered) list.append(card.details);
  }
  function addConversation(row:Row) {
   const details=el('details');
   details.className='conversation-card';
   details.id='chat-'+row.id;
   const label=el('summary',String(row.reference));
   const badge=el('span');
   badge.className='unread-badge';
   const order=bookingOrders.find(item=>item.order_id===row.order_id);
   const route=[row.origin ?? order?.origin,row.destination ?? order?.destination].filter(Boolean).join(' → ');
   label.textContent=route || String(row.reference);
   const preview=el('span');
   preview.className='conversation-preview';
   label.append(badge,preview);
   label.addEventListener('click',event=>{
    event.preventDefault();
    const target=details.open?'chat':details.id;
    if(window.location.hash==='#'+target) focusChat();
    else window.location.hash=target;
   });
   details.append(label);
   list.append(details);
   const thread=el('dialog');
   thread.className='conversation-thread';
   const header=el('header');
   const title=el('h3',String(row.participant ?? (route || row.reference)));
   title.id='thread-title-'+row.id;
   thread.setAttribute('aria-labelledby',title.id);
   const back=link(header,'#chat','chatBack');
   back.className='button secondary conversation-back';
   header.append(title,el('p',[row.participant ? route : '',row.reference].filter(Boolean).join(' · ')));
   const main=el('div');
   main.className='conversation-thread-main';
   const footer=el('div');
   footer.className='conversation-thread-footer';
   thread.append(header,main,footer);
   details.append(thread);
   thread.addEventListener('cancel',event=>{
    event.preventDefault();
    window.location.hash='chat';
   });
   const log=el('div');
   log.dataset.chatLog='';
   log.setAttribute('role','log');
   log.tabIndex=0;
   const older=el('button',labels.workOlder);
   older.type='button';
   older.className='button secondary';
   older.hidden=true;
   main.append(older,log);
   const feedback=el('p');
   feedback.setAttribute('role','status');
   const sendFeedback=el('p');
   sendFeedback.setAttribute('role','status');
   footer.append(feedback,sendFeedback);
   const seen=new Map<Row[string],Row>();
   let previous:string|undefined;
   let loading=false;
   let lastRead:Row[string];
   let oldest:Row|undefined;
   let olderAvailable=false;
   const load=async(fetchOlder=false)=>{
    if(loading || !details.isConnected || !details.open || panel.hidden) return;
    loading=true;
    older.disabled=true;
    try {
     let cursor=fetchOlder ? oldest : [...seen.values()].at(0);
     if(!fetchOlder) for(const entry of seen.values()) {
      if(!cursor || String(entry.created_at)>String(cursor.created_at) ||
       (entry.created_at===cursor.created_at && String(entry.id)>String(cursor.id))) cursor=entry;
     }
     const forward=!fetchOlder && Boolean(cursor?.id);
     for(;;) {
      let query=client.from('transport_messages').select('id,body,created_at,sender_id')
       .eq('conversation_id',row.id).order('created_at',{ascending:forward}).order('id',{ascending:forward}).limit(100);
      if(cursor?.id) {
       const op=forward?'gt':'lt';
       query=query.or('created_at.'+op+'.'+cursor.created_at+
        ',and(created_at.eq.'+cursor.created_at+',id.'+op+'.'+cursor.id+')');
      }
      const batch=unwrap(await query) as Row[];
      if(!details.isConnected) return;
      for(const [index,message] of batch.entries()) {
       seen.set(message.id ?? [message.created_at,message.sender_id,index].join(':'),message);
      }
      if(fetchOlder || !oldest) {
       oldest=batch.at(-1) ?? oldest;
       olderAvailable=batch.length===100 && Boolean(oldest?.id);
      }
      const edge=batch.at(-1);
      if(!forward || batch.length<100 || !edge || edge.id===cursor?.id) break;
      cursor=edge;
     }
     older.hidden=!olderAvailable;
     const ordered=[...seen.values()].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)) || String(a.id).localeCompare(String(b.id)));
     if(ordered.length) setLatest(row.id,ordered.at(-1)!);
     const signature=JSON.stringify(ordered);
     if(signature!==previous) {
      const currentTop=log.scrollTop;
      const currentHeight=log.scrollHeight;
      const follow=!fetchOlder && (previous===undefined || currentHeight-currentTop-log.clientHeight<48);
      const previousScroll=previous===undefined ? chatPositions.get(row.id) : undefined;
      previous=signature;
      log.replaceChildren();
      if(!ordered.length) log.append(el('p',labels.empty));
      for(const message of ordered) {
       const mine=message.sender_id===userId;
       const bubble=el('div');
       bubble.className=mine?'message-bubble message-own':'message-bubble';
       const metadata=el('p',text(mine?'you':'participant')+' · '+cell('created_at',message.created_at));
       metadata.className='message-meta';
       bubble.append(metadata,el('p',String(message.body)));
       log.append(bubble);
      }
      log.scrollTop=previousScroll ?? (follow ? log.scrollHeight : fetchOlder ? currentTop+log.scrollHeight-currentHeight : currentTop);
     }
     feedback.textContent='';
     const newest=ordered.at(-1)?.id;
     if(!fetchOlder && newest && newest!==lastRead && !document.hidden && details.open && !panel.hidden) {
      const {error}=await client.rpc('mark_portal_conversation_read',{p_conversation:row.id,p_message:newest});
      if(!error) {
       lastRead=newest;
       const cutoff=String(ordered.at(-1)?.created_at);
       for(const entry of messages) {
        if(entry.event==='transport_message' && entry.conversation_id===row.id && (String(entry.created_at)<cutoff || (entry.created_at===cutoff && (!entry.message_id || String(entry.message_id)<=String(newest))))) entry.read_at=cutoff;
       }
       showUnread();
       channel?.postMessage('read');
       void reloadNotifications?.().catch(()=>{});
      }
     }
    } catch {
     feedback.textContent=labels.workChatError;
    } finally {loading=false;older.disabled=false;}
   };
   older.addEventListener('click',()=>void load(true));
   const tools=el('div');
   tools.className='conversation-tools';
   form(tools,[],labels.refreshMessages,()=>load());
   const readForm=form(tools,[],labels.chatRead,async()=>{
    const unread=messages.filter(item=>item.event==='transport_message' && item.conversation_id===row.id && !item.read_at);
    for(const entry of unread) await rpc('mark_notification_read',{p_notification:entry.id});
    await reloadNotifications?.();
   });
   cardsById.set(row.id,{details,thread,log,badge,preview,read:readForm,load});
   details.addEventListener('toggle',()=>{
    if(details.open) void load();
   });
   const retryKey='dzt-message-retry-'+userId+'-'+row.id;
   const composer=form(footer,[field('body','message',{type:'textarea',max:4000})],labels.sendMessage,async data=>{
    const message=read(data,'body').trim();
    if(!message) return;
    sendFeedback.textContent='';
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(message))),
     byte=>byte.toString(16).padStart(2,'0')).join('');
    let request=crypto.randomUUID();
    try {
     const saved=JSON.parse(sessionStorage.getItem(retryKey) ?? 'null');
     if(saved?.digest===digest && saved.expires>Date.now()) request=saved.request;
     sessionStorage.setItem(retryKey,JSON.stringify({digest,request,expires:Date.now()+86_400_000}));
    } catch {}
    try {
     await rpc('send_transport_message',{p_conversation:row.id,p_request:request,p_body:message});
    } catch {
     sendFeedback.textContent=labels.workChatSendError;
     const submit=composer.querySelector('button');
     if(submit) submit.textContent=labels.workRetry;
     return;
    }
    const input=composer.querySelector('textarea')!;
    if(input.value.trim()===message) {
     composer.reset();
     chatDrafts.delete(row.id);
    }
    try {sessionStorage.removeItem(retryKey);} catch {}
    const submit=composer.querySelector('button');
    if(submit) submit.textContent=labels.sendMessage;
    await load();
   });
   composer.className='conversation-composer';
   const draft=composer.querySelector('textarea')!;
   draft.value=chatDrafts.get(row.id) ?? '';
   draft.addEventListener('input',()=>{
    if(draft.value) chatDrafts.set(row.id,draft.value);
    else chatDrafts.delete(row.id);
   });
   for(const button of tools.querySelectorAll('button')) button.className='button secondary';
   footer.append(tools);
  }
  for(const row of conversations) if(!onlyConversation || row.id===onlyConversation) addConversation(row);
  emptyInbox();
  showUnread();
  return {
   renderUnread,channel,
   close:()=>{
    mobileChat.removeEventListener('change',modeChanged);
    showThread(null);
    channel?.close();
    syncChatView=undefined;
   },
   poll:()=>Promise.all([loadPreviews(),...[...cardsById.values()].map(card=>card.load())])
  };
 }

 async function queryNotifications() {
  const request=(columns:string)=>{
   const pending=client.from('notifications').select(columns,{count:'exact'})
    .eq('recipient_id',userId).is('read_at',null).order('created_at',{ascending:false}).limit(100);
   return noticeHub ? pending.eq('event','transport_message') : page==='manager' ? pending.neq('event','transport_message') : pending;
  };
  let result=await request(noticeColumns);
  if(result.error?.code==='42703') result=await request(noticeColumns.replace(',quote_id',''));
  if(result.error?.code==='42703') result=await request(noticeBase);
  const data=workspaceUnread(unwrap(result) as unknown as Row[]) as Row[];
  return {data,count:result.count ?? data.length};
 }

 function noticeHref(row:Row) {
  if(row.event==='inquiry_revision_reopened' && recordUuid(row.inquiry_id)) return carrierInquiryLinks.get(row.inquiry_id);
  if(row.event==='marketplace_answer' && recordUuid(row.target_state)) return loadUrl+'?id='+row.target_state+'#questions';
  const chat=row.conversation_id && conversations.find(entry=>entry.id===row.conversation_id);
  const booking=chat && bookingOrders.find(entry=>entry.order_id===chat.order_id);
  const reference=requestReferences.get(row.inquiry_id) ?? (booking && booking.reference);
  if(recordUuid(reference) && (page==='customer' || page==='carrier')) {
   const target=row.conversation_id ? 'chat-'+row.conversation_id
    : row.event==='booking_cancellation' ? 'trip-cancellation'
    : row.payment_id && paymentsEnabled ? 'request-payment'
    : row.event==='portal_offer' ? (recordUuid(row.quote_id)?'offer-'+row.quote_id:'request-offers') : row.event==='marketplace_question'?'questions':'requestDetails';
   return requestPageHref(loadUrl,reference)+'#'+target;
  }
  if(row.conversation_id) return '#chat-'+row.conversation_id;
  if(row.payment_id && paymentsEnabled) return '#payment-'+row.payment_id;
  if(row.inquiry_id) {
   if(page==='customer') return '#request-'+row.inquiry_id;
   if(page==='carrier') return carrierInquiryLinks.get(row.inquiry_id);
   if(page==='manager') return '#manager-inquiry-'+row.inquiry_id;
  }
 }

 function notificationWorkspace(initial:Awaited<ReturnType<typeof queryNotifications>>,chat:ReturnType<typeof chatPanel>|undefined,conversationOnly=false) {
  const overview=body.querySelector<HTMLElement>('#overview');
  const attention=el('section');
  attention.className='workspace-attention';
  attention.append(el('h3',labels[page==='customer'?'accountNext':page==='manager' && body.querySelector('#managerAttention')?'notifications':'workAttention']));
  const tasks=el('ul');
  attention.append(tasks);
  const overviewHeader=overview?.querySelector('.dashboard-overview-heading');
  const indicators=overview?.querySelector('.dashboard-counts');
  if(isRoleDashboard && overviewHeader) {
   overviewHeader.after(attention);
   if(indicators) attention.after(indicators);
  }
  else if(page==='manager') overview?.append(attention);
  else overview?.insertBefore(attention,overview.children[1] ?? null);
  const panel=section('notifications');
  panel.hidden=conversationOnly;
  const separate=noticeHub && !conversationOnly;
  if(!separate) panel.dataset.legacyNotices='';
  const disposeHistory=separate ? mountNotificationHistory(panel,client,userId,labels,{
   load:loadUrl,history:'#notifications'
  }) : undefined;
  if(!separate) panel.append(el('p',labels.workAlertNote));
  const markAll=page==='manager' && !separate ? el('button',labels.notificationMarkAll) : undefined;
  const markAllFeedback=markAll ? el('p') : undefined;
  if(markAll && markAllFeedback) {
   markAll.type='button';
   markAll.className='button secondary';
   markAll.hidden=true;
   markAllFeedback.className='manager-notification-feedback';
   markAllFeedback.setAttribute('role','status');
   panel.append(markAll,markAllFeedback);
   markAll.addEventListener('click',async()=>{
    if(markAll.disabled) return;
    markAll.disabled=true;
    markAllFeedback.textContent='';
    try {
     await rpc('mark_portal_notifications_read',{});
     channel?.postMessage('read');
     await refreshNotices();
    } catch {markAllFeedback.textContent=labels.notificationMarkFailed;}
    finally {markAll.disabled=false;}
   });
  }
  const list=el('ul');
  list.className='workspace-notifications';
  if(!separate) panel.append(list);
  let signature='';
  let busy=false;
  let refreshRevision=0;
  async function refreshNotices() {
   const revision=++refreshRevision;
   const result=await queryNotifications();
   if(revision===refreshRevision && panel.isConnected) render(result);
  }
  reloadNotifications=refreshNotices;

  function render({data,count}:Awaited<ReturnType<typeof queryNotifications>>) {
   if(markAll) markAll.hidden=count===0;
   chat?.renderUnread(data);
   const unread=noticeHub || page==='manager' ? count : data.filter(row=>row.event==='transport_message').length;
   body.dataset.portalUnread=unread ? String(unread) : '';
   body.dispatchEvent(new Event('portal-unread'));
   const state=JSON.stringify([data,count]);
   if(signature===state) return;
   signature=state;
   tasks.replaceChildren();
   list.replaceChildren();
   const work=workspaceItems.filter(item=>page!=='customer' || item.label!=='workWaitingForOffer');
   const chatNotices=data.filter(row=>row.event==='transport_message');
   const chats=new Set(chatNotices.map(row=>row.conversation_id));
   const otherUnread=Math.max(0,count-chatNotices.filter(row=>conversations.some(chat=>chat.id===row.conversation_id)).length);
   if(!separate && otherUnread) work.push({href:'#notifications',label:'workUnread',detail:String(otherUnread)});
   for(const conversation of conversations) if(chats.has(conversation.id)) {
    const booking=bookingOrders.find(row=>row.order_id===conversation.order_id);
    const reference=booking?.reference ?? conversation.reference;
    const href=recordUuid(reference)?requestPageHref(loadUrl,reference)+'#chat-'+conversation.id:'#chat-'+conversation.id;
    work.push({inquiryId:booking?.inquiry_id,href,label:'inquiryOpenChat',detail:[conversation.origin,conversation.destination].filter(Boolean).join(' → ') || String(conversation.reference)});
   }
   const priority=['confirmDelivery','resumePayment','inquiryPayment','inquiryReviewOffers','inquiryOpenChat'];
   const rank=(key:string)=>key==='workWaitingForOffer' ? priority.length+1 : priority.includes(key)?priority.indexOf(key):priority.length;
   const shown=new Set<Row[string]>();
   for(const item of work.sort((a,b)=>rank(a.label)-rank(b.label))) {
    if(page==='customer' && item.inquiryId) {
     if(shown.has(item.inquiryId)) continue;
     shown.add(item.inquiryId);
    }
    const row=el('li');
    const action=link(row,item.href,item.label);
    if(item.caption) action.textContent=item.caption;
    const age=elapsedLabel(item.since,document.documentElement.lang);
    const detail=[item.detail,isRoleDashboard ? null : item.next && text(item.next),age].filter(Boolean).join(' · ');
    if(isRoleDashboard) {
     action.className='button primary';
     if(detail) row.prepend(el('strong',detail));
    } else if(detail) row.append(el('span',detail));
    tasks.append(row);
   }
   if(!tasks.childElementCount) tasks.append(el('li',labels.workClear));
   if(separate) return;
   for(const row of data) {
    const notice=el('li');
    const title=[text(String(row.event)),row.target_state ? text(String(row.target_state)) : ''].filter(Boolean).join(' · ');
    const href=noticeHref(row);
    const chat=conversations.find(item=>item.id===row.conversation_id);
    const when=el('time',cell('created_at',row.created_at));
    when.dateTime=String(row.created_at);
    notice.append(el('strong',title),when);
    if(href) link(notice,href,chat?String(chat.reference):'workView').addEventListener('click',event=>{
     if(!href.startsWith('#')) return;
     if(page==='manager' && href.startsWith('#manager-inquiry-') && !document.getElementById(href.slice(1))) {
      event.preventDefault();
      pendingManagerInquiry=String(row.inquiry_id);
      window.history.replaceState(null,'',href);
      void refresh();
     } else if(!document.getElementById(href.slice(1))) {
      event.preventDefault();
      window.history.replaceState(null,'',href);
      void refresh();
     }
    });
    const mark=el('button',labels.markRead);
    mark.type='button';
    mark.className='button secondary';
    mark.addEventListener('click',async()=>{
     mark.disabled=true;
     try {await rpc('mark_notification_read',{p_notification:row.id});channel?.postMessage('read');await refreshNotices();}
     catch {show(labels.error);mark.disabled=false;}
    });
    const reference=requestReferences.get(row.inquiry_id);
    if(reference && href?.startsWith('#')) link(notice,requestPageHref(loadUrl,reference),'requestDetails');
    notice.append(mark);
    list.append(notice);
   }
   if(!data.length) list.append(el('li',labels[markAll?'notificationNoUnread':'empty']));
  }
  async function poll() {
   if(busy || document.hidden || !panel.isConnected) return;
   busy=true;
   try {
    await Promise.allSettled([refreshNotices(),chat?.poll()]);
   } finally {busy=false;}
  }
  render(initial);
  if(chat) void chat.poll().catch(()=>{});
  const timer=window.setInterval(()=>void poll(),12000);
  const whenVisible=()=>void poll();
  const channel=chat?.channel ?? (typeof BroadcastChannel==='undefined' ? undefined : new BroadcastChannel('dz-portal-'+userId));
  if(channel) channel.onmessage=()=>{
   if(panel.isConnected) void refreshNotices().catch(()=>{});
  };
  const viewport=window.visualViewport;
  const keyboardInset=()=>{
   body.style.setProperty('--chat-height',viewport ? viewport.height+'px' : '100dvh');
   body.style.setProperty('--chat-top',(viewport?.offsetTop ?? 0)+'px');
  };
  viewport?.addEventListener('resize',keyboardInset);
  viewport?.addEventListener('scroll',keyboardInset);
  keyboardInset();
  document.addEventListener('visibilitychange',whenVisible);
  window.addEventListener('focus',whenVisible);
  window.addEventListener('online',whenVisible);
  stopChat=()=>{
   disposeHistory?.();
   reloadNotifications=undefined;
   window.clearInterval(timer);
   viewport?.removeEventListener('resize',keyboardInset);
   viewport?.removeEventListener('scroll',keyboardInset);
   body.style.removeProperty('--chat-height');
   body.style.removeProperty('--chat-top');
   if(chat) chat.close();
   else channel?.close();
   document.removeEventListener('visibilitychange',whenVisible);
   window.removeEventListener('focus',whenVisible);
   window.removeEventListener('online',whenVisible);
  };
 }
 async function feesPanel() {
  const panel=section('fees');
  if(page==='carrier') panel.querySelector('h2')!.textContent=labels.carrierFees;
  panel.append(el('p',paymentsEnabled ? labels.legacyFees : labels.feesHelp));
  if(page==='carrier') {
   const terms=await unwrapQuery('carrier_fee_terms','id,order_id,plan,amount_minor,currency,accepted_at','partner_id',userId);
   table(panel,terms.map(row=>({...row,status:row.accepted_at?'confirmedTerms':'pendingTerms'})),
    [['order_id','reference'],['status','status']],(parent,row)=>{
     showFee(parent,Number(row.amount_minor),String(row.currency),String(row.plan));
     if(!row.accepted_at) action(parent,'acceptFeeTerms',[acceptTerms],async()=>{
      await rpc('confirm_carrier_fee_terms',{p_terms:row.id,p_amount:row.amount_minor,p_currency:row.currency,p_plan:row.plan});
     });
    });
  }
  const target=el('div');
  const month=new Date().toISOString().slice(0,7);
  const load=async(value:string)=>{
   const start=new Date(value+'-01T00:00:00Z');
   const end=new Date(start);
   end.setUTCMonth(end.getUTCMonth()+1);
   const entries:Row[]=[];
   for(let first=0;;first+=100) {
    let query=client.from('carrier_fees')
     .select('id,order_id,reference,plan,rate,base_minor,fee_minor,currency,created_at,voided_at,void_reason');
    if(page==='carrier') query=query.eq('partner_id',userId);
    const batch=unwrap(await query.gte('created_at',start.toISOString()).lt('created_at',end.toISOString())
     .order('created_at',{ascending:false}).order('id').range(first,first+99)) as Row[];
    entries.push(...batch);
    if(batch.length<100) break;
   }
   target.replaceChildren();
   if(!entries.length) target.append(el('p',labels.empty));
   for(const entry of entries) {
    const card=el('article');
    card.append(el('h3',String(entry.reference)));
    const format=new Intl.NumberFormat(document.documentElement.lang,{style:'currency',currency:String(entry.currency),currencyDisplay:'code'});
    card.append(el('p',[text(String(entry.plan)),entry.rate+' %',labels.feeBase+' '+format.format(Number(entry.base_minor)/100),
     labels.feeAmount+' '+format.format(Number(entry.fee_minor)/100)].join(' · ')));
    card.append(el('p',text(entry.voided_at?'feeVoided':'feeRecorded')+' · '+cell('created_at',entry.created_at)));
    if(entry.void_reason) card.append(el('p',labels.reason+' · '+entry.void_reason));
    if(page==='manager' && !entry.voided_at && !bookingOrders.some(item=>item.order_id===entry.order_id && item.cases.length)) {
     const order=await client.from('transport_orders').select('transport_inquiries(status)').eq('id',entry.order_id).maybeSingle();
     const inquiry=unwrap(order)?.transport_inquiries as unknown as {status:string}|null;
     if(inquiry?.status==='cancelled') action(card,'voidFee',[field('reason','reason',{max:500})],async data=>{
      await rpc('void_carrier_fee',{p_fee:entry.id,p_reason:read(data,'reason')});
     });
    }
    target.append(card);
   }
  };
  form(panel,[field('month','feeMonth',{type:'month',value:month})],labels.search,async data=>load(read(data,'month')));
  panel.append(target);
  await load(month);
 }
 function focusChat() {
  const id=window.location.hash.slice(1);
  const target=document.getElementById(id);
  const conversation=target instanceof HTMLDetailsElement && target.classList.contains('conversation-card')
   && body.contains(target) ? target : null;
  const previous=body.querySelector<HTMLDetailsElement>('.conversation-card[open]');
  if(conversation) conversation.open=true;
  syncChatView?.(conversation);
  if(conversation && !mobileChat.matches) conversation.querySelector('summary')?.focus({preventScroll:true});
  if(id==='chat' && previous) previous.querySelector('summary')?.focus({preventScroll:true});
 }
 window.addEventListener('hashchange',()=>{
  const target=window.location.hash.slice(1);
  if(page==='manager' && /^(application|manager-inquiry)-[a-f0-9-]{36}$/i.test(target) && !document.getElementById(target)) {
   void refresh();
   return;
  }
  updateNavigation?.();
  focusChat();
 });

 async function unwrapQuery(table:string,columns:string,key:string,value:string) {
  return unwrap(await client.from(table).select(columns).eq(key,value).order('created_at',{ascending:false}).limit(100)) as unknown as Row[];
 }

 function encodePdf(file:File):Promise<string> {
  if(!file.size || file.size>2*1024*1024 || file.type!=='application/pdf') throw new Error(labels.error);
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(String(reader.result).split(',')[1]);
   reader.onerror=reject;
   reader.readAsDataURL(file);
  });
 }
 function download(name:string,content:BlobPart,type:string) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const anchor=el('a');
  anchor.href=url;
  anchor.download=name;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const csvCell=(value:unknown)=>'"'+String(value ?? '').replaceAll('"','""')+'"';
 const paymentAction=(row:Row,key:string,reason:string|null=null,amount:number|null=null)=>
  rpc('v8_payment_action',{p_payment:row.id,p_action:key,p_reason:reason,p_amount:amount});

 async function stripeBalance(panel:HTMLElement,enabled:boolean) {
  const content=el('div');
  panel.append(content);
  const balance=el('dl');
  balance.className='dashboard-counts carrier-balance';
  panel.insertBefore(balance,content);
  const showAmounts=(available:unknown,pending:unknown)=>{
   balance.replaceChildren();
   for(const [caption,amount] of [['carrierAvailable',available],['carrierPending',pending]] as const) {
    const entry=el('div');
    entry.append(el('dt',labels[caption]),el('dd',Number.isSafeInteger(amount)?asMoney(amount):labels.carrierBalanceMissing));
    balance.append(entry);
   }
  };
  showAmounts(null,null);
  if(!enabled) {content.append(el('p',labels.paymentsUnavailable));return;}
  balance.before(el('p',labels.testPayments));
  const load=async()=>{
   const status=await paymentAPI({action:'status'});
   content.replaceChildren();
   if(!status.connected) {
    content.append(el('p',labels.carrierBalanceDisconnected));
    return;
   }
   showAmounts(status.available,status.pending);
   content.append(el('p',labels[status.transfers?'transfersReady':'transfersBlocked']+' · '+
    labels[status.payouts?'payoutsReady':'payoutsBlocked']));
   if(status.requirements.length) content.append(el('p',status.requirements.join(', ')));
   if(status.disabledReason) content.append(el('p',status.disabledReason));
   action(content,'payoutSchedule',[field('schedule','payoutSchedule',{options:options(['weekly','monthly','manual']),value:status.schedule})],async data=>{
    const schedule=read(data,'schedule');
    const result=await paymentAPI({action:'schedule',schedule,request:requestId('schedule',schedule)});
    if(!result.pending) paymentRequests.delete('schedule');
   });
   if(status.schedule==='manual' && status.payouts && Number.isSafeInteger(status.available) && status.available>0) {
    action(content,'payoutRequest',[euroAmount('amount',.01,status.available/100)],async data=>{
     const amount=inCents(data,'amount');
     const result=await paymentAPI({action:'payout',amount,request:requestId('payout',amount)});
     if(!result.pending) paymentRequests.delete('payout');
    });
   }
   const history=status.history as {amount:number;date:number;status:string;currency:string}[];
   const payouts=el('details');
   payouts.append(el('summary',labels.carrierPayoutHistory));
   content.append(payouts);
   const amounts=(states:string[])=>{
    const totals=new Map<string,number>();
    for(const entry of history) if(states.includes(entry.status) && Number.isSafeInteger(entry.amount)) {
     const currency=entry.currency.toUpperCase();
     totals.set(currency,(totals.get(currency) ?? 0)+entry.amount);
    }
    return [...totals].map(([currency,value])=>bookingMoney(value,currency)).join(' · ');
   };
   const paid=amounts(['paid']);
   const pending=amounts(['pending','in_transit']);
   if(paid) payouts.append(el('p',labels.workPayoutPaid+' · '+paid));
   if(pending) payouts.append(el('p',labels.workPayoutPending+' · '+pending));
   table(payouts,history.map(row=>({...row,amount:bookingMoney(row.amount,row.currency.toUpperCase()),
    status:row.status==='paid'?'carrierPayoutPaid':row.status,created_at:new Date(row.date*1000).toISOString()})),
    [['amount','carrierAmount'],['status','status'],['created_at','date'],['failure','reason']],undefined,true);
  };
  form(panel,[],labels.connectStripe,async()=>{
   const result=await paymentAPI({action:'connect'});
   if(result.url) window.location.assign(result.url);
   else show(labels.operationPending);
  });
  await load().catch(()=>content.replaceChildren(el('p',labels.carrierBalanceError)));
 }

 const cancellationReplyAvailable=(entry:BookingCase,role:string)=>role!==entry.requester_role
  && ['cancellation_pending','cancellation_information','cancellation_review'].includes(entry.state)
  && !(entry.history ?? []).some(log=>['agree','object'].includes(log.action));
 function tripIssue(booking:BookingOrder|undefined,payment:Row|undefined,role:'customer'|'carrier') {
  const request=booking?.cases.find(openCase);
  if(request) {
   const canReply=cancellationReplyAvailable(request,role);
   const information=request.state==='cancellation_information';
   const next=canReply || information ? 'work'+(role==='customer'?'Customer':'Carrier')+'Next'
    : ['cancellation_pending','cancellation_review'].includes(request.state) && !(request.history ?? []).some(log=>['agree','object'].includes(log.action))
     ? request.requester_role==='customer'?'workCarrierNext':'workCustomerNext'
     : 'workManagerNext';
   return {type:'case' as const,state:request.state,reason:request.reason,
    message:information?'tripCancellationInfo':next==='workManagerNext'?'tripCancellationWaiting':'tripCancellationReply',next};
  }
  if(payment?.card_dispute || payment?.delivery_dispute || payment?.review_reason)
   return {type:'review' as const,state:payment.card_dispute?'card_dispute':payment.delivery_dispute?'delivery_dispute':String(payment.review_reason),
    message:'tripPaymentReview',next:'workManagerNext'};
  const state=String(payment?.state ?? booking?.customer_payment_state ?? '');
  if(state==='refund_pending') return {type:'review' as const,state,message:'tripRefundWaiting'};
  if(state==='payment_failed' || state==='checkout_pending') return {type:'resume' as const,state,
   message:state==='payment_failed'?'tripPaymentRetry':'tripPaymentPending',next:'workCustomerNext'};
 }
 function renderTripIssue(parent:HTMLElement,issue:ReturnType<typeof tripIssue>) {
  if(!issue) return;
  const notice=el('div');
  notice.className='trip-issue';
  notice.dataset.tripIssue=issue.type;
  notice.append(el('strong',[text(issue.state),issue.type==='case'?text(issue.reason):null].filter(Boolean).join(' · ')),
   el('p',labels[issue.message]));
  if(issue.next) notice.append(el('p',labels[issue.next]));
  parent.append(notice);
 }
 function markTripPrimary(control:HTMLElement|undefined|null) {
  control?.classList.add('trip-primary','button','primary');
 }

 function canConfirmDelivery(row:Row,booking?:BookingOrder,role:string=page) {
  return ['paid','partially_refunded'].includes(String(row.state)) && Boolean(row.delivered_at) &&
   !row.confirmed_at && !row.card_dispute && !booking?.cases.some(entry=>entry.state!=='cancellation_rejected') &&
   (role==='manager' || (role==='customer' && !row.review_reason));
 }
 function confirmDeliveryAction(parent:HTMLElement,row:Row) {
  return action(parent,'confirmDelivery',page==='manager'?[field('reason','reason',{max:4000})]:[],async data=>{
   await paymentAction(row,'confirm',page==='manager'?read(data,'reason'):null);
  });
 }

 function carrierFinanceFilters(panel:HTMLElement) {
  const save=async(next:typeof finance)=>{
   finance=next;
   try {sessionStorage.setItem(financeStorage,JSON.stringify(finance));} catch {}
   window.history.replaceState(null,'','#payments');
   await refresh();
  };
  const filter=form(panel,[
   field('reference','reference',{optional:true,max:120,value:finance.reference}),
   field('from','financeFrom',{type:'date',optional:true,value:finance.from}),
   field('to','financeTo',{type:'date',optional:true,value:finance.to}),
   field('state','status',{options:options(financeStates),value:finance.state})
  ],labels.search,async data=>{
   await save({reference:read(data,'reference').trim(),from:read(data,'from'),to:read(data,'to'),state:read(data,'state'),page:0});
  });
  filter.className='carrier-finance-filters';
  const from=filter.querySelector<HTMLInputElement>('[name=from]')!;
  const to=filter.querySelector<HTMLInputElement>('[name=to]')!;
  const dates=()=>to.min=from.value;
  from.addEventListener('input',dates);
  dates();
  const reset=el('button',labels.financeReset);
  reset.type='button';
  reset.className='button secondary';
  reset.disabled=!filtersActive() && finance.page===0;
  reset.addEventListener('click',()=>void save({...financeDefaults}));
  filter.append(reset);
  if(filtersActive()) panel.append(el('p',labels.financeActive+' · '+[
   finance.reference && labels.reference+' '+finance.reference,
   finance.from && labels.financeFrom+' '+finance.from,
   finance.to && labels.financeTo+' '+finance.to,
   finance.state!=='all' && text(finance.state)
  ].filter(Boolean).join(' · ')));
  return (target:HTMLElement)=>{
   if(!financeMore && !finance.page) return;
   const pager=el('div');
   pager.className='dashboard-pager';
   for(const [key,delta,disabled] of [['dashboardPreviousPage',-1,!finance.page],['dashboardNextPage',1,!financeMore]] as const) {
    const button=el('button',labels[key]);
    button.type='button';
    button.className='button secondary';
    button.disabled=disabled || financeError;
    button.onclick=()=>void save({...finance,page:finance.page+delta});
    pager.append(button);
   }
   pager.append(el('p',labels.dashboardPage+' '+String(finance.page+1)));
   target.append(pager);
  };
 }

 function downloadTransportInvoice(parent:HTMLElement,payment:Row[string]) {
  form(parent,[],labels.invoiceDownload,async()=>{
   const encoded=await rpc(page==='carrier' && !financeLegacy?'carrier_workspace_invoice':'v8_transport_invoice',{p_payment:payment,p_content:null}) as string|null;
   if(!encoded) {show(labels.empty);return;}
   download('transport-invoice-'+payment+'.pdf',Uint8Array.from(atob(encoded),value=>value.charCodeAt(0)),'application/pdf');
  });
 }

 async function carrierTransactionTable(panel:HTMLElement,references:Map<Row[string],Row[string]>,inquiryStates:Map<Row[string],Row[string]>) {
  panel.querySelector('h2')!.textContent=labels.carrierTransactions;
  const pager=carrierFinanceFilters(panel);
  panel.append(el('p',labels.carrierAmountNote));
  const payments=paymentRows.map(row=>{
   const inquiry=bookingOrders.find(order=>order.inquiry_id===row.inquiry_id && order.party==='carrier');
   const reference=row.transport_reference ?? references.get(row.inquiry_id);
   const route=inquiry?.origin && inquiry.destination ? inquiry.origin+' → '+inquiry.destination : null;
   const title=route || (reference ? shortWorkspaceReference(String(reference)) : labels.paymentEntry);
   const status=[text(String(row.state))];
   if((inquiry?.status ?? row.transport_state ?? inquiryStates.get(row.inquiry_id))==='cancelled') status.push(labels.cancelled);
   if(row.settled_at && row.state==='paid') status.push(labels.carrierTransferRecorded);
   if(typeof row.refunded_minor==='number' && row.refunded_minor>0)
    status.push(labels.refund+' '+bookingMoney(row.refunded_minor,row.currency));
   return {...row,title,reference,statusLabel:status.join(' · '),
    transportHref:inquiry ? '#booking-'+inquiry.order_id : (carrierInquiryLinks.get(row.inquiry_id) ?? null),
    transactionAmount:bookingMoney(row.gross_minor,row.currency),
    commission:typeof row.commission_minor==='number' ? bookingMoney(row.commission_minor,row.currency) : labels.carrierBalanceMissing,
    availableForPayout:labels.carrierBalanceMissing} as Row;
  });
  const visible=payments.filter(row=>financePageIds.has(row.id));
  if(financeError) panel.append(el('p',labels.financeLoadError));
  else if(!visible.length) panel.append(el('p',labels[filtersActive()?'financeNoMatches':'carrierTransactionsEmpty']));
  else table(panel,visible,[['title','carrierTransport'],['created_at','carrierTransactionDate'],
   ['transactionAmount','carrierAmount'],['commission','feeAmount'],['availableForPayout','carrierAvailable'],['statusLabel','status']],
   (target,row)=>link(target,'#payment-'+row.id,'details'),true,{
    title:(value,row)=>{
     const cell=el('div');
     if(typeof row.transportHref==='string') {
      const anchor=el('a',value);
      anchor.href=row.transportHref;
      cell.append(anchor);
     } else cell.append(el('span',value));
     if(row.reference) cell.append(workspaceReference(labels.workspaceTransportRef,String(row.reference)));
     return cell;
    }
   });
  pager(panel);
  let issued:Row[]|null=[];
  const delivered=paymentRows.filter(row=>row.delivered_at).map(row=>String(row.id));
  if(delivered.length) {
   const result=await client.from('payment_activity').select('payment_id,created_at').eq('event','transport_invoice')
    .in('payment_id',delivered).order('created_at',{ascending:false});
   issued=result.error ? null : (result.data ?? []) as Row[];
  }
  const known=issued && new Set(issued.map(row=>row.payment_id));
  const documents=body.querySelector<HTMLElement>('#carrierDocuments') ?? section('carrierDocuments');
  if(!issued?.length) documents.append(el('p',issued?labels.carrierDocumentsEmpty:labels.carrierDocsUnavailable));
  for(const record of issued ?? []) {
   const row=payments.find(entry=>entry.id===record.payment_id);
   if(!row) continue;
   const documentEntry=el('div');
   documentEntry.className='carrier-document-entry';
   documentEntry.append(el('h3',String(row.title)));
   if(row.reference) documentEntry.append(workspaceReference(labels.workspaceTransportRef,String(row.reference)));
   documentEntry.append(workspaceReference(labels.paymentIdentifier,String(row.id)),el('p',cell('created_at',record.created_at)));
   downloadTransportInvoice(documentEntry,row.id);
   documents.append(documentEntry);
  }
  return known;
 }

 function renderPaymentCard(target:HTMLElement,row:Row,references:Map<Row[string],Row[string]>,issued?:Set<Row[string]>) {
   const item=el('details');
   item.id='payment-'+row.id;
   item.className='payment-card';
   const summary=el('summary');
   const headline=el('span');
   headline.className='payment-card-headline';
   const reference=references.get(row.inquiry_id);
   headline.append(el('span',reference ? labels.workspaceTransportRef+' · '+shortWorkspaceReference(String(reference)) : labels.paymentEntry),
    el('strong',bookingMoney(row.gross_minor,row.currency)));
   const state=el('span',text(String(row.state)));
   state.className='payment-card-state';
   headline.append(state);
   summary.append(headline);
   const identifiers=el('div');
   identifiers.className='payment-card-id';
   if(reference) identifiers.append(workspaceReference(labels.workspaceTransportRef,String(reference)));
   identifiers.append(workspaceReference(labels.paymentIdentifier,String(row.id)));
   item.append(summary,identifiers);
   target.append(item);
   if(page==='manager' && row.commission_minor!==null) {
    const gross=Number(row.gross_minor);
    const remaining=gross-Number(row.refunded_minor);
    const beforeExpenses=remaining-Number(row.commission_minor);
    const terms=row.terms as unknown as {stripe_fee_payer:string};
    const expenses=terms.stripe_fee_payer==='carrier' ? Math.min(Math.max(0,beforeExpenses),
     Math.round(remaining*Number(row.processor_fee_minor)/gross)) : 0;
    const net=Math.max(0,beforeExpenses-expenses);
    item.append(el('p',[
     row.rate+' %',labels.feeAmount+' '+asMoney(row.commission_minor),labels.feeNet+' '+asMoney(net),
     text(row.settled_at?'commission_settled':'commissionWaiting')
    ].join(' · ')));
   }
   if(Number(row.refunded_minor)>0) item.append(el('p',labels.refund+' '+asMoney(row.refunded_minor)));
   if(page==='manager' && ['delivery_dispute','cancellation_requested'].includes(String(row.review_reason))
    && ['paid','partially_refunded'].includes(String(row.state)) && !row.card_dispute)
    action(item,'dismissPaymentReview',[field('reason','reason',{max:4000})],async data=>{
     await paymentAction(row,'dismiss',read(data,'reason'));
    });
   if(row.review_reason) item.append(el('p',text(String(row.review_reason))));
   if(row.card_dispute) item.append(el('p',labels.card_dispute));
   if(page==='manager' && ['checkout_pending','payment_failed'].includes(String(row.state)) && !row.review_reason)
    action(item,'paymentCancel',[field('reason','reason',{max:4000})],async data=>{
     await paymentAction(row,'cancel',read(data,'reason'));
    });
   if(page==='customer' && ['checkout_pending','payment_failed'].includes(String(row.state)) && !row.review_reason) {
    form(item,[],labels.resumePayment,async()=>checkout(String(row.kind),row.quote_id ? String(row.quote_id) : null,undefined,String(row.id)));
    action(item,'paymentCancel',[],async()=>{await paymentAction(row,'cancel');});
   }
   if(['paid','partially_refunded'].includes(String(row.state))) {
    const booking=bookingOrders.find(entry=>entry.inquiry_id===row.inquiry_id);
    if(page==='customer' && !row.confirmed_at && row.state==='paid') {
     if(booking) bookingLink(item,booking.order_id);
     else action(item,'paymentCancel',[],async()=>{await paymentAction(row,'cancel');});
    }
    if(page!=='manager' && !row.confirmed_at && !row.delivery_dispute)
     action(item,'paymentDispute',[field('reason','reason',{max:4000})],async data=>{await paymentAction(row,'dispute',read(data,'reason'));});
    if(canConfirmDelivery(row,booking)) confirmDeliveryAction(item,row);
    if(page==='manager' && !row.card_dispute) {
     const remainder=Number(row.gross_minor)-Number(row.refunded_minor);
     const terms=row.terms as unknown as {cancellation_fee_bps:number};
     const fee=row.review_reason==='cancellation_requested' ? Math.round(Number(row.gross_minor)*terms.cancellation_fee_bps/10000) : 0;
     const refund=euroAmount('amount',.01,remainder/100);
     refund.value=String(Math.max(0,remainder-fee)/100);
     action(item,'paymentRefund',[refund,field('reason','reason',{max:4000})],async data=>{
      await paymentAction(row,'refund',read(data,'reason'),inCents(data,'amount'));
     });
    }
   }
   if(page!=='carrier') {
    const details=el('div');
    item.append(details);
    const load=async()=>{
     const record=await rpc('v8_payment_details',{p_payment:row.id}) as {
      receipt?:string;operations?:Row[];decisions?:Row[]
     } | null;
     details.replaceChildren();
     if(record?.receipt && new URL(record.receipt).origin==='https://pay.stripe.com') {
      const receipt=link(details,record.receipt,'paymentReceipt');
      receipt.rel='noopener noreferrer';
     }
     if(record?.decisions?.length) table(details,record.decisions,[['event','status'],['reason','reason'],['created_at','date']]);
     if(record?.operations?.length) table(details,record.operations,[['kind','update'],['status','status'],['error','reason']],(cell,op)=>{
      if(op.error && op.status==='running') action(cell,'retryPayment',[field('reason','reason',{max:4000})],async data=>{
       await rpc('v8_retry_payment_operation',{p_operation:op.id,p_reason:read(data,'reason')});
      });
     });
    };
    item.addEventListener('toggle',()=>{if(item.open) void load().catch(()=>details.replaceChildren(el('p',labels.error)));});
   }
   if(page==='carrier' ? row.delivered_at : row.confirmed_at || row.delivered_at) {
    const documents=el('div');
    item.append(documents);
    if(page!=='carrier') downloadTransportInvoice(documents,row.id);
    if(page==='carrier' && issued && !issued.has(row.id)) {
     const upload=form(documents,[],labels.invoiceUpload,async data=>{
      const file=data.get('invoice');
      if(!(file instanceof File)) throw new Error(labels.error);
      await rpc(financeLegacy?'v8_transport_invoice':'carrier_workspace_invoice',{p_payment:row.id,p_content:await encodePdf(file)});
      upload.reset();
     });
     const attachment=el('input');
     attachment.type='file';
     attachment.name='invoice';
     attachment.accept='application/pdf';
     attachment.required=true;
     const label=el('label',labels.invoiceUpload);
     label.append(attachment);
     upload.prepend(label);
    }
   }
   return item;
 }

 async function paymentsPanel() {
  const panel=section('payments');
  if(page==='carrier') body.querySelector('#payoutActivity')?.after(panel);
  if(page!=='carrier') panel.append(el('p',labels.testPayments));
  const references=new Map<Row[string],Row[string]>(bookingOrders.map(order=>[order.inquiry_id,order.reference]));
  for(const row of paymentRows) if(row.transport_reference) references.set(row.inquiry_id,row.transport_reference);
  const missingIds=[...new Set(paymentRows.filter(row=>!references.get(row.inquiry_id)).map(row=>String(row.inquiry_id)))];
  const inquiries=await relatedRows('transport_inquiries','id,reference,status','id',missingIds).catch(()=>[]);
  for(const {id,reference} of inquiries) references.set(id,reference);
  const inquiryStates=new Map(inquiries.map(row=>[row.id,row.status]));
  const issued=page==='carrier' ? await carrierTransactionTable(panel,references,inquiryStates) : undefined;
  for(const row of paymentRows) renderPaymentCard(panel,row,references,issued ?? undefined);
  if(page==='manager') {
   const payouts=await rpc('v8_admin_payouts',{}) as Row[];
   table(section('payoutActivity'),payouts.map(row=>({...row,amount_minor:asMoney(row.amount_minor)})),
    [['partner_id','partner'],['amount_minor','amount'],['state','status'],['failure','reason'],['created_at','date']]);
  }
  if(page!=='customer') {
   const monthly=section('monthlyStatement');
   const month=new Date().toISOString().slice(0,7);
   const statement=el('div');
   form(monthly,[field('month','monthlyStatement',{type:'month',value:month})],labels.exportStatement,async data=>{
    const monthKey=read(data,'month');
    const entries:Row[]=[];
    for(let first=0;;first+=100) {
     let query=client.rpc('v8_monthly_statement',{p_month:monthKey+'-01'});
     if(page==='carrier') query=query.eq('partner_id',userId);
     const batch=unwrap(await query.range(first,first+99)) as Row[];
     entries.push(...batch);
     if(batch.length<100) break;
    }
    statement.replaceChildren();
    table(statement,entries.map(row=>({...row,gross_minor:asMoney(row.gross_minor),fee_minor:asMoney(row.fee_minor),
     net_minor:asMoney(row.net_minor),refunded_minor:asMoney(row.refunded_minor)})),[
     ['payment_id','reference'],['gross_minor','feeBase'],['fee_minor','feeAmount'],['net_minor','feeNet'],
     ['refunded_minor','refund'],['settlement','status']
    ],(cell,row)=>{
     if(document.getElementById('payment-'+row.payment_id)) link(cell,'#payment-'+row.payment_id,'details');
    });
    const keys=['payment_id','partner_id','currency','gross_minor','rate','fee_minor','vat_minor','expenses_minor','net_minor','refunded_minor','settlement','commission_draft','transport_invoice'];
    download('dz-transport-'+monthKey+'.csv',[keys.join(','),...entries.map(row=>keys.map(key=>csvCell(row[key])).join(','))].join('\r\n'),
     'text/csv;charset=utf-8');
   });
   monthly.append(statement);
  }
  const notices=page==='carrier' ? await relatedRows('payment_activity','payment_id,event,created_at','payment_id',paymentRows.map(row=>String(row.id)))
   : await rows('payment_activity','payment_id,event,created_at');
  const paymentReferences=new Map(paymentRows.map(payment=>[payment.id,references.get(payment.inquiry_id)]));
  table(section('paymentAlerts'),notices.map(note=>({...note,payment_reference:paymentReferences.get(note.payment_id) ?? note.payment_id})),
   [['payment_reference','reference'],['event','notifications'],['created_at','date']],undefined,true);
 }

 function bookingMoney(minor:Row[string],currency:Row[string]) {
  return new Intl.NumberFormat(document.documentElement.lang,{style:'currency',currency:String(currency)}).format(Number(minor)/100);
 }
 function showBookingTerms(parent:HTMLElement,offer:Row,compact=false) {
  const list=el('dl');
  const details=[
   ...(compact?[]:[['bookingSeller',String(offer.carrier)],['bookingTotal',bookingMoney(offer.amount_minor,offer.currency)]]),
   ['vat',descriptionText(offer.vat)],['buyerFee',priceText({...offer,amount_minor:0})],
   ...(compact?[]:[['pickupPoint',String(offer.origin)],['deliveryPoint',String(offer.destination)],['bookingSchedule',String(offer.schedule)]]),
   ['bookingTerms',descriptionText(offer.conditions)],...(compact?[]:[['valid',String(offer.valid_until)]])
  ];
  for(const [key,value] of details) list.append(el('dt',text(key)),el('dd',value));
  parent.append(list,el('p',labels.bookingContract));
 }
 function bookingTimeline(parent:HTMLElement,order:BookingOrder,history:Row[]) {
  const progress=el('div');
  progress.className='booking-progress';
  progress.append(el('h3',labels.bookingTimeline));
  const milestones=['customer_accepted','carrier_assigned','scheduled','picked_up','in_transit','delivered','completed'];
  const current=milestones.indexOf(order.status);
  const timeline=el('ol');
  timeline.className='booking-timeline';
  timeline.setAttribute('aria-label',labels.bookingTimeline);
  for(const [index,stage] of (current<0?[order.status]:milestones).entries()) {
   const item=el('li',text(stage));
   const observed=history.find(entry=>entry.status===stage)?.created_at;
   if(observed) {
    const when=el('time',cell('created_at',observed));
    when.dateTime=String(observed);
    item.append(when);
   }
   if(current<0 || index===current) item.setAttribute('aria-current','step');
   else if(index<current) item.dataset.passed='';
   timeline.append(item);
  }
  progress.append(timeline);
  if(order.accepted_at) progress.append(el('p',labels.bookingRecordedAt+' · '+cell('created_at',order.accepted_at)));
  parent.append(progress);
 }

 async function bookingCasesPanel(displayOrders=bookingOrders,requestWorkspace=false) {
  if(!displayOrders.length) return;
  const panel=section('bookingCases');
  const [delivery,history]=await Promise.all([
   client.rpc('delivery_order_state',{p_order_ids:displayOrders.map(order=>order.order_id)}),
   relatedRows('transport_status_history','inquiry_id,status,created_at','inquiry_id',displayOrders.map(order=>order.inquiry_id))
  ]);
  const deliveryStates=Array.isArray(delivery.data) ? new Map((delivery.data as Row[]).map(row=>[row.order_id,row])) : new Map();
  const reasons=['changed_terms','unable','unreachable','mutual','other'];
  const partyName=(party:string)=>text(party==='customer'?'bookingBuyer':party==='carrier'?'bookingCarrier':party);
  const detail=(optional=false)=>field('detail','description',{type:'textarea',max:1000,optional});
  for(const order of displayOrders) {
   const item=el('details');
   item.id='booking-'+order.order_id;
   const route=order.origin+' → '+order.destination;
   const active=order.cases.find(openCase);
   item.className='booking-card';
   item.append(el('summary',[route,order.reference,text(order.status)].join(' · ')));
   bookingTimeline(item,order,history.filter(entry=>entry.inquiry_id===order.inquiry_id));
   if(order.cases.length) {
    const caseStatus=el('p',labels.bookingCaseStatus+' · '+text((active ?? order.cases[0]).state));
    caseStatus.className='notice';
    item.append(caseStatus);
   }
   const next=el('div');
   next.className='booking-next';
   next.append(el('h3',labels.bookingNextAction));
   item.append(next);
   const payment=paymentRows.find(row=>row.inquiry_id===order.inquiry_id && canConfirmDelivery(row,order));
   if(payment && !requestWorkspace) confirmDeliveryAction(next,payment);
   if(order.agreement) showBookingTerms(item,order.agreement);
   if(order.customer_payment_state) {
    item.append(el('p',labels.customerPaymentState+' · '+text(order.customer_payment_state)+
     (order.refunded_minor ? ' · '+bookingMoney(order.refunded_minor,'EUR') : '')));
   }
   const fulfillment=deliveryStates.get(order.order_id);
   if(fulfillment?.has_proof) form(item,[],labels.downloadDeliveryProof,async()=>{
    const encoded=await rpc('download_delivery_proof',{p_order:order.order_id}) as string|null;
    if(!encoded) throw new Error(labels.error);
    download('delivery-'+order.order_id+'.pdf',Uint8Array.from(atob(encoded),value=>value.charCodeAt(0)),'application/pdf');
   });
   else if(fulfillment && order.party==='carrier' && ['in_transit','delivered','completed'].includes(order.status)) {
    const fileFeedback=el('p');
    fileFeedback.setAttribute('role','status');
    const upload=form(next,[],labels.uploadDeliveryProof,async data=>{
     fileFeedback.textContent='';
     const file=data.get('deliveryProof');
     if(!(file instanceof File)) throw new Error(labels.error);
     let document=file;
     let encoded:string;
     try {
      if(file.type!=='application/pdf') document=await deliveryPhotoToPdf(file);
      encoded=await encodePdf(document);
     } catch {
      fileFeedback.textContent=labels.deliveryEvidencePhotoError;
      return;
     }
     await rpc('upload_delivery_proof',{p_order:order.order_id,p_document:encoded});
     await refresh();
    });
    upload.classList.add('delivery-evidence-form');
    const label=el('label',labels.deliveryEvidenceFile);
    const help=el('p',labels.deliveryEvidenceFormats);
    help.id='delivery-evidence-form-'+order.order_id;
    const file=el('input');
    file.type='file';
    file.name='deliveryProof';
    file.accept='application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp';
    file.required=true;
    file.setAttribute('aria-describedby',help.id);
    label.append(file);
    file.addEventListener('change',()=>{fileFeedback.textContent='';});
    upload.prepend(label,help,fileFeedback);
   }
   if(fulfillment?.rating) item.append(el('p',labels.carrierRating+' · '+fulfillment.rating+'/5'));
   else if(fulfillment && order.party==='customer' && order.status==='completed') {
    action(payment?item:next,'submitCarrierRating',[field('rating','carrierRating',{options:[1,2,3,4,5].map(value=>[String(value),value+'/5'])})],async data=>{
     await rpc('rate_completed_carrier',{p_order:order.order_id,p_rating:Number(read(data,'rating'))});
    });
   }
   if(next.childElementCount===1) {
    const assignment='assignment-'+order.order_id;
    const pendingPayment=order.party==='customer' && !active && paymentRows.find(row=>row.inquiry_id===order.inquiry_id &&
     ['checkout_pending','payment_failed'].includes(String(row.state)) && !row.review_reason);
    if(pendingPayment) link(next,'#payment-'+pendingPayment.id,'resumePayment').className='button secondary';
    else if(order.party==='carrier' && !active && partnerSteps[order.status] && document.getElementById(assignment))
     link(next,'#'+assignment,'nextTransportStatus').className='button secondary';
    else next.remove();
   }
   if(order.transfer_review && order.cases.length) item.append(el('p',labels.bookingTransferReview));
   if(order.party!=='admin' && order.status!=='cancelled' && !active && !order.cases.some(entry=>entry.state==='cancellation_approved')) {
    item.append(el('p',labels.bookingCaseHelp));
    action(item,'requestCancellation',[field('reason','reason',{options:options(reasons)}),detail(true)],async data=>{
     await rpc('request_booking_cancellation',{p_order:order.order_id,p_reason:read(data,'reason'),p_detail:read(data,'detail')});
    });
   }
   for(const entry of order.cases) {
    const record=el('div');
    if(requestWorkspace && entry===(active ?? order.cases[0])) {
     record.id='trip-cancellation';
     record.tabIndex=-1;
    }
    record.append(el('h3',text(entry.state)),el('p',[
     partyName(entry.requester_role),text(entry.reason),text(entry.transport_status),cell('created_at',entry.created_at)
    ].join(' · ')));
    if(entry.description) record.append(el('p',entry.description));
    if(entry.responsible) record.append(el('p',labels.bookingCause+' · '+partyName(entry.responsible)));
    const history=el('ul');
    for(const log of entry.history) history.append(el('li',[
     cell('created_at',log.created_at),text(log.action),log.detail
    ].filter(Boolean).join(' · ')));
    record.append(history);
    const change=(key:string,command:string,fields:Field[])=>action(record,key,fields,async data=>{
     await rpc('update_booking_cancellation',{p_case:entry.id,p_action:command,p_detail:read(data,'detail'),
      p_responsible:read(data,'cause')||null});
    });
    if(openCase(entry)) {
     const canReply=cancellationReplyAvailable(entry,order.party);
     const nextParty=entry.state==='cancellation_information'
      ? labels.requestCaseInformation
      : ['cancellation_pending','cancellation_review'].includes(entry.state) && !entry.history.some(log=>['agree','object'].includes(log.action))
       ? labels[entry.requester_role==='customer'?'workCarrierNext':'workCustomerNext']
       : labels.workManagerNext;
     record.prepend(el('p',nextParty));
     if(order.party==='admin') {
      change('request_info','request_info',[detail()]);
      change('internal_note','internal_note',[detail()]);
      change('cancellationApprove','approve',[
       field('cause','bookingCause',{options:['customer','carrier','mutual','disputed'].map(value=>[value,partyName(value)])}),detail()
      ]);
      change('cancellationReject','reject',[detail()]);
     } else {
      if(entry.state==='cancellation_information') change('supply','supply',[detail()]);
      if(canReply) {
       change('agree','agree',[detail(true)]);
       change('object','object',[detail()]);
      }
     }
    }
    if(entry.claim) {
     const claim=entry.claim;
     record.append(el('p',[text(claim.state),bookingMoney(claim.amount_minor,claim.currency),claim.request_reason].join(' · ')));
     if(claim.decision_reason) record.append(el('p',claim.decision_reason));
     if(claim.adjustment) record.append(el('p',text(claim.adjustment)));
     if(order.party==='admin' && claim.state==='commission_pending') {
      for(const approve of [true,false]) {
       if(!approve && entry.responsible==='customer') continue;
       const exception=approve && entry.responsible==='carrier';
       action(record,approve?'commissionApprove':'commissionReject',[
        detail(),...(exception?[field('exception','commissionException',{type:'checkbox'})]:[])
       ],async data=>{
        await rpc('decide_booking_commission',{p_claim:claim.id,p_approve:approve,p_exception:exception && data.has('exception'),
         p_reason:read(data,'detail')});
       });
      }
     }
    } else if(order.party==='carrier' && entry.state==='cancellation_approved') {
     record.append(el('p',labels.commissionHelp));
     if(order.commission_deadline) {
      record.append(el('p',labels.commissionDeadline+' · '+cell('created_at',order.commission_deadline)));
      if(Date.parse(order.commission_deadline)>Date.now()) action(record,'requestCommission',[detail()],async data=>{
       await rpc('request_booking_commission',{p_case:entry.id,p_reason:read(data,'detail')});
      });
     }
    }
    item.append(record);
   }
   panel.append(item);
  }
  const target=document.getElementById(window.location.hash.slice(1));
  if(target instanceof HTMLDetailsElement) target.open=true;
 }

 async function requestPhoto(file:File) {
  if(file.size>8000000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error(labels.error);
  const image=await createImageBitmap(file);
  const canvas=el('canvas');
  try {
   const factor=Math.min(1,900/Math.max(image.width,image.height));
   canvas.width=Math.max(1,Math.round(image.width*factor));
   canvas.height=Math.max(1,Math.round(image.height*factor));
   const context=canvas.getContext('2d');
   if(!context) throw Error(labels.error);
   context.fillStyle='#fff';
   context.fillRect(0,0,canvas.width,canvas.height);
   context.drawImage(image,0,0,canvas.width,canvas.height);
   const jpeg=canvas.toDataURL('image/jpeg',0.75).split(',')[1];
   if(!jpeg || jpeg.length>300000) throw Error(labels.error);
   return jpeg;
  } finally {image.close();}
 }

 function requestDetailLink(parent:HTMLElement,inquiryId:Row[string],reference?:Row[string]) {
  if(typeof reference==='string' && recordUuid(reference)) {
   link(parent,requestPageHref(loadUrl,reference),'requestDetails');
   return;
  }
  const request=requestLinks.find(entry=>entry.inquiry_id===inquiryId);
  if(request) link(parent,loadUrl+'?id='+request.load_id,'requestDetails');
 }

 const requestOpen=(status:Row[string])=>['new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent'].includes(String(status));
 function carryOfferHash(url:URL) {
  const hash=window.location.hash.slice(1);
  if(hash.startsWith('offer-') && recordUuid(hash.slice(6))) url.searchParams.set('offer',hash.slice(6));
  const target=requestWorkspaceTarget(hash);
  if(target) url.searchParams.set('target',target);
 }
 function appendRequestStatus(panel:HTMLElement,state:Row[string]) {
  const status=el('p',text(String(state)));
  status.className='transport-status';
  status.dataset.tone=statusTone(String(state));
  panel.append(status);
 }
 function focusRequestTarget() {
  const hash=window.location.hash.slice(1);
  const target=document.getElementById(hash);
  const offerTarget=hash.startsWith('offer-') && recordUuid(hash.slice(6));
  (target ?? (offerTarget?document.getElementById('request-offers'):hash==='trip-cancellation'?document.getElementById('requestDetails'):null))?.scrollIntoView({block:'start'});
  if((offerTarget || hash==='trip-cancellation') && target instanceof HTMLElement) target.focus({preventScroll:true});
 }

 function appendRevisionHistory(panel:HTMLElement,revision:InquiryRevision) {
  const latest=revision.latest;
  if(!latest) return;
  panel.append(el('p',labels['revisionState_'+latest.state]));
  if(latest.fields?.length) panel.append(el('p',latest.fields.map(key=>labels['revisionField_'+key]).filter(Boolean).join(' · ')));
  if((revision.history?.length ?? 0)>1) {
   const history=el('details');
   history.append(el('summary',labels.history));
   const list=el('ul');
   for(const event of revision.history ?? []) list.append(el('li',
    labels['revisionState_'+event.state]+' · '+cell('created_at',event.decided_at ?? event.submitted_at ?? event.created_at)));
   history.append(list);
   panel.append(history);
  }
 }

 function repeatInquiryLink(parent:HTMLElement,inquiryId:string,primary=false) {
  if(!inquiryUrl || !recordUuid(inquiryId)) return;
  const destination=new URL(inquiryUrl,window.location.origin);
  destination.searchParams.set('repeat',inquiryId);
  link(parent,destination.href,'repeatInquiry').className=primary?'button primary':'button secondary';
 }

 async function ownerRevision(parent:HTMLElement,inquiryId:string) {
  if(!recordUuid(inquiryId)) return null;
  const {data,error}=await client.rpc('transport_inquiry_revision',{p_inquiry:inquiryId});
  const revision=data as InquiryRevision|null;
  if(error || !revision || (!revision.can_edit && !revision.latest)) return null;
  const panel=el('section');
  panel.className='transport-card';
  panel.id='inquiry-revision';
  panel.append(el('h3',labels.inquiryRevision));
  appendRevisionHistory(panel,revision);
  for(const text of [revision.latest?.request_note,revision.latest?.decision_note]) if(text) panel.append(el('p',text));
  if(revision.can_edit && inquiryUrl) {
   const destination=new URL(inquiryUrl,window.location.origin);
   destination.searchParams.set('revision',inquiryId);
   link(panel,destination.href,'inquiryRevisionEdit').className='button secondary';
  }
  const paused=revision.latest?.state==='submitted';
  if(paused) panel.append(el('p',labels.inquiryRevisionPaused));
  parent.append(panel);
  return revision.latest?.state ?? null;
 }

 function routeDistanceBadge() {
  const badge=el('p');
  badge.className='route-distance';
  badge.hidden=true;
  badge.setAttribute('role','status');
  return badge;
 }

 function listingStops(load:Row) {
  return [
   {town:placeName(String(load.pickup_place ?? '')) ?? String(load.pickup_city ?? ''),
    postal:String(load.pickup_postal ?? ''),country:String(load.origin_country ?? '')},
   {town:placeName(String(load.delivery_place ?? '')) ?? String(load.delivery_city ?? ''),
    postal:String(load.delivery_postal ?? ''),country:String(load.destination_country ?? '')}
  ];
 }

 function mountWorkspaceDistance(nodes:HTMLElement[],stops:{town:string;postal:string;country:string}[],preview?:RoutePreview) {
  const distance=showRouteDistance(nodes,labels,preview);
  const directory=countryDirectoryLoader(asset('inquiry-directory/'),update);
  function update() {
   const entries=stops.map(stop=>stop.town ? directory(stop.country) : []);
   if(entries.some(entry=>entry===undefined)) return;
   const [start,end]=stops.map((stop,index)=>
    inquiryDirectoryPoint(entries[index] ?? [],stop) ?? approximateTown(stop.country,stop.town));
   distance(start,end,true);
  }
  update();
 }

 function roadMapPanel() {
  const panel=el('details');
  panel.className='load-detail-map';
  const map=el('canvas');
  map.width=800;
  map.height=460;
  map.className='marketplace-map';
  map.setAttribute('role','img');
  map.setAttribute('aria-label',labels.loadRouteMap);
  map.hidden=true;
  const note=el('p',labels.roadRoutePending);
  panel.append(el('summary',labels.loadRouteMap),map,note);
  const preview:RoutePreview=(start,end,path,unavailable)=>{
   map.hidden=!drawInquiryMap(map,start,end,path ?? null);
   map.dataset.routeGeometry=path ? 'road' : 'points';
   note.textContent=path ? labels.roadRouteShown : unavailable ? labels.roadRouteMissing : labels.roadRoutePending;
  };
  return {panel,preview};
 }

 async function requestByReference(reference:string) {
  const request=await rpc('transport_request_page',{p_reference:reference}) as Row|null;
  if(!request) {
   show(labels.loadUnavailable);
   if(!userId && loginUrl) {
    const url=new URL(loginUrl,window.location.origin);
    url.searchParams.set('request',reference);
    carryOfferHash(url);
    if(window.location.hash==='#request-offers') url.searchParams.set('section','offers');
    link(body,url.href,'login');
   }
   if(claimUrl) link(body,claimUrl+'?resend=1','claimResend');
   return;
  }
  if(!request.role && request.load_id) {await requestDetails(String(request.load_id));return;}
  const panel=section('requestDetails');
  panel.classList.add('transport-workspace','request-record');
  const state=String(request.state);
  const closed=['cancelled','completed','offerExpired','offerClosed'].includes(state);
  const canRepeat=request.role==='customer' && ['cancelled','completed'].includes(state) && Boolean(inquiryUrl) && recordUuid(request.id);
  const summary=el('header');
  summary.className='transport-workspace-header';
  const heading=el('h1');
  panel.querySelector('h2')?.remove();
  const route=routeDistanceEnabled && !request.load_id
   ? (await client.from('transport_inquiries').select('origin,destination').eq('id',request.id).maybeSingle()).data : null;
  const stops=route ? [readManagerStop(route.origin),readManagerStop(route.destination)] : [];
  heading.textContent=(stops.length===2 && stops.every(stop=>stop.country)
   ? stops.map(stop=>stop.town) : [request.origin,request.destination]).join(' → ');
  panel.prepend(summary);
  const title=el('div');
  title.className='request-record-title';
  title.append(heading);
  appendRequestStatus(title,request.state);
  summary.append(title,workspaceReference(labels.reference,String(request.receipt_reference ?? request.reference)));
  const headerDistance=routeDistanceEnabled ? routeDistanceBadge() : undefined;
  if(headerDistance) {
   summary.append(headerDistance);
   if(!request.load_id && stops.length===2) {
    const {panel:mapPanel,preview}=roadMapPanel();
    panel.append(mapPanel);
    mountWorkspaceDistance([headerDistance],stops,preview);
   }
  }
  const dates=el('dl');
  dates.className='request-record-dates';
  for(const [field,key] of [[request.agreed_schedule,'schedule'],[request.pickup_date,'requestPickupDate'],[request.delivery_date,'requestDeliveryDate']]) {
   if(!field) continue;
   const entry=el('div');
   const date=String(field);
   const displayed=key!=='schedule' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(date)) : date;
   entry.append(el('dt',labels[String(key)]),el('dd',displayed));
   dates.append(entry);
  }
  if(dates.childElementCount) summary.append(dates);
  if(request.description) {
   const cargo=el('section');
   cargo.className='request-record-cargo';
   cargo.append(el('h3',labels.requestCargoDescription),el('p',String(request.description)));
   panel.append(cargo);
  }
  const revisionState=request.role==='customer' ? await ownerRevision(panel,String(request.id)) : null;
  const revisionPaused=revisionState==='submitted';
  let journeyStatus:HTMLElement|undefined;
  if(request.role==='customer' && !request.order_id && requestOpen(request.state)) {
   const status=revisionState==='requested'?'requestDetailsNeededStatus'
    :revisionPaused?'revisionState_submitted':request.state==='awaiting_carrier_offer' && request.load_id?'requestPublishedStatus'
     :['new_inquiry','under_review'].includes(String(request.state))?'requestReviewStatus':null;
   if(status) {
    journeyStatus=el('p',labels[status]);
    journeyStatus.className='customer-journey-status';
    summary.querySelector('.transport-status')?.replaceWith(journeyStatus);
   }
  }
  const home=request.role==='customer'?customerUrl:request.role==='carrier'?carrierUrl:managerUrl;
  const actions=el('div');
  actions.className='actions';
  summary.append(actions);
  const primary=(href:string,label:string)=>{
   const anchor=link(actions,href,label);
   anchor.className='button primary';
   return anchor;
  };
  let compare:HTMLAnchorElement|undefined;
  if(home) {
   const order=request.order_id;
   const record='#request-'+request.id;
   let currentBooking:BookingOrder|undefined;
   if(order) {
    const orderCases=await rpc('booking_order_cases',{}) as BookingOrder[];
    const booking=orderCases.find(entry=>entry.order_id===order);
    if(booking) {
     currentBooking=booking;
     if(paymentsEnabled) paymentRows=await relatedRows('transport_payments',paymentColumns,'inquiry_id',[String(request.id)]);
     await bookingCasesPanel([booking],true);
     const bookingCard=document.getElementById('booking-'+order);
     if(bookingCard instanceof HTMLDetailsElement) bookingCard.open=true;
    }
   } else {
    const history=await relatedRows('transport_status_history','inquiry_id,status,created_at','inquiry_id',[String(request.id)]);
    if(history.length) {
     const progress=section('bookingTimeline');
     progress.classList.add('request-record-section');
     progress.querySelector('h2')!.textContent=labels.requestRecordedHistory;
     const timeline=el('ol');
     timeline.className='request-record-history';
     for(const event of [...history].reverse()) {
      const row=el('li');
      const when=el('time',cell('created_at',event.created_at));
      when.dateTime=String(event.created_at);
      row.append(el('strong',text(String(event.status))),when);
      timeline.append(row);
     }
     progress.append(timeline);
    }
   }
   if(request.role==='customer' || request.role==='carrier') {
    const payer=request.role==='customer';
    const active=paymentsEnabled && payer && request.payment_id ?
     await relatedRows('transport_payments',paymentColumns,'id',[String(request.payment_id)]) : [];
    const payment=active[0] ?? paymentRows.find(row=>row.inquiry_id===request.id && !row.superseded);
    const issue=tripIssue(currentBooking,payment,request.role);
    const bookingTarget=document.getElementById('booking-'+order);
    const delivery=payer && currentBooking && paymentRows.find(row=>canConfirmDelivery(row,currentBooking,'customer'));
    const next=partnerSteps[String(request.state)];
    actions.id='request-payment';
    if(issue) {
     const context=el('div');
     context.className='trip-action-context';
     renderTripIssue(context,issue);
     actions.before(context);
    }
    if(issue?.type==='case' && bookingTarget) primary('#trip-cancellation','tripReviewCase');
    else if(issue?.type==='review') {
     if(payment) primary(home+'#payment-'+payment.id,'tripReviewPayment');
     else if(bookingTarget) primary('#booking-'+order,'workViewProgress');
    } else if(issue?.type==='resume' && payment && payer) {
     form(actions,[],labels.resumePayment,async()=>checkout(String(payment.kind),
      payment.quote_id ? String(payment.quote_id) : null,undefined,String(payment.id)));
    } else if(delivery && !issue) {
     markTripPrimary(confirmDeliveryAction(actions,delivery).closest('details')?.querySelector('summary'));
    } else if(!payer && order && currentBooking?.party==='carrier' && next && !issue) {
     const editor=carrierStatusAction(actions,String(request.id),next);
     markTripPrimary(editor.closest('details')?.querySelector('summary'));
    } else if(payer && request.payment_id) primary(home+'#payment-'+request.payment_id,'inquiryPayment');
    else if(payer && revisionState==='requested') primary('#inquiry-revision','inquiryRevision');
    else if(payer && !order && !revisionPaused && requestOpen(request.state)) compare=primary('#request-offers','workOfferCompare');
    else if(canRepeat) repeatInquiryLink(actions,String(request.id),true);
    else if(bookingTarget) primary('#booking-'+order,'workViewProgress');
    if(bookingTarget && !actions.querySelector('[href="#booking-'+order+'"]'))
     link(actions,'#booking-'+order,'tripAgreementAndDocuments').className='button secondary';
   }
   if(request.role==='manager') linkBackToDashboard(summary,home,'#manager-inquiry-'+request.id,'requestBackToManager');
   if(typeof request.chat_id==='string' && request.role!=='manager') {
    const chatId=request.chat_id;
    const {data}=await client.from('transport_conversations').select('id,order_id,reference').eq('id',chatId).maybeSingle();
    if(data) {
     const context=await client.rpc('portal_conversation_context');
     const match=(Array.isArray(context.data)?context.data as Row[]:[]).find(row=>row.id===chatId);
     conversations=[match ?? data];
     const notifications=await queryNotifications();
     const inbox=chatPanel(notifications.data,chatId);
     notificationWorkspace(notifications,inbox,true);
     link(actions,'#chat-'+chatId,'inquiryOpenChat').className='button secondary';
    }
   }
   if(request.role==='customer') {
    linkBackToDashboard(summary,home,record,'requestBackToTrips');
    if(canRepeat && !actions.querySelector('.button.primary[href*="repeat="]')) repeatInquiryLink(actions,String(request.id));
   } else if(request.role==='carrier' && request.order_id) {
    linkBackToDashboard(summary,home,'#assignment-'+request.order_id,'requestBackToAssignments');
   }
   const back=summary.querySelector(':scope > a');
   if(back) {
    back.className='request-record-back';
    summary.prepend(back);
   }
  }
  const reviewUrl=request.role==='manager' && managerUrl ? managerUrl+'#manager-inquiry-'+request.id : undefined;
  const publishedOffers=request.load_id ? await requestDetails(String(request.load_id),{heading,distance:headerDistance,reviewUrl}) : [];
  if(request.role==='customer') {
   const count=await renderPrivateRequestOffers(request,publishedOffers,closed);
   if(count && journeyStatus && request.state==='awaiting_carrier_offer' && request.load_id && !revisionPaused && revisionState!=='requested')
    journeyStatus.textContent=labels.requestPublishedWithOffers;
   if(compare && count) compare.textContent=labels.workOfferCompare+' ('+count+')';
   else if(compare) {
    const waiting=el('p',requestOpen(request.state)?labels[request.state==='awaiting_carrier_offer'?'requestAwaitingOffers':'requestAwaitingReview']:labels.noMoreOffers);
    waiting.setAttribute('role','status');
    compare.replaceWith(waiting);
   }
  }
  show('');
  focusRequestTarget();
  focusChat();
 }

 async function requestDetails(id:string,workspace?:{heading:HTMLElement;distance?:HTMLElement;reviewUrl?:string}) {
  const privateWorkspace=Boolean(workspace);
  const load=await rpc('marketplace_load_detail',{p_load:id}) as (Row & {photos?:string[];my_bid?:Row;cargo_specs?:Record<string,string|number>})|null;
  if(!load?.category) {
   if(!privateWorkspace) {
    show(labels.loadUnavailable);
    if(!userId && loginUrl) {
     const destination=new URL(loginUrl,window.location.origin);
     destination.searchParams.set('listing',id);
     carryOfferHash(destination);
     link(body,destination.href,'login').className='button primary';
    }
   }
   return [];
  }
  const access=userId ? await rpc('marketplace_request_access',{p_load:id}) as Row|null : null;
  if(!privateWorkspace && (access?.order_id || access?.owner) && recordUuid(access.reference)) {
   await requestByReference(String(access.reference));
   return [];
  }
  const countries=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});
  const countryName=(country:Row[string])=>typeof country==='string' && /^[A-Z]{2}$/.test(country)
   ? countries.of(country) ?? country : String(country ?? '');
  const detail=el('article');
  detail.className='transport-card request-detail';
  if(!privateWorkspace && userId && findTransportUrl && finderReturnState()?.listing===id) {
   const finder=new URL(findTransportUrl,window.location.origin);
   finder.searchParams.set('resume','1');
   const back=link(detail,finder.href,'finderBackToResults');
   back.className='more finder-results-back';
  }
  const summary=el('header');
  summary.className='load-listing-summary';
  summary.id='load-summary';
  detail.append(summary);
  const stops=listingStops(load);
  const routeIssues=managerRouteIssues(stops[0],stops[1]);
  const category=text(String(load.category));
  const places=stops.map(stop=>stop.town || countryName(stop.country));
  const heading=el(privateWorkspace?'h2':'h1',privateWorkspace ? category : places.filter(Boolean).join(' → ') || category);
  const header=el('div');
  header.className='load-detail-heading';
  header.append(heading);
  appendRequestStatus(header,load.state);
  if(load.test_data) header.append(el('p',labels.testListing));
  summary.append(header);

  const factNumber=new Intl.NumberFormat(document.documentElement.lang);
  const formatFact=(value:Row[string])=>typeof value==='number' ? factNumber.format(value) : String(value);
  const dimensions=[load.length_cm,load.width_cm,load.height_cm];
  const hasDimensions=dimensions.every(value=>typeof value==='number' && value>0);
  const cargoSummary=el('p',[privateWorkspace ? '' : category,
   load.weight_kg ? formatFact(load.weight_kg)+' kg' : '',
   hasDimensions ? dimensions.map(formatFact).join(' × ')+' cm' : ''].filter(Boolean).join(' · '));
  cargoSummary.className='load-cargo-summary';
  if(cargoSummary.textContent) summary.append(cargoSummary);

  const route=el('dl');
  route.className='load-detail-route';
  for(const [index,stop] of stops.entries()) {
   const pair=el('div');
   const label=el('dt',(index===0?'A · ':'B · ')+labels[index===0?'loadPickup':'loadDelivery']);
   const location=el('dd',places[index]);
   const subtitle=[stop.postal,stop.town ? countryName(stop.country) : ''].filter(Boolean).join(' · ');
   if(subtitle) location.append(el('small',subtitle));
   pair.append(label,location);
   route.append(pair);
  }
  summary.append(route);
  if(routeIssues.length) {
   const warning=el('aside');
   warning.className='load-route-warning';
   const checks=[...new Set(routeIssues.map(issue=>labels[issue.kind==='country'?'loadRouteCountryCheck':
    issue.side==='origin'?'loadRoutePickupCheck':'loadRouteDeliveryCheck']))];
   warning.append(el('strong',checks.join(' · ')),el('p',labels.loadRouteCheck));
   if(workspace?.reviewUrl) link(warning,workspace.reviewUrl,'publicationReview').className='more';
   summary.append(warning);
  }
  const routeAction=el('button',labels.loadViewRoute);
  routeAction.type='button';
  routeAction.className='text-button load-map-action';
  if(!routeIssues.length) summary.append(routeAction);
  const distanceNodes=workspace?.distance ? [workspace.distance] : [];
  if(routeDistanceEnabled && !workspace?.distance) {
   const badge=routeDistanceBadge();
   distanceNodes.push(badge);
   summary.append(badge);
  }
  if(workspace && stops.every(stop=>stop.town)) workspace.heading.textContent=stops.map(stop=>stop.town).join(' → ');
  const schedule=el('dl');
  schedule.className='load-listing-schedule';
  const dateFormat=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeZone:'UTC'});
  for(const [key,label] of [['pickup_date','requestPickupDate'],['delivery_date','requestDeliveryDate']]) {
   if(!load[key]) continue;
   const date=String(load[key]);
   const pair=el('div');
   const timestamp=new Date(date+'T00:00:00Z');
   const valid=Number.isFinite(timestamp.getTime());
   const value=valid?el('time',dateFormat.format(timestamp)):el('span',date);
   if(value instanceof HTMLTimeElement) value.dateTime=date;
   pair.append(el('dt',labels[label]));
   const term=el('dd');
   term.append(value);
   pair.append(term);
   schedule.append(pair);
  }
  if(schedule.childElementCount) summary.append(schedule);
  else {
   const timing=el('p',labels.loadTimingOpen);
   timing.className='load-timing-open';
   summary.append(timing);
  }
  const actions=el('div');
  actions.className='load-detail-actions';
  const renewal=load.my_bid?.status==='withdrawn' && userId
   ? (await client.rpc('marketplace_revision_can_reoffer',{p_load:id})).data : null;
  let eligibleToBid=Boolean(load.can_bid || recordUuid(renewal));
  const accountDestination=accountUrl ? new URL(accountUrl,window.location.origin) : null;
  if(accountDestination) accountDestination.searchParams.set('listing',id);
  let profileAction='loadCompleteProfile';
  const reasons:string[]=[];
  if(eligibleToBid && userId) {
   const [profileResult,profileCheck]=await Promise.all([
    client.from('profiles').select('display_name,business_name,contact_phone').eq('id',userId).maybeSingle(),
    client.rpc('carrier_offer_profile_ready')
   ]);
   const profile=profileResult.data;
   if(profileCheck.data!==true) {
    let name=profile?.display_name?.trim() || profile?.business_name?.trim();
    if(!name) {
     const {data:company,error}=await client.from('companies').select('name').eq('owner_id',userId).maybeSingle();
     name=company?.name?.trim();
     if(!name && !profileResult.error && !error) reasons.push(labels.loadProfileNameRequired);
    }
    const phone=String(profile?.contact_phone?.trim() || bidIdentity?.phone || '');
    if(!profileResult.error && !/^\+?[1-9][0-9]{6,14}$/.test(phone.replace(/[ ()-]/g,'')))
     reasons.push(labels.loadProfilePhoneRequired);
    if(bidIdentity && !bidIdentity.emailConfirmed) reasons.push(labels.loadProfileEmailRequired);
    eligibleToBid=typeof profileCheck.data==='boolean' ? profileCheck.data
     : Boolean(bidIdentity?.emailConfirmed && name && phoneValid(phone));
    if(reasons.length===1 && reasons[0]===labels.loadProfilePhoneRequired) profileAction='loadActionPhone';
    if(reasons.length===1 && reasons[0]===labels.loadProfileNameRequired) profileAction='loadActionName';
   }
  }
  const carrierAction=(href:string,label:string,reason?:string)=>{
   const button=link(actions,href,label);
   button.className='button primary';
   if(!privateWorkspace && userId) actions.setAttribute('data-carrier-cta','');
   if(reason) {
    const explanation=el('p',reason);
    explanation.id='load-action-reason';
    explanation.className='load-action-reason';
    summary.append(explanation);
    button.setAttribute('aria-describedby',explanation.id);
   }
  };
  if(access?.owner && !privateWorkspace) link(actions,'#request-offers','workOfferCompare').className='button primary';
  else if(load.my_bid && !renewal && !privateWorkspace) carrierAction('#offer-'+load.my_bid.id,'journeyYourOffer');
  else if(eligibleToBid) carrierAction('#submitMarketplaceOffer',renewal?'inquiryRevisionRenew':'submitMarketplaceOffer');
  else if((load.can_bid || renewal) && accountDestination) {
   accountDestination.hash='my-profile';
   accountDestination.searchParams.set('contact','carrier');
   carrierAction(accountDestination.href,profileAction,reasons.length ? reasons.join(' ') : labels.loadProfileRequired);
  }
  else if(userId && accountDestination && !access && requestOpen(load.state)) {
   const {data:application}=await client.from('partner_applications').select('state').eq('applicant_id',userId).maybeSingle();
   if(application?.state==='pending') {
    accountDestination.hash='my-carrier-application';
    carrierAction(accountDestination.href,'loadApplicationStatus',labels.loadApprovalPending);
   }
  } else if(!userId && loginUrl) {
   const destination=new URL(loginUrl,window.location.origin);
   if(loadReference) destination.searchParams.set('request',loadReference);
   else destination.searchParams.set('listing',id);
   carryOfferHash(destination);
   if(window.location.hash==='#request-offers') destination.searchParams.set('section','offers');
   link(actions,destination.href,requestOpen(load.state)?'loadSignInOrRegister':'login').className='button primary';
  }
  if(actions.childElementCount) summary.append(actions);
  const facts=el('dl');
  facts.className='load-detail-facts';
  for(const [key,label] of [['length_cm','requestLength'],['width_cm','requestWidth'],['height_cm','requestHeight'],
   ['weight_kg','requestWeight']]) {
   if(key==='weight_kg' || hasDimensions || load[key]===null || load[key]===undefined) continue;
   const pair=el('div');
   pair.append(el('dt',labels[label]),el('dd',formatFact(load[key])));
   facts.append(pair);
  }
  const publicSpecs=load.cargo_specs ?? {};
  const unitKeys=['unit_length_cm','unit_width_cm','unit_height_cm'] as const;
  const unitDimensions=unitKeys.map(key=>cargoSpecValue(key,publicSpecs[key]));
  const showDimensions=unitDimensions.every(Boolean);
  for(const key of cargoSpecKeys) {
   if(showDimensions && key.startsWith('unit_')) {
    if(key!=='unit_length_cm') continue;
    const pair=el('div');
    pair.append(el('dt',labels.loadUnitDimensions),el('dd',unitDimensions.join(' × ')+' cm'));
    facts.append(pair);
    continue;
   }
   const value=cargoSpecValue(key,publicSpecs[key]);
   if(!value) continue;
   const pair=el('div');
   pair.append(el('dt',labels[cargoSpecLabels[key]]),el('dd',value));
   facts.append(pair);
  }
  if(facts.childElementCount || load.description) {
   const cargo=el('section');
   cargo.className='load-cargo';
   cargo.append(el('h3',labels.loadCargoDetails));
   if(load.description) cargo.append(el('p',String(load.description)));
   if(facts.childElementCount) cargo.append(facts);
   detail.append(cargo);
  }
  if(load.photos?.length) {
   const photos=el('section');
   photos.className='load-listing-photos';
   photos.append(el('h3',labels.listingPhotos));
   const gallery=el('div');
   gallery.className='request-photos';
   for(const [index,photo] of load.photos.entries()) {
    const image=el('img');
    image.src='data:image/jpeg;base64,'+photo;
    image.alt=labels.cargo+' '+String(index+1);
    image.loading='lazy';
    gallery.append(image);
   }
   photos.append(gallery);
   detail.append(photos);
  }
  function enableMapAction(mapPanel:HTMLDetailsElement) {
   routeAction.addEventListener('click',()=>{
    mapPanel.open=true;
    mapPanel.scrollIntoView({block:'nearest'});
    mapPanel.querySelector('summary')?.focus({preventScroll:true});
   });
  }
  if(!routeIssues.length) {
   if(routeDistanceEnabled) {
    const {panel:mapPanel,preview}=roadMapPanel();
    detail.append(mapPanel);
    enableMapAction(mapPanel);
    mountWorkspaceDistance(distanceNodes,stops,preview);
   } else {
    const map=el('canvas');
    map.width=800;
    map.height=500;
    map.className='marketplace-map';
    map.setAttribute('role','img');
    const publicPlace=(id:Row[string],city:Row[string],country:Row[string])=>{
     if(id && String(id).startsWith(String(country)+'-') && placeName(String(id))) return String(id);
     if(!city) return undefined;
     const matches=countryPlaces(String(country)).filter(([,name])=>placeSearchKey(name)===placeSearchKey(String(city)));
     return matches.length===1 ? matches[0][0] : undefined;
    };
    const pickup=publicPlace(load.pickup_place,load.pickup_city,load.origin_country);
    const delivery=publicPlace(load.delivery_place,load.delivery_city,load.destination_country);
    map.setAttribute('aria-label',labels.pickupPoint+' '+(placeName(pickup) ?? countryName(load.origin_country))+
     ' · '+labels.deliveryPoint+' '+(placeName(delivery) ?? countryName(load.destination_country)));
    drawTransportMap(map,[],{origin:String(load.origin_country),destination:String(load.destination_country),pickup,delivery});
    const mapPanel=el('details');
    mapPanel.className='load-detail-map';
    mapPanel.append(el('summary',labels.loadRouteMap),map,el('p',labels.loadRouteNote));
    detail.append(mapPanel);
    enableMapAction(mapPanel);
   }
  }
  if(load.public_reference) {
   const reference=el('details');
   reference.className='load-detail-reference';
   const value=String(load.public_reference);
   const label=recordUuid(value)?labels.reference+' · '+value.slice(0,8):labels.reference;
   reference.append(el('summary',label),el('p',value));
   detail.append(reference);
  }
  if(profileUrl && load.profile) link(detail,profileUrl+'?id='+load.profile,'publicProfile');
  body.append(detail);

  const offers:Row[]=[];
  if(access) {
   const privateDetails=section('requestAddresses');
   privateDetails.hidden=privateWorkspace && !access.can_cancel && !access.pickup_address && !access.delivery_address;
   if(access.pickup_address) privateDetails.append(el('p',labels.pickupPoint+' · '+String(access.pickup_address)));
   if(access.delivery_address) privateDetails.append(el('p',labels.deliveryPoint+' · '+String(access.delivery_address)));
   if(access.description) privateDetails.append(el('p',String(access.description)));
   const dashboard=access.owner?customerUrl:carrierUrl;
   if(dashboard && access.chat_id && !privateWorkspace) link(privateDetails,dashboard+'#chat-'+access.chat_id,'chat');
   if(dashboard && access.order_id) link(privateDetails,dashboard+'#booking-'+access.order_id,'bookingCases');
   if(customerUrl && access.pending_payment) link(privateDetails,customerUrl+'#payment-'+access.pending_payment,'requestEndPayment');
   if(access.can_cancel) action(privateDetails,'requestCancel',[field('confirm','requestCancelConfirm',{type:'checkbox'})],async()=>{
    await rpc('cancel_marketplace_request',{p_load:id});
   });
   if(access.owner) {
    for(let offset=0;;offset+=100) {
     const next=await rpc('marketplace_customer_offers',{p_offset:offset,p_load:id}) as Row[];
     offers.push(...next);
     if(next.length<100) break;
    }
    if(access.pending_payment) for(let index=0;index<offers.length;index++) {
     offers[index]={...offers[index],actionable:false};
    }
    if(!privateWorkspace) {
     const panel=section('marketplaceOffers');
     const heading=panel.querySelector('h2')!;
     heading.id='request-offers';
     heading.tabIndex=-1;
     const valid=offers.filter(offerCurrent).length;
     panel.append(el('p',labels.workOfferCount+' · '+valid));
     if(!offers.length) panel.append(el('p',requestOpen(load.state)?labels.inquiryWaiting:labels.noMoreOffers));
     const orderUrl=customerUrl && access.order_id ? customerUrl+'#booking-'+access.order_id : undefined;
     marketplaceOfferCards(panel,offers,[],true,orderUrl);
    }
   }
  }
  let updateOfferView:(()=>void)|undefined;
  if(eligibleToBid && (!load.my_bid || renewal)) {
   carrierPlan=String(await rpc('my_carrier_plan',{}));
   const offerPanel=section('submitMarketplaceOffer');
   offerPanel.hidden=true;
   const header=el('header');
   header.className='load-quote-heading';
   const previous=link(header,'#load-summary','loadQuoteBack');
   previous.className='more';
   const title=el('h1',labels[renewal?'inquiryRevisionRenew':'submitMarketplaceOffer']);
   header.append(title);
   offerPanel.querySelector('h2')?.replaceWith(header);

   const context=el('section');
   context.className='load-quote-context';
   context.append(el('h2',labels.loadQuoteShipment),el('p',places.filter(Boolean).join(' → ')));
   if(cargoSummary.textContent) context.append(el('p',cargoSummary.textContent));
   if(schedule.childElementCount) context.append(schedule.cloneNode(true));
   if(routeIssues.length) context.append(el('p',labels.loadRouteCheck));
   else if(routeDistanceEnabled) {
    const badge=routeDistanceBadge();
    const source=distanceNodes[0];
    badge.hidden=source.hidden;
    badge.append(...Array.from(source.childNodes,child=>child.cloneNode(true)));
    distanceNodes.push(badge);
    context.append(badge);
   }
   bidForm(offerPanel,id,true,recordUuid(renewal)?String(renewal):undefined,context);
   const startOffer=detail.querySelector<HTMLAnchorElement>('[href="#submitMarketplaceOffer"]');
   updateOfferView=()=>{
    const active=window.location.hash==='#submitMarketplaceOffer';
    const changed=body.hasAttribute('data-quote-view')!==active;
    body.toggleAttribute('data-quote-view',active);
    offerPanel.hidden=!active;
    if(!changed) return;
    if(active) {
     offerPanel.scrollIntoView({block:'start'});
     offerPanel.querySelector<HTMLInputElement>('[name="p_amount"]')?.focus({preventScroll:true});
    } else {
     summary.scrollIntoView({block:'start'});
     startOffer?.focus({preventScroll:true});
    }
   };
   quoteNavigation=new AbortController();
   window.addEventListener('hashchange',updateOfferView,{signal:quoteNavigation.signal});
  }
  if(load.my_bid) {
   const bid=section('offers');
   bid.classList.add('load-own-quote');
   bid.querySelector('h2')!.textContent=labels.journeyYourOffer;
   const own=el('div');
   own.id='offer-'+load.my_bid.id;
   own.tabIndex=-1;
   bid.append(own);
   appendRequestStatus(own,load.my_bid.status);
   if(load.my_bid.amount_minor && load.my_bid.currency) {
    offerSummary(own,load.my_bid);
    offerTerms(own,load.my_bid,false);
   }
   if(load.my_bid.status==='sent' && load.state==='awaiting_carrier_offer') {
    action(bid,'withdrawBooking',[],async()=>{await rpc('withdraw_booking_offer',{p_bid:load.my_bid!.id});});
   } else if(findTransportUrl && !requestOpen(load.state) && !access?.order_id) {
    bid.append(el('p',labels.noMoreOffers));
    link(bid,findTransportUrl,'findTransport').className='button secondary';
   }
  }
  const questions=section('questions');
  const published=await rpc('public_load_questions',{p_load:id}) as {question:string;answer:string|null}[];
  if(!published.length) questions.append(el('p',labels.empty));
  for(const row of published) {
   const item=el('article');
   item.append(el('h3',row.question));
   if(row.answer) item.append(el('p',row.answer));
   questions.append(item);
  }
  if(userId) {
   const response=await client.rpc('marketplace_listing_questions',{p_load:id});
   if(!response.error && Array.isArray(response.data) && response.data.length) {
    questions.append(el('h3',labels[access?.owner?'questionsAwaitingReply':'marketplaceMyQuestions']));
    for(const row of response.data as Row[]) {
     const item=el('article');
     item.append(el('h4',String(row.question)));
     if(row.answer) item.append(el('p',String(row.answer)));
     if(access?.owner) action(item,'reply',[field('body','answer',{type:'textarea',max:1500})],async data=>{
      await rpc('answer_load_question',{p_question:row.id,p_body:read(data,'body')});
     });
     questions.append(item);
    }
   }
  }
  if(load.can_ask) {
   questions.append(el('p',labels.publicQuestionHelp));
   const confirmation=el('p');
   confirmation.setAttribute('role','status');
   const editor=form(questions,[field('body','question',{type:'textarea',max:1000})],labels.ask,async data=>{
    await rpc('ask_load_question',{p_load:id,p_public:true,p_body:read(data,'body')});
    editor.reset();
    confirmation.textContent=labels.questionReceived;
   });
   questions.append(confirmation);
  }
  show('');
  updateOfferView?.();
  if(!privateWorkspace && !body.hasAttribute('data-quote-view')) focusRequestTarget();
  return offers;
 }

 let quoteNavigation:AbortController|undefined;
 async function refresh() {
  quoteNavigation?.abort();
  body.removeAttribute('data-quote-view');
  const roleWorkspace=['customer','carrier','manager'].includes(page);
  if(roleWorkspace) {
   body.hidden=true;
   body.setAttribute('aria-busy','true');
  }

  stopChat?.();
  stopPrivateInbox?.();
  delete body.dataset.managerUnread;
  workspaceItems=[];
  carrierInquiryLinks.clear();
  requestReferences.clear();
  offerRatingObserver?.disconnect();
  body.replaceChildren();
  show(labels.working);
  try {
   if(loadReference || loadId) {
    const availability=await client.rpc('v8_available');
    paymentsEnabled=!availability.error && availability.data===true;
    if(loadReference) await requestByReference(loadReference);
    else if(loadId) await requestDetails(loadId);
    restoreOfferPosition();
    return;
   }
   if(page==='findTransport') {
    const [availability,plan,listings]=await Promise.all([
     client.rpc('v8_available'),
     rpc('my_carrier_plan',{}),
     marketplaceRows('marketplace_card_listings','marketplace_active_listings')
    ]);
    paymentsEnabled=!availability.error && availability.data===true;
    carrierPlan=String(plan);
    await marketplaceBoard(listings);
    show('');
    return;
   }
   const hasInbox=page==='customer' || page==='carrier';
   const [availability,feed,links,orders,conversationContext]=await Promise.all([
    client.rpc('v8_available'),
    hasInbox ? notificationFeedAvailable(client,userId) : false,
    hasInbox ? client.rpc('marketplace_request_links') : undefined,
    rpc('booking_order_cases',{}),
    page!=='manager' ? client.rpc('portal_conversation_context') : undefined
   ]);
   paymentsEnabled=!availability.error && availability.data===true;
   noticeHub=feed;
   if(links) requestLinks=Array.isArray(links.data)?links.data:[];
   bookingOrders=orders as BookingOrder[];
   const paymentQuery=()=> {
    const query=client.from('transport_payments').select(paymentColumns);
    return page==='carrier' ? query.eq('partner_id',userId) : query;
   };
   paymentRows=[];
   if(paymentsEnabled && page==='carrier') {
    const result=await client.rpc('carrier_transaction_page',{
     p_reference:finance.reference,p_from:finance.from || null,p_to:finance.to || null,
     p_state:finance.state,p_offset:finance.page*financePageSize,p_limit:financePageSize+1
    });
    financeLegacy=result.error?.code==='PGRST202';
    financeError=Boolean(result.error);
    financeMore=false;
    if(!result.error && Array.isArray(result.data)) {
     const batch=result.data as {payment:Row;transport_reference:string;transport_state:string}[];
     financeMore=batch.length>financePageSize;
     paymentRows=batch.slice(0,financePageSize).map(({payment,transport_reference,transport_state})=>({...payment,transport_reference,transport_state}));
    } else if(financeLegacy && !filtersActive() && finance.page===0) {
     const fallback=await paymentQuery().order('created_at',{ascending:false}).order('id',{ascending:false}).limit(financePageSize);
     financeError=Boolean(fallback.error);
     paymentRows=(fallback.data ?? []) as unknown as Row[];
    }
    financePageIds=new Set(paymentRows.map(row=>row.id));
   } else if(paymentsEnabled) {
    paymentRows=unwrap(await paymentQuery().order('created_at',{ascending:false}).limit(100)) as unknown as Row[];
   }
   const destination=pendingQueueRecord?.id ?? window.location.hash.slice(1);
   if(isWorkspaceRecord(destination) && destination.startsWith('payment-') && paymentsEnabled) {
    const id=destination.slice(8);
    if(!paymentRows.some(row=>row.id===id)) {
     const {data}=await paymentQuery().eq('id',id).maybeSingle();
     if(data) paymentRows.unshift(data);
    }
   }
   if(page!=='manager') {
    conversations=Array.isArray(conversationContext?.data) && conversationContext.data.length ? conversationContext.data as Row[] :
     await rows('transport_conversations','id,order_id,reference');
    if(isWorkspaceRecord(destination) && destination.startsWith('chat-')) {
     const id=destination.slice(5);
     if(!conversations.some(row=>row.id===id)) {
      const {data}=await client.from('transport_conversations').select('id,order_id,reference').eq('id',id).maybeSingle();
      if(data) conversations.unshift(data);
     }
    }
   }
   if(page==='customer') {
    await customer();
    claimedInquiry=undefined;
   }
   if(page==='carrier') await carrier();
   if(page==='manager') await manager();
   else if(page==='customer' || page==='carrier') {
    const panel=section('managerPrivateMessages');
    panel.querySelector('h2')!.textContent=labels.managerPrivateSupport;
    const inbox=await mountManagerMessages({client,body,labels,form,el,show},panel,false);
    if(!inbox) panel.remove();
    stopPrivateInbox=inbox?.dispose;
   }
   await bookingCasesPanel();
   if(page==='manager' || (page==='carrier' && await rpc('my_carrier_plan',{}))) await feesPanel();
   const notifications=await queryNotifications();
   const inbox=page==='manager' ? undefined : chatPanel(notifications.data);
   notificationWorkspace(notifications,inbox);
   if(page==='carrier') {
    const balance=section('payoutActivity');
    balance.querySelector('h2')!.textContent=labels.carrierBalances;
    const firstFinance=body.querySelector('#billingPlans, #fees, #carrierDocuments');
    firstFinance?.before(balance);
    await stripeBalance(balance,paymentsEnabled);
   }
   if(paymentsEnabled) await paymentsPanel();
   for(const anchor of body.querySelectorAll<HTMLAnchorElement>('[data-dashboard-target]')) {
    if(anchor.dataset.dashboardTarget==='marketplaceOffers' && !document.getElementById('marketplaceOffers')) anchor.href='#offers';
   }
   body.classList.add('dashboard-sections-ready');
   const selectNavigation=mountDashboardNavigation(body,labels,page,body.querySelector('#overview') ? findTransportUrl : undefined,operatorUrl,
    page==='customer' && accountUrl ? accountUrl+'#my-profile' : undefined);
   updateNavigation=()=>{
    selectNavigation();
    if(body.querySelector('#customerDirectory:not([hidden])')) loadDirectory?.();
    if(body.querySelector('#userDirectory:not([hidden])')) loadUserDirectory?.();
   };
   if(roleWorkspace) {
    body.hidden=false;
    body.removeAttribute('aria-busy');
   }
   updateNavigation();
   const target=window.location.hash.slice(1);
   show(isWorkspaceRecord(target) && !document.getElementById(target)?labels.workMissing:'');
   focusChat();
   openQueueRecord?.();
   restoreOfferPosition();
   restoreDashboardPosition();
  } catch {
   if(roleWorkspace) {
    body.replaceChildren();
    body.hidden=false;
    body.removeAttribute('aria-busy');
   }
   show(labels.error);
  }
 }
 await refresh();
}
