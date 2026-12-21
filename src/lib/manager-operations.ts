import {workspaceReference} from './workspace-reference';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Field} from './portal';

export const managerOperationsCopy={
 managerRouteCustomerChecked:['Naročnik je ob oddaji potrdil pregled vnesene relacije.','The customer confirmed the submitted route details.','Der Auftraggeber hat die eingegebenen Streckendaten bestätigt.'],
 expiredPickup:['Pretečen prevzem','Expired pickup','Abholtermin abgelaufen'],
 managerPickupSoon:['Prevzem v naslednjih dveh koledarskih dneh','Pickup within the next two calendar days','Abholung innerhalb der nächsten zwei Kalendertage'],
 managerPickupToday:['Prevzem danes','Pickup today','Abholung heute'],
 managerPickupIn:['Do prevzema: {days}','Pickup in {days}','Abholung in {days}'],
 managerPublicationChecklist:['Pregled pred objavo','Checks before publication','Prüfung vor Veröffentlichung'],
 managerPublicationRequired:['Obvezno pred objavo','Required before publication','Vor Veröffentlichung erforderlich'],
 managerPublicationReview:['Potreben ročni pregled','Review before publishing','Vor Veröffentlichung prüfen'],
 managerPublicationDateOrder:['Datum dostave je pred datumom prevzema.','The delivery date is before pickup.','Das Zustelldatum liegt vor der Abholung.'],
 managerPublicationDatePast:['Termin je že potekel.','The date has already passed.','Der Termin liegt in der Vergangenheit.'],
 managerQueueIntro:['Preglej odprte primere in odpri naslednje opravilo.','Review open cases and take the next action.','Prüfen Sie offene Fälle und öffnen Sie die nächste Aufgabe.'],
 managerOpenQueue:['Odpri čakalno vrsto','Open work queue','Warteschlange öffnen'],
 managerQueueFilters:['Filtri čakalne vrste','Queue filters','Filter für die Warteschlange'],
 managerQueueSort:['Razvrsti','Sort by','Sortieren nach'],
 managerQueueOldest:['Najstarejša oddaja','Oldest submission','Älteste Einreichung'],
 managerQueueRecent:['Zadnja sprememba','Most recently updated','Zuletzt geändert'],
 managerQueueReset:['Ponastavi','Reset filters','Filter zurücksetzen'],
 managerQueueResults:['Prikazani primeri: {count}','Cases shown: {count}','Angezeigte Fälle: {count}'],
 managerQueueEmpty:['Za izbrane filtre ni odprtih primerov.','No open cases match these filters.','Zu diesen Filtern gibt es keine offenen Fälle.'],
 managerQueueLimit:['Prikaz zajema največ 50 primerov iz čakalne vrste. Za določen primer vnesi referenco.','The queue returns up to 50 cases. Search by reference to find a specific case.','Die Warteschlange liefert bis zu 50 Fälle. Suchen Sie einen bestimmten Fall über seine Referenz.'],
 managerOverviewFinance:['Finančni pregled','Financial summary','Finanzübersicht'],
 managerEntryTitle:['Prijava v DZ Transport Manager','Sign in to DZ Transport Manager','Bei DZ Transport Manager anmelden'],
 managerEntryIntro:['Odpri čakalno vrsto, povpraševanja in upravljanje prevozov. Za dostop potrebuješ odobren skrbniški račun in večfaktorsko preverjanje (MFA).','Open the work queue, inquiries and transport management. Access requires an approved administrator account and multi-factor authentication (MFA).','Öffnen Sie die Warteschlange, Anfragen und die Transportverwaltung. Der Zugang erfordert ein genehmigtes Administratorkonto und eine Mehrfaktor-Authentifizierung (MFA).'],
 managerNextAction:['Za ukrepanje','Needs attention','Handlungsbedarf'],
 managerNewItems:['Nova povpraševanja','New inquiries','Neue Anfragen'],
 managerCorrectionItems:['Prejete dopolnitve','Updates to review','Ergänzungen prüfen'],
 managerAwaitingOffers:['Objave brez ponudb','Listings without offers','Anzeigen ohne Angebote'],
 managerActiveTransports:['Aktivni prevozi','Active transports','Laufende Transporte'],
 managerOpenInquiry:['Odpri povpraševanje','Open inquiry','Anfrage öffnen'],
 managerReviewCorrection:['Preglej dopolnitev','Review update','Ergänzung prüfen'],
 managerDetailsCargo:['Kontakt in tovor','Contact and cargo','Kontakt und Ladung'],
 managerDetailsHistory:['Potek in opombe','Progress and notes','Verlauf und Notizen'],
 managerChanges:['Spremenjeni podatki','Changed details','Geänderte Angaben'],
 managerBefore:['Prej','Before','Vorher'],
 managerAfter:['Po dopolnitvi','After update','Nach der Ergänzung'],
 managerTasks:['Zadolžitve in opomniki','Tasks and reminders','Aufgaben und Erinnerungen'],
 managerTask:['Zadolžitev','Task','Aufgabe'],
 managerTaskAssignee:['Odgovorna oseba','Assignee','Zuständig'],
 managerTaskUnassigned:['Brez odgovorne osebe','Unassigned','Nicht zugewiesen'],
 managerTaskDescription:['Naslednji korak','Next step','Nächster Schritt'],
 managerTaskDeadline:['Rok','Due date','Fällig am'],
 managerTaskSave:['Shrani zadolžitev','Save task','Aufgabe speichern'],
 managerTaskComplete:['Označi kot opravljeno','Mark as complete','Als erledigt markieren'],
 managerTaskHistory:['Zgodovina zadolžitev','Task history','Aufgabenverlauf'],
 managerTaskPrivacy:['Opis je viden dodeljenemu operaterju. Vpiši opravilo brez osebnih podatkov stranke.','The assigned operator can see the description. Enter the task without the customer’s personal details.','Die zuständige Person sieht die Beschreibung. Geben Sie die Aufgabe ohne personenbezogene Kundendaten ein.'],
 managerTaskOverdue:['Zamujeno','Overdue','Überfällig'],
 managerTaskToday:['Danes','Today','Heute'],
 managerTaskUpcoming:['Prihajajoče','Upcoming','Bevorstehend'],
 managerTask_created:['Ustvarjeno','Created','Erstellt'],
 managerTask_updated:['Spremenjeno','Updated','Aktualisiert'],
 managerTask_reassigned:['Predano','Reassigned','Neu zugewiesen'],
 managerTask_completed:['Opravljeno','Completed','Erledigt'],
 managerResponse:['Odzivnost prevoznikov','Carrier response','Reaktionszeit der Frachtführer'],
 managerResponseMissed:['Brez ponudbe v 24 urah','No offer within 24 hours','Kein Angebot innerhalb von 24 Stunden'],
 managerResponseFirst:['Povprečen čas do prve ponudbe','Average time to first offer','Durchschnitt bis zum ersten Angebot'],
 managerResponseCases:['Pokaži objave','Show listings','Anzeigen ansehen'],
 managerResponseAll:['Vse relacije','All routes','Alle Strecken'],
 managerResponseSample:['Objave, stare vsaj 24 ur','Listings at least 24 hours old','Anzeigen, die mindestens 24 Stunden alt sind'],
};

