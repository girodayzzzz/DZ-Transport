import type {SupabaseClient} from '@supabase/supabase-js';
import {recordUuid,requestPageHref} from './request-reference.mjs';

type Notice = {
 id:string; event:string; read_at:string|null; created_at:string;
 reference?:string; load_id?:string; quote_id?:string; payment_id?:string;
 target_state?:string; pickup?:string; delivery?:string;
};
type Feed={items:Notice[];unread:number};
type Labels=Record<string,string>;
type Destinations={load:string;history:string};

async function fetchFeed(client:SupabaseClient,offset=0) {
 const {data,error}=await client.rpc('portal_notification_feed',{p_offset:offset,p_limit:31});
 if(error) throw error;
 if(!data || !Array.isArray(data.items)) throw new Error('Notification feed unavailable');
 return data as Feed;
}

let active:ReturnType<typeof makeFeed>|undefined;
function makeFeed(client:SupabaseClient,user:string) {
 const listeners=new Set<(feed:Feed|null)=>void>();
 let current:Feed|null=null;
 let missing=false;
 let pending:Promise<void>|undefined;
 let revision=0;
 const channel=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('dz-notifications-'+user);
 function refresh() {
  if(pending) return pending;
  const version=revision;
  pending=fetchFeed(client).then(feed=>{
   if(version!==revision) return;
   missing=false;
   current=feed;
   for(const render of listeners) render(feed);
  }).catch(error=>{
   missing=error?.code==='PGRST202';
   if(!current) for(const render of listeners) render(null);
  }).finally(()=>{pending=undefined;});
  return pending;
 }
 function resume() {if(!document.hidden) void refresh();}
 const timer=window.setInterval(resume,12000);
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('focus',resume);
 if(channel) channel.onmessage=()=>void refresh();

 return {
  user,
  async available() {if(!current) await refresh();return !missing;},
  subscribe(render:(result:Feed|null)=>void) {
   listeners.add(render);
   if(current) render(current);
   else void refresh();
   return ()=>listeners.delete(render);
  },
  async changed() {
   await pending;
   channel?.postMessage('read');
   await refresh();
  },
  close() {
   revision++;
   listeners.clear();
   channel?.close();
   clearInterval(timer);
   document.removeEventListener('visibilitychange',resume);
   window.removeEventListener('focus',resume);
  }
 };
}

function feedFor(client:SupabaseClient,user:string) {
 if(!active || active.user!==user) {
  active?.close();
  active=makeFeed(client,user);
 }
 return active;
}

export function notificationFeedAvailable(client:SupabaseClient,user:string) {
 return feedFor(client,user).available();
}

export function clearNotificationSession() {
 active?.close();
 active=undefined;
}

function when(row:Notice) {
 return new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'}).format(new Date(row.created_at));
}

function noticeTitle(row:Notice,labels:Labels) {
 if(row.event==='portal_offer') {
  if(!row.pickup || !row.delivery) return labels.notificationNewOffer;
  const regions=new Intl.DisplayNames(document.documentElement.lang,{type:'region'});
  const place=(name:string)=>/^[A-Z]{2}$/.test(name)?regions.of(name) ?? name:name;
  return labels.notificationOfferRoute.replace('{route}',place(row.pickup)+' → '+place(row.delivery));
 }
 return labels[row.target_state==='other_bid_accepted'?'other_bid_accepted':row.event] ?? labels.notificationBell;
}

function noticeLink(row:Notice,labels:Labels,paths:Destinations) {
 const reference=recordUuid(row.reference)?requestPageHref(paths.load,row.reference):null;
 const listing=recordUuid(row.load_id)?paths.load+'?id='+row.load_id:null;
 const offer=recordUuid(row.quote_id)?'#offer-'+row.quote_id:'#request-offers';
 if(row.event==='portal_offer' && reference) return {href:reference+offer,label:labels.notificationOpenOffer};
 if(row.event==='marketplace_bid_accepted' && reference) return {href:reference,label:labels.notificationOpenTransport};
 if(row.event==='inquiry_revision_reopened' && listing) return {href:listing,label:labels.workView};
 if(row.event==='inquiry_revision_offer' && reference && recordUuid(row.target_state))
  return {href:reference+'#offer-'+row.target_state,label:labels.notificationOpenOffer};
 if(/^inquiry_revision_(requested|approved|rejected)$/.test(row.event) && reference)
  return {href:reference+'#inquiry-revision',label:labels.workView};
 if(row.event==='marketplace_bid_closed' && listing) return {href:listing+offer,label:labels.notificationOpenOffer};
 if(row.event==='marketplace_answer' && recordUuid(row.target_state)) return {href:paths.load+'?id='+row.target_state+'#questions',label:labels.workView};
 if(row.event==='marketplace_question' && reference) return {href:reference+'#questions',label:labels.workView};
 if(row.event==='booking_cancellation' && reference) return {href:reference+'#trip-cancellation',label:labels.tripReviewCase};
 if(row.payment_id && reference) return {href:reference+'#request-payment',label:labels.workView};
 return reference?{href:reference,label:labels.workView}:null;
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string) {
 const el=document.createElement(tag);
 if(text) el.textContent=text;
 return el;
}

