const groups: Record<string, string[]> = {
 overview: ['overview', 'newInquiry', 'marketplaceLoads'],
 workTransports: ['inProgress', 'pastTransports', 'orders', 'history', 'assignments', 'inquiries'],
 workOffers: ['marketplaceOffers', 'offers', 'opportunities', 'quickDeals', 'payableBids', 'payQuickDeal'],
 workMessages: ['chat', 'notifications'],
 workPartners: ['application', 'company', 'deletion'],
 workFinances: ['payments', 'fees', 'billingPlans', 'payoutActivity', 'monthlyStatement', 'paymentAlerts'],
 bookingCases: ['bookingCases']
};

export function mountDashboardNavigation(body: HTMLElement, labels: Record<string, string>) {
 const sections = Array.from(body.querySelectorAll<HTMLElement>(':scope > article[id]'));
 const available = Object.entries(groups).filter(([, ids]) => sections.some(section => ids.includes(section.id)));
 const nav = document.createElement('nav');
 nav.className = 'dashboard-sections';
 nav.setAttribute('aria-label', labels.dashboardNavigation);
 const links = new Map<string, HTMLAnchorElement>();
 for (const key of ['workAll', ...available.map(([key]) => key)]) {
  const anchor = document.createElement('a');
  anchor.textContent = labels[key];
  anchor.href = '#' + (key === 'overview' || key === 'bookingCases' ? key : 'view-' + key);
  links.set(key, anchor);
  nav.append(anchor);
 }
 nav.id = 'view-workAll';
 body.prepend(nav);
 return () => {
  const id = window.location.hash.slice(1);
  const target = document.getElementById(id);
  const section = target && body.contains(target) ? target.closest('article[id]') : null;
  const group = id.startsWith('view-') ? id.slice(5) : available.find(([, ids]) => ids.includes(section?.id ?? ''))?.[0];
  const active = group && links.has(group) ? group : 'workAll';
  const visible = groups[active];
  for (const article of sections) article.hidden = Boolean(visible && !visible.includes(article.id));
  for (const [key, anchor] of links) {
   if (key === active) anchor.setAttribute('aria-current', 'location');
   else anchor.removeAttribute('aria-current');
  }
  if (target instanceof HTMLDetailsElement && section) target.open = true;
  if (section) target?.scrollIntoView({block: 'nearest'});
  else if (active !== 'workAll') nav.scrollIntoView({block: 'nearest'});
 };
}
