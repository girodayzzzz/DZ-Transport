const partialPostcodes=new Set(['GB','IE','NL']);
const normalizeTown=value=>value.trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ');
const normalizePostcode=value=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');

export function indexInquiryDirectory(rows) {
 return rows.map(([postal,town,lon,lat,alias])=>({
  postal,town,code:normalizePostcode(postal),name:normalizeTown(town),alias:alias ? normalizeTown(alias) : '',
  point:lon===null || lat===null ? undefined : [lon,lat]
 }));
}

export function countryDirectoryLoader(base,onLoaded) {
 const entries=new Map();
 return country=>{
  if(!/^[A-Z]{2}$/.test(country) || typeof DecompressionStream!=='function') return [];
  if(!entries.has(country)) {
   entries.set(country,undefined);
   // Each filename is keyed only by country. Search text stays in the browser.
   fetch(base+country+'.json.gz').then(async response=>{
    if(!response.ok || !response.body) return [];
    const decoded=new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
    return indexInquiryDirectory(await decoded.json());
   }).catch(()=>[]).then(result=>{
    entries.set(country,result);
    onLoaded();
   });
  }
  return entries.get(country);
 };
}

export function inquiryDirectorySearch(entries,stop,queryField) {
 const name=normalizeTown(stop.town), code=normalizePostcode(stop.postal);
 const partial=partialPostcodes.has(stop.country);
 const searchPostal=queryField==='postal' || !name;
 if(searchPostal ? !code : name.length<2) return [];
 const exact=[],prefix=[],seen=new Set();
 for(const entry of entries) {
  const townMatch=entry.name===name || entry.alias===name;
  const postalMatch=entry.code && (code===entry.code || partial && code.startsWith(entry.code));
  const matches=searchPostal ? entry.code && entry.code.startsWith(code) : entry.name.startsWith(name) || entry.alias.startsWith(name);
  if(!matches && !(searchPostal && postalMatch)) continue;
  const key=entry.town+'\t'+entry.postal;
  if(seen.has(key)) continue;
  seen.add(key);
  const target=(searchPostal ? postalMatch : townMatch) ? exact : prefix;
  if(target.length<8) target.push(entry);
  if(exact.length===8) break;
 }
 return [...exact,...prefix].slice(0,8).map(entry=>({
  town:entry.town,
  // Outward codes and postcode areas are for finding towns. Keep the entered full postcode.
  postal:partial || !entry.postal ? stop.postal : entry.postal,
  label:[entry.town,entry.postal,stop.country].filter(Boolean).join(' · ')
 }));
}

export function inquiryDirectoryPoint(entries,{town,postal,country}) {
 const name=normalizeTown(town),code=normalizePostcode(postal);
 if(!name) return;
 const partial=partialPostcodes.has(country);
 let point;
 for(const entry of entries) {
  if(entry.name!==name && entry.alias!==name || !entry.point) continue;
  if(entry.code && code && entry.code!==code && !(partial && code.startsWith(entry.code))) continue;
  if(point && (point[0]!==entry.point[0] || point[1]!==entry.point[1])) return;
  point=entry.point;
 }
 return point;
}
