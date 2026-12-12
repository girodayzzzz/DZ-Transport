const navigationEvents = new WeakMap<HTMLElement, AbortController>();

function replaceNavigation(body: HTMLElement) {
 navigationEvents.get(body)?.abort();
 const listener = new AbortController();
 navigationEvents.set(body, listener);
 return listener.signal;
}

const dashboardGroups: Record<string, string[]> = {
 overview: ['overview', 'managerWork', 'journeyMetrics', 'journeyRegistration', 'newInquiry', 'marketplaceLoads', 'workSchedule'],
 workTransports: ['inProgress', 'pastTransports', 'orders', 'history', 'assignments', 'inquiries'],
 workOffers: ['marketplaceOffers', 'offers', 'opportunities', 'quickDeals', 'payableBids', 'payQuickDeal'],
 workMessages: ['chat'],
 notificationHistory: ['notifications'],
 workPartners: ['application', 'company', 'deletion'],
 workFinances: ['payments', 'fees', 'billingPlans', 'payoutActivity', 'monthlyStatement', 'paymentAlerts'],
 bookingCases: ['bookingCases']
};

export function mountDashboardNavigation(body: HTMLElement, labels: Record<string, string>, page: string, finder?: string) {
 const groups={...dashboardGroups};
 if(body.querySelector('[data-legacy-notices]')) {
  groups.workMessages=['chat','notifications'];
  delete groups.notificationHistory;
 }
 const sections = Array.from(body.querySelectorAll<HTMLElement>(':scope > article[id]'));
 const available = Object.entries(groups).filter(([, ids]) => sections.some(section => ids.includes(section.id)));
 const primary = page === 'manager' ? ['overview','workTransports','workPartners','bookingCases','workMessages']
  : page === 'carrier' ? ['overview','findTransport','workOffers','workTransports','workMessages']
  : ['overview','workTransports','workOffers','workMessages'];
 const titles: Record<string, string> = page === 'manager'
  ? {workTransports:'dashboardManagerRequests',workPartners:'dashboardManagerCarriers',bookingCases:'dashboardManagerOrders'}
  : page === 'carrier' ? {workTransports:'dashboardCarrierTrips'} : {workTransports:'dashboardCustomerTrips',workMessages:'dashboardInbox'};
 const nav = document.createElement('nav');
 nav.className = 'dashboard-sections';
 nav.setAttribute('aria-label', labels.dashboardNavigation);
 nav.id = 'view-workAll';
 const more = document.createElement('details');
 more.className = 'dashboard-more';
 const summary = document.createElement('summary');
 summary.textContent = labels.dashboardMore;
 const secondary = document.createElement('div');
 more.append(summary, secondary);
 const links = new Map<string, HTMLAnchorElement>();
 for (const key of new Set([...primary, ...available.map(([key]) => key), 'workAll'])) {
  if(key === 'findTransport' ? !finder : key !== 'workAll' && !available.some(([group])=>group===key)) continue;
  const anchor = document.createElement('a');
  anchor.textContent = labels[titles[key] ?? key];
  anchor.href = key === 'findTransport' ? finder! : '#' + (key==='notificationHistory'?'notifications':key === 'overview' || key === 'bookingCases' ? key : 'view-' + key);
  links.set(key, anchor);
  (primary.includes(key) ? nav : secondary).append(anchor);
 }
 nav.append(more);
 const syncUnread = () => {
  const count = body.dataset.portalUnread;
  const anchor = links.get('workMessages');
  if (!anchor) return;
  anchor.dataset.unread = count || '';
  anchor.setAttribute('aria-label', [anchor.textContent, count && labels.workUnread + ' ' + count].filter(Boolean).join(' · '));
 };
 syncUnread();
 body.addEventListener('portal-unread', syncUnread, {signal:replaceNavigation(body)});
 body.prepend(nav);
 return () => {
  const id = window.location.hash.slice(1);
  const target = document.getElementById(id);
  const section = target && body.contains(target) ? target.closest('article[id]') : null;
  const group = id.startsWith('view-') ? id.slice(5) : available.find(([, ids]) => ids.includes(section?.id ?? ''))?.[0];
  const active = group && links.has(group) ? group : links.has('overview') ? 'overview' : 'workAll';
  const visible = groups[active];
  let shown=0;
  for (const article of sections) {
   article.hidden = Boolean(visible && !visible.includes(article.id));
   if(!article.hidden) shown++;
  }
  body.style.setProperty('--workspace-sections',String(shown || 1));
  for (const [key, anchor] of links) {
   if (key === active) anchor.setAttribute('aria-current', 'location');
   else anchor.removeAttribute('aria-current');
  }
  more.open = Boolean(secondary.querySelector('[aria-current]'));
  if (target instanceof HTMLDetailsElement && section) target.open = true;
  if (section) {
   target?.scrollIntoView({block: 'nearest'});
   if(target instanceof HTMLElement && target.hasAttribute('data-inquiry-focus')) target.focus({preventScroll:true});
  } else if (id && active !== 'workAll') nav.scrollIntoView({block: 'nearest'});
 };
}
