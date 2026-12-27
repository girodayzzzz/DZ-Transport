import postalNames from './slovenian-postcodes.json' with {type:'json'};

const normalizeTown=value=>value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ');
const postalTowns=new Set(Object.values(postalNames).flat().map(normalizeTown));

export function readManagerStop(value) {
 const location=typeof value==='string'?value.trim():'';
 const parts=location.split(/\s*·\s*/);
 if(parts.length===3 && /^[A-Z]{2}$/i.test(parts[2])) return {town:parts[0],postal:parts[1],country:parts[2].toUpperCase()};
 return {town:location,postal:'',country:''};
}

export function managerRouteIssues(origin,destination) {
 const issues=[];
 if(origin.town && destination.town && origin.postal && origin.postal===destination.postal && origin.country && destination.country
  && origin.country!==destination.country && normalizeTown(origin.town)===normalizeTown(destination.town)) {
  issues.push({kind:'country'});
 }
 for(const [side,stop] of [['origin',origin],['destination',destination]]) {
  if(stop.country!=='SI' || !Object.hasOwn(postalNames,stop.postal)) continue;
  const town=normalizeTown(stop.town);
  const known=postalNames[stop.postal];
  // A settlement may be served by a post office with a different name.
  if(postalTowns.has(town) && !known.some(name=>normalizeTown(name)===town)) issues.push({kind:'postcode',side,postal:stop.postal,towns:known});
 }
 return issues;
}

export function inquiryRoute(pickup={},delivery=pickup) {
 const stop=(fields,prefix)=>({
  town:String(fields[prefix+'City'] ?? '').trim(),
  postal:String(fields[prefix+'Postal'] ?? '').trim(),
  country:String(fields[prefix+'Country'] ?? '').trim()
 });
 const origin=stop(pickup,'pickup'), destination=stop(delivery,'delivery');
 const fingerprint=JSON.stringify([origin,destination,...[[pickup,'pickup'],[delivery,'delivery']].map(([fields,prefix])=>
  ['Address','SiteType'].map(key=>String(fields[prefix+key] ?? '').trim()))]);
 return {origin,destination,fingerprint,issues:managerRouteIssues(origin,destination)};
}

export function postalSuggestions(stop) {
 if(stop.country!=='SI') return {towns:[],postcodes:[]};
 const town=normalizeTown(stop.town);
 return {towns:postalNames[stop.postal] ?? [],postcodes:town
  ? Object.keys(postalNames).filter(postal=>postalNames[postal].some(name=>normalizeTown(name)===town)) : []};
}

export function pickupLeadDays(date,now=new Date()) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
 const parsed=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0,10)!==date) return null;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana'}).format(now);
 return (parsed.valueOf()-Date.parse(today+'T00:00:00Z'))/86400000;
}
