import type {SupabaseClient} from '@supabase/supabase-js';
import type {Field} from './portal';
import {workspacePanel} from './workspace-panel';

type Customer={
 id:string; display_name:string|null; email:string|null; email_confirmed:boolean; registered_at:string|null;
 contact_phone:string|null; business_name:string|null; account_type:string|null; has_inquiries:boolean;
};
type Entry={id:string;reference:string;origin:string;destination:string;status:string;created_at:string};
type Directory={
 client:SupabaseClient; panel:HTMLElement; labels:Record<string,string>;
 form:(parent:HTMLElement,fields:Field[],label:string,submit:(data:FormData)=>Promise<void>)=>HTMLFormElement;
};

export function mountCustomerDirectory({client,panel,labels,form}:Directory) {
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
 const drawer=workspacePanel(panel,labels.workClose,'workspace-drawer customer-directory-drawer');
 const controls=el('div');
 controls.className='dashboard-pager';
 const previous=button(labels.dashboardPreviousPage);
 const next=button(labels.dashboardNextPage);
 const guests=button(labels.customerGuestInquiries);
 guests.setAttribute('aria-pressed','false');
 controls.append(previous,next);
 const filters=form(panel,[
  {name:'search',label:labels.customerSearch,type:'search',max:120,optional:true},
  {name:'state',label:labels.accountState,options:[['all',labels.all],['confirmed',labels.customerConfirmed],['unconfirmed',labels.customerUnconfirmed]]},
  {name:'activity',label:labels.customerActivity,options:[['all',labels.all],['active',labels.customerActive],['past',labels.customerPast],['no_inquiries',labels.customerNoInquiries]]}
 ],labels.search,async data=>{
  selection={
   p_search:String(data.get('search') ?? '').trim(),
   p_state:String(data.get('state') ?? 'all'),
   p_activity:String(data.get('activity') ?? 'all')
  };
  guests.setAttribute('aria-pressed','false');
  await render(0);
 });
 panel.append(guests,status,results,controls);
 let selection={p_search:'',p_state:'all',p_activity:'all'};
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
  drawer.open(customer.display_name || customer.email || labels.customerDirectory,undefined,trigger);
  const info=el('dl');
  fact(info,'accountEmail',customer.email);
  fact(info,'accountState',labels[customer.email_confirmed?'customerConfirmed':'customerUnconfirmed']);
  fact(info,'accountPhone',customer.contact_phone);
  fact(info,'registeredBusinessName',customer.business_name);
  fact(info,'customerRegistered',customer.registered_at ? new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium'}).format(new Date(customer.registered_at)) : null);
  const sections=el('div');
  const requests=button(labels.myInquiries);
  const transports=button(labels.workspaceManagerTransports);
  sections.className='dashboard-pager';
  sections.append(requests,transports);
  const related=el('div');
  related.setAttribute('aria-live','polite');
  drawer.content.append(info,sections,related);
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
    row.append(el('h3',entry.origin+' → '+entry.destination),el('p',entry.reference+' · '+(labels[entry.status] ?? entry.status)),recordLink(entry.id));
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
   : await client.rpc('manager_customer_directory',{...selection,p_offset:position*pageSize,p_limit:pageSize+1});
  if(version!==revision || !panel.isConnected) return;
  results.replaceChildren();
  if(response.error || !Array.isArray(response.data)) {
   status.textContent=labels.customerDirectoryUnavailable;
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
    row.append(el('h3',entry.origin+' → '+entry.destination),el('p',entry.reference),recordLink(entry.id));
   } else {
    const customer=record as Customer;
    const view=button(labels.customerOpen);
    view.addEventListener('click',()=>open(customer,view));
    row.append(el('h3',customer.display_name || customer.email || labels.customerMissing),el('p',customer.email ?? labels.customerMissing),
     el('p',labels[customer.email_confirmed?'customerConfirmed':'customerUnconfirmed']),view);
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
 return ()=>{if(!started) void render(0);};
}
