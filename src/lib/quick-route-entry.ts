import type {Stop} from './quick-route-directory';

export function mountQuickRoute(form:HTMLFormElement) {
 const button=form.querySelector<HTMLButtonElement>('[data-quick-submit]')!;
 const feedback=form.querySelector<HTMLElement>('[data-quick-error]')!;
 const requiredMessage=feedback.textContent;
 const fields=[...form.querySelectorAll<HTMLInputElement>('[data-quick-place]')];
 const regions=new Intl.DisplayNames([document.documentElement.lang],{type:'region'});

 function label(stop:Stop) {
  return [stop.town,stop.postal,regions.of(stop.country)].filter(Boolean).join(' · ');
 }

 let suggestions:Promise<typeof import('./quick-route-directory')>|undefined;
 const loadSuggestions=()=>suggestions ??= import('./quick-route-directory');

 const entries=fields.map(input=>{
  const options=new Map<string,Stop>();
  const list=input.list!;
  input.addEventListener('focus',()=>{void loadSuggestions().catch(()=>{});},{once:true});
  input.addEventListener('input',async()=>{
   if(input.value.trim()) input.removeAttribute('aria-invalid');
   feedback.hidden=!form.querySelector('[aria-invalid]');
   if(options.has(input.value)) return;
   options.clear();
   list.replaceChildren();
   const value=input.value;
   if(value.trim().length<2) return;
   try {
    const {quickRouteSuggestions}=await loadSuggestions();
    if(input.value!==value || options.has(value)) return;
    for(const stop of quickRouteSuggestions(value)) options.set(label(stop),stop);
    list.replaceChildren(...Array.from(options.keys(),value=>new Option(value,value)));
   } catch {}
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