type El=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>HTMLElementTagNameMap[K];
type Form=(parent:HTMLElement,fields:Field[],caption:string,run:(values:FormData)=>Promise<void>)=>HTMLFormElement;
type UI={client:SupabaseClient;labels:Record<string,string>;el:El;form:Form};
type OpenInquiry=(id:string,title:string,trigger:HTMLElement,focus?:string)=>Promise<void>;
type AttentionKind='new'|'corrections'|'noOffers'|'active';
type Ticket={id:string;reference:string;origin:string;destination:string;status:string;created_at:string;published_at?:string|null;kind:AttentionKind;next_actor?:'customer'|'manager'|null};
type Attention={counts:Partial<Record<AttentionKind,number>>;items:Ticket[]};
type Task={id:string;inquiry_id:string|null;reference:string;description:string;due_on:string;updated_at:string;assignee?:string|null;due_state?:string;assignee_id?:string|null};
type TaskEntry={event:string;created_at:string;description:string;due_on:string;assignee?:string|null};
type TaskSettings={open:Task|null;editable:boolean;assignees:{id:string;label:string}[];history:TaskEntry[]};
type ResponseCase={id:string;reference:string;origin:string;destination:string;status:string;first_published_at:string;first_offer:string|null};
type Report={totals:{mature:number;missed:number;first_offer_hours:number|null;answered_sample:number};
 routes:{origin_country:string;destination_country:string;sample:number;missed:number}[];cases:ResponseCase[]};

