import {mountInquiryRoute} from './inquiry-route-form';
import {clearInquiryRecovery,inquiryDraftFields,restoreInquiryFields,saveInquiryDraft,takeInquiryDraft} from './inquiry-draft';
import {recordUuid,requestPageHref} from './request-reference.mjs';
import {guestClaimCopy} from './guest-claim-copy';
import {loadTurnstile} from './turnstile';
import {concreteCargo} from './cargo-review.mjs';
import { grouping } from './form-schema.mjs';
import { confirmationRoute, cargoTotals, localDate, scheduleError, phoneValid, reference, payload, emailDetails, submitReceipt } from './form-core.mjs';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const controls = (root:ParentNode) => [...root.querySelectorAll<Control>('input[name]:not(:disabled),select[name]:not(:disabled),textarea[name]:not(:disabled)')];
const get = <T extends HTMLElement = HTMLElement>(root:ParentNode,selector:string) => root.querySelector<T>(selector)!;

export function initializeForms() {
 for (const form of document.querySelectorAll<HTMLFormElement>('[data-workflow]')) initialize(form);
}

function initialize(form:HTMLFormElement) {
 const strings = JSON.parse(form.dataset.copy!);
 const kind = form.dataset.workflow!;
 const query = new URLSearchParams(location.search);
 const revision=query.get('revision');
 const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
 const restoringQuickEntry=navigation?.type==='reload';
 const repeat=kind==='inquiry' && recordUuid(query.get('repeat')) ? query.get('repeat') : null;
 const routeSummary=form.querySelector<HTMLElement>('[data-route-summary]');
 const revisionMode=kind==='inquiry' && query.has('revision');
 let revisionReady=!revisionMode;
 let revisionReference:string|undefined;
 let revisionVersion:string|null=null;
 const draftPath=location.pathname+(revisionMode?'?revision='+revision:repeat?'?repeat='+repeat:'');
 const steps = [...form.querySelectorAll<HTMLElement>('[data-step]')];
 const send = get<HTMLButtonElement>(form,'[data-send]');
 const error = get(form,'[data-form-error]');
 const previous = form.querySelector<HTMLButtonElement>('[data-prev]');
 const next = form.querySelector<HTMLButtonElement>('[data-next]');
 const values = () => Object.fromEntries(controls(form).map(input=>[input.name,input instanceof HTMLInputElement && input.type==='checkbox' ? input.checked : input.value.trim()]));
 let active = 0;
 let editingFromReview=false;
 let working = false;
 let finished = false;
 let fingerprint = '';
 let meta = {};
 const endpoint = form.dataset.endpoint!;
 const siteKey=form.dataset.turnstile;
 const authConfiguration=form.dataset.formAuth;
 const accountEntry=revisionMode || Boolean(repeat) || query.get('from')==='account';
 let accountOwner:string|undefined;
 let expectedAccount=accountEntry;
 let recoveryOwner:string|undefined=authConfiguration || accountEntry ? undefined : 'guest';
 let interacted=false;
 let restoredContacts=false;
 const routeEditor=kind==='inquiry' ? mountInquiryRoute(form,strings) : undefined;
 const saveRecovery=()=>{
  if(kind==='inquiry' && recoveryOwner && !finished && (interacted || fingerprint)) {
   saveInquiryDraft({path:draftPath,owner:recoveryOwner,fields:inquiryDraftFields(form),routeSources:routeEditor?.sources(),fingerprint,meta},true);
  }
 };
 if(kind==='inquiry') {
  form.addEventListener('input',()=>{interacted=true;});
  form.addEventListener('change',()=>{interacted=true;});
  window.addEventListener('pagehide',saveRecovery);
 }
 function restoreDraft(draft:ReturnType<typeof takeInquiryDraft>) {
  if(!draft) return;
  restoreInquiryFields(form,draft.fields);
  routeEditor?.restoreSources(draft.routeSources);
  restoredContacts=true;
  interacted=true;
  fingerprint=draft.fingerprint;
  meta=draft.meta;
  refresh();
  const invalidStep=steps.findIndex((_,index)=>Boolean(valid(index,false)));
  show(invalidStep<0?steps.length-1:invalidStep);
  const message=document.createElement('p');
  message.className='notice';
  message.setAttribute('role','status');
  message.textContent=strings.routeDraftRestored;
  form.prepend(message);
 }
 function restoreRecovery() {
  if(!interacted && recoveryOwner && (!query.has('quick') || restoringQuickEntry)) restoreDraft(takeInquiryDraft(draftPath,recoveryOwner,true));
 }
 const login=document.createElement('a');
 login.hidden=true;
 login.textContent=strings.inquirySignIn;
 login.className='button secondary';
 if(form.dataset.inquiryLogin) {
  const destination=new URL(form.dataset.inquiryLogin,location.origin);
  if(revisionMode && recordUuid(revision)) destination.searchParams.set('revision',revision!);
  else if(repeat) destination.searchParams.set('repeat',repeat);
  login.href=destination.href;
 }
 if(revisionMode) {
  error.textContent=strings.revisionUnavailable;
  error.hidden=false;
  login.hidden=!authConfiguration || !recordUuid(revision);
 }
 error.after(login);
 login.addEventListener('click',event=>{
  if(saveInquiryDraft({path:draftPath,owner:accountOwner,fields:inquiryDraftFields(form),routeSources:routeEditor?.sources(),fingerprint,meta})) return;
  event.preventDefault();
  error.textContent=strings.failed;
 });
 if(authConfiguration) {
  const touched=new Set<string>();
  const contactFields=['name','email','phone','company','customerType'];
  form.addEventListener('input',event=>{
   const input=event.target;
   if((input instanceof HTMLInputElement || input instanceof HTMLSelectElement) && contactFields.includes(input.name)) touched.add(input.name);
  });
  void import('./auth-session').then(async ({sharedAuth})=>{
   const client=sharedAuth(JSON.parse(authConfiguration)).client;
   const {data:{session},error:sessionError}=await client.auth.getSession();
   if(sessionError) expectedAccount=true;
   const user=session?.user;
   if(!user?.email_confirmed_at) {
    if(repeat) login.hidden=false;
    if(!sessionError && !session && !accountEntry) {recoveryOwner='guest';restoreRecovery();}
    return;
   }
   accountOwner=user.id;
   recoveryOwner=user.id;
   expectedAccount=true;
   if(revisionMode) {
    if(!recordUuid(revision)) return;
    login.hidden=true;
    const {data:record}=await client.rpc('transport_inquiry_revision',{p_inquiry:revision});
    if(!record?.can_edit || !record.current || !recordUuid(record.reference)) return;
    revisionReference=record.reference;
    revisionVersion=recordUuid(record.version)?record.version:null;
    populateRevision(record.current);
    const title=document.createElement('h2');
    title.textContent=strings.revisionTitle;
    const note=document.createElement('p');
    note.textContent=strings.revisionReview;
    form.prepend(title,note);
    if(record.latest?.state==='requested' && record.latest.request_note) {
     const requested=document.createElement('p');
     requested.textContent=String(record.latest.request_note);
     note.after(requested);
    }
    const contact=get(form,'[data-group=customer]');
    const contactMessage=document.createElement('p');
    contactMessage.textContent=strings.revisionContact;
    contact.before(contactMessage);
    contact.hidden=true;
    revisionReady=true;
    error.hidden=true;
    send.textContent=strings.revisionSave;
    refresh();
   }
   if(accountEntry) {
    const draft=takeInquiryDraft(draftPath,user.id);
    if(draft) restoreDraft(draft);
   }
   if(revisionReady) restoreRecovery();
   if(repeat && !revisionMode && !interacted) {
    const {data}=await client.rpc('repeat_transport_inquiry',{p_inquiry:repeat});
    if(!interacted) {
     if(data?.transportCategory) populateRevision(data);
     const notice=document.createElement('p');
     notice.className='notice';
     notice.setAttribute('role','status');
     notice.textContent=data?.transportCategory?strings.repeatReady:strings.repeatUnavailable;
     form.prepend(notice);
    }
   }
   if(kind==='inquiry' && !revisionMode) {
    const {savedLocations}=await import('./account-transport-preferences');
    const {data}=await savedLocations(client);
    if(data?.length) for(const key of ['pickup','delivery']) {
     const group=get(form,'[data-group='+key+']');
     const label=document.createElement('label');
     label.className='saved-location-picker';
     const picker=document.createElement('select');
     picker.append(new Option(strings.savedLocationBlank,''));
     for(const row of data) picker.append(new Option(row.label+' · '+row.city,row.id));
     label.append(strings.savedLocationSelect,picker);
     group.querySelector('legend')?.after(label);
     picker.addEventListener('change',()=>{
      const selected=data.find(row=>row.id===picker.value);
      if(!selected) return;
      for(const [suffix,field] of [['Country','country'],['City','city'],['Postal','postal'],
       ['Address','address'],['SiteType','site_type']] as const) {
       const input=form.elements.namedItem(key+suffix);
       if(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) {
        input.value=selected[field];
        input.dispatchEvent(new Event('input',{bubbles:true}));
       }
      }
      const address=group.querySelector<HTMLDetailsElement>('.stop-address');
      if(address && selected.address) address.open=true;
      picker.value='';
      form.dispatchEvent(new Event('change'));
     });
    }
   }
   if(restoredContacts) contactFields.forEach(field=>touched.add(field));
   const {data:profile}=await client.from('profiles').select('display_name,business_name,contact_phone,account_type').eq('id',user.id).maybeSingle();
   const phone=profile?.contact_phone || user.phone;
   const values:Record<string,string|undefined>={name:profile?.display_name,email:user.email,phone:phone && phoneValid(phone)?phone:undefined,company:profile?.business_name,
    customerType:profile?.account_type==='business_customer'?'business':undefined};
   for(const name of contactFields) {
    const input=form.elements.namedItem(name);
    if((input instanceof HTMLInputElement || input instanceof HTMLSelectElement) &&
     (!input.value || name==='customerType' && !query.has('customerType') && !query.has('quick')) &&
     !touched.has(name) && values[name]) input.value=values[name];
   }
   refresh();
  }).catch(()=>{});
 }
 const challenge=form.querySelector<HTMLElement>('[data-human-check]');
 let token='';
 let resetChallenge:(()=>void)|undefined;
 let challengeStarted=false;
 async function startChallenge() {
  if(!challenge || !siteKey || challengeStarted) return;
  challengeStarted=true;
  try {
   const widget=await loadTurnstile();
   const id=widget.render(challenge,{sitekey:siteKey,action:kind==='partner' ? 'guest-partner' : 'guest-inquiry',language:document.documentElement.lang,
    callback:result=>{token=result;refresh();},
    'expired-callback':()=>{token='';refresh();},
    'error-callback':()=>{token='';refresh();error.textContent=strings.inquiryTurnstile;error.hidden=false;}
   });
   resetChallenge=()=>widget.reset(id);
  } catch {
   error.textContent=strings.inquiryTurnstile;
   error.hidden=false;
  }
 }
 const markers = [...form.querySelectorAll('[data-marker]')];
 const categorySelect = form.querySelector<HTMLSelectElement>('select[name="transportCategory"]');
 const categoryChoices = form.querySelectorAll<HTMLButtonElement>('[data-transport-choice]');
 if(categorySelect) for(const choice of categoryChoices) {
  choice.disabled=false;
  choice.addEventListener('click',()=>{
   categorySelect.value=choice.dataset.transportChoice ?? '';
   categorySelect.dispatchEvent(new Event('input',{bubbles:true}));
   categorySelect.dispatchEvent(new Event('change',{bubbles:true}));
  });
 }

 function batchItems(panel:Element) {
  return [...panel.querySelectorAll<HTMLFieldSetElement>('.cargo-item')].map(item =>
   Object.fromEntries(controls(item).map(input=>[
    input.name, input instanceof HTMLInputElement && input.type==='number' ? input.valueAsNumber :
     input instanceof HTMLInputElement && input.type==='checkbox' ? input.checked : input.value
   ]))
  );
 }

 const numberFormat=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:6});
 function updateTotals() {
  for (const panel of form.querySelectorAll<HTMLElement>('[data-cargo]:not([disabled])')) {
   const weight=panel.querySelector('[data-weight]');
   if (!weight) continue;
   const totals=cargoTotals(batchItems(panel));
   const complete=batchItems(panel).every(item=>['quantity','length','width','height','unitWeightKg'].every(key=>Number(item[key])>0));
   weight.textContent=complete ? numberFormat.format(totals.weightKg) : '—';
   get(panel,'[data-volume]').textContent=complete ? numberFormat.format(totals.volumeM3) : '—';
  }
 }

 for (const list of form.querySelectorAll<HTMLElement>('[data-items]')) {
  const parent=list.parentElement!;
  const add=get<HTMLButtonElement>(parent,'[data-add]');
  const template=get<HTMLTemplateElement>(parent,'template');
  let sequence=0;
  function updateButtons() {
   add.disabled=list.children.length>=20;
   for (const button of list.querySelectorAll<HTMLButtonElement>('[data-remove]')) button.disabled=list.children.length===1;
  }
  function append(focus:boolean) {
   const row=template.content.firstElementChild!.cloneNode(true) as HTMLFieldSetElement;
   const suffix='-'+(++sequence);
   for (const element of row.querySelectorAll('[id]')) {
    element.id=element.id.endsWith('-error')
     ? element.id.slice(0,-6)+suffix+'-error'
     : element.id+suffix;
   }
   for (const label of row.querySelectorAll('label')) label.htmlFor+=suffix;
   get(row,'[data-remove]').addEventListener('click',()=>{
    row.remove();
    updateButtons();
    updateTotals();
    add.focus();
   });
   list.append(row);
   updateButtons();
   if (focus) row.querySelector('input')?.focus();
  }
  append(false);
  add.addEventListener('click',()=>append(true));
 }

 if (kind === 'inquiry') {
  for (const key of ['transportCategory','pickupCountry','deliveryCountry','customerType']) {
   const input = form.elements.namedItem(key) as HTMLSelectElement;
   const initial = query.get(key);
   if (initial && [...input.options].some(option=>option.value===initial)) input.value=initial;
  }
  let places: Record<string,string | {town:string;postal:string;country:string}> = {};
  try {
   const stored=sessionStorage.getItem('dzt-quick-route');
   sessionStorage.removeItem('dzt-quick-route');
   if (query.has('quick') && stored) places=JSON.parse(stored);
  } catch {}
  let transferredPlace=false;
  for (const place of ['pickup','delivery']) {
   const value=places?.[place+'Place'];
   if(value && typeof value==='object') {
    for(const [suffix,part] of [['City',value.town],['Postal',value.postal],['Country',value.country]]) {
     const input=form.elements.namedItem(place+suffix) as HTMLInputElement|HTMLSelectElement;
     if(typeof part==='string' && (input instanceof HTMLInputElement || [...input.options].some(option=>option.value===part))) {
      input.value=part.trim().slice(0,120);
     }
    }
    transferredPlace=true;
    continue;
   }
   const initial = typeof value==='string' ? value.trim().slice(0,120) : '';
   if (!initial) continue;
   const suffix = /^\d[\d -]*$|^[A-Z]{1,3}\d[A-Z\d]*[ -]?[A-Z\d]+$/i.test(initial) ? 'Postal' : 'City';
   (form.elements.namedItem(place+suffix) as HTMLInputElement).value=initial;
   transferredPlace=true;
  }
  get(form,'[data-quick-handoff]').hidden=!transferredPlace;
  const pattern=query.get('businessPattern');
  if (pattern==='once' || pattern==='recurring') (form.elements.namedItem('businessPattern') as HTMLSelectElement).value=pattern;
  if (query.has('urgent') && values().transportCategory === 'express') (form.elements.namedItem('urgent') as HTMLInputElement).checked=true;
  next!.disabled=false;
 }
 function populateRevision(data:Record<string,unknown>) {
  const fill=(root:ParentNode,fields:Record<string,unknown>)=>{
   for(const input of controls(root)) {
    const value=fields[input.name];
    if(input instanceof HTMLInputElement && input.type==='checkbox') input.checked=value===true;
    else if(typeof value==='string' || typeof value==='number') input.value=String(value);
   }
  };
  fill(form,{transportCategory:data.transportCategory,
   customerType:(data.contact as Record<string,unknown>)?.customerType});
  refresh();
  for(const [section,key] of [['pickup','pickup'],['delivery','delivery'],['cargo','cargo'],['schedule','schedule'],['customer','contact']]) {
   const group=get(form,'[data-group='+section+']');
   if(section==='cargo' && group.querySelector('[data-items]')) {
    const items=(data.cargo as {items?:Record<string,unknown>[]})?.items ?? [];
    const panel=group.querySelector('[data-cargo]:not([disabled]) .cargo-items');
    if(panel) {
     for(let i=1;i<Math.min(items.length,20);i++) panel.querySelector<HTMLButtonElement>('[data-add]')?.click();
     panel.querySelectorAll('.cargo-item').forEach((row,index)=>{if(items[index]) fill(row,items[index]);});
    }
   }
   const fields=data[key] as Record<string,unknown> ?? {};
   const legacyDescription=[fields.make,fields.model,fields.machineryType].filter(value=>typeof value==='string').join(' ');
   fill(group,section==='cargo' && !fields.description ? {...fields,description:legacyDescription} : fields);
   if(section==='customer') {refresh();fill(group,data.contact as Record<string,unknown> ?? {});}
  }
  refresh();
 }

 function refresh() {
  routeEditor?.update();
  if(revisionMode && next) next.disabled=!revisionReady;
  send.disabled=!revisionReady || !endpoint || working || finished || Boolean(siteKey && !token);
  const current = values();
  for(const choice of categoryChoices) choice.setAttribute('aria-pressed',String(choice.dataset.transportChoice===current.transportCategory));
  for (const panel of form.querySelectorAll<HTMLFieldSetElement>('[data-cargo], [data-company]')) {
   const enabled = panel.hasAttribute('data-company')
    ? current.customerType==='business'
    : panel.dataset.cargo===grouping[current.transportCategory as keyof typeof grouping];
   panel.hidden=!enabled;
   panel.disabled=!enabled;
  }
  const recurring=form.querySelector<HTMLFieldSetElement>('[data-recurring]');
  if (recurring) recurring.hidden=recurring.disabled=current.customerType!=='business' || current.businessPattern!=='recurring';
  updateTotals();
  const flag = form.querySelector<HTMLElement>('[data-regulated]');
  if (flag) flag.hidden=!['yes','unknown'].includes(String(current.regulated)) && current.oversized!=='yes' && current.transportCategory!=='machinery';
  for (const date of form.querySelectorAll<HTMLInputElement>('input[type=date]')) date.min=localDate();
 }

 function setError(input:Control, message:string) {
  const hint = get(document,'#'+input.id+'-error');
  hint.hidden=!message;
  hint.textContent=message;
  if (message) {
   const address=input.closest<HTMLDetailsElement>('.stop-address');
   if(address) address.open=true;
   input.setAttribute('aria-invalid','true');
   input.setAttribute('aria-describedby',[input.name==='description'?input.id+'-help':'',hint.id].filter(Boolean).join(' '));
  } else {
   input.removeAttribute('aria-invalid');
   if(input.name==='description') input.setAttribute('aria-describedby',input.id+'-help');
   else input.removeAttribute('aria-describedby');
  }
 }

 function valid(step:number,showErrors=true) {
  const entries=controls(steps[step]);
  const current=values();
  const dateIssue=steps[step].dataset.step==='contact' ? scheduleError(current.pickupDate,current.deliveryDate,localDate(),current.flexible === true) : '';
  const dateField=dateIssue==='deliveryPast'||dateIssue==='order' ? 'deliveryDate' : 'pickupDate';
  let first:Control|undefined;
  for (const input of entries) {
   let message='';
   if (input.name==='routeConfirmed' && !input.disabled && !(input as HTMLInputElement).checked) message=strings.routeReviewRequired;
   else if (input.name===dateField && dateIssue) message=strings[dateIssue];
   else if (input.validity.valueMissing || (input.required && input.type!=='checkbox' && !input.value.trim())) message=strings.required;
   else if (input.name==='description' && !concreteCargo(input.value)) message=strings.cargoSpecific;
   else if (input.validity.typeMismatch && input.type==='email') message=strings.email;
   else if (input.name==='phone' && !phoneValid(String(current.phone))) message=strings.phone;
   else if (input.name==='running' && current.transportCategory==='nonRunning' && input.value==='yes') message=strings.nonRunning;
   else if (!input.validity.valid) message=strings.invalid;
   if(showErrors) setError(input,message);
   if (message && !first) first=input;
  }
  return first;
 }

 function sections() {
  const grouped=Object.fromEntries([...form.querySelectorAll<HTMLElement>('[data-group]')].map(group=>[
   group.dataset.group!,Object.fromEntries(controls(group).filter(input=>!input.closest('.cargo-item')).map(input=>[
    input.name,input instanceof HTMLInputElement && input.type==='checkbox' ? input.checked : input.value.trim()
   ]))
  ]));
  const panel=form.querySelector('[data-cargo]:not([disabled]) [data-items]')?.parentElement;
  if (!panel) return grouped;
  const items=batchItems(panel);
  return {...grouped,cargo:{...grouped.cargo,items,...cargoTotals(items)}};
 }

 function summary() {
  const container=get(form,'[data-summary]');
  const current=values();
  const route=document.createElement('p');
  route.className='notice';
  const stop=(prefix:string)=>[current[prefix+'City'],current[prefix+'Postal'],current[prefix+'Country']].filter(Boolean).join(' · ');
  route.textContent=[stop('pickup'),stop('delivery')].join(' → ');
  container.replaceChildren(route);
  if(!revisionMode) {
   const nextSteps=document.createElement('p');
   nextSteps.textContent=form.dataset.requestPage && form.dataset.claimResend ? strings.requestAfterSubmit : strings.inquiryNext;
   container.append(nextSteps);
  }
  const panels=[
   {index:0,title:markers[0].textContent,groups:['pickup','delivery']},
   {index:1,title:markers[1].textContent,groups:['type','cargo']},
   {index:2,title:strings.summarySchedule,groups:['schedule']},
   {index:2,title:strings.summaryContact,groups:['customer']}
  ];
  for(const {index,title,groups} of panels) {
   const selectedGroups=groups.map(name=>get(steps[index],'[data-group="'+name+'"]')).filter(group=>!group.hidden);
   if(!selectedGroups.length) continue;
   const block=document.createElement('section');
   const header=document.createElement('div');
   header.className='summary-heading';
   const heading=document.createElement('h3');
   heading.textContent=title;
   const edit=document.createElement('button');
   edit.type='button';
   edit.className='text-button';
   edit.textContent=strings.edit;
   edit.setAttribute('aria-label',strings.edit+' '+heading.textContent);
   edit.addEventListener('click',()=>{
    editingFromReview=true;
    show(index);
    if(groups[0]==='customer') selectedGroups[0].querySelector<HTMLElement>('input:not(:disabled),select:not(:disabled)')?.focus();
   });
   header.append(heading,edit);
   block.append(header);
   for (const group of selectedGroups) {
    if (group.dataset.title) {
     const sub=document.createElement('h4');
     sub.textContent=group.dataset.title;
     block.append(sub);
    }
    const list=document.createElement('dl');
    for (const input of controls(group).filter(input=>!input.closest('.cargo-item'))) {
     if (!input.required && !input.value.trim()) continue;
     const term=document.createElement('dt');
     const definition=document.createElement('dd');
     term.textContent=input.labels?.[0]?.textContent?.trim() || input.name;
     definition.textContent=input instanceof HTMLSelectElement && input.value
      ? input.selectedOptions[0].textContent
      : input instanceof HTMLInputElement && input.type==='checkbox'
       ? (input.checked ? strings.yes : strings.no)
       : input.value.trim() || strings.noValue;
     list.append(term,definition);
    }
    block.append(list);
    const items=group.querySelector('[data-cargo]:not([disabled]) .cargo-items');
    if (items) {
     const metrics=items.querySelector('.cargo-totals');
     for (const row of items.querySelectorAll('.cargo-item')) {
      const details=document.createElement('p');
      details.textContent=controls(row).map(input=>{
       const label=input.labels?.[0]?.textContent?.trim() || input.name;
       const value=input instanceof HTMLSelectElement ? input.selectedOptions[0]?.textContent :
        input instanceof HTMLInputElement && input.type==='checkbox' ? strings[input.checked?'yes':'no'] : input.value;
       return label+' · '+value;
      }).join(' / ');
      block.append(details);
     }
     if (metrics) block.append(metrics.cloneNode(true));
    }
   }
   container.append(block);
  }
 }

 function updateRouteSummary() {
  if(!routeSummary) return;
  const current=values();
  const stop=(prefix:string)=>{
   const country=form.elements.namedItem(prefix+'Country') as HTMLSelectElement;
   const place=[current[prefix+'Postal'],current[prefix+'City']].filter(Boolean).join(' ');
   return place && country.value ? place+' · '+country.selectedOptions[0].textContent : '';
  };
  const pickup=stop('pickup'),delivery=stop('delivery');
  routeSummary.hidden=active===0 || active===steps.length-1 || !pickup || !delivery;
  get(routeSummary,'[data-route-pickup]').textContent=pickup;
  get(routeSummary,'[data-route-delivery]').textContent=delivery;
 }
 function show(index:number) {
  active=index;
  steps.forEach((step,position)=>step.hidden=position!==index);
  markers.forEach((marker,position)=>{
   if (position===index) marker.setAttribute('aria-current','step');
   else marker.removeAttribute('aria-current');
  });
  get<HTMLProgressElement>(form,'progress').value=index+1;
  get(form,'[data-progress]').textContent=strings.step+' '+(index+1)+' '+strings.of+' '+steps.length;
  get(form,'[data-current-step]').textContent=markers[index]?.textContent ?? '';
  previous!.hidden=index===0 || editingFromReview;
  next!.textContent=editingFromReview?markers[steps.length-1].textContent:strings.next;
  next!.hidden=index===steps.length-1;
  send.hidden=!next!.hidden;
  if(challenge) {
   challenge.hidden=send.hidden;
   if(!challenge.hidden) void startChallenge();
  }
  updateRouteSummary();
  if (!send.hidden) summary();
  get(steps[index],'h2').focus({preventScroll:true});
  form.scrollIntoView({block:'start',behavior:'instant'});
 }

 refresh();
 if(!authConfiguration) restoreRecovery();
 if(routeSummary) {
  get(routeSummary,'[data-edit-route]').addEventListener('click',()=>show(0));
  form.addEventListener('input',updateRouteSummary);
  form.addEventListener('change',updateRouteSummary);
 }
 if(kind==='inquiry' && !revisionMode && !interacted && query.has('quick')) {
  show(valid(0,false) ? 0 : 1);
 }
 if(kind==='partner') void startChallenge();
 form.addEventListener('change',refresh);
 form.addEventListener('input',event=>{
  const field=event.target as Control;
  routeEditor?.update();
  updateTotals();
  if (field.hasAttribute('aria-invalid')) setError(field,'');
 });
 previous?.addEventListener('click',()=>show(active-1));
 next?.addEventListener('click',()=>{
  const invalid=valid(active);
  if (invalid) invalid.focus();
  else if(editingFromReview) {
   editingFromReview=false;
   show(steps.length-1);
  } else show(active+1);
 });

 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (kind==='inquiry' && active<steps.length-1) {
   next!.click();
   return;
  }
  if (!revisionReady || working || finished || !endpoint || siteKey && !token) return;
  refresh();
  error.hidden=true;
  login.hidden=true;
  for (let index=0;index<steps.length;index++) {
   const invalid=valid(index);
   if (invalid) {
    if (index!==active) show(index);
    invalid.focus();
    return;
   }
  }
  const current=values();
  if (current._gotcha) {
   error.textContent=strings.failed;
   error.hidden=false;
   return;
  }
  const grouped=sections();
  const routeReview=routeEditor?.confirmation();
  const routeSources=routeEditor?.sources();
  const serialized=JSON.stringify([grouped,routeReview,routeSources]);
  if (serialized!==fingerprint) {
   fingerprint=serialized;
   meta={kind,reference:reference(),submittedAt:new Date().toISOString(),language:document.documentElement.lang};
  }
  const data={...payload(meta,grouped,current),...(routeReview ? {routeReview} : {}),...(routeSources ? {routeSources} : {})};
  const outbound=siteKey ? {...data,turnstileToken:token,...(revisionMode?{revision,revisionVersion}:{})} : {...data,_subject:'DZ Transport | '+data.reference,inquiryDetails:emailDetails(data)};
  saveRecovery();
  working=true;
  send.disabled=true;
  if (previous) previous.disabled=true;
  const locked=[...controls(form),...form.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([data-send]):not([data-prev])')];
  for (const control of locked) control.disabled=true;
  form.setAttribute('aria-busy','true');
  const label=send.textContent;
  send.textContent=strings.sending;
  let failure:string|undefined;
  let supportId:string|undefined;
  let rejectedControl:Control|undefined;
  try {
   let accessToken:string|undefined;
   if(authConfiguration && new URL(endpoint,location.origin).origin===location.origin) {
    const {sharedAuth}=await import('./auth-session');
    const {data,error}=await sharedAuth(JSON.parse(authConfiguration)).client.auth.getSession();
    if(data.session?.user) expectedAccount=true;
    if(data.session?.user.email_confirmed_at && (!accountOwner || accountOwner===data.session.user.id)) {
     accessToken=data.session.access_token;
     accountOwner=data.session.user.id;
     expectedAccount=true;
    }
    if(error || expectedAccount && !accessToken) {
     failure=strings.inquirySession;
     login.hidden=false;
     throw new Error('Account session unavailable');
    }
   }
   const accepted=await submitReceipt(endpoint,outbound,fetch,24000,accessToken,(status:number,reason:{code?:string;requestId?:string;field?:string;item?:number}|null)=>{
    if(status===401) {failure=strings.inquirySession;login.hidden=!form.dataset.inquiryLogin;}
    else if(status===400) {
     failure=strings.inquiryInvalid;
     const item=reason?.item;
     if(typeof reason?.field==='string') {
      rejectedControl=locked.find((control):control is Control=>{
       if(control instanceof HTMLButtonElement || control.name!==reason.field) return false;
       const row=control.closest('.cargo-item');
       return row ? Array.from(row.parentElement!.children).indexOf(row)===item : item===undefined;
      });
     }
    }
    else if(revisionMode && status===403 && reason?.code==='revision_unavailable') failure=strings.revisionUnavailable;
    else if(revisionMode && status===409) failure=strings.revisionConflict;
    else if(revisionMode && status===422) failure=strings.revisionInvalid;
    else if(status===403 && reason?.code==='turnstile') failure=strings.inquiryTurnstile;
    else if(status===429) failure=strings.inquiryRate;
    else failure=strings.inquiryUnavailable;
    if(recordUuid(reason?.requestId)) supportId=reason!.requestId;
   });
   if (!accepted) throw new Error('Rejected');
   finished=true;
   if(kind==='inquiry') clearInquiryRecovery();
   if(revisionMode && revisionReference && form.dataset.requestPage) {
    location.assign(requestPageHref(form.dataset.requestPage,revisionReference)+'#inquiry-revision');
    return;
   }
   const route=kind==='inquiry' ? confirmationRoute(data.pickup,data.delivery) : '';
   try {
    sessionStorage.setItem('dzt-confirmation',JSON.stringify({reference:data.reference,kind,route,expiresAt:Date.now()+30*60_000,claimAvailable:accepted.claimAvailable===true,accountSubmission:accepted.accountSubmission===true,requestReference:accepted.requestReference}));
    location.assign(form.dataset.confirmation!);
   } catch {
    const confirmation=document.createElement('div');
    confirmation.className='notice';
    confirmation.tabIndex=-1;
    confirmation.textContent=(kind==='partner'?strings.partnerReceived:strings.received)+' '+strings.reference+' '+data.reference;
    const nextStep=document.createElement('p');
    if(route) {
     const relation=document.createElement('p');
     relation.textContent=strings.confirmationRoute+' · '+route;
     confirmation.append(relation);
    }
    nextStep.textContent=kind==='partner' ? strings.partnerNext : accepted.accountSubmission ? strings.accountInquiryNext : strings.inquiryNext;
    const support=document.createElement('a');
    support.href=form.dataset.support!;
    support.textContent=strings.confirmationSupport;
    if(accepted.claimAvailable===true && form.dataset.claimResend) {
     const index=Math.max(0,['sl','en','de'].indexOf(document.documentElement.lang));
     nextStep.textContent=guestClaimCopy.claimNext[index];
     const resend=document.createElement('a');
     resend.href=form.dataset.claimResend;
     resend.textContent=guestClaimCopy.claimResend[index];
     const actions=document.createElement('p');
     actions.append(resend);
     confirmation.append(nextStep,actions,support);
    } else confirmation.append(nextStep,support);
    if(kind==='inquiry' && form.dataset.requestPage && recordUuid(accepted.requestReference)) {
     const details=document.createElement('a');
     details.className='button secondary';
     details.href=requestPageHref(form.dataset.requestPage,accepted.requestReference);
     details.textContent=strings.requestPage;
     confirmation.append(details);
    }
    form.replaceWith(confirmation);
    confirmation.focus();
   }
  } catch {
   error.textContent=[failure ?? strings.failed,supportId && strings.inquirySupportId+' '+supportId].filter(Boolean).join(' ');
   error.hidden=false;
  } finally {
   working=false;
   form.removeAttribute('aria-busy');
   send.textContent=label;
   if (!finished) {
    if(resetChallenge) {token='';resetChallenge();}
    for (const control of locked) control.disabled=false;
    refresh();
    if(rejectedControl) {
     const index=steps.findIndex(step=>step.contains(rejectedControl!));
     if(index>=0) show(index);
     setError(rejectedControl,rejectedControl.name==='description'?strings.cargoSpecific:
      rejectedControl.name==='routeConfirmed'?strings.routeReviewRequired:strings.invalid);
     rejectedControl.focus();
    } else {
     error.tabIndex=-1;
     error.focus();
    }
    if (previous) previous.disabled=false;
   }
  }
 });
}
