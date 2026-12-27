// Carrier schedules are free text. Only an explicit calendar date is sortable.
export function offerScheduleDate(value) {
 if(typeof value!=='string') return null;
 const match=/^(\d{4}-\d{2}-\d{2})(?:[ T](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(value.trim());
 if(!match) return null;
 const timestamp=Date.parse(match[1]+'T00:00:00Z');
 if(!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0,10)!==match[1]) return null;
 return match[1];
}