function date(value:string,withTime=false) {
 return new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeStyle:withTime?'short':undefined,timeZone:'Europe/Ljubljana'}).format(new Date(value));
}
function button(el:El,text:string,run:()=>void,kind='secondary') {
 const result=el('button',text);
 result.type='button';
 result.className='button '+kind;
 result.addEventListener('click',run);
 return result;
}
function listStatus(el:El) {
 const status=el('p');
 status.setAttribute('role','status');
 return status;
}
function pagination(ui:UI,previous:()=>void,next:()=>void) {
 const {el,labels}=ui;
 const row=el('div');
 row.className='dashboard-pager';
 const back=button(el,labels.dashboardPreviousPage,previous);
 const more=button(el,labels.dashboardNextPage,next);
 row.append(back,more);
 return {row,back,more};
}
function inquiryButton(ui:UI,id:string,title:string,label:string,open:OpenInquiry,focus?:string) {
 const {el,labels}=ui;
 const result=button(el,label,()=>{
  result.disabled=true;
  void open(id,title,result,focus).catch(()=>{
   const error=listStatus(el);
   error.textContent=labels.error;
   result.after(error);
  }).finally(()=>{result.disabled=false;});
 });
 return result;
}

const groups=[
 ['new','managerNewItems','managerOpenInquiry','workManagerNext','publication'],
 ['corrections','managerCorrectionItems','managerReviewCorrection','workManagerNext','revision'],
 ['noOffers','managerAwaitingOffers','managerOpenInquiry','workCarrierNext','offers'],
 ['active','managerActiveTransports','workViewProgress','workCarrierNext','history'],
] as const;

export async function mountManagerAttention(parent:HTMLElement,ui:UI,open:OpenInquiry,age:(created:string)=>string) {
 const {el,labels,client}=ui;
 const first=await client.rpc('manager_attention');
 if(first.error || !first.data?.counts) return;
 const panel=parent;
 panel.append(el('h2',labels.managerNextAction));
 const filters=el('div');
 filters.className='manager-attention-filters';
 const controls=new Map<AttentionKind|'all',HTMLButtonElement>();
 const items=el('div');
 items.className='manager-ticket-grid';
 const status=listStatus(el);
 let selected:AttentionKind|'all'='all';
 let offset=0;
 let request=0;
 const pager=pagination(ui,()=>void load(selected,offset-20),()=>void load(selected,offset+20));
 panel.append(filters,status,items,pager.row);
 async function load(kind:typeof selected,position=0,initial?:Attention) {
  const version=++request;
  if(position<0) return;
  if(!initial) status.textContent=labels.working;
  const response=initial?{data:initial,error:null}:await client.rpc('manager_attention',{p_kind:kind,p_offset:position});
  if(request!==version || !panel.isConnected) return;
  if(response.error || !response.data?.counts) {status.textContent=labels.error;return;}
  selected=kind;offset=position;
  const data=response.data as Attention;
  const options=[['all','all'],...groups.map(([id,text])=>[id,text])] as [typeof selected,string][];
  for(const [id,title] of options) {
   const count=id==='all'?Object.values(data.counts).reduce((sum,value)=>sum+value,0):data.counts[id] ?? 0;
   let control=controls.get(id);
   if(!control) {
    control=button(el,'',()=>void load(id));
    controls.set(id,control);
    filters.append(control);
   }
   control.textContent=labels[title]+' · '+count;
   control.setAttribute('aria-pressed',String(kind===id));
  }
  items.replaceChildren();
  for(const [id,title,action,responsible,focus] of groups) {
   const matches=data.items.filter(row=>row.kind===id);
   if(!matches.length) continue;
   const column=el('section');
   column.append(el('h4',labels[title]));
   for(const row of matches) {
    const card=el('article');
    card.className='manager-ticket';
    const route=row.origin+' → '+row.destination;
    const actor=id==='active' && row.next_actor ? row.next_actor==='customer'?'workCustomerNext':'workManagerNext' : responsible;
    card.append(el('h5',route),workspaceReference(labels.workspaceInquiryRef,row.reference),el('p',[labels[row.status] ?? row.status,age(row.created_at),labels[actor]].filter(Boolean).join(' · ')),
     inquiryButton(ui,row.id,route,labels[action],open,focus));
    if(row.published_at && id==='noOffers') card.insertBefore(el('p',labels.journeySincePublication+' · '+age(row.published_at)),card.lastChild);
    column.append(card);
   }
   items.append(column);
  }
  status.textContent=data.items.length?'':labels.empty;
  pager.row.hidden=kind==='all' || (data.counts[kind] ?? 0)<=20;
  pager.back.disabled=position===0;
  pager.more.disabled=kind==='all' || position+20>=(data.counts[kind] ?? 0);
 }
 await load('all',0,first.data);
}

