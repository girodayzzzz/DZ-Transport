import {isWorkspaceRecord} from '../../src/lib/workspace-links.mjs';
import {rpc} from '../lib/transport-payments.mjs';
import {inquiryJourneyEmail} from '../lib/inquiry-journey-email.mjs';
import {sendTransportEmail} from '../lib/transport-email.mjs';

const origin='https://dz-transport.eu';
const portalPaths={customer:'/portal-stranke/',carrier:'/portal-prevozniki/'};
const content={
 offer:{subject:'DZ Transport · Nova ponudba / New offer',
  text:'Za svoje povpraševanje ste prejeli novo ponudbo.\nYou received a new offer for your transport request.'},
 message:{subject:'DZ Transport · Novo sporočilo / New message',
  text:'V portalu vas čaka neprebrano sporočilo.\nYou have an unread message in your portal.'}
};

async function authorized(header,token) {
 const encoder=new TextEncoder();
 const [provided,expected]=await Promise.all([header,'Bearer '+token].map(value=>crypto.subtle.digest('SHA-256',encoder.encode(value))));
 const answer=new Uint8Array(expected);
 let difference=0;
 for(const [index,value] of new Uint8Array(provided).entries()) difference|=value^answer[index];
 return difference===0;
}

async function dispatchRouteDigests(env) {
 let failed=false;
 for(let index=0;index<10;index++) {
  const [job]=await rpc({env},'claim_carrier_route_digest');
  if(!job) break;
  const route=job.origin_country+' → '+job.destination_country;
  const sent=await sendTransportEmail(env,{to:job.email,subject:'DZ Transport · '+route,
   text:'Na shranjeni relaciji je na voljo nov tovor.\nNew loads match your saved search.\nNeue Frachten passen zu Ihrer gespeicherten Suche.\n\n'+origin+'/najdi-prevoz/#saved-route',
   key:'dz-route/'+job.id}).catch(()=>false);
  await rpc({env},'finish_carrier_route_digest',{p_id:job.id,p_lease:job.lease_id,p_sent:sent});
  failed||=!sent;
 }
 return failed;
}

async function dispatchInquiryJourney(env) {
 for(let index=0;index<10;index++) {
  const jobs=await rpc({env},'claim_transport_journey_email')
   .catch(error=>{if(error.status===404) return [];throw error;});
  const job=jobs[0];
  if(!job) return false;
  const message=inquiryJourneyEmail(origin,job);
  const sent=Boolean(message && await sendTransportEmail(env,message).catch(()=>false));
  await rpc({env},'finish_transport_email',{p_id:job.id,p_lease:job.lease_id,p_sent:sent});
  if(!sent) return true;
 }
 return false;
}

export async function onRequestPost({request,env}) {
 const headers={'Cache-Control':'no-store'};
 const result=status=>new Response(null,{status,headers});
 const reject=reason=>{
  console.warn('Transport email dispatch rejected',reason);
  return result(404);
 };
 if(new URL(request.url).origin!==origin) return reject('unexpected_origin');
 if(env.DZ_TRANSPORT_EMAIL_ENABLED!=='true') return reject('email_disabled');
 const token=env.DZ_TRANSPORT_EMAIL_JOB_TOKEN;
 if(typeof token!=='string' || token.length<32 || token.length>500) return reject('job_token_missing_or_invalid');
 const header=request.headers.get('Authorization');
 if(!header || header.length>512) return reject('authorization_header_missing_or_invalid');
 if(!await authorized(header,token)) return reject('job_token_mismatch');
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL || '')
  || !env.SUPABASE_SECRET_KEY || !env.RESEND_API_KEY || !env.DZ_TRANSPORT_EMAIL_FROM) return result(503);
 let failed=false;
 try {
  for(let index=0;index<10;index++) {
   const [job]=await rpc({env},'claim_transport_email');
   if(!job) break;
   const template=content[job.event];
   const path=portalPaths[job.portal];
   let sent=false;
   if(template && path) {
    try {
     const target=await rpc({env},'portal_email_target',{p_id:job.id,p_lease:job.lease_id})
      .catch(error=>{if(error.status===404) return null;throw error;});
     const destination=path+(isWorkspaceRecord(target) ? '#'+target : '');
     sent=await sendTransportEmail(env,{to:job.email,subject:template.subject,
      text:template.text+'\n\n'+origin+destination,key:'dz-alert/'+job.id});
    } catch {
     // Keep the queue item available for a bounded retry.
    }
   }
   await rpc({env},'finish_transport_email',{p_id:job.id,p_lease:job.lease_id,p_sent:sent});
   failed||=!sent;
   if(!sent) break;
  }
  failed=(await dispatchInquiryJourney(env)) || failed;
  if(env.DZ_ROUTE_DIGEST_ENABLED==='true') failed=(await dispatchRouteDigests(env)) || failed;
 } catch {
  return result(503);
 }
 return result(failed?503:204);
}
