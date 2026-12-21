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
 if(origin.postal && origin.postal===destination.postal && origin.country && destination.country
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
