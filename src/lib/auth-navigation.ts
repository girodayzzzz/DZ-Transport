import {sharedAuth} from './auth-session';
import {clearNotificationSession,mountNotificationBell} from './portal-notifications';
import {accountPortal,workspacePortals} from './portal-role';

export function mountAuthNavigation(configuration:{url:string;key:string;manager:boolean;partner?:boolean;operator?:boolean}) {
 const state=sharedAuth(configuration);
 const {client}=state;
 const guest=document.querySelectorAll<HTMLElement>('[data-auth-show="guest"]');
 const account=document.querySelectorAll<HTMLElement>('[data-auth-show="account"]');
 const destinations=document.querySelectorAll<HTMLAnchorElement>('[data-auth-destination]');
 const signOutButtons=document.querySelectorAll<HTMLButtonElement>('[data-sign-out]');
 for(const button of signOutButtons) button.addEventListener('click',async()=>{
  for(const control of signOutButtons) control.disabled=true;
  await state.endSession();
  window.location.replace(button.dataset.signOut!);
 });
 const workspace=document.querySelector<HTMLElement>('[data-workspace-page]')?.dataset.workspacePage;
 const bell=document.querySelector<HTMLDetailsElement>('[data-notice-bell]');
 let stopBell:(()=>void)|undefined;
 let bellUser='';
 let bellPortal='';
 let revision=0;
 state.subscribe(async session=>{
  const current=++revision;
  const user=session?.user;
  const signedIn=Boolean(user?.email_confirmed_at);
  for(const link of guest) link.hidden=signedIn;
  for(const link of account) link.hidden=!signedIn;
  for(const link of destinations) link.hidden=true;
  if(!signedIn || !user) {
   stopBell?.();
   stopBell=undefined;
   bellUser='';
   clearNotificationSession();
   return;
  }
  if(bellUser && bellUser!==user.id) {stopBell?.();bellUser='';}
  const allowed=workspace ? await workspacePortals(client,user,configuration) : [await accountPortal(client,user,configuration)];
  if(current!==revision) return;
  for(const link of destinations) link.hidden=!allowed.includes(link.dataset.authDestination ?? '');
  const destination=(workspace==='carrier' || workspace==='findTransport') && allowed.includes('carrier') ? 'carrier'
   : workspace ? 'customer' : allowed[0];
  const supportsBell=['customer','carrier','account'].includes(destination);
  if(bell && (bellUser!==user.id || bellPortal!==destination) && supportsBell) {
   stopBell?.();
   const paths=JSON.parse(bell.dataset.noticeLinks!);
   stopBell=mountNotificationBell(bell,client,user.id,JSON.parse(bell.dataset.noticeCopy!),{
    load:paths.load,history:(destination==='carrier'?paths.carrier:paths.customer)+'#notifications'
   });
   bellUser=user.id;
   bellPortal=destination;
  } else if(!supportsBell) {
   stopBell?.();
   stopBell=undefined;
   bellUser='';
   bellPortal='';
  }
 });
}
