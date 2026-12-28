import postalNames from './slovenian-postcodes.json';
import places from './marketplace-places.json';
import {placeSearchKey} from './marketplace-map';

type Stop={town:string;postal:string;country:string};
const stops:Stop[]=[
 ...Object.entries(postalNames).flatMap(([postal,towns])=>towns.map(town=>({town,postal,country:'SI'}))),
 ...Object.entries(places).filter(([id])=>!id.startsWith('SI-'))
  .map(([id,{name}])=>({town:name,postal:'',country:id.slice(0,2)}))
];
const directory=stops.map(stop=>({...stop,search:placeSearchKey(stop.town)}));

export function mountQuickRoute(form:HTMLFormElement) {
 const button=form.querySelector<HTMLButtonElement>('[data-quick-submit]')!;
 const feedback=form.querySelector<HTMLElement>('[data-quick-error]')!;
 const requiredMessage=feedback.textContent;
 const fields=[...form.querySelectorAll<HTMLInputElement>('[data-quick-place]')];
 const regions=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});

 function label(stop:Stop) {
  return [stop.town,stop.postal,regions.of(stop.country)].filter(Boolean).join(' · ');
 }

 const entries=fields.map(input=>{
  const options=new Map<string,Stop>();
  const list=input.list!;
  input.addEventListener('input',()=>{
   if(input.value.trim()) input.removeAttribute('aria-invalid');
   feedback.hidden=!form.querySelector('[aria-invalid]');
   if(options.has(input.value)) return;
   options.clear();
   const query=placeSearchKey(input.value);
   if(query.length>=2) {
    const matches=directory.filter(stop=>stop.search.startsWith(query) || stop.postal.startsWith(query));
    matches.sort((a,b)=>Number(b.search===query || b.postal===query)-Number(a.search===query || a.postal===query));
    for(const stop of matches.slice(0,8)) options.set(label(stop),stop);
   }
   list.replaceChildren(...Array.from(options.keys(),value=>new Option(value,value)));
  });
  return {input,options};
 });

 form.addEventListener('submit',event=>{
  event.preventDefault();
  const invalid=fields.filter(input=>!input.value.trim());
  for(const field of fields) {
   if(invalid.includes(field)) field.setAttribute('aria-invalid','true');
   else field.removeAttribute('aria-invalid');
  }
  feedback.hidden=!invalid.length;
  if(invalid.length) {
   feedback.textContent=requiredMessage;
   invalid[0].focus();
   return;
  }
  const target=new URL(form.action);
  try {
   const route=Object.fromEntries(entries.map(({input,options})=>[
    input.dataset.quickPlace, options.get(input.value) ?? input.value.trim()
   ]));
   sessionStorage.setItem('dzt-quick-route',JSON.stringify(route));
   target.searchParams.set('quick','1');
  } catch {
   feedback.textContent=form.dataset.transferError!;
   feedback.hidden=false;
   return;
  }
  location.assign(target.href);
 });

 button.disabled=false;
}
