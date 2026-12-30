import {revealWorkspaceRecord} from './workspace-list-filter';

const navigationEvents = new WeakMap<HTMLElement, AbortController>();

const dashboardGroups: Record<string, string[]> = {
 overview: ['managerAttention', 'overview', 'managerWork', 'journeyRegistration', 'newInquiry', 'marketplaceLoads', 'workSchedule'],
 workTransports: ['inProgress', 'pastTransports', 'orders', 'history', 'assignments', 'inquiries'],
 workOffers: ['marketplaceOffers', 'offers', 'opportunities', 'quickDeals', 'payableBids', 'payQuickDeal'],
 workMessages: ['chat','managerPrivateMessages'],
 notificationHistory: ['notifications'],
 workPartners: ['application', 'company', 'deletion'],
 workFinances: ['payments', 'fees', 'billingPlans', 'payoutActivity', 'carrierDocuments', 'monthlyStatement', 'paymentAlerts'],
 bookingCases: ['bookingCases']
};

export function setWorkspaceSection(title: string) {
 const context=document.querySelector<HTMLElement>('[data-workspace-title]');
 if(context) context.textContent=title;
}

export function workspaceDisclosure(label: string) {
 const disclosure=document.createElement('details');
 disclosure.className='dashboard-more';
 const summary=document.createElement('summary');
 summary.textContent=label;
 const links=document.createElement('div');
 disclosure.append(summary,links);
 links.addEventListener('click',event=>{
  if(event.target instanceof Element && event.target.closest('a')) disclosure.open=false;
 });
 disclosure.addEventListener('keydown',event=>{
  if(event.key==='Escape' && disclosure.open) {
   disclosure.open=false;
   summary.focus();
  }
 });
 return {disclosure,links};
}