export async function mountInquiryTasks(parent:HTMLElement,ui:UI,open?:OpenInquiry) {
 const {el,labels,form,client}=ui;
 const first=await client.rpc('inquiry_work_tasks');
 if(first.error || !Array.isArray(first.data)) return false;
 const panel=el('section');
 panel.className='manager-module';
 const status=listStatus(el);
 const entries=el('ul');
 entries.className='manager-task-list';
 let range='all',offset=0;
 const pager=pagination(ui,()=>void load(range,offset-20),()=>void load(range,offset+20));
 form(panel,[{name:'range',label:labels.managerTaskDeadline,options:[
  ['all',labels.all],['overdue',labels.managerTaskOverdue],['today',labels.managerTaskToday],['upcoming',labels.managerTaskUpcoming]
 ]}],labels.search,async values=>load(String(values.get('range')),0));
 panel.append(status,entries,pager.row);
 parent.replaceChildren(panel);
 async function load(filter:string,position:number,initial?:Task[]) {
  if(position<0) return;
  if(!initial) status.textContent=labels.working;
  const response=initial?{data:initial,error:null}:await client.rpc('inquiry_work_tasks',{p_range:filter,p_offset:position});
  if(!panel.isConnected) return;
  if(response.error || !Array.isArray(response.data)) {status.textContent=labels.error;return;}
  range=filter;offset=position;
  entries.replaceChildren();
  const tasks=response.data as Task[];
  const state:Record<string,string>={today:'managerTaskToday',overdue:'managerTaskOverdue',upcoming:'managerTaskUpcoming'};
  for(const task of tasks.slice(0,20)) {
   const row=el('li');
   row.className='manager-ticket';
   row.append(el('h4',task.description),el('p',[task.reference,task.assignee ?? labels.managerTaskUnassigned].join(' · ')),
    el('p',labels[state[task.due_state ?? '']]+' · '+date(task.due_on+'T12:00:00Z')));
   if(open && task.inquiry_id) row.append(inquiryButton(ui,task.inquiry_id,task.reference,labels.managerOpenInquiry,open,'task'));
   else {
    form(row,[],labels.managerTaskComplete,async()=>{
     const result=await client.rpc('complete_inquiry_task',{p_task:task.id,p_version:task.updated_at});
     if(result.error) throw result.error;
     await load(range,offset);
    });
   }
   entries.append(row);
  }
  status.textContent=tasks.length?'':labels.empty;
  pager.row.hidden=position===0 && tasks.length<=20;
  pager.back.disabled=position===0;
  pager.more.disabled=tasks.length<=20;
 }
 await load('all',0,first.data);
 return true;
}

export async function mountInquiryTaskEditor(parent:HTMLElement,ui:UI,id:string,refresh:()=>Promise<void>) {
 const {el,labels,client,form}=ui;
 const response=await client.rpc('manager_inquiry_task',{p_inquiry:id});
 const data=response.data as TaskSettings|null;
 if(response.error || !data?.assignees || !parent.isConnected) return false;
 parent.className='manager-module';
 parent.hidden=false;
 parent.append(el('h3',labels.managerTask));
 const task=data.open;
 if(data.editable) {
  parent.append(el('p',labels.managerTaskPrivacy));
  form(parent,[
   {name:'assignee',label:labels.managerTaskAssignee,optional:true,value:task?.assignee_id ?? '',
    options:[['',labels.managerTaskUnassigned],...data.assignees.map(entry=>[entry.id,entry.label] as [string,string])]},
   {name:'description',label:labels.managerTaskDescription,type:'textarea',max:500,value:task?.description},
   {name:'due',label:labels.managerTaskDeadline,type:'date',value:task?.due_on}
  ],labels.managerTaskSave,async values=>{
   const result=await client.rpc('manager_save_inquiry_task',{p_inquiry:id,p_assignee:values.get('assignee') || null,
    p_description:values.get('description'),p_due:values.get('due'),p_version:task?.updated_at ?? null});
   if(result.error) throw result.error;
   await refresh();
  });
 }
 if(task) form(parent,[],labels.managerTaskComplete,async()=>{
  const result=await client.rpc('complete_inquiry_task',{p_task:task.id,p_version:task.updated_at});
  if(result.error) throw result.error;
  await refresh();
 });
 if(data.history.length) {
  const history=el('details');
  history.append(el('summary',labels.managerTaskHistory));
  const events=el('ul');
  for(const event of data.history) events.append(el('li',[
   labels['managerTask_'+event.event],date(event.created_at,true),event.assignee ?? labels.managerTaskUnassigned,
   event.description,date(event.due_on+'T12:00:00Z')
  ].join(' · ')));
  history.append(events);
  parent.append(history);
 }
 return true;
}

