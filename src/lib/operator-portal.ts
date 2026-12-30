import {mountInquiryTasks} from './manager-operations';
import {setWorkspaceSection,workspaceDisclosure} from './dashboard-navigation';
import type {SupabaseClient} from '@supabase/supabase-js';
import {approvedRole} from './portal-role';
import type {Field} from './portal';
import {operatorReferralLink} from './operator-referral.mjs';

type Context={
 body:HTMLElement;
 labels:Record<string,string>;
 form:(parent:HTMLElement,fields:Field[],caption:string,perform:(values:FormData)=>Promise<void>)=>HTMLFormElement;
 el:<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>HTMLElementTagNameMap[K];
 show:(message:string)=>void;
 client:SupabaseClient;
};
type Account={account_id:string;operator_id:string|null; name:string;acquired_by:string|null;kind:string|null;
 carrier_state:string|null;activated:boolean;inquiry_status:string|null;inquiry_reference:string|null;
 transport_status:string|null;transport_reference:string|null};
type Contact={id:string;name:string;email:string;kind:string;note:string;next_contact:string|null;account_id:string|null;stage:string};
type Operator={id:string;name:string;approved:boolean};
type Thread={account_id:string;name:string;state:string;unread:number;next_task:string|null;note:string|null};
type Message={id:number;sender_role:string;mine:boolean;body:string;created_at:string};
type Rule={id:string;customer_bps:number;carrier_bps:number;customer_days:number;carrier_days:number;cap_bps:number};
type Commission={id:string;reference:string;operator_id:string;kind:string;rule_id:string;applied_bps:number;
 base_minor:number;amount_minor:number;currency:string;state:string;paid_minor:number;adjustment_minor:number;
 payout_reference:string|null;recorded_at:string|null;created_at:string};
type Workspace={code:string|null;totals:{due:number;unverified:number;acquired:number;open:number;unread:number};contacts:Contact[];accounts:Account[];operators:Operator[];
 acquisitions:{kind:string;account_id:string;operator_id:string;attributed_at:string}[]};

function operatorUI({client,labels,el}:Context) {
 const label=(key:string)=>labels[key] ?? key;
 const value=(data:FormData,key:string)=>String(data.get(key) ?? '').trim();
 const field=(name:string,key:string,extra:Partial<Field>={}):Field=>({name,label:label(key),...extra});
 const rpc=async <T>(name:string,args?:Record<string,unknown>)=>{
  const result=await client.rpc(name,args);
  if(result.error) throw new Error(labels.error);
  return result.data as T;
 };
 const date=(text:string)=>new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'}).format(new Date(text));
 const amount=(minor:number,currency:string)=>new Intl.NumberFormat(document.documentElement.lang,{style:'currency',currency}).format(minor/100);
 const button=(key:string,run:()=>void)=>{
  const control=el('button',label(key));
  control.type='button';
  control.className='button secondary';
  control.addEventListener('click',run);
  return control;
 };
 const details=(parent:HTMLElement,key:string)=>{
  const node=el('details');
  node.append(el('summary',label(key)));
  parent.append(node);
  return node;
 };
 const empty=(parent:HTMLElement)=>parent.append(el('p',labels.empty));
 const listItem=(parent:HTMLElement,title:string)=>{
  const card=el('section');
  card.className='operator-record';
  card.append(el('h3',title));
  parent.append(card);
  return card;
 };
 const facts=(target:HTMLElement,rows:[string,string|undefined|null][])=>{
  const dl=el('dl');
  for(const [key,entry] of rows) {
   if(entry) dl.append(el('dt',label(key)),el('dd',entry));
  }
  target.append(dl);
 };
 return {label,value,field,rpc,date,amount,button,details,empty,listItem,facts};
}

