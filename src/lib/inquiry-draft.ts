/** A short-lived, tab-local draft used only for the explicit sign-in return. */
const key='dzt-inquiry-auth-draft';
type InputValue=string|boolean;
type Inputs=Record<string,InputValue[]>;
type Draft={path:string;owner?:string;fields:Inputs;fingerprint:string;meta:object;expires:number};

export function saveInquiryDraft(draft:Omit<Draft,'expires'>) {
 try {
  sessionStorage.setItem(key,JSON.stringify({...draft,expires:Date.now()+15*60_000}));
  return true;
 } catch {return false;}
}

export function takeInquiryDraft(path:string,owner:string) {
 try {
  const value=JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft|null;
  sessionStorage.removeItem(key);
  if(value?.path===path && value.expires>Date.now() && (!value.owner || value.owner===owner)) return value;
 } catch {}
 return null;
}

export function inquiryDraftFields(form:HTMLFormElement) {
 const fields:Inputs={};
 for(const input of form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')) {
  if(!input.name || input.name==='_gotcha' || input.name==='cf-turnstile-response' || input.type==='hidden' || input.type==='file') continue;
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