export function mountDashboardNavigation(body: HTMLElement, labels: Record<string, string>, page: string, finder?: string, operator?: string, profile?:string) {
 navigationEvents.get(body)?.abort();
 const listener=new AbortController();
 navigationEvents.set(body,listener);
 const groups={...dashboardGroups};
 if(page==='customer') {
  groups.myInquiries=['newInquiry','inProgress','pastTransports'];
  groups.overview=groups.overview.filter(id=>id!=='newInquiry');
  groups.workTransports=['orders','history','bookingCases'];
  delete groups.bookingCases;
 }
 if(page==='manager') {
  groups.overview=groups.overview.filter(id=>id!=='managerWork');
  groups.managerWork=['managerWork'];
  groups.customerDirectory=['customerDirectory'];
  groups.userDirectory=['userDirectory'];
  groups.managerTasks=['managerTasks'];
  groups.managerPrivateMessages=['managerPrivateMessages'];
  delete groups.workMessages;
  groups.managerReports=['journeyMetrics','managerResponse'];
 }
 if(body.querySelector('[data-legacy-notices]')) {
  groups.workMessages=page==='manager'?['notifications']:['chat','notifications','managerPrivateMessages'];
  delete groups.notificationHistory;
 }
 const sections=Array.from(body.querySelectorAll<HTMLElement>(':scope > article[id]'));
 const available=Object.entries(groups).filter(([,ids])=>sections.some(section=>ids.includes(section.id)));
 const primary=page==='manager' ? ['overview','managerWork','workTransports','bookingCases','workPartners','userDirectory']
  : page==='carrier' ? ['overview','findTransport','workOffers','workTransports','workMessages','workPartners','workFinances']
  : ['overview','myContactProfile','myInquiries','workOffers','workTransports','workMessages'];
 const titles:Record<string,string>=page==='manager'
  ? {managerWork:'workQueue',workMessages:'notificationBell',workTransports:'dashboardManagerRequests',workPartners:'dashboardManagerCarriers',bookingCases:'workspaceManagerTransports',workFinances:'workspaceManagerPayments',operator:'workspaceManagerOperators'}
  : page==='carrier' ? {managerWork:'workQueue',workTransports:'dashboardCarrierTrips',workMessages:'dashboardInbox',workOffers:'myCarrierOffers',workPartners:'companyProfile',workFinances:'carrierFinance'} : {workTransports:'dashboardCustomerTrips',workMessages:'dashboardInbox'};
 const dock=page==='customer' || (page==='carrier' && Boolean(finder));
 const mobile=window.matchMedia('(max-width:760px)');
 const quick=page==='carrier'
  ? ['overview','findTransport','workOffers','workMessages']
  : ['overview','myInquiries','workTransports','workMessages'];
 const shortTitles:Record<string,string>={
  overview:'dashboardMobileHome',myInquiries:'dashboardMobileInquiries',workTransports:'dashboardMobileTransports',
  findTransport:'dashboardMobileFinder',workOffers:'dashboardMobileOffers',workMessages:'dashboardMobileMessages'
 };
 const nav=document.createElement('nav');
 nav.toggleAttribute('data-dashboard-dock',dock);
 nav.className='dashboard-sections workspace-navigation';
 nav.id='view-workAll';
 nav.setAttribute('aria-label',labels.dashboardNavigation);
 const {disclosure,links:secondary}=workspaceDisclosure(labels.dashboardMore);
 const links=new Map<string,HTMLAnchorElement>();
 const external={findTransport:finder,operator,myContactProfile:profile};
 const managerLinks=page==='manager' && operator ? ['operator'] : [];
 for(const key of new Set([...primary,...available.map(([key])=>key),...managerLinks,'workAll'])) {
  const url=external[key as keyof typeof external];
  if(!url && key!=='workAll' && !available.some(([group])=>group===key)) continue;
  const anchor=document.createElement('a');
  anchor.textContent=labels[titles[key] ?? key];
  anchor.href=url ?? '#'+(key==='notificationHistory'?'notifications':key==='overview' || key==='bookingCases'?key:'view-'+key);
  links.set(key,anchor);
  if(primary.includes(key)) anchor.dataset.workspacePrimary='';

 }
 nav.append(disclosure);
 const arrange=()=>{
  const keys=dock && mobile.matches ? quick : primary;
  for(const key of keys) {
   const anchor=links.get(key);
   if(anchor) nav.insertBefore(anchor,disclosure);
  }
  for(const [key,anchor] of links) {
   if(!keys.includes(key)) secondary.append(anchor);
   const compact=dock && mobile.matches ? shortTitles[key] : undefined;
   const title=labels[titles[key] ?? key];
   anchor.textContent=compact ? labels[compact] : title;
   if(compact) anchor.setAttribute('aria-label',title);
   else anchor.removeAttribute('aria-label');
  }
  nav.toggleAttribute('data-secondary-current',Boolean(secondary.querySelector('[aria-current]')));
 };
 arrange();
 if(dock) mobile.addEventListener('change',()=>{
  arrange();
  syncUnread();
 },{signal:listener.signal});
 const setUnread=(key:string,count:number)=>{
  const anchor=links.get(key);
  if(!anchor) return;
  anchor.dataset.unread=count ? String(count) : '';
  const title=labels[titles[key] ?? key];
  anchor.setAttribute('aria-label',[title,count && labels.workUnread+' '+count].filter(Boolean).join(' · '));
 };
 const syncUnread=()=>{
  const privateUnread=Number(body.dataset.managerUnread || 0);
  const portalUnread=Number(body.dataset.portalUnread || 0);
  setUnread('workMessages',page==='manager' ? portalUnread : portalUnread+privateUnread);
  if(page==='manager') setUnread('managerPrivateMessages',privateUnread);
 };
 syncUnread();
 body.addEventListener('portal-unread',syncUnread,{signal:listener.signal});
 body.prepend(nav);
 return ()=>{
  const id=window.location.hash.slice(1);
  const target=document.getElementById(id);
  const section=target && body.contains(target) ? target.closest('article[id]') : null;
  const group=id==='view-bookingCases' && page==='customer' ? 'workTransports' : id.startsWith('view-') ? id.slice(5) : available.find(([,ids])=>ids.includes(section?.id ?? ''))?.[0];
  const active=group && links.has(group) ? group : links.has('overview') ? 'overview' : 'workAll';
  const visible=groups[active];
  let shown=0;
  for(const article of sections) {
   article.hidden=Boolean(visible && !visible.includes(article.id));
   if(!article.hidden) shown++;
  }
  body.style.setProperty('--workspace-sections',String(shown || 1));
  for(const [key,anchor] of links) {
   if(key===active) anchor.setAttribute('aria-current','location');
   else anchor.removeAttribute('aria-current');
  }
  nav.toggleAttribute('data-secondary-current',Boolean(secondary.querySelector('[aria-current]')));
  setWorkspaceSection(labels[titles[active] ?? active] ?? '');
  if(target) revealWorkspaceRecord(target);
  if(target instanceof HTMLDetailsElement && section) target.open=true;
  const review=target?.querySelector<HTMLDetailsElement>(':scope > details[data-carrier-review]');
  if(review && section) review.open=true;
  if(section) {
   target?.scrollIntoView({block:'nearest'});
   if(target instanceof HTMLElement && target.hasAttribute('data-inquiry-focus')) target.focus({preventScroll:true});
  } else if(id && active!=='workAll') nav.scrollIntoView({block:'nearest'});
 };
}
