import {createClient,type Session} from '@supabase/supabase-js';

const rememberFor=7*24*60*60*1000;
type StoredSession={value:string;expiresAt:number} | {value:string;browserId:string};

let shared:ReturnType<typeof createAuth>;

function sessionIdentity(value:string):string|undefined {
 const session=JSON.parse(value) as Session;
 const payload=session.access_token?.split('.')[1];
 if(payload) {
  try {
   const claims=JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
   if(typeof claims.session_id==='string') return claims.session_id;
  } catch {
   // Older sessions can be identified by the account when the claim is absent.
  }
 }
 return session.user?.id;
}

function createAuth({url,key}:{url:string;key:string}) {
 const storageKey='sb-'+new URL(url).hostname.split('.')[0]+'-auth-token';
 const sharedKey='dz-'+storageKey;
 const secure=location.protocol==='https:';
 const cookieName=(secure?'__Host-':'')+sharedKey;
 const cookieOptions='; Path=/; SameSite=Lax'+(secure?'; Secure':'');
 const readBrowserId=()=>document.cookie.split('; ').find(cookie=>cookie.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 const oauthPreference=storageKey+'-remember-oauth';
 let signInMode:boolean|undefined;
 let deadline:number|undefined;
 const listeners=new Set<(session:Session|null)=>void>();
 let scheduled=false;
 let needsUpdate=false;

 function clearSession() {
  localStorage.removeItem(sharedKey);
  document.cookie=cookieName+'=; Max-Age=0'+cookieOptions;
 }

 function readSession():StoredSession|null {
  const raw=localStorage.getItem(sharedKey);
  if(!raw) return null;
  try {
   const record=JSON.parse(raw) as StoredSession;
   if(typeof record.value==='string' && ('expiresAt' in record
    ? Number.isFinite(record.expiresAt) && Date.now()<record.expiresAt
    : Boolean(record.browserId) && record.browserId===readBrowserId())) return record;
  } catch {
   // Discard an unreadable session.
  }
  clearSession();
  return null;
 }

 function writeSession(value:string,remember:boolean) {
  if(remember) {
   localStorage.setItem(sharedKey,JSON.stringify({value,expiresAt:Date.now()+rememberFor}));
   document.cookie=cookieName+'=; Max-Age=0'+cookieOptions;
  } else {
   const browserId=crypto.randomUUID();
   document.cookie=cookieName+'='+browserId+cookieOptions;
   localStorage.setItem(sharedKey,JSON.stringify({value,browserId}));
  }
 }

 // Carry an existing tab's session over once when upgrading from tab-only storage.
 const oldSession=sessionStorage.getItem(storageKey);
 sessionStorage.removeItem(storageKey);
 if(oldSession && !localStorage.getItem(sharedKey)) writeSession(oldSession,false);

 const client=createClient(url,key,{auth:{
  storageKey,flowType:'pkce',detectSessionInUrl:false,
  storage:{
   getItem(name) {return name===storageKey ? readSession()?.value ?? null : sessionStorage.getItem(name);},
   setItem(name,value) {
    if(name!==storageKey) {sessionStorage.setItem(name,value);return;}
    const current=readSession();
    if(signInMode!==undefined) {
     writeSession(value,signInMode);
     signInMode=undefined;
    // Refresh and MFA keep the original deadline and cannot replace a different login.
    } else if(current && sessionIdentity(current.value)===sessionIdentity(value)) {
     localStorage.setItem(sharedKey,JSON.stringify({...current,value}));
    }
   },
   removeItem(name) {
    sessionStorage.removeItem(name);
    if(name===storageKey) clearSession();
   }
  }
 }});

 function update() {
  if(scheduled) {
   needsUpdate=true;
   return;
  }
  scheduled=true;
  needsUpdate=false;
  // Defer SDK calls until after the auth event handler releases its lock.
  window.setTimeout(async()=>{
   let session:Session|null=null;
   try {
    window.clearTimeout(deadline);
    const record=readSession();
    if(record && 'expiresAt' in record) deadline=window.setTimeout(update,record.expiresAt-Date.now());
    if(record) {
     const {data}=await client.auth.getSession();
     const current=readSession();
     if(current && data.session && sessionIdentity(current.value)===sessionIdentity(JSON.stringify(data.session))) session=data.session;
    }
   } catch {
    // When storage is unavailable or refresh fails, show the signed-out navigation.
   } finally {
    scheduled=false;
    if(needsUpdate) update();
    else for(const listener of listeners) listener(session);
   }
  },0);
 }
 client.auth.onAuthStateChange(update);
 window.addEventListener('storage',event=>{
  if(event.key===sharedKey || event.key===null) update();
 });
 window.addEventListener('pageshow',update);
 window.addEventListener('focus',update);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden) update();});

 return {
  client,
  async startSession<T>(remember:boolean,signIn:()=>Promise<T>) {
   signInMode=remember;
   try {return await signIn();}
   finally {signInMode=undefined;}
  },
  async endSession() {
   try {
    await client.auth.signOut({scope:'local'});
   } catch {
    // Drop the browser session even if the request to revoke it cannot complete.
   } finally {
    clearSession();
    sessionStorage.removeItem(oauthPreference);
    sessionStorage.removeItem('dz-recovery');
    update();
   }
  },
  setOAuthPreference(remember:boolean,findTransport:boolean) {
   sessionStorage.setItem(oauthPreference,findTransport ? (remember ? 'finder-remember' : 'finder') : String(remember));
  },
  takeOAuthPreference() {
   const preference=sessionStorage.getItem(oauthPreference);
   sessionStorage.removeItem(oauthPreference);
   return {
    remember:preference==='true' || preference==='finder-remember',
    findTransport:preference==='finder' || preference==='finder-remember'
   };
  },
  subscribe(listener:(session:Session|null)=>void) {
   listeners.add(listener);
   update();
  }
 };
}

export function sharedAuth(configuration:{url:string;key:string}) {
 return shared ??=createAuth(configuration);
}
