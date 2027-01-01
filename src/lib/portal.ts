import {describeCarrierDataRequest} from './carrier-follow-up';
import {carrierBusinessColumns,carrierBusinessComplete,carrierBusinessFields} from './carrier-business';
import {countries as carrierCountries} from './form-schema.mjs';
import {recordUuid,requestPageHref,requestReference} from './request-reference.mjs';
import {forgetOperatorReferral,rememberOperatorReferral} from './operator-referral.mjs';
import {isWorkspaceRecord,requestWorkspaceTarget,workspaceLoginTarget} from './workspace-links.mjs';
import {claimedInquiryKey,claimRequest,finishClaim,pendingClaim,readClaimLink,renderClaimResend} from './guest-claim';
import {phoneValid} from './form-core.mjs';
import {copy as formCopy} from './form-copy';
import type {User} from '@supabase/supabase-js';
import {sharedAuth} from './auth-session';
import {accountPortal,approvedRole} from './portal-role';
import {billingCopy,carrierPlans,preferredCarrierPlan} from './billing-copy';
import {mountWorkspaceAppearance} from './workspace-appearance';

export type Field = {name:string; label:string; type?:string; min?:number; max?:number; step?:number; value?:string;
 options?:[string,string][]; autocomplete?:string; optional?:boolean};

