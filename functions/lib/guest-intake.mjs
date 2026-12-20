import {IntakeFieldError} from '../../src/lib/guest-intake.mjs';
import {httpsOrigin} from '../../src/lib/site-origin.mjs';
const maxBytes=32768;
const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function readJson(request) {
 if(!request.body) throw new Error('Missing body');
 const reader=request.body.getReader();
 const decoder=new TextDecoder();
 let bytes=0;
 let raw='';
 for (;;) {
  const {value,done}=await reader.read();
  if (done) break;
  bytes+=value.byteLength;
  if(bytes>maxBytes) {await reader.cancel();throw new Error('Too large');}
  raw+=decoder.decode(value,{stream:true});
 }
 return JSON.parse(raw+decoder.decode());
}

export async function networkKey(secret,ip) {
 const encode=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await crypto.subtle.sign('HMAC',key,encode.encode(ip));
 return Array.from(new Uint8Array(signed),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function verifyGuestChallenge(env,origin,ip,token,action) {
 const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
  method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token,remoteip:ip}),
  redirect:'manual',signal:AbortSignal.timeout(8000)
 });
 if(!response.ok) throw new Error('Verification unavailable');
 const challenge=await response.json();
 return challenge.success===true && challenge.hostname===new URL(origin).hostname && challenge.action===action;
}

export function guestIntake({flag,action,validate,rpc,args,afterSave,accountRpc,revisionRpc}) {
 return async context=>{
  const {request,env}=context;
  const origin = httpsOrigin(env.DZ_SITE_ORIGIN);
  if (!['production','pilot'].includes(env.DZ_SITE_MODE) || !origin || env[flag]!=='true' || new URL(request.url).origin!==origin) return reply(404,{ok:false});
  if (request.method!=='POST') return reply(405,{ok:false});
  if (request.headers.get('Origin')!==origin || request.headers.get('Sec-Fetch-Site')==='cross-site') return reply(403,{ok:false});
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json') return reply(415,{ok:false});
  const requestId=crypto.randomUUID();
  const fail=(status,code)=>{
   if(status>=500) console.error(JSON.stringify({operation:action,code,requestId}));
   return reply(status,{ok:false,code,requestId});
  };
  const ip=request.headers.get('CF-Connecting-IP');
  if (!ip || !env.TURNSTILE_SECRET || !env.DZ_IP_HASH_KEY || env.DZ_IP_HASH_KEY.length<32 ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL || '') || !env.SUPABASE_SECRET_KEY) {
   return fail(503,'intake_configuration');
  }
  let stage='challenge_unavailable';
  let payload,token,revision,revisionVersion;
  try {
   const input=await readJson(request);
   token=input.turnstileToken;
   if (typeof token!=='string' || !token || token.length>2048) return fail(400,'invalid_input');
   if(input.revision!==undefined) {
    if(!revisionRpc || typeof input.revision!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.revision))
     return fail(400,'invalid_input');
    revision=input.revision;
    revisionVersion=input.revisionVersion ?? null;
    if(revisionVersion!==null && (typeof revisionVersion!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(revisionVersion)))
     return fail(400,'invalid_input');
   }
   payload=validate(input);
  } catch (error) {
   if(action==='guest-inquiry' && error instanceof IntakeFieldError)
    return reply(400,{ok:false,code:'invalid_input',requestId,field:error.field,item:error.item});
   return fail(400,'invalid_input');
  }
  try {
   if(!await verifyGuestChallenge(env,origin,ip,token,action)) return fail(403,'turnstile');
   stage='auth_unavailable';
   let customer;
   const authorization=accountRpc && request.headers.get('Authorization');
   if((revision || accountRpc && request.headers.get('X-DZT-Account')==='1') && !authorization) return fail(401,'session');
   if(authorization) {
    if(authorization.length>8192 || !/^Bearer [\w.-]+$/.test(authorization)) return fail(401,'session');
    if(!env.SUPABASE_PUBLISHABLE_KEY) return fail(503,'auth_configuration');
    const auth=await fetch(env.SUPABASE_URL+'/auth/v1/user',{
     headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,Authorization:authorization},
     redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(auth.status>=500) return fail(503,'auth_unavailable');
    if(!auth.ok) return fail(401,'session');
    const account=await auth.json();
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(account.id || '') || !account.email_confirmed_at)
     return fail(401,'session');
    customer=account.id;
   }
   stage='storage_unavailable';
   const procedure=revision ? revisionRpc : customer ? accountRpc : rpc;
   const parameters=revision ? {p_inquiry:revision,p_customer:customer,p_payload:payload,p_version:revisionVersion} : {
    p_ref:payload.reference,p_network:await networkKey(env.DZ_IP_HASH_KEY,ip),p_payload:payload,
    ...args?.(payload),...(customer?{p_customer:customer}:{})
   };
   const database=await fetch(env.SUPABASE_URL+'/rest/v1/rpc/'+procedure,{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json',apikey:env.SUPABASE_SECRET_KEY},
    body:JSON.stringify(parameters)
   });
   if(database.status>=300 && database.status<400) return fail(503,stage);
   const result=await database.json();
   if (!database.ok) {
    if(revision && result?.code==='42501') return fail(403,'revision_unavailable');
    if(revision && result?.code==='55000') return fail(409,'revision_conflict');
    if(revision && result?.code==='22023') return fail(422,'revision_invalid');
    if(result?.code==='P0002') return fail(429,'rate_limit');
    if(result?.code==='PGRST202' || result?.code==='42883') return fail(503,'intake_rpc_missing');
    return fail(503,stage);
   }
   if(typeof result!=='string' || !/^[0-9a-f-]{36}$/.test(result)) return fail(503,stage);
   let receipt={};
   if(customer) receipt={accountSubmission:true};
   else if(afterSave) try {receipt=afterSave(context,payload) ?? {};}
   catch {console.error(JSON.stringify({operation:action,code:'post_save_unavailable',requestId}));}
   return reply(200,{ok:true,reference:payload.reference,
    ...(action==='guest-inquiry'?{requestReference:result}:{}),...receipt});
  } catch {
   return fail(503,stage);
  }
 };
}
