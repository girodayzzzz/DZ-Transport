import {sharedAuth} from './auth-session';

export function mountAuthNavigation({url,key,manager}:{url:string;key:string;manager:boolean}) {
 const state=sharedAuth({url,key});
 const {client}=state;
 const guest=document.querySelectorAll<HTMLElement>('[data-auth-show="guest"]');
 const account=document.querySelectorAll<HTMLElement>('[data-auth-show="account"]');
 const management=document.querySelector<HTMLElement>('[data-auth-show="manager"]');
 const signOutButtons=document.querySelectorAll<HTMLButtonElement>('[data-sign-out]');
 for(const button of signOutButtons) button.addEventListener('click',async()=>{
  for(const control of signOutButtons) control.disabled=true;
  await state.endSession();
  window.location.replace(button.dataset.signOut!);
 });
 let revision=0;
 state.subscribe(async session=>{
  const current=++revision;
  const user=session?.user;
  const signedIn=Boolean(user?.email_confirmed_at);
  for(const link of guest) link.hidden=signedIn;
  for(const link of account) link.hidden=!signedIn;
  if(!management) return;
  management.hidden=true;
  if(!manager || !signedIn || !user) return;
  // RLS restricts this lookup to the verified account and its approved role.
  const {data}=await client.from('user_roles').select('id').eq('user_id',user.id)
   .eq('role','admin').eq('approved',true).maybeSingle();
  if(current===revision && data?.id) management.hidden=false;
 });
}