function supportInbox(ctx:Context,parent:HTMLElement,initial:Thread[],editable:boolean,managerChannel=false) {
 const {form,el,labels,body}=ctx;
 const {rpc,button,date,label,field,value,empty}=operatorUI(ctx);
 const scope={p_self:!editable};
 const endpoints=managerChannel?
  {threads:'manager_message_threads',history:'manager_message_history',read:'manager_message_read',send:'manager_message_send'}:
  {threads:'operator_support_threads',history:'operator_support_messages',read:'operator_support_read',send:'operator_support_send'};
 const channelScope=managerChannel ? scope : {};
 let provisional:Thread|undefined;
 const threadName=(thread:Thread)=>managerChannel && !editable ? labels.managerPrivateSupport : thread.name;
 const selector=el('div');
 selector.className='operator-thread-list';
 const unread=el('p');
 unread.setAttribute('aria-live','polite');
 const pane=el('section');
 const error=el('p');
 error.setAttribute('role','status');
 parent.append(unread,selector,error,pane);
 let threads=initial;
 let active:string|undefined;
 let latest:Message[]=[];
 let older:Message[]=[];
 let log:HTMLElement|undefined;
 let loading=false;
 let refreshRequested=false;
 let lastSignature='';
 let lastMarked:number|undefined;
 let olderControl:HTMLButtonElement|undefined;
 const perspective:Record<string,string>={account:'opAccount',operator:'opOperator',admin:'opAdmin'};
 const statuses:Record<string,string>={open:'opWaiting',escalated:'opEscalated',closed:'opClosed'};
 function renderThreads() {
  const count=threads.reduce((sum,thread)=>sum+Number(thread.unread),0);
  unread.textContent=labels.workUnread+' · '+count;
  if(managerChannel) {
   body.dataset.managerUnread=String(count);
   body.dispatchEvent(new Event('portal-unread'));
  }
  const signature=JSON.stringify(threads.map(row=>[row.account_id,row.name,row.state,row.unread]));
  if(lastSignature===signature) return;
  lastSignature=signature;
  selector.replaceChildren();
  if(!threads.length) empty(selector);
  for(const thread of threads) {
   const control=button('opSupport',()=>open(thread));
   control.textContent=[threadName(thread),managerChannel ? '' : label(statuses[thread.state]),thread.unread ? labels.workUnread+' · '+thread.unread : ''].filter(Boolean).join(' · ');
   control.setAttribute('aria-pressed',String(thread.account_id===active));
   selector.append(control);
  }
 }
 function paint() {
  if(!log) return;
  const top=log.scrollTop;
  const priorHeight=log.scrollHeight;
  const follow=priorHeight-top-log.clientHeight<45;
  const messages=[...new Map([...older,...latest].map(item=>[item.id,item])).values()].sort((a,b)=>a.id-b.id);
  log.replaceChildren();
  if(!messages.length) empty(log);
  for(const message of messages) {
   const card=el('article');
   card.className=message.mine?'message-bubble message-own':'message-bubble';
   const info=el('p',[message.mine?labels.you:label(perspective[message.sender_role]),date(message.created_at)].join(' · '));
   info.className='message-meta';
   const link=managerChannel && !editable && message.sender_role==='admin'
    ? message.body.match(/\n\n(https:\/\/dz-transport\.eu\/(?:racun|en\/account|de\/konto)\/#my-carrier-application)$/) : null;
   card.append(info,el('p',link ? message.body.slice(0,link.index) : message.body));
   if(link) {
    const action=el('a',labels.carrierRequestOpen);
    action.href=link[1];
    card.append(action);
   }
   log.append(card);
  }
  log.scrollTop=follow ? log.scrollHeight : top+Math.max(0,log.scrollHeight-priorHeight);
 }
 async function refresh() {
  if(!parent.isConnected || document.hidden) return;
  if(loading) {refreshRequested=true;return;}
  loading=true;
  const account=active;
  try {
    threads=await rpc<Thread[]>(endpoints.threads,scope);
   if(provisional) {
    if(threads.some(thread=>thread.account_id===provisional?.account_id)) provisional=undefined;
    else threads.unshift(provisional);
   }
   if(active && !threads.some(thread=>thread.account_id===active)) {
    pane.replaceChildren();
    active=undefined;
   }
   renderThreads();
   if(account && active===account && log && parent.getClientRects().length) {
    const next=await rpc<Message[]>(endpoints.history,{...channelScope,p_account:account});
    if(active!==account) return;
    if(JSON.stringify(next)!==JSON.stringify(latest)) {
     const nextIds=new Set(next.map(message=>message.id));
     older.push(...latest.filter(message=>!nextIds.has(message.id)));
     latest=next;
     paint();
    }
    if(olderControl) olderControl.hidden=latest.length<50 && older.length===0;
    const newest=latest[0]?.id;
    if(newest && lastMarked!==newest) {
     await rpc(endpoints.read,{...channelScope,p_account:account,p_last:newest});
     lastMarked=newest;
     const thread=threads.find(item=>item.account_id===account);
     if(thread) thread.unread=0;
     renderThreads();
    }
   }
   error.textContent='';
  } catch {
   error.textContent=labels.workChatError;
  } finally {
   loading=false;
   if(refreshRequested) {refreshRequested=false;void refresh();}
  }
 }
 function open(thread:Thread) {
  active=thread.account_id;
  latest=[];
  older=[];
  lastMarked=undefined;
  lastSignature='';
  renderThreads();
  pane.replaceChildren(el('h3',threadName(thread)));
  const history=el('div');
  history.setAttribute('role','log');
  history.dataset.chatLog='';
  history.tabIndex=0;
  log=history;
  const more=button('opOlder',()=>void (async()=>{
   const before=Math.min(...[...older,...latest].map(message=>message.id));
   if(!Number.isFinite(before)) return;
   more.disabled=true;
   try {
    const items=await rpc<Message[]>(endpoints.history,{...channelScope,p_account:thread.account_id,p_before:before});
    if(active!==thread.account_id) return;
    older.push(...items);
    paint();
    if(items.length<50) more.hidden=true;
   } catch {error.textContent=labels.workChatError;}
   finally {more.disabled=false;}
  })());
  olderControl=more;
  more.hidden=true;
  pane.append(more,history);
  if(thread.state!=='closed') {
   let pending:{id:string;text:string}|undefined;
   const editor=form(pane,[field('message','message',{type:'textarea',max:3000})],labels.opSend,async data=>{
    const text=value(data,'message');
    if(!pending || pending.text!==text) pending={id:crypto.randomUUID(),text};
    const submit=editor.querySelector('button')!;
    try {
     await rpc(endpoints.send,{...channelScope,p_account:thread.account_id,p_request:pending.id,p_body:text});
     pending=undefined;
     editor.reset();
     submit.textContent=labels.opSend;
     await refresh();
    } catch {
     submit.textContent=labels.opRetry;
     throw new Error(labels.error);
    }
   });
   editor.className='operator-composer';
  }
  if(editable && !managerChannel) {
   const settings=el('details');
   settings.append(el('summary',labels.opTask));
   form(settings,[field('next','opTask',{value:thread.next_task ?? '',optional:true,max:500}),
    field('note','opNote',{value:thread.note ?? '',type:'textarea',optional:true,max:2000}),
    field('state','status',{value:thread.state,options:Object.entries(statuses)
     .filter(([state])=>editable && (parent.dataset.manager==='true' || state!=='closed'))
     .map(([state,key])=>[state,label(key)])})],labels.save,async data=>{
    await rpc('operator_support_update',{p_account:thread.account_id,p_state:value(data,'state'),
     p_task:value(data,'next'),p_note:value(data,'note')});
    settings.open=false;
    await refresh();
   });
   pane.append(settings);
  }
  void refresh();
 }
 renderThreads();
 const timer=window.setInterval(()=>{
  if(!parent.isConnected) {
   window.clearInterval(timer);
   for(const event of ['focus','online','hashchange']) window.removeEventListener(event,wake);
   return;
  }
  if(managerChannel || parent.getClientRects().length) void refresh();
 },6000);
 const wake=()=>void refresh();
 for(const event of ['focus','online','hashchange']) window.addEventListener(event,wake);
 return {
  dispose() {
   window.clearInterval(timer);
   for(const event of ['focus','online','hashchange']) window.removeEventListener(event,wake);
  },
  start(account_id:string,name:string) {
   const existing=threads.find(thread=>thread.account_id===account_id);
   if(existing) {open(existing);return;}
   if(provisional) threads=threads.filter(thread=>thread!==provisional);
   provisional={account_id,name,state:'open',unread:0,next_task:null,note:null};
   threads.unshift(provisional);
   open(provisional);
  }
 };
}

export async function mountManagerMessages(ctx:Context,parent:HTMLElement,manager:boolean) {
 const response=await ctx.client.rpc('manager_message_threads',{p_self:!manager});
 if(response.error || !Array.isArray(response.data)) return;
 parent.classList.add('operator-support','manager-private-messages');
 return supportInbox(ctx,parent,response.data as Thread[],manager,true);
}

export async function mountAccountSupport(ctx:Context) {
 const {el,body,labels}=ctx;
 const {rpc}=operatorUI(ctx);
 try {
  const own=await rpc<Thread[]>('operator_support_threads',{p_self:true});
  if(!own.length) return;
  const section=el('section');
  section.className='operator-section operator-support';
  section.id='operator-support';
  section.append(el('h2',labels.opSupport),el('p',labels.opSupportHelp));
  body.append(section);
  supportInbox(ctx,section,own,false);
  return section;
 } catch {
  // Account settings remain available while the optional operator rollout is disabled.
 }
}

export async function mountOperator(ctx:Context & {register:string;manager:boolean}) {
 const {body,form,el,labels,show,client,register,manager}=ctx;
 const {label,value,field,rpc,date,amount,button,details,empty,listItem,facts}=operatorUI(ctx);
 const lang=document.documentElement.lang;
 const roleOptions:[string,string][]=[['customer',labels.opCustomer],['carrier',labels.opCarrier]];
 const sections=new Map<string,HTMLElement>();
 const navigation=el('nav');
 navigation.className='operator-navigation workspace-navigation';
 navigation.setAttribute('aria-label',labels.operator);
 const dashboard=el('div');
 dashboard.className='operator-dashboard';
 dashboard.append(navigation);
 const {disclosure,links:secondary}=workspaceDisclosure(labels.dashboardMore);
 const titles:Record<string,string>={opSupport:'workspaceOperatorActivity',opInvitations:'workspaceOperatorReferrals'};
 body.append(dashboard);
 for(const key of ['opOverview','opContacts','opSupport','opInvitations','opCommission',...(manager?['opSetup']:['managerTasks'])]) {
  const section=el('article');
  section.id=key;
  section.className='operator-section';
  section.append(el('h2',label(key)));
  const link=el('a',label(titles[key] ?? key));
  link.href='#'+key;
  (['opCommission','opSetup','managerTasks'].includes(key)?secondary:navigation).append(link);
  dashboard.append(section);
  sections.set(key,section);
 }
 navigation.append(disclosure);
 function select() {
  const target=location.hash.slice(1);
  const record=document.getElementById(target);
  const parent=record && dashboard.contains(record)?record.closest('.operator-section')?.id:undefined;
  const selected=sections.has(target)?target:parent ?? 'opOverview';
  for(const [key,section] of sections) section.hidden=key!==selected;
  for(const link of navigation.querySelectorAll('a')) {
   if(link.hash==='#'+selected) link.setAttribute('aria-current','location');
   else link.removeAttribute('aria-current');
  }
  navigation.toggleAttribute('data-secondary-current',Boolean(secondary.querySelector('[aria-current]')));
  setWorkspaceSection(label(titles[selected] ?? selected));
  if(parent && record) record.scrollIntoView({block:'start'});
 }
 window.addEventListener('hashchange',()=>{
  select();
  if(!overview.hidden) void renderOverview().catch(()=>show(labels.error));
 });
 select();
 const content=(key:string)=>sections.get(key)!;
 const overview=content('opOverview');
 const contacts=content('opContacts');
 const invite=content('opInvitations');
 const support=content('opSupport');
 const finance=content('opCommission');
 if(!manager) {
  const panel=content('managerTasks');
  const tasks=el('div');
  panel.append(tasks);
  void mountInquiryTasks(tasks,{client,labels,el,form}).then(available=>{
   if(available) return;
   sections.delete('managerTasks');
   panel.remove();
   navigation.querySelector('[href="#managerTasks"]')?.remove();
   select();
  });
 }
 const directory=el('div');
 const contactForm=form(contacts,[field('search','search',{type:'search',optional:true,max:120}),
  field('kind','opKind',{options:[['',labels.all],...roleOptions],optional:true})],labels.search,async data=>{
  await loadDirectory(value(data,'search'),value(data,'kind'));
 });
 const currentFilter=()=>new FormData(contactForm);
 if(!manager) form(details(contacts,'opLead'),[field('kind','opKind',{options:roleOptions}),field('name','name',{max:120}),
  field('email','email',{type:'email',max:254}),field('note','opNote',{type:'textarea',optional:true,max:2000}),
  field('next','opNextContact',{type:'date',optional:true})],labels.save,async data=>{
   await rpc('operator_save_contact',{p_id:null,p_kind:value(data,'kind'),p_name:value(data,'name'),p_email:value(data,'email'),
    p_note:value(data,'note'),p_next:value(data,'next')||null});
   await refreshDirectory();
  });
 contacts.append(directory);
 let workspace:Workspace={code:null,totals:{due:0,unverified:0,acquired:0,open:0,unread:0},contacts:[],accounts:[],operators:[],acquisitions:[]};
 const contactStage:Record<string,string>={lead:'opLead',invited:'opInvited',awaiting_confirmation:'opUnfinished',registered:'opRegistered'};
 function contactRow(contact:Contact) {
  const card=listItem(directory,contact.name);
  card.id='operator-contact-'+contact.id;
  const account=workspace.accounts.find(account=>account.account_id===contact.account_id);
  facts(card,[
   ['email',contact.email],['opKind',label(contact.kind==='carrier'?'opCarrier':'opCustomer')],
   ['status',label(account?.activated?'opActive':contactStage[contact.stage])],
   ['opNextContact',contact.next_contact],['opNote',contact.note]
  ]);
  if(manager) return;
  form(details(card,'update'),[field('name','name',{value:contact.name,max:120}),
   field('note','opNote',{value:contact.note,type:'textarea',optional:true,max:2000}),
   field('next','opNextContact',{type:'date',value:contact.next_contact ?? '',optional:true})],labels.save,async data=>{
   await rpc('operator_save_contact',{p_id:contact.id,p_kind:contact.kind,p_name:value(data,'name'),p_email:contact.email,
    p_note:value(data,'note'),p_next:value(data,'next')||null});
   await refreshDirectory();
  });
  if(!contact.account_id) {
   const feedback=el('p');
   feedback.setAttribute('role','status');
   const send=button('opInvite',()=>void (async()=>{
    send.disabled=true;
    feedback.textContent=labels.working;
    try {
     const {data}=await client.auth.getSession();
     if(!data.session) throw new Error(labels.accessDenied);
     const response=await fetch(import.meta.env.BASE_URL+'api/operator-invite',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
      body:JSON.stringify({contact:contact.id,lang})
     });
     feedback.textContent=response.ok?labels.opInviteSent:labels.opInviteFailure;
    } catch {feedback.textContent=labels.opInviteFailure;}
    finally {send.disabled=false;}
   })());
   card.append(send,feedback);
  }
 }
 function accountRow(account:Account) {
  const card=listItem(directory,account.name);
  const operatorName=(id:string|null)=>workspace.operators.find(row=>row.id===id)?.name ?? id ?? labels.opUnassign;
  facts(card,[
   ['status',account.activated?labels.opActive:labels.opRegistered],
   ['opCarrierState',account.carrier_state && label(account.carrier_state)],
   ['opInquiryState',account.inquiry_status && [label(account.inquiry_status),account.inquiry_reference].filter(Boolean).join(' · ')],
   ['opTransportState',account.transport_status && [label(account.transport_status),account.transport_reference].filter(Boolean).join(' · ')],
   ...(manager?[['opAssignee',operatorName(account.operator_id)],['opAcquired',account.acquired_by?operatorName(account.acquired_by):null]] as [string,string|null][]:[])
  ]);
  if(manager) {
   ownerForm(card,account.account_id,account.operator_id);
   if(account.acquired_by) form(details(card,'opCorrection'),[
    field('operator','opAcquired',{options:operatorOptions(false),value:account.acquired_by}),
    field('reason','opRevision',{min:3,max:500})
   ],labels.opCorrection,async data=>{
    await rpc('operator_correct_attribution',{p_account:account.account_id,p_operator:value(data,'operator'),p_reason:value(data,'reason')});
    await refreshDirectory();
   });
  }
 }
 const operatorOptions=(unassigned:boolean):[string,string][]=>
  [...(unassigned?[['',labels.opUnassign] as [string,string]]:[]),...workspace.operators.filter(row=>row.approved).map(row=>[row.id,row.name] as [string,string])];
 function ownerForm(parent:HTMLElement,account:string,current:string|null) {
  form(details(parent,'opAssign'),[
   field('operator','opAssignee',{options:operatorOptions(true),value:current ?? '',optional:true}),
   field('reason','opRevision',{min:3,max:500})
  ],labels.opAssign,async data=>{
   await rpc('operator_set_owner',{p_account:account,p_operator:value(data,'operator')||null,p_reason:value(data,'reason')});
   show(labels.saved);
   await refreshDirectory();
  });
 }
 async function loadDirectory(search='',kind='') {
  workspace=await rpc<Workspace>('operator_workspace',{p_search:search,p_kind:kind||null});
  directory.replaceChildren();
  if(!workspace.contacts.length && !workspace.accounts.length) empty(directory);
  for(const contact of workspace.contacts) contactRow(contact);
  for(const account of workspace.accounts) accountRow(account);
 }
 async function refreshDirectory() {
  const filter=currentFilter();
  await loadDirectory(value(filter,'search'),value(filter,'kind'));
  await renderOverview();
 }
 async function threads() {return rpc<Thread[]>('operator_support_threads');}
 const dateMonth=()=>new Date().toISOString().slice(0,7);
 async function commissions(month:string) {
  const rows:Commission[]=[];
  for(let offset=0;;offset+=100) {
   const batch=await rpc<Commission[]>('operator_commissions',{p_month:month+'-01',p_offset:offset});
   rows.push(...batch);
   if(batch.length<100) return rows;
  }
 }
 const indicators=el('div');
 indicators.className='operator-indicators';
 overview.append(indicators);
 function indicator(key:string,target:string,metric:number|string) {
  const anchor=el('a');
  anchor.href='#'+target;
  anchor.append(el('strong',String(metric)),el('span',label(key)));
  indicators.append(anchor);
 }
 const followUps=el('ul');
 overview.append(followUps);
 async function renderOverview() {
  const [{totals:counts,contacts:followUpContacts},money]=await Promise.all([rpc<Workspace>('operator_workspace'),commissions(dateMonth())]);
  indicators.replaceChildren();
  indicator('opToday','opContacts',counts.due);
  followUps.replaceChildren();
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana'}).format(new Date());
  for(const entry of followUpContacts.filter(contact=>contact.next_contact && contact.next_contact<=today)
   .sort((a,b)=>String(a.next_contact).localeCompare(String(b.next_contact))).slice(0,5)) {
   const item=el('li');
   const target=el('a',entry.name);
   target.href='#operator-contact-'+entry.id;
   target.addEventListener('click',event=>{
    event.preventDefault();
    void (async()=>{
     if(!document.getElementById(target.hash.slice(1))) {
      contactForm.reset();
      await loadDirectory();
     }
     location.hash=target.hash;
     document.getElementById(target.hash.slice(1))?.scrollIntoView({block:'start'});
    })().catch(()=>show(labels.error));
   });
   item.append(target,' · '+label(entry.next_contact === today?'opNextContact':'opOverdue')+' · '+entry.next_contact);
   followUps.append(item);
  }
  indicator('opUnfinished','opContacts',counts.unverified);
  indicator('opOpen','opSupport',counts.open);
  indicator('workUnread','opSupport',counts.unread);
  const totals=new Map<string,number>();
  for(const row of money) if(row.state==='confirmed') totals.set(row.currency,(totals.get(row.currency) ?? 0)+row.amount_minor);
  indicator('opCommission','opCommission',[...totals].map(([currency,minor])=>amount(minor,currency)).join(' · ') || '—');
  indicator('opAcquisitions','opInvitations',counts.acquired);
 }
 await loadDirectory();
 select();
 invite.append(el('p',labels.opInvitationHelp));
 if(workspace.code) {
  for(const [kind,title] of roleOptions) {
   const row=listItem(invite,title);
   const target=operatorReferralLink(new URL(register,location.origin).href,kind,workspace.code,false);
   const input=el('input');
   input.readOnly=true;
   input.value=target;
   input.setAttribute('aria-label',title);
   const note=el('p');
   note.setAttribute('role','status');
   row.append(input,button('opCopy',()=>void navigator.clipboard.writeText(target).then(()=>{
    note.textContent=labels.opCopied;
   }).catch(()=>{input.select();})),note);
  }
 }
 const acquisitionList=el('div');
 invite.append(el('h3',labels.opAcquisitions),acquisitionList);
 if(!workspace.acquisitions.length) empty(acquisitionList);
 for(const row of workspace.acquisitions) {
  facts(acquisitionList,[['opKind',row.kind==='carrier'?labels.opCarrier:labels.opCustomer],
   ['date',date(row.attributed_at)],['reference',row.account_id],...(manager?[['opAcquired',workspace.operators.find(item=>item.id===row.operator_id)?.name ?? row.operator_id]] as [string,string][]:[])]);
 }
 support.dataset.manager=String(manager);
 support.append(el('p',labels.opSupportHelp));
 supportInbox(ctx,support,await threads(),true);

 const monthInput=form(finance,[field('month','opMonth',{type:'month',value:dateMonth()})],labels.search,
  async data=>renderCommissions(value(data,'month')));
 const results=el('div');
 finance.append(results);
 const rule=el('div');
 finance.append(rule);
 const stats:Record<string,string>={pending:'opPending',confirmed:'opConfirmed',void:'opVoid'};
 async function renderCommissions(month:string) {
  const entries=await commissions(month);
  results.replaceChildren();
  if(manager && entries.length) results.append(button('opExport',()=>downloadCSV(entries,month)));
  if(!entries.length) empty(results);
  for(const entry of entries) {
   const row=listItem(results,entry.reference);
   facts(row,[
    ['opKind',entry.kind==='carrier'?labels.opCarrier:labels.opCustomer],['status',label(stats[entry.state])],
    ['opBase',amount(entry.base_minor,entry.currency)],['opRule',entry.applied_bps/100+' %'],['opCommission',amount(entry.amount_minor,entry.currency)],
    ['opPaid',entry.paid_minor ? [amount(entry.paid_minor,entry.currency),entry.payout_reference,entry.recorded_at && date(entry.recorded_at)].filter(Boolean).join(' · ') : null],
    ['opAdjustment',entry.adjustment_minor ? amount(entry.adjustment_minor,entry.currency) : null],
    ...(manager?[['opOperator',workspace.operators.find(operator=>operator.id===entry.operator_id)?.name ?? entry.operator_id]] as [string,string][]:[])
   ]);
   if(manager && entry.state==='confirmed' && !entry.paid_minor && entry.amount_minor>0)
    form(details(row,'opRecordPayout'),[field('reference','opPayoutRef',{min:3,max:200})],labels.opRecordPayout,async data=>{
     await rpc('operator_record_payout',{p_commission:entry.id,p_amount_minor:entry.amount_minor,p_reference:value(data,'reference')});
     await renderCommissions(value(new FormData(monthInput),'month'));
    });
  }
 }
 async function ruleEditor() {
  const [current]=await rpc<Rule[]>('operator_current_rule');
  rule.replaceChildren(el('h3',labels.opRule),el('p',labels.opBasisHelp));
  if(!current) rule.append(el('p',labels.opNoRule));
  const fields=[
   ['customer_bps','opCustomerBps',0,10000],['carrier_bps','opCarrierBps',0,10000],['cap_bps','opCap',0,10000],
   ['customer_days','opCustomerDays',1,3650],['carrier_days','opCarrierDays',1,3650]
  ] as const;
  if(current) facts(rule,fields.map(([name,key])=>[key,String(current[name])]));
  if(manager) form(rule,[...fields.map(([name,key,min,max])=>field(name,key,{
   type:'number',min,max,value:current?String(current[name]):undefined
  })),field('reason','opRevision',{min:3,max:500})],labels.save,async data=>{
   await rpc('operator_set_rule',Object.fromEntries([
    ...fields.map(([name])=>['p_'+name,Number(value(data,name))]),['p_reason',value(data,'reason')]
   ]));
   await ruleEditor();
   show(labels.saved);
  });
 }
 if(manager) {
  const setup=content('opSetup');
  const account=el('div');
  form(setup,[field('email','email',{type:'email',max:254})],labels.opFindAccount,async data=>{
   const [found]=await rpc<{id:string;name:string}[]>('operator_admin_find_account',{p_email:value(data,'email')});
   account.replaceChildren();
   if(!found) {empty(account);return;}
   listItem(account,found.name);
   for(const [approved,caption] of [[true,'opGrant'],[false,'opRevoke']] as const)
    form(details(account,caption),[field('reason','opRevision',{min:3,max:500})],labels[caption],async input=>{
     await rpc('operator_set_role',{p_operator:found.id,p_approved:approved,p_reason:value(input,'reason')});
     await refreshDirectory();
     show(labels.saved);
    });
   ownerForm(account,found.id,workspace.accounts.find(row=>row.account_id===found.id)?.operator_id ?? null);
  });
  setup.append(account);
  const audit=details(setup,'opAudit');
  const log=el('div');
  const actions:Record<string,string>={role:'opSetup',support_owner:'opAssign',attribution:'opCorrection',
   commission_rule:'opRule',payout_recorded:'opRecordPayout'};
  form(audit,[],labels.opAudit,async()=>{
   const entries=await rpc<{record_id:string;action:string;reason:string;created_at:string}[]>('operator_audit_log');
   log.replaceChildren();
   if(!entries.length) empty(log);
   for(const entry of entries) facts(log,[['status',label(actions[entry.action])],
    ['reference',entry.record_id],['opRevision',entry.reason],['date',date(entry.created_at)]]);
  });
  audit.append(log);
 }
 await Promise.all([renderOverview(),renderCommissions(dateMonth()),ruleEditor()]);
 show('');
 const recheck=async()=>{
  if(document.hidden || !dashboard.isConnected) return;
  const {data}=await client.auth.getSession();
  if(!data.session) return;
  const role=await approvedRole(client,data.session.user.id,manager?'admin':'operator');
  if(role.error) return;
  const assurance=manager ? await client.auth.mfa.getAuthenticatorAssuranceLevel() : null;
  if(assurance?.error) return;
  if(!role.data || (manager && assurance?.data?.currentLevel!=='aal2')) {
   window.clearInterval(heartbeat);
   body.replaceChildren();
   show(labels.accessDenied);
  }
 };
 const heartbeat=window.setInterval(()=>void recheck(),12000);
}

export function downloadCSV(entries:Commission[],month:string) {
 const columns=['id','reference','operator_id','kind','rule_id','applied_bps','base_minor','amount_minor','currency',
  'state','paid_minor','adjustment_minor','payout_reference','recorded_at','created_at'] as const;
 const cell=(value:unknown)=>{
  const text=String(value ?? '');
  return '"'+(/^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'"+text : text).replaceAll('"','""')+'"';
 };
 const data=[columns.join(','),...entries.map(row=>columns.map(key=>cell(row[key])).join(','))].join('\r\n');
 const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
 const anchor=document.createElement('a');
 anchor.href=url;
 anchor.download='dz-affiliate-'+month+'.csv';
 anchor.click();
 window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