function noticeList(container:HTMLElement,items:Notice[],labels:Labels,paths:Destinations,mark?:(id:string)=>Promise<void>) {
 const focus=document.activeElement?.closest<HTMLElement>('[data-notice-id]');
 const focusedId=focus && container.contains(focus)?focus.dataset.noticeId:null;
 const list=node('ul');
 list.className='workspace-notifications';
 for(const row of items) {
  const item=node('li');
  item.dataset.noticeId=row.id;
  item.dataset.unread=String(!row.read_at);
  const status=node('span',row.read_at?labels.notificationRead:labels.notificationUnread);
  status.className='notice-read-state';
  const date=node('time',when(row));
  date.dateTime=row.created_at;
  item.append(node('strong',noticeTitle(row,labels)),status,date);
  const target=noticeLink(row,labels,paths);
  if(target) {
   const anchor=node('a',target.label);
   anchor.href=target.href;
   item.append(anchor);
  }
  if(mark && !row.read_at) {
   const button=node('button',labels.markRead);
   button.className='button secondary';
   button.type='button';
   button.addEventListener('click',async()=>{
    button.disabled=true;
    try {await mark(row.id);}
    catch {item.append(node('p',labels.notificationUnavailable));button.disabled=false;}
   });
   item.append(button);
  }
  list.append(item);
 }
 container.replaceChildren(items.length?list:node('p',labels.notificationEmpty));
 if(recordUuid(focusedId)) list.querySelector<HTMLElement>('[data-notice-id="'+focusedId+'"] :is(button,a)')?.focus({preventScroll:true});
}

export function mountNotificationBell(root:HTMLDetailsElement,client:SupabaseClient,user:string,labels:Labels,paths:Destinations) {
 const badge=root.querySelector<HTMLElement>('[data-notice-badge]')!;
 const summary=root.querySelector('summary')!;
 const list=root.querySelector<HTMLElement>('[data-notice-recent]')!;
 const all=root.querySelector<HTMLAnchorElement>('[data-notice-all]')!;
 all.href=paths.history;
 let signature='';
 const unmount=feedFor(client,user).subscribe(feed=>{
  if(!feed) return;
  root.hidden=false;
  badge.hidden=feed.unread===0;
  badge.textContent=feed.unread>99?'99+':String(feed.unread);
  summary.setAttribute('aria-label',labels.notificationBell+(feed.unread?' · '+labels.notificationUnread+' '+feed.unread:''));
  const recent=feed.items.slice(0,5);
  const next=JSON.stringify(recent);
  if(next===signature) return;
  signature=next;
  noticeList(list,recent,labels,paths);
 });
 return ()=>{unmount();root.hidden=true;root.open=false;list.replaceChildren();};
}

export function mountNotificationHistory(panel:HTMLElement,client:SupabaseClient,user:string,labels:Labels,paths:Destinations) {
 const feed=feedFor(client,user);
 const controls=node('div');
 controls.className='actions';
 const all=node('button',labels.notificationMarkAll);
 const more=node('button',labels.notificationOlder);
 for(const button of [all,more]) {
  button.type='button';
  button.className='button secondary';
  button.hidden=true;
 }
 controls.append(all,more);
 const error=node('p');
 error.setAttribute('role','status');
 const list=node('div');
 panel.append(controls,error,list);
 let pages=1;
 let revision=0;
 let signature='';
 async function mark(id?:string) {
  error.textContent='';
  const result=id ? await client.rpc('mark_notification_read',{p_notification:id})
   : await client.rpc('mark_portal_notifications_read');
  if(result.error) throw result.error;
  await feed.changed();
 }
 async function render(first:Feed,force=false) {
  const next=JSON.stringify(first);
  if(!force && next===signature) return;
  signature=next;
  const version=++revision;
  const items=first.items.slice(0,30);
  let hasMore=first.items.length>30;
  try {
   for(let page=1;page<pages && hasMore;page++) {
    const extra=await fetchFeed(client,page*30);
    items.push(...extra.items.slice(0,30));
    hasMore=extra.items.length>30;
   }
  } catch {error.textContent=labels.notificationUnavailable;}
  if(version!==revision || !panel.isConnected) return;
  all.hidden=first.unread===0;
  more.hidden=!hasMore;
  noticeList(list,items,labels,paths,mark);
 }
 let latest:Feed|undefined;
 const dispose=feed.subscribe(result=>{
  if(result) {latest=result;void render(result);}
  else error.textContent=labels.notificationUnavailable;
 });
 more.addEventListener('click',async()=>{
  if(!latest) return;
  more.disabled=true;
  pages++;
  await render(latest,true);
  more.disabled=false;
 });
 all.addEventListener('click',async()=>{
  all.disabled=true;
  try {await mark();}
  catch {error.textContent=labels.notificationUnavailable;}
  finally {all.disabled=false;}
 });
 return dispose;
}
