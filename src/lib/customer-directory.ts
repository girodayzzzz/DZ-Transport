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
 client:SupabaseClient; panel:HTMLElement; labels:Record<string,string>; users?:boolean; supportUrl?:string; privateMessage?:(id:string,name:string)=>void;
 form:(parent:HTMLElement,fields:Field[],label:string,submit:(data:FormData)=>Promise<void>)=>HTMLFormElement;
};

export function mountCustomerDirectory({client,panel,labels,form,users=false,supportUrl,privateMessage}:Directory) {
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  return node;
 };
 const button=(text:string)=>{const node=el('button',text);node.type='button';node.className='button secondary';return node;};
 const status=el('p');
 status.setAttribute('role','status');
 const results=el('ul');
 results.className='transport-cards';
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
 const application=(entry:Customer)=>entry.application_state ? labels[entry.application_state] ?? labels.customerMissing : labels.customerMissing;
 const filters=form(panel,[
  {name:'search',label:labels.customerSearch,type:'search',max:120,optional:true},
  {name:'state',label:labels.accountState,options:[['all',labels.all],['confirmed',labels.customerConfirmed],['unconfirmed',labels.customerUnconfirmed]]},
  ...(users ? [
   {name:'role',label:labels.directoryRole,options:[['all',labels.all],...Object.entries(roleLabels).map(([role,key])=>[role,labels[key]] as [string,string])] as [string,string][]},
   {name:'application',label:labels.directoryCarrierState,options:[['all',labels.all],...['pending','approved','rejected','suspended'].map(state=>[state,labels[state]] as [string,string]),['none',labels.customerMissing]] as [string,string][]}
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
 if(!users) panel.append(guests);
 panel.append(status,results,controls);
 let selection:Record<string,string>={p_search:'',p_state:'all'};
 let page=0;
 let started=false;
 let revision=0;
 const pageSize=20;
 const fact=(list:HTMLElement,key:string,value:string|null)=>list.append(
  el('dt',labels[key]),el('dd',value || labels.customerMissing)
 );
 const recordLink=(id:string)=>{
  const a=el('a',labels.openShipmentRecord);
  a.href='#manager-inquiry-'+id;
  a.addEventListener('click',()=>drawer.content.closest('dialog')?.close());
  return a;
 };
 function open(customer:Customer,trigger:HTMLElement) {
  drawer.open(customer.display_name || customer.email || labels[users?'userDirectory':'customerDirectory'],undefined,trigger);
  const info=el('dl');
  fact(info,'accountEmail',customer.email);
  fact(info,'accountState',labels[customer.email_confirmed?'customerConfirmed':'customerUnconfirmed']);
  fact(info,'accountPhone',customer.contact_phone);
  fact(info,'registeredBusinessName',customer.business_name);
  if(users) {
   fact(info,'directoryRole',roles(customer));
   fact(info,'directoryCarrierState',application(customer));
  }
  fact(info,'customerRegistered',customer.registered_at ? new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium'}).format(new Date(customer.registered_at)) : null);
  const sections=el('div');
  const requests=button(labels.myInquiries);
  const transports=button(labels.workspaceManagerTransports);
  sections.className='dashboard-pager';
  sections.append(requests,transports);
  const related=el('div');
  related.setAttribute('aria-live','polite');
  drawer.content.append(workspaceReference(labels.workspaceAccountId,customer.id),info);
  if(privateMessage && customer.email_confirmed) {
   const message=button(labels.managerPrivateMessage);
   message.className='button primary';
   message.addEventListener('click',()=>{
    drawer.content.closest('dialog')?.close();
    privateMessage(customer.id,customer.display_name || customer.email || labels.directoryCustomer);
   });
   drawer.content.append(message);
  }
  if(users && customer.application_id) {
   const carrierApplication=el('a',labels.openCarrierApplication);
   carrierApplication.href='#application-'+customer.application_id;
   carrierApplication.addEventListener('click',()=>drawer.content.closest('dialog')?.close());
   drawer.content.append(carrierApplication);
  }
  if(users && customer.has_support && supportUrl) {
   const support=el('a',labels.opSupport);
   support.href=supportUrl+'#opSupport';
   drawer.content.append(support);
  }
  drawer.content.append(sections,related);
  let recordRevision=0;
  async function showRecords(orders:boolean,offset=0) {
   const request=++recordRevision;
   requests.setAttribute('aria-pressed',String(!orders));
   transports.setAttribute('aria-pressed',String(orders));
   related.replaceChildren(el('p',labels.working));
   const columns='id,reference,origin,destination,status,created_at';
   const base=client.from('transport_inquiries').select(orders?columns+',transport_orders!inner(id)':columns)
    .eq('customer_id',customer.id).order('created_at',{ascending:false}).order('id',{ascending:false});
   const {data,error}=await base.range(offset,offset+pageSize);
   if(request!==recordRevision || !related.isConnected) return;
   related.replaceChildren();
   if(error) {related.append(el('p',labels.error));return;}
   const records=(data ?? []) as unknown as Entry[];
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
   back.addEventListener('click',()=>void showRecords(orders,offset-pageSize));
   more.addEventListener('click',()=>void showRecords(orders,offset+pageSize));
   related.append(back,more);
  }
  requests.addEventListener('click',()=>void showRecords(false));
  transports.addEventListener('click',()=>void showRecords(true));
  void showRecords(false);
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
    row.append(el('h3',customer.display_name || customer.email || labels.customerMissing),el('p',customer.email ?? labels.customerMissing),
     el('p',labels[customer.email_confirmed?'customerConfirmed':'customerUnconfirmed']));
    if(users) row.append(el('p',roles(customer)),el('p',labels.directoryCarrierState+' · '+application(customer)));
    if(users && customer.contact_phone) row.append(el('p',customer.contact_phone));
    if(users && customer.registered_at)
     row.append(el('p',new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium'}).format(new Date(customer.registered_at))));
    row.append(view);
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
