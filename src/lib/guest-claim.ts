import {loadTurnstile} from './turnstile';
import {submissionReceipt} from './form-core.mjs';

const tokenKey='dzt-claim-token';
export const claimedInquiryKey='dzt-claimed-inquiry';
const tokenPattern=/^[0-9a-f]{64}$/;

export function pendingClaim() {
 try {
  const value=JSON.parse(sessionStorage.getItem(tokenKey) ?? 'null');
  if(value && tokenPattern.test(value.token) && value.expiresAt>Date.now()) return value.token as string;
  sessionStorage.removeItem(tokenKey);
 } catch {}
 return '';
}

export function readClaimLink() {
 if(new URLSearchParams(location.search).get('resend')==='1') {
  try {sessionStorage.removeItem(tokenKey);} catch {}
  return '';
 }
 const token=new URLSearchParams(location.hash.slice(1)).get('claim');
 if(token===null) return pendingClaim();
 history.replaceState(null,'',location.pathname);
 if(!tokenPattern.test(token)) return '';
 try {sessionStorage.setItem(tokenKey,JSON.stringify({token,expiresAt:Date.now()+86_400_000}));} catch {}
 return token;
}

export function finishClaim(inquiry:string,user:string) {
 try {
  sessionStorage.removeItem(tokenKey);
  sessionStorage.setItem(claimedInquiryKey,JSON.stringify({inquiry,user}));
 } catch {}
}

export async function claimRequest(input:Record<string,string>,token?:string) {
 return fetch('/api/guest-claim',{
  method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(12000)
 });
}

export function renderClaimResend(parent:HTMLElement,key:string,labels:Record<string,string>) {
 if(!key) return;
 const section=document.createElement('section');
 const heading=document.createElement('h2');
 heading.textContent=labels.claimResend;
 const explanation=document.createElement('p');
 explanation.textContent=labels.claimResendHelp;
 const form=document.createElement('form');
 const ref=document.createElement('input');
 ref.name='reference';
 ref.required=true;
 ref.maxLength=19;
 ref.pattern='DZT-[0-9]{8}-[A-Z0-9]{6}';
 const email=document.createElement('input');
 email.name='email';
 email.type='email';
 email.required=true;
 email.maxLength=254;
 try {
  const receipt=submissionReceipt(JSON.parse(sessionStorage.getItem('dzt-confirmation') ?? 'null'));
  if(receipt?.kind==='inquiry') ref.value=receipt.reference;
 } catch {}
 for(const [caption,input] of [[labels.reference,ref],[labels.email,email]] as const) {
  const label=document.createElement('label');
  label.append(caption,input);
  form.append(label);
 }
 const challenge=document.createElement('div');
 const status=document.createElement('p');
 status.setAttribute('role','status');
 const button=document.createElement('button');
 button.type='submit';
 button.className='button secondary';
 button.textContent=labels.claimResend;
 button.disabled=true;
 form.append(challenge,button,status);
 section.append(heading,explanation,form);
 parent.append(section);
 let token='';
 let reset:()=>void;
 const widget=loadTurnstile().then(widget=>{
  const id=widget.render(challenge,{sitekey:key,action:'guest-claim',language:document.documentElement.lang,
   callback:value=>{token=value;button.disabled=false;},
   'expired-callback':()=>{token='';button.disabled=true;},
   'error-callback':()=>{token='';button.disabled=true;status.textContent=labels.error;}
  });
  reset=()=>widget.reset(id);
 });
 void widget.catch(()=>{status.textContent=labels.error;});
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!token || button.disabled) return;
  button.disabled=true;
  status.textContent=labels.working;
  try {
   const response=await claimRequest({action:'resend',reference:ref.value.trim(),email:email.value.trim(),turnstileToken:token});
   status.textContent=response.ok ? labels.claimResendSent : labels.error;
  } catch {
   status.textContent=labels.error;
  } finally {
   token='';
   reset?.();
  }
 });
}