export async function mountPortal(root:HTMLElement) {
 const {configuration,labels,links}=JSON.parse(root.dataset.init!) as {
  configuration:{url:string;key:string;google:boolean;manager?:boolean;partner?:boolean;operator?:boolean;onboarding?:boolean;quickDeal?:boolean;guestClaim?:boolean;claimSiteKey?:string};
  labels:Record<string,string>;
  links:Record<string,string>;
 };
 const page=root.dataset.portal!;
 const body=root.querySelector<HTMLElement>('[data-portal-body]')!;
 const status=root.querySelector<HTMLElement>('[data-portal-status]')!;
 const sessionState=sharedAuth(configuration);
 const {client}=sessionState;
 const absolute=(path:string)=>new URL(path,location.origin).href;
 let workspaceRecord='';
 let returnRequest='';
 let returnOffers=false;
 let returnListing='';
 let returnOffer='';
 let returnAnchor='';
 let returnRevision='';
 let returnRepeat='';
 const move=(target:string)=>location.replace(target==='load' && (returnRequest || returnListing)
  ? (returnListing ? absolute(links.load)+'?id='+returnListing : requestPageHref(absolute(links.load),returnRequest))+(returnOffer?'#offer-'+returnOffer:returnAnchor?'#'+returnAnchor:returnOffers?'#request-offers':'')
  : absolute(links[target])+(target==='inquiry' ? '?from=account'+(returnRevision?'&revision='+returnRevision:returnRepeat?'&repeat='+returnRepeat:'') : workspaceRecord ? '#'+workspaceRecord : ''));
 const accountSections=new Set(['my-profile','my-business','my-carrier-application','my-public-profile','my-carrier-showcase',
  'my-saved-locations','manager-private-support','operator-support','my-preferences','my-security']);
 const workspaceReturnKey='dzt-portal-return';
 const requestReturnKey='dzt-request-return';
 if(page==='login') {
  const query=new URLSearchParams(location.search);
  const reference=query.get('request');
  const listing=query.get('listing');
  const offer=query.get('offer');
  const request=workspaceLoginTarget(query);
  if(request?.portal==='operator') for(const anchor of document.querySelectorAll<HTMLAnchorElement>('a[data-language]')) {
   const translated=new URL(anchor.href);
   translated.searchParams.set('next','operator');
   anchor.href=translated.href;
  }
  if(reference && requestReference(reference)) try {
   sessionStorage.setItem(requestReturnKey,JSON.stringify({reference,offers:query.get('section')==='offers',target:requestWorkspaceTarget(query.get('target')),offer:recordUuid(offer)?offer:undefined}));
  } catch {}
  if(!reference && recordUuid(listing)) try {sessionStorage.setItem(requestReturnKey,JSON.stringify({listing,target:requestWorkspaceTarget(query.get('target')),offer:recordUuid(offer)?offer:undefined}));} catch {}
  if(query.get('next')==='inquiry') try {
   sessionStorage.setItem(workspaceReturnKey,JSON.stringify({portal:'inquiry',revision:query.get('revision'),repeat:query.get('repeat')}));
   sessionStorage.removeItem(requestReturnKey);
  } catch {}
  if(configuration.partner && query.get('next')==='carrierApplication') try {
   sessionStorage.setItem(workspaceReturnKey,JSON.stringify({portal:'carrierApplication'}));
   sessionStorage.removeItem(requestReturnKey);
  } catch {}
  const settingsSection=query.get('record') ?? '';
  if(query.get('next')==='account' && accountSections.has(settingsSection)) try {
   sessionStorage.setItem(workspaceReturnKey,JSON.stringify({portal:'account',record:settingsSection}));
   sessionStorage.removeItem(requestReturnKey);
  } catch {}
  if(request) try {
   sessionStorage.removeItem(requestReturnKey);
   sessionStorage.setItem(workspaceReturnKey,JSON.stringify(request));
  } catch {}
 }
 const show=(message:string)=>{
  const pending=page==='load' && message===labels.working;
  root.toggleAttribute('data-load-pending',pending);
  status.textContent=pending ? labels.loadLoading : message;
 };
 if(page==='load') show(labels.working);
 const ensure=(response:{error:unknown})=>{if(response.error) throw new Error(labels.error);};
 const unwrap=<T>(response:{data:T;error:unknown})=>{
  ensure(response);
  return response.data;
 };
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
  const node=document.createElement(tag);
  if (text!==undefined) node.textContent=text;
  return node;
 };
 function form(parent:HTMLElement,fields:Field[],caption:string,perform:(values:FormData)=>Promise<void>) {
  const node=el('form');
  const button=el('button',caption);
  button.className='button primary';
  for (const field of fields) {
   const label=el('label',field.label);
   const input=field.options ? el('select') : field.type==='textarea' ? el('textarea') : el('input');
   if (input instanceof HTMLInputElement) {
    input.type=field.type || 'text';
    if (field.autocomplete) input.setAttribute('autocomplete',field.autocomplete);
    if(field.name==='code') {input.inputMode='numeric';input.pattern='[0-9]{6}';}
    if(input.type==='number') {
     input.step=String(field.step ?? 1);
     input.min=String(field.min ?? 0);
     input.max=String(field.max ?? 1000000000);
    }
   }
   if(input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement && input.type!=='number') {
    if(field.max) input.maxLength=field.max;
    if(field.min) input.minLength=field.min;
   }
   if (input instanceof HTMLSelectElement) {
    if(page==='register') input.setAttribute('aria-label',field.label);
    for (const [value,text] of field.options!) {
     const option=el('option',text);
     option.value=value;
     input.append(option);
    }
   }
   input.name=field.name;
   input.required=!field.optional;
   if(field.value!==undefined) input.value=field.value;
   if(['login','register','reset'].includes(page) && input instanceof HTMLInputElement && input.type==='password') {
    const group=el('div');
    group.className='auth-password';
    const control=el('div');
    control.className='auth-password-control';
    input.id='auth-'+field.name;
    label.htmlFor=input.id;
    const toggle=el('button',labels.showPassword);
    toggle.type='button';
    toggle.setAttribute('aria-controls',input.id);
    toggle.addEventListener('click',()=>{
     const showPassword=input.type==='password';
     input.type=showPassword ? 'text' : 'password';
     toggle.textContent=showPassword ? labels.hidePassword : labels.showPassword;
    });
    control.append(input,toggle);
    group.append(label,control);
    node.append(group);
    continue;
   }
   if (field.type==='checkbox') label.classList.add('portal-checkbox');
   label.append(input);
   node.append(label);
  }
  const feedback=el('p');
  feedback.setAttribute('role','status');
  node.append(button,feedback);
  node.addEventListener('submit',async event=>{
   event.preventDefault();
   button.disabled=true;
   feedback.textContent=labels.working;
   node.setAttribute('aria-busy','true');
   try {
    await perform(new FormData(node));
    feedback.textContent='';
   } catch {
    feedback.textContent=labels.error;
   } finally {
    button.disabled=false;
    node.removeAttribute('aria-busy');
   }
  });
  parent.append(node);
  return node;
 }
 const value=(values:FormData,key:string)=>String(values.get(key) ?? '');
 const email:Field={name:'email',label:labels.email,type:'email',autocomplete:'email',max:254};
 const password:Field={name:'password',label:labels.password,type:'password',autocomplete:'current-password'};
 const strongPassword={...password,min:12,max:72,autocomplete:'new-password'};
 const auth=client.auth;
 const returnToFinder=page==='login' && new URLSearchParams(location.search).get('next')==='findTransport';
 async function afterSignIn(user:User|null|undefined,findTransport=false) {
  if(!user) return 'customer';
  if(configuration.guestClaim && pendingClaim()) return 'claimInquiry';
  if(findTransport && configuration.partner && user.email_confirmed_at &&
   (await approvedRole(client,user.id,'partner')).data?.id) return 'findTransport';
  if(user.email_confirmed_at) {
   try {
    const reference=sessionStorage.getItem(requestReturnKey);
    sessionStorage.removeItem(requestReturnKey);
    if(reference) {
     const stored=reference.startsWith('{') ? JSON.parse(reference) : {reference};
     if(recordUuid(stored.offer)) returnOffer=stored.offer;
     returnAnchor=requestWorkspaceTarget(stored.target);
     if(recordUuid(stored.listing)) {returnListing=stored.listing;return 'load';}
     if(requestReference(stored.reference)) {
      returnRequest=stored.reference;
      returnOffers=stored.offers===true;
      return 'load';
     }
    }
   } catch {}
   const home=await accountPortal(client,user,configuration);
   try {
    const target=JSON.parse(sessionStorage.getItem(workspaceReturnKey) ?? 'null');
    sessionStorage.removeItem(workspaceReturnKey);
    if(target?.portal==='carrierApplication' && configuration.partner) {
     workspaceRecord='my-carrier-application';
     return 'account';
    }
    if(target?.portal==='account' && accountSections.has(target.record)) {
     workspaceRecord=target.record;
     return 'account';
    }
    if(target?.portal==='inquiry') {
     if(recordUuid(target.revision)) returnRevision=target.revision;
     else if(recordUuid(target.repeat)) returnRepeat=target.repeat;
     return 'inquiry';
    }
    if(target?.portal==='operator' && configuration.operator && (home==='operator' || home==='manager')) return 'operator';
    if((isWorkspaceRecord(target?.record) || target?.record==='notifications') && (target.portal==='manager' ? home==='manager' : home!=='manager' && (target.portal==='customer'
     || (target.portal==='carrier' && configuration.partner && (await approvedRole(client,user.id,'partner')).data?.id)))) {
     workspaceRecord=target.record;
     return target.portal;
    }
   } catch {}
   if(home==='account' && user.user_metadata.dz_signup_intent==='carrier') workspaceRecord='my-carrier-application';
   return home;
  }
  return accountPortal(client,user,configuration);
 }
 const authLink=(target:string,caption:string)=>{
  const link=el('a',caption);
  link.href=links[target];
  return link;
 };
 function resendConfirmation(address?:string) {
  const section=el('section');
  section.append(el('h2',labels.resendConfirmation));
  const feedback=el('p');
  feedback.setAttribute('role','status');
  form(section,[{...email,value:address}],labels.resendConfirmation,async values=>{
   try {
    await auth.resend({type:'signup',email:value(values,'email').trim(),options:{emailRedirectTo:absolute(links.verify)}});
   } catch {
    // Use the same public response for every address and provider outcome.
   }
   feedback.textContent=labels.mailSent;
  });
  section.append(feedback,authLink('login',labels.login));
  body.append(section);
 }
 const googleButton=(remember?:HTMLInputElement|null)=>{
  if(!configuration.google) return null;
  const alternate=form(body,[],labels.google,async ()=>{
   sessionState.setOAuthPreference(remember?.checked===true,returnToFinder);
   ensure(await auth.signInWithOAuth({provider:'google',options:{redirectTo:absolute(links.callback)}}));
  });
  const separator=el('p',labels.authMethodDivider);
  separator.className='auth-method-divider';
  alternate.prepend(separator);
  alternate.querySelector('button')!.className='button secondary';
  return alternate;
 };

 try {
  show('');
  if(page==='claimInquiry') {
   const token=readClaimLink();
   if(!token) {
    renderClaimResend(body,configuration.claimSiteKey ?? '',labels);
    return;
   }
   const {data:{user}}=await auth.getUser();
   const resend=authLink('claimInquiry',labels.claimResend);
   resend.href+='?resend=1';
   if(!user?.email_confirmed_at) {
    body.append(el('p',labels.claimSignIn),authLink('login',labels.login),authLink('register',labels.register),resend);
    sessionState.subscribe(session=>{
     if(session?.user.email_confirmed_at) location.reload();
    });
    return;
   }
   body.append(el('p',labels.claimAccount),el('p',user.email));
   const confirmation=form(body,[],labels.claimConfirm,async ()=>{
    const {data:{session}}=await auth.getSession();
    if(!session || session.user.id!==user.id) throw new Error(labels.authRequired);
    const response=await claimRequest({action:'redeem',token},session.access_token);
    if([400,401,409].includes(response.status)) {show(labels.claimInvalid);return;}
    if(!response.ok) throw new Error(labels.error);
    const result=await response.json();
    if(result?.ok!==true || !/^[0-9a-f-]{36}$/i.test(result.inquiry)) throw new Error(labels.error);
    finishClaim(result.inquiry,user.id);
    move('customer');
   });
   body.append(resend);
   sessionState.subscribe(session=>{
    if(session?.user.id!==user.id) {
     confirmation.remove();
     location.reload();
    }
   });
   return;
  }
  if(page==='publicProfile') {
   const id=new URLSearchParams(location.search).get('id');
   if(!id || !/^[a-f0-9-]{36}$/i.test(id)) {show(labels.publicProfileUnavailable);return;}
   for(const anchor of document.querySelectorAll<HTMLAnchorElement>('a[data-language]')) {
    const destination=new URL(anchor.href);
    destination.searchParams.set('id',id);
    anchor.href=destination.href;
   }
   const profile=unwrap(await client.rpc('marketplace_public_profile',{p_profile:id}));
   if(!profile?.name) {show(labels.publicProfileUnavailable);return;}
   const card=el('article');
   card.className='transport-card carrier-public-profile';
   if(profile.carrier) {
    const badge=el('p',labels.publicProfileCarrier);
    badge.className='profile-approval';
    card.append(badge);
   }
   card.append(el('h2',profile.name));
   const metrics=el('div');
   metrics.className='profile-metrics';
   if(!profile.carrier || Number(profile.completed_customer)>0) metrics.append(el('p',labels.completedCustomer+' · '+profile.completed_customer));
   if(profile.carrier || Number(profile.completed_carrier)>0) {
    metrics.append(el('p',labels.completedCarrier+' · '+profile.completed_carrier));
    const {data:rating}=await client.rpc('marketplace_carrier_rating',{p_profile:id});
    if(rating?.count) {
     const average=new Intl.NumberFormat(document.documentElement.lang,{maximumFractionDigits:1}).format(rating.average);
     metrics.append(el('p',labels.carrierRating+' · '+average+'/5 ('+rating.count+')'));
    } else metrics.append(el('p',labels.carrierRatingEmpty));
   }
   card.append(metrics);
   if(profile.carrier) {
    const {data:showcase}=await client.rpc('carrier_public_showcase',{p_profile:id});
    if(showcase) {
     const {appendShowcase}=await import('./account-transport-preferences');
     appendShowcase(card,showcase,labels);
    }
   }
   try {
    const prior=JSON.parse(sessionStorage.getItem('dzt-offer-profile-return') ?? 'null');
    const destination=new URL(prior?.href ?? '',location.origin);
    if(prior?.profile===id && destination.origin===location.origin &&
     [links.load,links.customer].some(path=>path && new URL(path,location.origin).pathname===destination.pathname) &&
     /^#offer-[0-9a-f-]{36}$/i.test(destination.hash)) {
     const back=el('a',labels.carrierProfileBack);
     back.className='button secondary';
     back.href=destination.href;
     body.append(back);
    }
   } catch {}
   body.append(card);
   show('');
   return;
  }
  if(page==='load') {
   const query=new URLSearchParams(location.search);
   const id=query.get('id');
   const reference=query.get('ref');
   if(!recordUuid(id) && !requestReference(reference)) {show(labels.loadUnavailable);return;}
   for(const anchor of document.querySelectorAll<HTMLAnchorElement>('a[data-language]')) {
    const destination=new URL(anchor.href);
    if(requestReference(reference) && reference) destination.searchParams.set('ref',reference);
    else if(id) destination.searchParams.set('id',id);
    anchor.href=destination.href;
   }
   const {data:{session}}=await auth.getSession();
   sessionState.subscribe(current=>{
    if(current?.user.id!==session?.user.id) location.reload();
   });
   const {mountDashboard}=await import('./portal-dashboard');
   await mountDashboard({client,page,body,labels,form,show,el,unwrap,userId:session?.user.id ?? '',
    loadUrl:links.load,profileUrl:links.publicProfile,transportTermsUrl:links.transportTerms,requestId:recordUuid(id) ? id! : undefined,requestReference:requestReference(reference) ? reference! : undefined,
    customerUrl:links.customer,carrierUrl:links.carrier,managerUrl:configuration.manager?links.manager:undefined,
    loginUrl:links.login,inquiryUrl:import.meta.env.PUBLIC_DZ_GUEST_INTAKE==='true'?links.inquiry:undefined,accountUrl:configuration.partner?links.account:undefined,
    bidIdentity:session?.user ? {emailConfirmed:Boolean(session.user.email_confirmed_at),phone:session.user.phone} : undefined,claimUrl:configuration.guestClaim?links.claimInquiry:undefined,findTransportUrl:configuration.partner?links.findTransport:undefined});
   return;
  }
  if (['callback','verify'].includes(page)) {
   const query=new URLSearchParams(location.search);
   const fragment=new URLSearchParams(location.hash.slice(1));
   history.replaceState(null,'',location.pathname);
   const token=fragment.get('token_hash');
   const type=fragment.get('type');
   const code=query.get('code');
   const recovering=type==='recovery' || query.get('type')==='recovery';
   if(token && (type==='email' || type==='recovery')) {
    const {data,error}=await sessionState.startSession(false,()=>auth.verifyOtp({token_hash:token,type}));
    if(!error && data.session) {
     if(recovering) {
      sessionStorage.setItem('dz-recovery',data.session.user.id);
      move('reset');
     } else move(await afterSignIn(data.session.user));
     return;
    }
   } else if(code && page==='callback') {
    const preference=sessionState.takeOAuthPreference();
    const {data,error}=await sessionState.startSession(!recovering && preference.remember,()=>auth.exchangeCodeForSession(code));
    if(!error) {move(await afterSignIn(data.session?.user,!recovering && preference.findTransport));return;}
   }
   show(recovering ? labels.recoveryLinkUnavailable : query.size || fragment.size ? labels.linkUnavailable : labels.verifyHelp);
   if(recovering) body.append(authLink('forgot',labels.forgot));
   else resendConfirmation();
   return;
  }
  if(page==='login') {
   const login=form(body,[email,password,{name:'remember',label:labels.remember,type:'checkbox',optional:true}],labels.login,async values=>{
    const {data,error}=await sessionState.startSession(values.has('remember'),()=>auth.signInWithPassword({
     email:value(values,'email'),password:value(values,'password')
    }));
    ensure({error});
    move(await afterSignIn(data.user,returnToFinder));
   });
   body.append(authLink('verify',labels.resendConfirmation));
   googleButton(login.querySelector<HTMLInputElement>('[name=remember]'));
   return;
  }
  if(page==='register') {
   body.append(el('p',labels.passwordHint),el('p',labels.profileSignupNotice));
   const language=document.documentElement.lang;
   const dictionary=billingCopy(['sl','en','de'].indexOf(language));
   const currency=new Intl.NumberFormat(language,{style:'currency',currency:'EUR'});
   const signupIntent=new URLSearchParams(location.search).get('role')==='carrier' ? 'carrier' : 'customer';
   let googleForm:HTMLFormElement|null=null;
   const referralHelp=el('p',labels.operatorReferralHelp);
   const readReferral=()=>{
    const referral=configuration.operator ? rememberOperatorReferral(sessionStorage,location.hash) : {};
    if(Object.keys(referral).length) {
     if(!referralHelp.isConnected) body.prepend(referralHelp);
     googleForm?.remove();
    }
    return referral;
   };
   const role:Field={name:'signup_intent',label:labels.registrationRole,value:signupIntent,options:[
    ['customer',labels.registerCustomer],['carrier',labels.registerCarrier]
   ]};
   const plan:Field={name:'preferred_plan',label:labels.preferredPlan,options:carrierPlans.map(([id,amount,commission])=>
    [id,[labels[id] ?? id,currency.format(amount)+' '+dictionary.billingMonth,commission+' % '+dictionary.billingCommission].join(' · ')])};
   const formFields=[...(configuration.partner ? [role,plan] : []),email,strongPassword,
    {...strongPassword,name:'password_confirm',label:labels.confirmPassword}];
   const signup=form(body,formFields,labels.register,async values=>{
    const chosenPassword=value(values,'password');
    if(chosenPassword!==value(values,'password_confirm')) return;
    const carrier=configuration.partner && value(values,'signup_intent')==='carrier';
    const result=unwrap(await sessionState.startSession(false,()=>auth.signUp({
     email:value(values,'email').trim(),password:chosenPassword,
     options:{emailRedirectTo:absolute(links.verify),data:{
      ...readReferral(),
      dz_signup_intent:carrier ? 'carrier' : 'customer',
      ...(carrier ? {dz_preferred_plan:preferredCarrierPlan(value(values,'preferred_plan')) ?? 'free'} : {})
     }}
    })));
    if(result.session) ensure(await auth.signOut());
    if(configuration.operator) {
     window.removeEventListener('hashchange',readReferral);
     forgetOperatorReferral(sessionStorage);
    }
    show(labels.registrationNext);
    body.replaceChildren();
    resendConfirmation(value(values,'email').trim());
   });
   const passwordInput=signup.querySelector<HTMLInputElement>('[name=password]')!;
   const confirmation=signup.querySelector<HTMLInputElement>('[name=password_confirm]')!;
   const mismatch=el('p');
   mismatch.id='signup-password-mismatch';
   mismatch.className='signup-error';
   mismatch.setAttribute('aria-live','polite');
   confirmation.setAttribute('aria-describedby',mismatch.id);
   confirmation.closest('.auth-password')?.after(mismatch);
   const validatePassword=()=>{
    const differs=confirmation.value!=='' && passwordInput.value!==confirmation.value;
    confirmation.setCustomValidity(differs ? labels.passwordMismatch : '');
    mismatch.textContent=differs ? labels.passwordMismatch : '';
   };
   signup.addEventListener('input',validatePassword);
   if(configuration.partner) {
    const intent=signup.querySelector<HTMLSelectElement>('[name=signup_intent]')!;
    const choice=signup.querySelector<HTMLSelectElement>('[name=preferred_plan]')!;
    const help=el('p',labels.preferredPlanHelp);
    help.id='signup-plan-help';
    choice.setAttribute('aria-describedby',help.id);
    choice.closest('label')?.after(help);
    const renderPlan=()=>{
     const carrier=intent.value==='carrier';
     choice.disabled=!carrier;
     choice.closest('label')?.toggleAttribute('hidden',!carrier);
     help.hidden=!carrier;
    };
    intent.addEventListener('change',renderPlan);
    renderPlan();
   }
   body.append(authLink('verify',labels.resendConfirmation));
   if(!Object.keys(readReferral()).length) googleForm=googleButton();
   if(configuration.operator) window.addEventListener('hashchange',readReferral);
   return;
  }
  if(page==='forgot') {
   form(body,[email],labels.submit,async values=>{
    unwrap(await auth.resetPasswordForEmail(value(values,'email'),{redirectTo:absolute(links.verify)}));
    show(labels.mailSent);
   });
   return;
  }
  const {data,error}=await auth.getUser();
  if(error || !data.user?.email_confirmed_at) {
   if(page==='manager') {
    show('');
    const entry=el('article');
    entry.className='manager-entry';
    const login=authLink('login',labels.login);
    login.className='button primary';
    const record=location.hash.slice(1);
    if(isWorkspaceRecord(record)) login.href+='?'+new URLSearchParams({next:page,record});
    const support=authLink('support',labels.support);
    support.className='button secondary';
    const actions=el('div');
    actions.className='actions';
    actions.append(login,support);
    entry.append(el('h2',labels.managerEntryTitle),el('p',labels.managerEntryIntro),actions);
    body.append(entry);
   } else if(page==='operator') {
    const entry=root.querySelector<HTMLTemplateElement>('[data-operator-entry]');
    if(entry) {
     show('');
     root.classList.add('auth-portal');
     const view=entry.content.cloneNode(true) as DocumentFragment;
     const heading=root.previousElementSibling?.querySelector('h1') ?? el('h1');
     heading.textContent=labels.operatorEntryTitle;
     view.querySelector('.auth-card')!.prepend(heading);
     body.append(view);
    } else {
     show(labels.authRequired);
     body.append(authLink('login',labels.login));
    }
   } else if(page==='findTransport') {
    show(labels.finderSignInHelp);
    const actions=el('div');
    actions.className='actions';
    const login=authLink('login',labels.carrierSignIn);
    login.href=links.login+'?next=findTransport';
    login.className='button primary';
    const register=authLink('register',labels.carrierCreateAccount);
    register.href=links.register+'?role=carrier';
    register.className='button secondary';
    actions.append(login,register);
    body.append(actions);
   } else {
    show(labels.authRequired);
    const login=authLink('login',labels.login);
    const record=location.hash.slice(1);
    if(['customer','carrier','manager'].includes(page) && (isWorkspaceRecord(record) || record==='notifications' && page!=='manager'))
     login.href+='?'+new URLSearchParams({next:page,record});
    if(page==='account' && record==='my-carrier-application' && configuration.partner) {
     login.href+='?next=carrierApplication';
    } else if(page==='account' && accountSections.has(record)) {
     login.href+='?'+new URLSearchParams({next:'account',record});
    }
    body.append(login);
   }
   return;
  }
  const user=data.user;
  sessionState.subscribe(session=>{
   if(session?.user.id!==user.id) {
    body.replaceChildren();
    move('login');
   }
  });
  if(page==='operator') {
   const manager=configuration.manager && Boolean((await approvedRole(client,user.id,'admin')).data?.id);
   if(manager && (await auth.mfa.getAuthenticatorAssuranceLevel()).data?.currentLevel!=='aal2') {
    show(labels.mfaRequired);
    body.append(authLink('manager',labels.manager));
    return;
   }
   if(!manager && !(await approvedRole(client,user.id,'operator')).data?.id) {show(labels.accessDenied);return;}
   const {mountOperator}=await import('./operator-portal');
   await mountOperator({body,labels,form,el,show,client,register:links.register,manager:Boolean(manager)});
   return;
  }
  if(page==='customer' && configuration.onboarding) {
   if(isWorkspaceRecord(location.hash.slice(1))) workspaceRecord=location.hash.slice(1);
   const profile=unwrap(await client.from('profiles')
    .select('account_type,display_name,onboarding_completed_at').eq('id',user.id).maybeSingle());
   if(!profile?.onboarding_completed_at) {
    const addInquiry=()=>{
     if(import.meta.env.PUBLIC_DZ_GUEST_INTAKE==='true' && links.inquiry) {
      const start=authLink('inquiry',labels.newInquiry);
      start.href+='?from=account';
      start.className='button secondary';
      body.append(start);
     }
    };
    const renderType=()=>{
     body.replaceChildren(el('h2',labels.chooseAccountType));
     form(body,[{name:'account_type',label:labels.accountType,value:profile?.account_type,options:[
      ['private_customer',labels.privateCustomer],['business_customer',labels.businessCustomer]
     ]}],labels.continueSetup,async values=>{
      ensure(await client.rpc('choose_customer_account_type',{p_type:value(values,'account_type')}));
      move('customer');
     });
     addInquiry();
    };
    if(!profile?.account_type) {
     renderType();
     return;
    }
    body.append(el('h2',labels.completeCustomerProfile),el('p',labels.freeCustomerSetup));
    const fields:Field[]=[{name:'display_name',label:labels.name,max:120,value:profile.display_name,autocomplete:'name'}];
    if(profile.account_type==='business_customer') {
     fields.push({name:'business_name',label:labels.registeredBusinessName,max:160,autocomplete:'organization'});
    }
    form(body,fields,labels.activateFree,async values=>{
     ensure(await client.rpc('complete_free_customer_onboarding',{
      p_name:value(values,'display_name'),p_business_name:value(values,'business_name') || null
     }));
     move('customer');
    });
    const back=el('button',labels.changeAccountType);
    back.type='button';
    back.addEventListener('click',renderType);
    body.append(back);
    addInquiry();
    return;
   }
  }
  if(page==='reset') {
   if(sessionStorage.getItem('dz-recovery')!==user.id) {show(labels.recoveryHelp);return;}
   form(body,[strongPassword],labels.save,async values=>{
    ensure(await auth.updateUser({password:value(values,'password')}));
    sessionStorage.removeItem('dz-recovery');
    ensure(await auth.signOut({scope:'global'}));
    move('login');
   });
  } else if(page==='logout') {
   form(body,[],labels.logout,async ()=>{
    await sessionState.endSession();
    move('login');
   });
  } else if(page==='account') {
   show(labels.working);
   const navigation=root.querySelector<HTMLElement>('[data-account-navigation]');
   const profileNavigation=el('div');
   profileNavigation.className='account-section-links';
   const extraNavigation=el('div');
   extraNavigation.className='account-extra-links';
   const menu=el('details');
   menu.className='account-settings-menu';
   const menuTitle=el('summary',labels.accountPersonal);
   menu.append(menuTitle,profileNavigation,extraNavigation);
   navigation?.prepend(menu);
   const compact=window.matchMedia('(max-width:849px)');
   const arrangeMenu=()=>{menu.open=!compact.matches;};
   arrangeMenu();
   compact.addEventListener('change',arrangeMenu);
   menu.addEventListener('keydown',event=>{
    if(event.key==='Escape' && compact.matches && menu.open) {
     menu.open=false;
     menuTitle.focus();
    }
   });
   menu.addEventListener('click',event=>{
    if(compact.matches && event.target instanceof Element && event.target.closest('a')) menu.open=false;
   });
   const primarySections=['my-profile','my-public-profile','my-saved-locations','my-preferences','my-security'];
   const panels=new Map<string,HTMLElement>();
   const sectionLink=(id:string,label:string)=>{
    const anchor=el('a',label);
    anchor.href='#'+id;
    const index=primarySections.indexOf(id);
    const group=index<0?extraNavigation:profileNavigation;
    const next=Array.from(group.querySelectorAll('a')).find(link=>primarySections.indexOf(link.hash.slice(1))>index);
    group.insertBefore(anchor,next ?? null);
    return anchor;
   };
   function profileSection(id:string,heading:string,addLink=true) {
    const section=el('section');
    section.id=id;
    section.className='account-card';
    section.hidden=true;
    const title=el('h2',heading);
    title.tabIndex=-1;
    section.append(title);
    panels.set(id,section);
    if(addLink) sectionLink(id,heading);
    return section;
   }
   function selectSection(focus=false,normalize=false) {
    const id=window.location.hash.slice(1);
    const panel=(id==='my-business'?panels.get('my-profile'):panels.get(id)) ?? panels.get('my-profile');
    if(!panel) return;
    if((normalize && !id) || (id && id!=='my-business' && id!==panel.id)) window.history.replaceState(window.history.state,'','#'+panel.id);
    for(const section of panels.values()) section.hidden=section!==panel;
    for(const anchor of navigation?.querySelectorAll<HTMLAnchorElement>('a[href^="#"]') ?? []) {
     if(anchor.hash==='#'+panel.id) anchor.setAttribute('aria-current','location');
     else anchor.removeAttribute('aria-current');
    }
    for(const link of document.querySelectorAll<HTMLAnchorElement>('[data-language]')) link.hash=id==='my-business'?'my-business':panel.id;
    const heading=panel.querySelector('h2');
    const context=document.querySelector('[data-workspace-title]');
    if(context) context.textContent=heading?.textContent ?? '';
    if(heading?.textContent) menuTitle.textContent=heading.textContent;
    if(focus) heading?.focus();
    if(id==='my-business') panel.querySelector('#my-business')?.scrollIntoView({block:'nearest'});
   }
   if(configuration.manager) {
    const {data}=await approvedRole(client,user.id,'admin');
    if(data?.id) root.querySelector('[data-account-navigation]')?.append(authLink('manager',labels.manager));
   }
   const contact=await client.from('profiles').select('display_name,account_type,business_name,contact_phone,onboarding_completed_at').eq('id',user.id).maybeSingle();
   // Keep the existing name editor usable while the directory migration is being deployed.
   const profile=contact.error
    ? unwrap(await client.from('profiles').select('display_name').eq('id',user.id).maybeSingle())
    : contact.data;
   const privateInfo=profileSection('my-profile',labels.accountPersonal);
   const identity=el('dl');
   identity.className='account-identity';
   identity.append(el('dt',labels.accountEmail),el('dd',user.email ?? labels.customerMissing));
   privateInfo.append(identity,el('p',labels.accountEmailHelp),el('p',labels.accountContactHelp));
   const listingParams=new URLSearchParams(location.search);
   const listing=listingParams.get('listing');
   if(recordUuid(listing)) {
    if(listingParams.get('contact')==='carrier') privateInfo.append(el('p',labels.loadCarrierContactHelp));
    const back=el('a',labels.loadReturn);
    back.className='button secondary';
    back.href=absolute(links.load)+'?id='+listing;
    navigation?.prepend(back);
   }
   body.append(privateInfo);
   const fields:Field[]=[{name:'display_name',label:labels.name,max:120,optional:true,value:profile?.display_name,autocomplete:'name'}];
   if(!contact.error) {
    fields.push({name:'contact_phone',label:labels.accountPhone,max:32,type:'tel',optional:true,
     value:contact.data?.contact_phone ?? user.phone ?? '',autocomplete:'tel'});
    if(contact.data?.account_type==='business_customer') fields.push({
     name:'business_name',label:labels.registeredBusinessName,max:160,value:contact.data.business_name,autocomplete:'organization'
    });
   }
   const saved=el('p');
   saved.setAttribute('role','status');
   const edit=form(privateInfo,fields,labels.accountSavePersonal,async values=>{
    saved.textContent='';
    const name=value(values,'display_name');
    const phone=value(values,'contact_phone').trim();
    if(phone && !phoneValid(phone)) throw new Error(labels.error);
    if(!contact.error) ensure(await client.rpc('save_customer_contact',{
     p_name:name,p_phone:phone,p_business_name:value(values,'business_name').trim() || null
    }));
    else if(profile) ensure(await client.from('profiles').update({display_name:name}).eq('id',user.id));
    else ensure(await client.from('profiles').insert({id:user.id,display_name:name}));
    saved.textContent=labels.accountContactSaved;
   });
   const phoneInput=edit.querySelector<HTMLInputElement>('[name=contact_phone]');
   phoneInput?.addEventListener('input',()=>{
    const phone=phoneInput.value.trim();
    phoneInput.setCustomValidity(phone && !phoneValid(phone)?formCopy.phone[['sl','en','de'].indexOf(document.documentElement.lang)] || formCopy.phone[0]:'');
   });
   edit.addEventListener('input',()=>{saved.textContent='';});
   const business=edit.querySelector<HTMLInputElement>('[name=business_name]')?.closest('label');
   if(business) {
    const group=el('fieldset');
    group.id='my-business';
    group.append(el('legend',labels.accountBusiness),business);
    edit.querySelector('button')?.before(group);
   }
   privateInfo.append(saved);
   const {mountSavedLocations,mountCarrierShowcase}=await import('./account-transport-preferences');
   let hasApprovedCarrierProfile=false;
   let hasCarrierWorkspace=false;
   if(configuration.partner) {
    const preferred=preferredCarrierPlan(user.user_metadata?.dz_preferred_plan);
    if(user.user_metadata?.dz_signup_intent==='carrier' && preferred) {
     extraNavigation.append(el('p',labels.preferredPlan+' · '+(labels[preferred] ?? preferred)));
    }
    const application=unwrap(await client.from('partner_applications').select('state').eq('applicant_id',user.id).maybeSingle());
    const applicationStatus=profileSection('my-carrier-application',labels[application?.state?'application':'apply']);
    const company=application?.state
     ? unwrap(await client.from('companies').select(`name,coverage,services,${carrierBusinessColumns}`).eq('owner_id',user.id).maybeSingle())
     : null;
    const requested=await client.rpc('my_carrier_data_request');
    if(!requested.error && Array.isArray(requested.data?.fields)) {
     const notice=el('section');
     notice.className='directory-profile-section';
     notice.append(el('h3',labels.carrierRequestData),el('p',labels.carrierRequestBody));
     describeCarrierDataRequest(notice,requested.data,labels);
     applicationStatus.append(notice);
    }
    const complete=carrierBusinessComplete(company);
    if(application?.state) applicationStatus.append(el('p',labels[application.state] ?? application.state));
    if(application?.state==='pending') applicationStatus.append(el('p',labels.carrierApplicationPending));
    if(application?.state==='approved') {
     hasApprovedCarrierProfile=true;
     hasCarrierWorkspace=Boolean((await approvedRole(client,user.id,'partner')).data?.id);
     if(hasCarrierWorkspace) {
      const actions=el('div');
      actions.className='actions';
      actions.append(authLink('carrier',labels.carrier),authLink('findTransport',labels.findTransport));
      applicationStatus.append(actions);
     }
    }
    if(application?.state!=='suspended' && (application?.state!=='approved' || !complete)) {
     const countryNames=new Intl.DisplayNames(document.documentElement.lang,{type:'region'});
     const options:[string,string][]=[['','—'],...carrierCountries.map(code=>[code,countryNames.of(code) ?? code] as [string,string])];
     applicationStatus.append(el('p',labels.carrierBusinessHelp));
     form(applicationStatus,[
      {name:'name',label:labels.carrierLegalName,max:160,value:company?.name ?? undefined},
      {name:'registration_country',label:labels.carrierRegistrationCountry,options,value:company?.registration_country ?? undefined},
      {name:'registration_number',label:labels.carrierRegistrationNumber,max:64,value:company?.registration_number ?? undefined},
      {name:'tax_number',label:labels.carrierTaxNumber,max:64,value:company?.tax_number ?? undefined},
      {name:'licence_number',label:labels.carrierLicenceNumber,max:100,optional:true,value:company?.licence_number ?? undefined},
      {name:'coverage',label:labels.coverage,max:500,value:company?.coverage ?? undefined},
      {name:'services',label:labels.services,max:500,value:company?.services ?? undefined}
     ],labels[application?.state?'carrierBusinessSave':'apply'],async values=>{
      ensure(await client.rpc('save_carrier_business_application',{
       p_name:value(values,'name'),p_coverage:value(values,'coverage'),p_services:value(values,'services'),
       p_country:value(values,'registration_country'),p_registration_number:value(values,'registration_number'),
       p_tax_number:value(values,'tax_number'),p_licence_number:value(values,'licence_number') || null
      }));
      location.hash='my-carrier-application';
      location.reload();
     });
    } else if(complete && company) {
     const facts=el('dl');
     for(const [key,label] of [['name','carrierLegalName'],...carrierBusinessFields] as const) {
      if(company[key]) facts.append(el('dt',labels[label]),el('dd',company[key]));
     }
     applicationStatus.append(facts);
    }
    body.append(applicationStatus);
   }
   const publicProfile=await client.rpc('my_marketplace_profile');
   if(!publicProfile.error && links.publicProfile) {
    const section=profileSection('my-public-profile',labels.accountPublicIdentity);
    const profileState=el('p');
    profileState.className='account-profile-state';
    const generatedName=el('p',labels.accountGeneratedName);
    const profileLink=el('a',labels.accountViewPublic);
    profileLink.className='button secondary';
    const savedProfile=el('p');
    savedProfile.setAttribute('role','status');
    section.append(profileState,el('p',labels.publicProfileHelp),generatedName);
    const formProfile=form(section,[
     {name:'publicName',label:labels.publicProfileName,max:60,optional:true},
     {name:'publicVisible',label:labels.publicProfileEnable,type:'checkbox',optional:true}
    ],labels.accountSavePublic,async values=>{
     savedProfile.textContent='';
     ensure(await client.rpc('save_marketplace_profile',{p_name:value(values,'publicName'),p_visible:values.has('publicVisible')}));
     renderPublicProfile(unwrap(await client.rpc('my_marketplace_profile')));
     savedProfile.textContent=labels.saved;
    });
    const name=formProfile.querySelector<HTMLInputElement>('[name=publicName]')!;
    const visible=formProfile.querySelector<HTMLInputElement>('[name=publicVisible]')!;
    function renderPublicProfile(record:{id?:string;name?:string;visible?:boolean}|null) {
     name.value=record?.name ?? '';
     visible.checked=record?.visible===true;
     profileState.textContent=labels[visible.checked?'accountProfilePublished':'accountProfilePrivate'];
     generatedName.hidden=!/^DZ-[A-P]{12}$/.test(name.value);
     profileLink.hidden=!visible.checked || !record?.id;
     if(record?.id) profileLink.href=links.publicProfile+'?id='+record.id;
    }
    renderPublicProfile(publicProfile.data);
    formProfile.addEventListener('input',()=>{savedProfile.textContent='';});
    section.append(savedProfile,profileLink);
    body.append(section);
   }
   if(hasApprovedCarrierProfile) {
    const showcase=profileSection('my-carrier-showcase',labels.carrierShowcase);
    body.append(showcase);
    await mountCarrierShowcase(showcase,client,labels,form);
   }
   const locations=profileSection('my-saved-locations',labels.savedLocations);
   body.append(locations);
   await mountSavedLocations(locations,client,labels,form);
   const {mountManagerMessages,mountAccountSupport}=await import('./operator-portal');
   const privateMessages=profileSection('manager-private-support',labels.managerPrivateMessages,false);
   body.append(privateMessages);
   if(await mountManagerMessages({body,labels,form,el,show,client},privateMessages,false)) {
    if(configuration.onboarding && !contact.data?.onboarding_completed_at && !hasCarrierWorkspace) {
     sectionLink(privateMessages.id,labels.managerPrivateMessages);
    } else {
     const messages=authLink(hasCarrierWorkspace?'carrier':'customer',labels.managerPrivateMessages);
     messages.hash='managerPrivateMessages';
     extraNavigation.append(messages);
    }
   } else {
    panels.delete(privateMessages.id);
    privateMessages.remove();
   }
   if(configuration.operator) {
    const support=await mountAccountSupport({body,labels,form,el,show,client});
    if(support) {
     support.hidden=true;
     support.classList.add('account-card');
     support.querySelector('h2')!.tabIndex=-1;
     panels.set(support.id,support);
     sectionLink(support.id,labels.opSupport);
    }
   }
   if(configuration.operator && ((configuration.manager && (await approvedRole(client,user.id,'admin')).data?.id) ||
     (await approvedRole(client,user.id,'operator')).data?.id)) extraNavigation.append(authLink('operator',labels.operator));
   const preferences=profileSection('my-preferences',labels.profilePreferences);
   const appearance=el('label',labels.accountAppearance);
   appearance.className='account-appearance';
   const appearanceSelect=document.createElement('select');
   for(const [value,name] of [['system','accountAppearanceSystem'],['light','accountAppearanceLight'],['dark','accountAppearanceDark']]) {
    appearanceSelect.add(new Option(labels[name],value));
   }
   const appearanceHelp=el('p',labels.accountAppearanceHelp);
   appearanceHelp.id='account-appearance-help';
   appearanceSelect.setAttribute('aria-describedby',appearanceHelp.id);
   appearance.append(appearanceSelect);
   mountWorkspaceAppearance(appearanceSelect);
   const language=el('section');
   language.append(el('h3',labels.accountLanguage),el('p',labels.accountLanguageHelp));
   const notifications=el('section');
   const history=authLink('customer',labels.notificationHistory);
   history.hash='notifications';
   notifications.append(el('h3',labels.notificationHistory),el('p',labels.accountNotificationsHelp),history);
   preferences.append(appearance,appearanceHelp,language,notifications);
   body.append(preferences);
   const security=profileSection('my-security',labels.profileSecurity);
   security.append(authLink('forgot',labels.forgot));
   body.append(security);
   const factors=unwrap(await auth.mfa.listFactors());
   if(factors && !factors.totp.length) {
    const enrollment=form(security,[],labels.mfa,async ()=>{
     for(const old of factors.all.filter(factor=>factor.factor_type==='totp' && factor.status==='unverified')) {
      ensure(await auth.mfa.unenroll({factorId:old.id}));
     }
     const factor=unwrap(await auth.mfa.enroll({factorType:'totp'}));
     if(!factor) throw new Error(labels.error);
     const setup=el('section');
     setup.append(el('p',labels.mfaSecret),el('code',factor.totp.secret));
     security.append(setup);
     form(setup,[{name:'code',label:labels.code,min:6,max:6,autocomplete:'one-time-code'}],labels.mfa,async values=>{
      ensure(await auth.mfa.challengeAndVerify({factorId:factor.id,code:value(values,'code')}));
      location.reload();
     });
     enrollment.remove();
    });
   }
   const deletion=el('div');
   deletion.className='account-sensitive';
   deletion.append(el('h3',labels.deletion),el('p',labels.deletionHelp),authLink('deletion',labels.deletion));
   security.append(deletion);
   navigation?.addEventListener('click',event=>{
    const anchor=event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if(anchor?.getAttribute('href')===location.hash) selectSection(true);
   });
   window.addEventListener('hashchange',()=>selectSection(true));
   selectSection(false,true);
   show('');
  } else if(page==='deletion') {
   const request=unwrap(await client.from('account_deletion_requests').select('id').eq('user_id',user.id).maybeSingle());
   if(request) show(labels.saved);
   else {
    body.append(el('p',labels.deletionHelp));
    form(body,[],labels.deletion,async ()=>{
     unwrap(await client.from('account_deletion_requests').insert({user_id:user.id}));
     move('deletion');
    });
   }
  } else {
   if(page==='manager') {
    const role=unwrap(await approvedRole(client,user.id,'admin'));
    if(!role?.id) {show(labels.accessDenied);return;}
    const record=location.hash.slice(1);
    if(isWorkspaceRecord(record)) workspaceRecord=record;
    const assurance=unwrap(await auth.mfa.getAuthenticatorAssuranceLevel());
    if(assurance?.currentLevel!=='aal2') {
     const factors=unwrap(await auth.mfa.listFactors());
     const factor=factors?.totp[0];
     if(!factor) {show(labels.mfaRequired);return;}
     form(body,[{name:'code',label:labels.code,min:6,max:6,autocomplete:'one-time-code'}],labels.mfa,async values=>{
      ensure(await auth.mfa.challengeAndVerify({factorId:factor.id,code:value(values,'code')}));
      move('manager');
     });
     return;
    }
   }
   if(page==='carrier' || page==='findTransport') {
    const role=unwrap(await approvedRole(client,user.id,'partner'));
    if(!role?.id) {
     show(page==='findTransport' ? labels.finderApprovalHelp : labels.accessDenied);
     if(page==='carrier') {
      const application=await client.from('partner_applications').select('state').eq('applicant_id',user.id).maybeSingle();
      if(application.data?.state) body.append(el('p',labels.status+' · '+(labels[application.data.state] ?? application.data.state)));
      if(application.data?.state==='pending') {
       const status=authLink('account',labels.dashboardApprovalStatus);
       status.hash='my-carrier-application';
       status.className='button primary';
       body.append(el('p',labels.carrierReviewPending),status);
      }
      body.append(authLink(application.data?.state?'support':'partnerApplication',
       application.data?.state?labels.support:labels.carrierJoin));
     } else {
      const account=authLink('account',labels.finderApplicationAction);
      account.hash='my-carrier-application';
      account.className='button primary';
      body.append(account);
     }
     return;
    }
   }
   let claimedInquiry:string|undefined;
   if(page==='customer') try {
    const claim=JSON.parse(sessionStorage.getItem(claimedInquiryKey) ?? 'null');
    if(claim?.user===user.id && /^[0-9a-f-]{36}$/i.test(claim.inquiry)) claimedInquiry=claim.inquiry;
    sessionStorage.removeItem(claimedInquiryKey);
   } catch {}
   const {mountDashboard}=await import('./portal-dashboard');
   await mountDashboard({client,page,body,labels,form,show,el,unwrap,userId:user.id,claimedInquiry,quickDeal:configuration.quickDeal,loadUrl:links.load,profileUrl:links.publicProfile,transportTermsUrl:links.transportTerms,findTransportUrl:links.findTransport,operatorUrl:configuration.operator?links.operator:undefined,carrierUrl:links.carrier,accountUrl:links.account,verifyUrl:links.verify,inquiryUrl:import.meta.env.PUBLIC_DZ_GUEST_INTAKE==='true' && links.inquiry ? links.inquiry+'?from=account':undefined,preferredPlan:preferredCarrierPlan(user.user_metadata?.dz_preferred_plan)});
   if(configuration.operator && ['customer','carrier'].includes(page)) {
    const supported=await client.rpc('operator_support_threads',{p_self:true});
    const thread=Array.isArray(supported.data) ? supported.data[0] : null;
    if(thread) {
     const entry=authLink('account',labels.opSupport+(thread.unread ? ' · '+thread.unread : ''));
     entry.href+='#operator-support';
     entry.className='button secondary';
     body.querySelector('#overview')?.append(entry);
    }
   }
  }
 } catch {
  show(labels.error);
 }
}
