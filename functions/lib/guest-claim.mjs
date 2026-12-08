import {httpsOrigin} from '../../src/lib/site-origin.mjs';
import {claimPaths} from '../../src/lib/guest-claim-routes.mjs';
import {rpc} from './transport-payments.mjs';
import {networkKey,readJson,verifyGuestChallenge} from './guest-intake.mjs';
import {sendTransportEmail,transportEmailEnabled} from './transport-email.mjs';

const referencePattern=/^DZT-\d{8}-[A-Z0-9]{6}$/;
const tokenPattern=/^[0-9a-f]{64}$/;
const uuidPattern=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const hash=async token=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))));
const mail={
 sl:['Povežite povpraševanje z računom','Odprite povezavo v 24 urah ter se prijavite z istim e-poštnim naslovom in potrdite povezavo povpraševanja.'],
 en:['Link your transport request','Open this link within 24 hours, sign in with the same email address and confirm that you want to link the request.'],
 de:['Verknüpfen Sie Ihre Transportanfrage','Öffnen Sie den Link innerhalb von 24 Stunden, melden Sie sich mit derselben E-Mail-Adresse an und bestätigen Sie die Verknüpfung.']
};
const response=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

function claimEnvironment(env) {
 const origin=httpsOrigin(env.DZ_SITE_ORIGIN);
 if(!['production','pilot'].includes(env.DZ_SITE_MODE) || !origin || env.DZ_GUEST_CLAIM_ENABLED!=='true' || env.PUBLIC_DZ_GUEST_CLAIM!=='true'
  || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL || '')
  || !env.SUPABASE_SECRET_KEY || !env.SUPABASE_PUBLISHABLE_KEY) return null;
 return {env,origin};
}

function mailEnabled(config) {
 return config.env.DZ_SITE_MODE==='production' && config.origin==='https://dz-transport.eu'
  && transportEmailEnabled(config.env);
}

async function issueLink(config,reference,email,network) {
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 const digest=await hash(token);
 const recipient=await rpc(config,'issue_guest_inquiry_claim',{
  p_reference:reference,p_email:email,p_hash:digest,p_network:network
 });
 if(!recipient?.email) return;
 const language=Object.hasOwn(mail,recipient.language) ? recipient.language : 'sl';
 const link=new URL(claimPaths[language],config.origin);
 link.hash='claim='+token;
 const [subject,instructions]=mail[language];
 await sendTransportEmail(config.env,{to:recipient.email,subject:'DZ Transport · '+subject,
  text:instructions+'\n\n'+link.href,key:'dz-guest-claim/'+digest});
}

export function startGuestClaim(context,payload) {
 const config=claimEnvironment(context.env);
 if(!config || !mailEnabled(config)) return {};
 // Intake has already committed. Delivery is independent of the visible submission result.
 try {context.waitUntil(issueLink(config,payload.reference,payload.contact.email,null).catch(()=>{}));} catch {
  // A scheduler failure must not change the result of the committed inquiry.
 }
 return {claimAvailable:true};
}

export async function handleGuestClaim(context) {
 const {request,env}=context;
 const config=claimEnvironment(env);
 if(!config || new URL(request.url).origin!==config.origin) return response(404,{ok:false});
 if(request.headers.get('Origin')!==config.origin || request.headers.get('Sec-Fetch-Site')==='cross-site') return response(403,{ok:false});
 if(request.headers.get('content-type')?.split(';')[0]!=='application/json') return response(415,{ok:false});
 let input;
 try {input=await readJson(request);} catch {return response(400,{ok:false});}
 if(input?.action==='resend') {
  const ip=request.headers.get('CF-Connecting-IP');
  const {reference,email,turnstileToken}=input;
  if(mailEnabled(config) && ip && env.TURNSTILE_SECRET && env.DZ_IP_HASH_KEY?.length>=32
   && typeof reference==='string' && referencePattern.test(reference)
   && typeof email==='string' && email.length<=254 && emailPattern.test(email)
   && typeof turnstileToken==='string' && turnstileToken && turnstileToken.length<=2048) {
   context.waitUntil((async()=>{
    if(await verifyGuestChallenge(env,config.origin,ip,turnstileToken,'guest-claim')) {
     await issueLink(config,reference,email,await networkKey(env.DZ_IP_HASH_KEY,ip));
    }
   })().catch(()=>{}));
  }
  // Existing, unknown, mismatched and rate-limited requests get the same response, before lookup.
  return response(202,{ok:true});
 }
 if(input?.action!=='redeem' || typeof input.token!=='string' || !tokenPattern.test(input.token)) return response(400,{ok:false});
 const authorization=request.headers.get('Authorization');
 if(!authorization || authorization.length>8192 || !/^Bearer [\w.-]+$/.test(authorization)) return response(401,{ok:false});
 try {
  const userResponse=await fetch(env.SUPABASE_URL+'/auth/v1/user',{redirect:'manual',signal:AbortSignal.timeout(8000),
   headers:{Authorization:authorization,apikey:env.SUPABASE_PUBLISHABLE_KEY}});
  if(!userResponse.ok) return response(401,{ok:false});
  const user=await userResponse.json();
  if(!uuidPattern.test(user.id) || !user.email_confirmed_at) return response(401,{ok:false});
  const inquiry=await rpc(config,'redeem_guest_inquiry_claim',{p_hash:await hash(input.token),p_user:user.id});
  return inquiry ? response(200,{ok:true,inquiry}) : response(409,{ok:false});
 } catch {
  return response(503,{ok:false});
 }
}
