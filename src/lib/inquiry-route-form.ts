import places from './marketplace-places.json';
import {inquiryRoute,postalSuggestions} from './manager-route-review.mjs';

export const inquiryRouteCopy={
 routeAcknowledge:['Potrjujem, da sem preveril kraj, poštno številko in državo.','I confirm that I checked the town, postcode and country.','Ich habe Ort, Postleitzahl und Land geprüft.'],
 routeReviewRequired:['Popravite relacijo ali potrdite preverjene podatke.','Correct the route or confirm the checked details.','Korrigieren Sie die Strecke oder bestätigen Sie die geprüften Angaben.'],
 routeUsePostcode:['Uporabi poštno številko {postal}','Use postcode {postal}','Postleitzahl {postal} verwenden'],
 routePostalConflict:['Poštna številka je v poštnem imeniku povezana s krajem {town}. Preverite vnos.','The postal directory lists {town} for this postcode. Check the entry.','Das Postverzeichnis nennt {town} zu dieser Postleitzahl. Prüfen Sie die Eingabe.'],
 routeCountryConflict:['Kraj in poštna številka se ujemata, državi pa se razlikujeta.','The town and postcode match but the countries differ.','Ort und Postleitzahl stimmen überein, die Länder unterscheiden sich.'],
 routeDraftRestored:['Vnos iz tega zavihka je obnovljen. Pred oddajo znova preverite relacijo.','Your entries from this tab were restored. Check the route again before submitting.','Ihre Eingaben aus diesem Tab wurden wiederhergestellt. Prüfen Sie die Strecke vor dem Absenden erneut.']
};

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
  const lists=[city,postal].map(input=>{
   const list=document.createElement('datalist');
   list.id=input.id+'-suggestions';
   input.setAttribute('list',list.id);
   input.after(list);
   return list;
  });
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
   postal.focus();
   postal.dispatchEvent(new Event('input',{bubbles:true}));
  });
  warning.append(warningText,usePostcode);
  postal.closest('.field')!.append(warning);
  return {city,postal,country,lists,warning,warningText,usePostcode};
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
  const values=Object.fromEntries(stops.flatMap(({city,postal,country})=>[city,postal,country].map(input=>[input.name,input.value])));
  return inquiryRoute(values);
 };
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
   const {towns,postcodes}=postalSuggestions(location);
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
  wrapper.hidden=!issues.length;
  confirm.disabled=!issues.length;
 }
 update();
 return {update,confirmation:()=>confirm.checked && !confirm.disabled ? route().fingerprint : undefined};
}
