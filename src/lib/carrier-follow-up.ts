import {carrierBusinessFields} from './carrier-business';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Field} from './portal';

const requestFields=[['name','carrierLegalName'],...carrierBusinessFields,['services','services'],['coverage','coverage']] as const;

type DataRequest={fields:string[];note:string;requested_at:string;submitted_at?:string|null};
type FollowUp={resend?:{requested_at:string;state:'accepted'|'failed'|'pending'};request?:DataRequest};

export function describeCarrierDataRequest(target:HTMLElement,request:DataRequest,labels:Record<string,string>) {
 const list=document.createElement('ul');
 for(const [key,label] of requestFields) if(request.fields.includes(key)) {
  const item=document.createElement('li');
  item.textContent=labels[label];
  list.append(item);
 }
 target.append(list);
 if(request.note) {
  const note=document.createElement('p');
  note.textContent=request.note;
  target.append(note);
 }
}

export function mountCarrierFollowUp({parent,client,labels,form,account,confirmed,requestable,approval,onApproved}:{
 parent:HTMLElement;client:SupabaseClient;labels:Record<string,string>;account:string;confirmed:boolean;
 requestable:boolean;approval?:{id:string;updatedAt:string};onApproved?:()=>void|Promise<void>;
 form:(parent:HTMLElement,fields:Field[],label:string,submit:(data:FormData)=>Promise<void>)=>HTMLFormElement;
}) {
 const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string)=>{
  const element=document.createElement(tag);
  if(text!==undefined) element.textContent=text;
  return element;
 };
 const date=new Intl.DateTimeFormat(document.documentElement.lang,{dateStyle:'medium',timeStyle:'short'});
 const history=el('div');
 history.className='directory-follow-up-history';
 const feedback=el('p');
 feedback.setAttribute('role','status');
 const actions=el('div');
 actions.className='directory-follow-up-actions';
 const action=(key:string)=>{
  const details=el('details');
  details.append(el('summary',labels[key]));
  actions.append(details);
  return details;
 };
 const resendStates={accepted:'carrierResendAccepted',failed:'carrierResendFailed',pending:'carrierResendPending'};
 const refresh=async()=>{
  const {data,error}=await client.rpc('manager_carrier_follow_up_status',{p_account:account});
  if(error || !data || !history.isConnected) return;
  const state=data as FollowUp;
  if(state.resend || state.request) parent.hidden=false;
  history.replaceChildren();
  if(state.resend) {
   history.append(el('p',labels.carrierResendLast+' · '+date.format(new Date(state.resend.requested_at))),
    el('p',labels[resendStates[state.resend.state]]));
  }
  if(state.request) {
   const request=el('section');
   request.append(el('h4',labels.carrierRequestLatest+' · '+date.format(new Date(state.request.requested_at))),
    el('p',labels[state.request.submitted_at?'carrierRequestReturned':'carrierRequestWaiting']));
   describeCarrierDataRequest(request,state.request,labels);
   history.append(request);
  }
 };
 if(!confirmed) {
  const details=action('carrierResendConfirmation');
  form(details,[{name:'confirm',label:labels.carrierConfirmResend,type:'checkbox'}],labels.carrierResendConfirmation,async()=>{
   const {data,error}=await client.auth.getSession();
   if(error || !data.session) throw Error(labels.error);
   const response=await fetch('/api/manager-confirmation-resend',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},
    body:JSON.stringify({account,lang:document.documentElement.lang})
   });
   feedback.textContent=labels[response.ok?'carrierResendAccepted':response.status===429?'carrierFollowUpLimit'
    :response.status===409?'carrierResendUnavailable':'carrierResendFailed'];
   if(response.ok) details.open=false;
   await refresh();
  });
 }
 if(requestable) {
  const details=action('carrierRequestData');
  let request=crypto.randomUUID();
  const editor=form(details,[
   ...requestFields.map(([name,key]):Field=>({name,label:labels[key],type:'checkbox',optional:true})),
   {name:'note',label:labels.carrierRequestNote,type:'textarea',optional:true,max:600}
  ],labels.carrierRequestData,async data=>{
   const selected=requestFields.filter(([key])=>data.has(key));
   if(!selected.length) {feedback.textContent=labels.carrierRequestSelect;return;}
   const note=String(data.get('note') ?? '').trim();
   const message=[labels.carrierRequestBody,...selected.map(([,label])=>'• '+labels[label]),note].filter(Boolean).join('\n');
   const result=await client.rpc('manager_request_carrier_data',{
    p_account:account,p_request:request,p_fields:selected.map(([key])=>key),p_note:note,p_message:message,
    p_language:document.documentElement.lang
   });
   if(result.error) throw Error(labels.error);
   if(result.data!==true) {feedback.textContent=labels.carrierFollowUpLimit;return;}
   request=crypto.randomUUID();
   feedback.textContent=labels.carrierRequestSent;
   details.open=false;
   editor.reset();
   await refresh();
  });
 }
 if(approval) {
  const details=action('carrierApproveProfile');
  form(details,[{name:'confirm',label:labels.carrierBusinessConfirm,type:'checkbox'}],labels.carrierApproveProfile,async()=>{
   const result=await client.rpc('review_carrier_business_application',{
    p_application:approval.id,p_state:'approved',p_company_updated_at:approval.updatedAt
   });
   if(result.error?.code==='40001') {feedback.textContent=labels.carrierBusinessChanged;return;}
   if(result.error) throw Error(labels.error);
   details.remove();
   feedback.textContent=labels.carrierApprovedProfile;
   await onApproved?.();
  });
 }
 parent.append(actions,feedback,history);
 void refresh();
}
