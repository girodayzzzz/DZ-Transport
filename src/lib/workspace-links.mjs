export const isWorkspaceRecord=value=>typeof value==='string' &&
 /^(?:chat|request|payment|assignment|booking)-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function workspaceLoginTarget(params) {
 const portal=params.get('next');
 const record=params.get('record');
 return ['customer','carrier'].includes(portal) && isWorkspaceRecord(record) ? {portal,record} : null;
}

export function workspaceUnread(records) {
 return records.filter(record=>!record.read_at);
}
