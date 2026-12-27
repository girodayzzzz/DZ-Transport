import type {RouteSources} from './inquiry-route-form';

/** Short-lived, tab-local inquiry drafts. */
const key='dzt-inquiry-auth-draft';
const recoveryKey='dzt-inquiry-recovery';
type InputValue=string|boolean;
type Inputs=Record<string,InputValue[]>;
type Draft={path:string;owner?:string;fields:Inputs;routeSources?:RouteSources;fingerprint:string;meta:object;expires:number};

export function saveInquiryDraft(draft:Omit<Draft,'expires'>,recovery=false) {
 try {
  sessionStorage.setItem(recovery?recoveryKey:key,JSON.stringify({...draft,expires:Date.now()+15*60_000}));
  return true;
 } catch {return false;}
}

export function takeInquiryDraft(path:string,owner:string,recovery=false) {
 try {
  const storageKey=recovery?recoveryKey:key;
  const value=JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as Draft|null;
  const matchesOwner=recovery ? value?.owner===owner : !value?.owner || value.owner===owner;
  if(value?.path===path && value.expires>Date.now() && matchesOwner) {
   sessionStorage.removeItem(storageKey);
   return value;
  }
  if(value && value.expires<=Date.now()) sessionStorage.removeItem(storageKey);
 } catch {}
 return null;
}

export function inquiryDraftFields(form:HTMLFormElement) {
 const fields:Inputs={};
 for(const input of form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')) {
  if(!input.name || input.name==='_gotcha' || ['cf-turnstile-response','routeConfirmed'].includes(input.name) || input.type==='hidden' || input.type==='file') continue;
  (fields[input.name] ??= []).push(input instanceof HTMLInputElement && input.type==='checkbox'?input.checked:input.value);
 }
 return fields;
}

export function restoreInquiryFields(form:HTMLFormElement,fields:Inputs) {
 for(const [name,values] of Object.entries(fields)) {
  let inputs=[...form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')].filter(field=>field.name===name);
  const add=inputs[0]?.closest('.cargo-items')?.querySelector<HTMLButtonElement>('[data-add]');
  if(add) {
   for(let count=inputs.length;count<Math.min(values.length,20);count++) add.click();
   inputs=[...form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')].filter(field=>field.name===name);
  }
  inputs.forEach((input,index)=>{
   const value=values[index];
   if(input instanceof HTMLInputElement && input.type==='checkbox') input.checked=value===true;
   else if(typeof value==='string') input.value=value;
  });
 }
}

export function clearInquiryRecovery() {
 try {sessionStorage.removeItem(recoveryKey);} catch {}
}
