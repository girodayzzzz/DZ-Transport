import {httpsOrigin} from '../../src/lib/site-origin.mjs';
import {recordUuid} from '../../src/lib/request-reference.mjs';
import {readBody,rpc} from '../lib/transport-payments.mjs';

const paths={sl:'/potrditev-e-poste/',en:'/en/verify-email/',de:'/de/e-mail-bestaetigen/'};

export async function onRequestPost({request,env}) {
 const respond=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
 const origin=httpsOrigin(env.DZ_SITE_ORIGIN);
 if(!origin || new URL(request.url).origin!==origin || request.headers.get('Origin')!==origin) return respond(403);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{10,4096})$/)?.[1];
 if(!token) return respond(401);
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL || '')
  || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY || '') || !env.SUPABASE_SECRET_KEY) return respond(503);

 let input;
 try {input=JSON.parse(await readBody(request,1024));}
 catch {return respond(400);}
 if(!recordUuid(input?.account) || typeof input.lang!=='string' || !Object.hasOwn(paths,input.lang)) return respond(400);

 try {
  const reservation=await rpc({env},'manager_begin_confirmation_resend',{p_account:input.account},token);
  if(reservation?.state==='limited') return respond(429);
  if(reservation?.state==='unavailable') return respond(409);
  if(!recordUuid(reservation?.id) || typeof reservation.email!=='string') return respond(502);
  const target=new URL('/auth/v1/resend',env.SUPABASE_URL);
  target.searchParams.set('redirect_to',new URL(paths[input.lang],origin).href);
  const result=await fetch(target,{
   method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({type:'signup',email:reservation.email}),redirect:'manual',signal:AbortSignal.timeout(12000)
  }).catch(()=>null);
  await rpc({env},'finish_manager_confirmation_resend',{p_id:reservation.id,p_accepted:result?.ok===true});
  return respond(result?.ok ? 204 : result?.status===429 ? 429 : 503);
 } catch(error) {
  return respond(error.status===401 ? 401 : error.status===403 ? 403 : 503);
 }
}
