import places from './marketplace-places.json';
import {approximateTown,drawInquiryMap} from './marketplace-map';
import {inquiryRoute,postalSuggestions} from './manager-route-review.mjs';

export const inquiryRouteCopy={
 routePlaceSuggestion:['Predlog iz imenika','Directory suggestion','Vorschlag aus dem Verzeichnis'],
 routeSelectPlace:['Izberite kraj in poštno številko','Choose a town and postcode','Ort und Postleitzahl auswählen'],
 routeMapApproximate:['Približne točke na ravni kraja. Črta je shematska.','Approximate town locations. The line is schematic.','Ungefähre Ortslagen. Die Linie ist schematisch.'],
 routeMapPartial:['Približna lega je na voljo za en postanek. Relacija je navedena ob zemljevidu.','An approximate point is available for one stop. Both stops are listed next to the map.','Für einen Stopp ist eine ungefähre Lage verfügbar. Beide Stopps stehen bei der Karte.'],
 routeMapUnavailable:['Zemljevid za to relacijo ni na voljo. Z ročnim vnosom lahko nadaljujete.','A map preview is unavailable for this route. You can continue with the details entered manually.','Für diese Strecke ist keine Kartenvorschau verfügbar. Sie können mit den manuell eingegebenen Angaben fortfahren.'],
 routeMapEmpty:['Vnesite kraj in državo za predogled relacije.','Enter a town and country to preview the route.','Geben Sie Ort und Land für die Streckenvorschau ein.'],
 routeMapUnknown:['Kraj še ni vnesen','Town not entered yet','Ort noch nicht eingegeben'],
 routeAcknowledge:['Potrjujem, da sem preveril kraj, poštno številko in državo.','I confirm that I checked the town, postcode and country.','Ich habe Ort, Postleitzahl und Land geprüft.'],
 routeReviewRequired:['Popravite relacijo ali potrdite preverjene podatke.','Correct the route or confirm the checked details.','Korrigieren Sie die Strecke oder bestätigen Sie die geprüften Angaben.'],
 routeUsePostcode:['Uporabi poštno številko {postal}','Use postcode {postal}','Postleitzahl {postal} verwenden'],
 routePostalConflict:['Poštna številka je v poštnem imeniku povezana s krajem {town}. Preverite vnos.','The postal directory lists {town} for this postcode. Check the entry.','Das Postverzeichnis nennt {town} zu dieser Postleitzahl. Prüfen Sie die Eingabe.'],
 routeCountryConflict:['Kraj in poštna številka se ujemata, državi pa se razlikujeta.','The town and postcode match but the countries differ.','Ort und Postleitzahl stimmen überein, die Länder unterscheiden sich.'],
 routeDraftRestored:['Vnos iz tega zavihka je obnovljen. Pred oddajo znova preverite relacijo.','Your entries from this tab were restored. Check the route again before submitting.','Ihre Eingaben aus diesem Tab wurden wiederhergestellt. Prüfen Sie die Strecke vor dem Absenden erneut.']
};

export type RouteSources={pickup:'directory'|'manual';delivery:'directory'|'manual'};