export async function mountManagerResponse(parent:HTMLElement,ui:UI,open:OpenInquiry) {
 const {client,el,form,labels}=ui;
 const first=await client.rpc('manager_carrier_response');
 if(first.error || !first.data?.totals) {parent.hidden=true;return;}
 const summary=el('dl');
 summary.className='dashboard-counts';
 const routes=el('ul');
 routes.className='manager-task-list';
 const status=listStatus(el);
 const entries=el('div');
 entries.className='manager-ticket-grid';
 let days=30,offset=0,origin:string|null=null,destination:string|null=null;
 const pager=pagination(ui,()=>void load(days,origin,destination,offset-20),()=>void load(days,origin,destination,offset+20));
 const language=document.documentElement.lang;
 const number=new Intl.NumberFormat(language,{maximumFractionDigits:1});
 const percent=new Intl.NumberFormat(language,{style:'percent',maximumFractionDigits:0});
 const countries=new Intl.DisplayNames([language],{type:'region'});
 const dayLabel=new Intl.NumberFormat(language,{style:'unit',unit:'day',unitDisplay:'long'});
 form(parent,[{name:'days',label:labels.journeyPeriod,value:'30',options:[7,30,90].map(x=>[String(x),dayLabel.format(x)])}],
  labels.search,async values=>load(Number(values.get('days')),null,null,0));
 parent.append(summary,routes,status,entries,pager.row);
 async function load(period:number,from:string|null,to:string|null,position:number,initial?:Report) {
  if(position<0) return;
  if(!initial) status.textContent=labels.working;
  const response=initial?{data:initial,error:null}:await client.rpc('manager_carrier_response',{
   p_days:period,p_origin:from,p_destination:to,p_offset:position
  });
  if(!parent.isConnected) return;
  if(response.error || !response.data?.totals) {status.textContent=labels.error;return;}
  days=period;origin=from;destination=to;offset=position;
  const {totals,routes:distribution,cases}=response.data as Report;
  summary.replaceChildren();
  for(const [label,value] of [
   ['managerResponseSample',number.format(totals.mature)],
   ['managerResponseMissed',totals.mature?percent.format(totals.missed/totals.mature)+' · '+totals.missed+'/'+totals.mature:'—'],
   ['managerResponseFirst',totals.first_offer_hours===null?'—':number.format(totals.first_offer_hours)+' h · '+number.format(totals.answered_sample)]
  ]) {
   const metric=el('div');
   metric.append(el('dt',labels[label]),el('dd',value));
   summary.append(metric);
  }
  routes.replaceChildren();
  const all=el('li');
  all.append(button(el,labels.managerResponseAll,()=>void load(days,null,null,0)));
  routes.append(all);
  for(const route of distribution) {
   if(!route.missed) continue;
   const item=el('li');
   const title=countries.of(route.origin_country)+' → '+countries.of(route.destination_country);
   item.append(el('span',title+' · '+route.missed+'/'+route.sample),button(el,
    labels.managerResponseCases+' · '+title,()=>void load(days,route.origin_country,route.destination_country,0)));
   routes.append(item);
  }
  entries.replaceChildren();
  for(const record of cases.slice(0,20)) {
   const card=el('article');
   card.className='manager-ticket';
   const title=record.origin+' → '+record.destination;
   card.append(el('h4',title),workspaceReference(labels.workspaceInquiryRef,record.reference),el('p',labels[record.status] ?? record.status),
    el('p',date(record.first_published_at)),inquiryButton(ui,record.id,title,labels.managerOpenInquiry,open,'offers'));
   entries.append(card);
  }
  status.textContent=cases.length?'':labels.empty;
  pager.row.hidden=position===0 && cases.length<=20;
  pager.back.disabled=position===0;
  pager.more.disabled=cases.length<=20;
 }
 await load(30,null,null,0,first.data);
}
