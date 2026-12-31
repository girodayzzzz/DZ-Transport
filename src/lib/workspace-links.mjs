export const isWorkspaceRecord=value=>typeof value==='string' &&
 /^(?:chat|request|payment|assignment|booking|manager-inquiry|registration)-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function workspaceLoginTarget(params) {
 const portal=params.get('next');
 const record=params.get('record');
 if(portal==='operator' && !record) return {portal};
 if(record==='notifications' && ['customer','carrier'].includes(portal)) return {portal,record};
 if(!isWorkspaceRecord(record)) return null;
 if(/^(manager-inquiry|registration)-/.test(record)) return portal==='manager' ? {portal,record} : null;
 return ['customer','carrier'].includes(portal) ? {portal,record} : null;
}

export function workspaceUnread(records) {
 return records.filter(record=>!record.read_at);
}

export function requestWorkspaceTarget(value) {
 return typeof value==='string' && (
  ['request-payment','inquiry-revision','questions','trip-cancellation','submitMarketplaceOffer'].includes(value) ||
  (/^(chat|booking)-/.test(value) && isWorkspaceRecord(value))
 ) ? value : '';
}