export function mountInquiryRoute(form:HTMLFormElement,copy:Record<string,string>) {
 const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement|HTMLSelectElement;
 const townsByCountry=new Map<string,string[]>();
 function countryTowns(country:string) {
  if(!townsByCountry.has(country)) townsByCountry.set(country,[...new Set(Object.entries(places)
   .filter(([id])=>id.startsWith(country+'-')).map(([,place])=>place.name))]
   .sort((a,b)=>a.localeCompare(b,document.documentElement.lang)));
  return townsByCountry.get(country)!;
 }
 const stops=(['pickup','delivery'] as const).map(prefix=>{
  const city=field(prefix+'City');
  const postal=field(prefix+'Postal');
  const country=field(prefix+'Country');
  const directorySelection={key:''};
  const selectionKey=()=>JSON.stringify([city.value.trim(),postal.value.trim(),country.value]);
  const lists=[city,postal].map(input=>{
   const list=document.createElement('datalist');
   list.id=input.id+'-suggestions';
   input.setAttribute('list',list.id);
   input.after(list);
   return list;
  });
  const suggestionsLabel=document.createElement('label');
  suggestionsLabel.className='field route-place-suggestion';
  suggestionsLabel.hidden=true;
  const suggestions=document.createElement('select');
  suggestionsLabel.append(copy.routePlaceSuggestion,suggestions);
  suggestions.addEventListener('change',()=>{
   if(!suggestions.value) return;
   const [town,postcode]=JSON.parse(suggestions.value) as [string,string];
   city.value=town;
   postal.value=postcode;
   country.value=suggestions.selectedOptions[0].dataset.country!;
   directorySelection.key=selectionKey();
   suggestions.value='';
   city.dispatchEvent(new Event('input',{bubbles:true}));
   city.dispatchEvent(new Event('change',{bubbles:true}));
  });
  postal.closest('.field')!.after(suggestionsLabel);
  const warning=document.createElement('div');
  warning.className='notice route-field-review';
  warning.hidden=true;
  warning.id=city.id+'-route-review';
  const warningText=document.createElement('p');
  const usePostcode=document.createElement('button');
  usePostcode.type='button';
  usePostcode.className='text-button';
  usePostcode.addEventListener('click',()=>{
   postal.value=usePostcode.dataset.postcode ?? postal.value;
   directorySelection.key=selectionKey();
   postal.focus();
   postal.dispatchEvent(new Event('input',{bubbles:true}));
  });
  warning.append(warningText,usePostcode);
  postal.closest('.field')!.append(warning);
  return {city,postal,country,lists,warning,warningText,usePostcode,suggestions,suggestionsLabel,directorySelection,selectionKey};
 });
 const wrapper=document.createElement('div');
 wrapper.className='notice route-confirmation';
 const label=document.createElement('label');
 const confirm=document.createElement('input');
 confirm.type='checkbox';
 confirm.id='inquiry-route-confirmed';
 confirm.name='routeConfirmed';
 const error=document.createElement('span');
 error.id=confirm.id+'-error';
 error.className='field-error';
 error.hidden=true;
 label.className='check-label';
 label.append(confirm,copy.routeAcknowledge);
 wrapper.append(label,error);
 stops[1].warning.closest('fieldset')!.after(wrapper);
 let routeFingerprint='';
 const route=()=>{
  const values=Object.fromEntries(['pickup','delivery'].flatMap(prefix=>
   ['City','Postal','Country','Address','SiteType'].map(key=>[prefix+key,field(prefix+key).value])));
  return inquiryRoute(values);
 };
 const canvas=form.querySelector<HTMLCanvasElement>('[data-inquiry-map]')!;
 const description=form.querySelector<HTMLElement>('[data-map-description]')!;
 const key=form.querySelector<HTMLElement>('[data-map-key]')!;
 const attribution=form.querySelector<HTMLElement>('[data-map-attribution]')!;
 const pickupKey=form.querySelector<HTMLElement>('[data-map-pickup]')!;
 const deliveryKey=form.querySelector<HTMLElement>('[data-map-delivery]')!;
 let mapped='';
 function update() {
  const {origin,destination,issues,fingerprint}=route();
  if(routeFingerprint!==fingerprint) {
   confirm.checked=false;
   routeFingerprint=fingerprint;
   error.hidden=true;
   confirm.removeAttribute('aria-invalid');
   confirm.removeAttribute('aria-describedby');
  }
  for(const [index,stop] of stops.entries()) {
   const location=index===0?origin:destination;
   if(stop.directorySelection.key!==stop.selectionKey()) stop.directorySelection.key='';
   const {towns,postcodes}=postalSuggestions(location);
   const options=new Map<string,[string,string]>();
   for(const [town,postal] of [...towns.map((town:string)=>[town,location.postal]),...postcodes.map(postal=>[location.town,postal])]) {
    const pair:[string,string]=[town,postal];
    options.set(JSON.stringify(pair),pair);
   }
   const matches=[...options].filter(([, [town,postal]])=>town!==location.town || postal!==location.postal).slice(0,8);
   const optionsKey=JSON.stringify([location.country,matches]);
   if(stop.suggestions.dataset.options!==optionsKey) {
    stop.suggestions.dataset.options=optionsKey;
    stop.suggestions.replaceChildren(new Option(copy.routeSelectPlace,''),...matches.map(([value,[town,postal]])=>{
     const option=new Option([town,postal,location.country].join(' · '),value);
     option.dataset.country=location.country;
     return option;
    }));
   }
   stop.suggestionsLabel.hidden=matches.length===0;
   [towns.length?towns:countryTowns(location.country),postcodes].forEach((suggestions,listIndex)=>{
    const list=stop.lists[listIndex];
    if(Array.from(list.options,option=>option.value).join('|')===suggestions.join('|')) return;
    list.replaceChildren(...suggestions.map((value:string)=>new Option(value,value)));
   });
   const messages=issues.flatMap(issue=>issue.kind==='country' ? [copy.routeCountryConflict] :
    issue.side===(index===0?'origin':'destination') ?
     [copy.routePostalConflict.replace('{town}',issue.towns!.join(' / '))] : []);
   stop.warningText.textContent=messages.join(' ');
   stop.warning.hidden=!messages.length;
   const postalConflict=issues.some(issue=>issue.kind==='postcode' && issue.side===(index===0?'origin':'destination'));
   const suggestion=postalConflict && postcodes.length===1 ? postcodes[0] : '';
   stop.usePostcode.hidden=!suggestion;
   stop.usePostcode.dataset.postcode=suggestion;
   stop.usePostcode.textContent=suggestion ? copy.routeUsePostcode.replace('{postal}',suggestion) : '';
  }
  const mapIdentity=JSON.stringify([origin,destination]);
  if(mapIdentity!==mapped) {
   mapped=mapIdentity;
   const start=approximateTown(origin.country,origin.town,origin.postal);
   const end=approximateTown(destination.country,destination.town,destination.postal);
   const drawn=drawInquiryMap(canvas,start,end);
   const hasTown=Boolean(origin.town || destination.town);
   const describe=(stop:typeof origin)=>stop.town
    ? [stop.town,stop.postal,stop.country].filter(Boolean).join(' · ')
    : copy.routeMapUnknown;
   canvas.hidden=attribution.hidden=!drawn;
   key.hidden=!hasTown;
   pickupKey.textContent=describe(origin);
   deliveryKey.textContent=describe(destination);
   description.textContent=drawn ? (start && end ? copy.routeMapApproximate : copy.routeMapPartial)
    : hasTown ? copy.routeMapUnavailable : copy.routeMapEmpty;
  }
  wrapper.hidden=!issues.length;
  confirm.disabled=!issues.length;
 }
 update();
 return {
  update,
  confirmation:()=>confirm.checked && !confirm.disabled ? route().fingerprint : undefined,
  restoreSources(sources:RouteSources|undefined) {
   for(const [index,side] of (['pickup','delivery'] as const).entries()) {
    if(sources?.[side]==='directory') stops[index].directorySelection.key=stops[index].selectionKey();
   }
  },
  sources:():RouteSources=>({
   pickup:stops[0].directorySelection.key?'directory':'manual',
   delivery:stops[1].directorySelection.key?'directory':'manual'
  })
 };
}
