import {mountCarrierFollowUp} from './carrier-follow-up';
import {carrierBusinessColumns,carrierBusinessComplete,carrierBusinessFields} from './carrier-business';
import {recordUuid} from './request-reference.mjs';
import {workspaceReference} from './workspace-reference';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Field} from './portal';
import {workspacePanel} from './workspace-panel';

type Customer={
 id:string; display_name:string|null; email:string|null; email_confirmed:boolean; registered_at:string|null;
 contact_phone:string|null; business_name:string|null; account_type:string|null; has_inquiries:boolean; roles?:string[]; application_state?:string; application_id?:string; has_support?:boolean;
};
type Entry={id:string;reference:string;origin:string;destination:string;status:string;created_at:string};
type Directory={
 client:SupabaseClient; panel:HTMLElement; labels:Record<string,string>; users?:boolean; supportUrl?:string; accountUrl?:string; verifyUrl?:string; privateMessage?:(id:string,name:string)=>void; onCarrierApproved?:()=>void|Promise<void>;
 form:(parent:HTMLElement,fields:Field[],label:string,submit:(data:FormData)=>Promise<void>)=>HTMLFormElement;
};

export function mountCustomerDirectory({client,panel,labels,form,users=false,supportUrl,accountUrl,verifyUrl,privateMessage,onCarrierApproved}:Directory) {
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  return node;
 };
 const button=(text:string)=>{const node=el('button',text);node.type='button';node.className='button secondary';return node;};
 const status=el('p');
 status.setAttribute('role','status');
 const results=el('ul');
 results.className='directory-results';
 const drawer=workspacePanel(panel,labels.workClose,'workspace-drawer '+(users?'user-directory-drawer':'customer-directory-drawer'));
 const controls=el('div');
 controls.className='dashboard-pager';
 const previous=button(labels.dashboardPreviousPage);
 const next=button(labels.dashboardNextPage);
 const guests=button(labels.customerGuestInquiries);
 guests.setAttribute('aria-pressed','false');
 controls.append(previous,next);
 const roleLabels:Record<string,string>={customer:'directoryCustomer',partner:'partner',admin:'manager',operator:'operator'};
 const roles=(entry:Customer)=>entry.roles?.map(role=>labels[roleLabels[role]]).filter(Boolean).join(' · ') || labels.customerMissing;
 const isCarrier=(entry:Customer)=>Boolean(entry.roles?.includes('partner') || entry.application_id || entry.application_state);
 const application=(entry:Customer)=>labels[entry.application_state ?? 'directoryNoApplication'] ?? labels.directoryNoApplication;
 const emailState=(entry:Customer)=>labels[entry.email_confirmed?'customerConfirmed':'customerUnconfirmed'];
 const dateFormat=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium'});
 const date=(value:string|null)=>value ? dateFormat.format(new Date(value)) : null;
 const name=(entry:Customer)=>entry.display_name?.trim() || entry.business_name || entry.email || labels.customerMissing;
 const badge=(caption:string,tone:string)=>{
  const pill=el('span',caption);
  pill.className='directory-badge';
  pill.dataset.tone=tone;
  return pill;
 };
 const applicationBadge=(entry:Customer)=>badge(labels.directoryCarrierState+' · '+application(entry),
  entry.application_state==='approved'?'positive':entry.application_state==='rejected' || entry.application_state==='suspended'?'negative':'waiting');
 const filters=form(panel,[
  {name:'search',label:labels.customerSearch,type:'search',max:120,optional:true},
  {name:'state',label:labels.accountState,options:[['all',labels.all],['confirmed',labels.customerConfirmed],['unconfirmed',labels.customerUnconfirmed]]},
  ...(users ? [
   {name:'role',label:labels.directoryRole,options:[['all',labels.all],...Object.entries(roleLabels).map(([role,key])=>[role,labels[key]] as [string,string])] as [string,string][]},
   {name:'application',label:labels.directoryCarrierState,options:[['all',labels.all],...['pending','approved','rejected','suspended'].map(state=>[state,labels[state]] as [string,string]),['none',labels.directoryNoApplication]] as [string,string][]}
  ] : [{name:'activity',label:labels.customerActivity,options:[['all',labels.all],['active',labels.customerActive],['past',labels.customerPast],['no_inquiries',labels.customerNoInquiries]] as [string,string][] }])
 ],labels.search,async data=>{
  selection={
   p_search:String(data.get('search') ?? '').trim(),
   p_state:String(data.get('state') ?? 'all'),
   ...(users ? {p_role:String(data.get('role') ?? 'all'),p_application:String(data.get('application') ?? 'all')}
    : {p_activity:String(data.get('activity') ?? 'all')})
  };
  guests.setAttribute('aria-pressed','false');
  await render(0);
 });
 filters.classList.add('directory-filters');
 if(!users) panel.append(guests);
 panel.append(status,results,controls);
 let selection:Record<string,string>={p_search:'',p_state:'all'};
 let page=0;
 let started=false;
 let revision=0;
 const pageSize=20;
 const fact=(list:HTMLElement,key:string,value:string|null)=>{
  const pair=el('div');
  pair.append(el('dt',labels[key]),el('dd',value || labels.customerMissing));
  list.append(pair);
 };
 const profileSection=(parent:HTMLElement,key:string)=>{
  const section=el('section');
  section.className='directory-profile-section';
  section.append(el('h3',labels[key]));
  parent.append(section);
  return section;
 };
 function copyLink(parent:HTMLElement,label:string,path:string) {
  const copy=button(labels[label]);
  const feedback=el('p');
  feedback.setAttribute('role','status');
  feedback.className='directory-copy-status';
  const fallback=el('input');
  fallback.type='url';
  fallback.readOnly=true;
  fallback.hidden=true;
  fallback.value=new URL(path,location.origin).href;
  fallback.setAttribute('aria-label',labels[label]);
  copy.addEventListener('click',async()=>{
   try {
    await navigator.clipboard.writeText(fallback.value);
    fallback.hidden=true;
    feedback.textContent=labels.opCopied;
   } catch {
    fallback.hidden=false;
    fallback.select();
   }
  });
  parent.append(copy,feedback,fallback);
 }
 function carrierSection(parent:HTMLElement,entry:Customer,followUp:HTMLElement) {
  const section=profileSection(parent,'directoryCarrierState');
  section.append(applicationBadge(entry));
  if(!entry.email_confirmed) {
   section.append(el('p',labels.directoryConfirmEmailFirst));
   if(verifyUrl) copyLink(section,'directoryCopyVerification',verifyUrl);
  } else if(!entry.application_state && !entry.application_id) {
   section.append(el('p',labels.directorySubmitApplication));
   if(accountUrl) copyLink(section,'directoryCopyApplication',accountUrl+'#my-carrier-application');
  } else if(recordUuid(entry.application_id)) {
   const review=el('a',labels.openCarrierApplication);
   review.href='#application-'+entry.application_id;
   review.className='button primary';
   review.addEventListener('click',()=>drawer.content.closest('dialog')?.close());
   section.append(review);
  }
  const showActions=(requestable:boolean,approval?:{id:string;updatedAt:string})=>{
   if(!entry.email_confirmed) return;
   followUp.hidden=!requestable && !approval;
   mountCarrierFollowUp({parent:followUp,client,labels,form,account:entry.id,confirmed:true,requestable,approval,onApproved:onCarrierApproved});
  };
  if(!recordUuid(entry.application_id)) {
   showActions(!entry.application_state);
   return;
  }
  const details=el('dl');
  section.append(details);
  void Promise.all([
   client.from('companies').select(`name,services,coverage,updated_at,${carrierBusinessColumns}`).eq('owner_id',entry.id).maybeSingle(),
   client.rpc('manager_carrier_offer_profiles',{p_users:[entry.id]})
  ]).then(([company,readiness])=>{
   if(!details.isConnected) return;
   if(company.error || readiness.error) {
    details.replaceWith(el('p',labels.error));
    return;
   }
   if(company.data) {
    fact(details,'company',company.data.name);
    fact(details,'services',company.data.services);
    fact(details,'coverage',company.data.coverage);
   }
   const complete=carrierBusinessComplete(company.data);
   const requestable=entry.application_state==='pending' || entry.application_state==='rejected'
    || entry.application_state==='approved' && !complete;
   const approval=complete && company.data?.updated_at && entry.application_id && entry.application_state==='pending'
    ? {id:entry.application_id,updatedAt:company.data.updated_at} : undefined;
   showActions(requestable,approval);
   if(complete) {
    if(entry.application_state==='pending' && entry.email_confirmed) section.append(el('p',labels.directoryReadyForReview));
    for(const [key,label] of carrierBusinessFields) fact(details,label,company.data?.[key] ?? null);
   } else if(entry.email_confirmed) {
    section.append(el('p',labels.carrierBusinessNeedsDetails));
    if(accountUrl) copyLink(section,'directoryCopyApplication',accountUrl+'#my-carrier-application');
   }
   const state=Array.isArray(readiness.data) ? readiness.data.find(row=>row.partner_id===entry.id)?.profile_complete : undefined;
   if(typeof state==='boolean') fact(details,'offerProfileState',labels[state?'offerProfileComplete':'offerProfileIncomplete']);
  });
 }
 const recordLink=(id:string)=>{
  const a=el('a',labels.openShipmentRecord);
  a.href='#manager-inquiry-'+id;
  a.addEventListener('click',()=>drawer.content.closest('dialog')?.close());
  return a;
 };
 function open(customer:Customer,trigger:HTMLElement) {
  drawer.open(name(customer),undefined,trigger);
  const overview=el('div');
  overview.className='directory-profile-overview';
  const identity=profileSection(overview,'contact');
  const contact=el('dl');
  identity.append(contact);
  fact(contact,'accountEmail',customer.email);
  fact(contact,'accountPhone',customer.contact_phone);
  fact(contact,'registeredBusinessName',customer.business_name);
  const account=profileSection(overview,'accountState');
  account.append(badge(emailState(customer),customer.email_confirmed?'positive':'waiting'));
  const info=el('dl');
  if(users) fact(info,'directoryRole',roles(customer));
  fact(info,'customerRegistered',date(customer.registered_at));
  account.append(info,workspaceReference(labels.workspaceAccountId,customer.id));
  const actions=el('div');
  actions.className='directory-profile-actions';
  if(privateMessage && customer.email_confirmed) {
   const message=button(labels.managerPrivateMessage);
   message.className='button primary';
   message.addEventListener('click',()=>{
    drawer.content.closest('dialog')?.close();
    privateMessage(customer.id,name(customer));
   });
   actions.append(message);
  }
  if(users && customer.has_support && supportUrl) {
   const support=el('a',labels.opSupport);
   support.href=supportUrl+'#opSupport';
   support.className='button secondary';
   actions.append(support);
  }
  const tabs=el('div');
  tabs.className='directory-profile-tabs';
  const sections=[['overview',null],['myInquiries','inquiries'],['workspaceManagerTransports','orders'],
   ...(users && isCarrier(customer) ? [['directoryAssignments','assignments']] : [])] as [string,'inquiries'|'orders'|'assignments'|null][];
  const buttons=sections.map(([key])=>button(labels[key]));
  tabs.append(...buttons);
  const related=el('div');
  related.setAttribute('aria-live','polite');
  const next=profileSection(drawer.content,'carrierFollowUpHeading');
  next.classList.add('directory-follow-up');
  next.hidden=true;
  if(users && !customer.email_confirmed && customer.email) {
   next.hidden=false;
   mountCarrierFollowUp({parent:next,client,labels,form,account:customer.id,confirmed:false,requestable:false});
  }
  if(actions.childElementCount) drawer.content.append(actions);
  drawer.content.append(tabs,overview,related);
  if(users && isCarrier(customer)) carrierSection(overview,customer,next);
  let recordRevision=0;
  async function showRecords(kind:'inquiries'|'orders'|'assignments',offset=0) {
   const request=++recordRevision;
   related.replaceChildren(el('p',labels.working));
   const columns='id,reference,origin,destination,status,created_at';
   const response=kind==='assignments'
    ? await client.from('transport_assignments').select('transport_orders!inner(transport_inquiries!inner('+columns+'))')
     .eq('partner_id',customer.id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize)
    : await client.from('transport_inquiries').select(kind==='orders'?columns+',transport_orders!inner(id)':columns)
     .eq('customer_id',customer.id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+pageSize);
   if(request!==recordRevision || !related.isConnected) return;
   related.replaceChildren();
   if(response.error) {related.append(el('p',labels.error));return;}
   const records=kind==='assignments'
    ? (response.data as unknown as {transport_orders:{transport_inquiries:Entry}}[]).map(row=>row.transport_orders.transport_inquiries)
    : response.data as unknown as Entry[];
   if(!records.length) {related.append(el('p',labels.empty));return;}
   const list=el('ul');
   list.className='transport-cards';
   for(const entry of records.slice(0,pageSize)) {
    const row=el('li');
    row.className='transport-card';
    row.append(el('h3',entry.origin+' → '+entry.destination),workspaceReference(labels.workspaceInquiryRef,entry.reference),el('p',labels[entry.status] ?? entry.status),recordLink(entry.id));
    list.append(row);
   }
   related.append(list);
   const back=button(labels.dashboardPreviousPage);
   const more=button(labels.dashboardNextPage);
   back.disabled=offset===0;
   more.disabled=records.length<=pageSize;
   back.addEventListener('click',()=>void showRecords(kind,offset-pageSize));
   more.addEventListener('click',()=>void showRecords(kind,offset+pageSize));
   related.append(back,more);
  }
  function select(index:number) {
   buttons.forEach((tab,position)=>tab.setAttribute('aria-pressed',String(position===index)));
   const kind=sections[index][1];
   overview.hidden=kind!==null;
   if(kind) void showRecords(kind);
   else {
    recordRevision++;
    related.replaceChildren();
   }
  }
  buttons.forEach((tab,index)=>tab.addEventListener('click',()=>select(index)));
  select(0);
 }
 async function render(position:number) {
  const version=++revision;
  started=true;
  const guest=guests.getAttribute('aria-pressed')==='true';
  previous.disabled=next.disabled=true;
  status.textContent=labels.working;
  const response=guest
   ? await client.from('transport_inquiries').select('id,reference,origin,destination,status,created_at').is('customer_id',null)
    .order('created_at',{ascending:false}).order('id',{ascending:false}).range(position*pageSize,position*pageSize+pageSize)
   : await client.rpc(users?'manager_user_directory':'manager_customer_directory',{...selection,p_offset:position*pageSize,p_limit:pageSize+1});
  if(version!==revision || !panel.isConnected) return;
  results.replaceChildren();
  if(response.error || !Array.isArray(response.data)) {
   status.textContent=labels[users?'userDirectoryUnavailable':'customerDirectoryUnavailable'];
   started=false;
   return;
  }
  page=position;
  previous.disabled=page===0;
  next.disabled=response.data.length<=pageSize;
  status.textContent=response.data.length ? labels.dashboardPage+' '+String(page+1) : labels.empty;
  for(const record of response.data.slice(0,pageSize)) {
   const row=el('li');
   row.className='transport-card';
   if(guest) {
    const entry=record as Entry;
    row.append(el('h3',entry.origin+' → '+entry.destination),workspaceReference(labels.workspaceInquiryRef,entry.reference),recordLink(entry.id));
   } else {
    const customer=record as Customer;
    const view=button(labels.customerOpen);
    view.addEventListener('click',()=>open(customer,view));
    row.className='directory-row';
    const identity=el('div');
    identity.className='directory-identity';
    identity.append(el('h3',name(customer)));
    if(customer.business_name && customer.business_name!==name(customer)) identity.append(el('p',customer.business_name));
    const contact=el('div');
    contact.className='directory-row-contact';
    if(customer.email && customer.email!==name(customer)) contact.append(el('p',customer.email));
    if(customer.contact_phone) contact.append(el('p',customer.contact_phone));
    const states=el('div');
    states.className='directory-row-states';
    states.append(badge(emailState(customer),customer.email_confirmed?'positive':'waiting'));
    if(users) {
     states.append(badge(roles(customer),'neutral'));
     if(isCarrier(customer)) states.append(applicationBadge(customer));
    }
    const actions=el('div');
    actions.className='directory-row-action';
    const registered=date(customer.registered_at);
    if(registered) actions.append(el('p',registered));
    actions.append(view);
    row.append(identity,contact,states,actions);
   }
   results.append(row);
  }
 }
 previous.addEventListener('click',()=>void render(page-1));
 next.addEventListener('click',()=>void render(page+1));
 guests.addEventListener('click',()=>{
  const guest=guests.getAttribute('aria-pressed')!=='true';
  guests.setAttribute('aria-pressed',String(guest));
  for(const control of filters.elements) if(control instanceof HTMLElement && 'disabled' in control) (control as HTMLInputElement).disabled=guest;
  void render(0);
 });
 return async (account?:{id:string;email:string})=>{
  if(!account) {if(!started) await render(0);return;}
  const {data,error}=await client.rpc('manager_customer_directory',{p_search:account.email,p_limit:20});
  const customer=Array.isArray(data)?data.find(entry=>entry.id===account.id):undefined;
  if(error || !customer) {status.textContent=labels.customerDirectoryUnavailable;return;}
  open(customer,panel);
 };
}
