import {httpsOrigin} from '../../src/lib/site-origin.mjs';
import {operatorIdentifier,operatorReferralLink} from '../../src/lib/operator-referral.mjs';
import {rpc,readBody} from '../lib/transport-payments.mjs';
import {transportEmailEnabled,sendTransportEmail} from '../lib/transport-email.mjs';

const paths={sl:'/registracija/',en:'/en/register/',de:'/de/registrieren/'};
const subject={sl:'Povabilo na DZ Transport',en:'Your DZ Transport invitation',de:'Ihre Einladung zu DZ Transport'};
const message={
 sl:'Registrirajte se z e-poštnim naslovom, na katerega ste prejeli to povabilo, in potrdite svoj račun. Povabilo velja sedem dni. Dodeljeni operater vam lahko pomaga v podpornem pogovoru.',
 en:'Register with the email address that received this invitation and confirm your account. The invitation is valid for seven days. Your assigned operator can help you through the support conversation.',
 de:'Registrieren Sie sich mit der E-Mail-Adresse, an die diese Einladung gesendet wurde, und bestätigen Sie Ihr Konto. Die Einladung ist sieben Tage gültig. Ihr zuständiger Mitarbeiter kann Ihnen im Supportgespräch helfen.'
};

export async function onRequestPost({request,env}) {
 const respond=status=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
 const origin=httpsOrigin(env.DZ_SITE_ORIGIN);
 if(!origin || request.headers.get('Origin')!==origin || new URL(request.url).origin!==origin ||
  env.DZ_OPERATOR_EMAIL_ENABLED!=='true') return respond(404);
 if(!transportEmailEnabled(env) || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL || '')
  || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLISHABLE_KEY || '')) return respond(503);
 const token=request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]{10,4096})$/)?.[1];
 if(!token) return respond(401);
 try {
  const values=JSON.parse(await readBody(request,1024));
  const contact=values?.contact;
  const lang=values?.lang;
  if(!operatorIdentifier(contact) || typeof lang!=='string' || !Object.hasOwn(paths,lang)) return respond(400);
  const invitation=await rpc({env},'operator_issue_invitation',{p_contact:contact,p_language:lang},token);
  if(!operatorIdentifier(invitation?.token) || !['customer','carrier'].includes(invitation.kind) ||
   !Object.hasOwn(paths,invitation.language) || typeof invitation.email!=='string') return respond(502);
  const url=operatorReferralLink(new URL(paths[invitation.language],origin).href,invitation.kind,invitation.token,true);
  const delivered=await sendTransportEmail(env,{to:invitation.email,subject:subject[invitation.language],
   text:message[invitation.language]+'\n\n'+url,key:'dz-operator/'+invitation.token});
  return respond(delivered ? 204 : 503);
 } catch(error) {
  return respond(error.status===400 ? 400 : error.status===401 ? 401 : [403,404].includes(error.status) ? 403 : 503);
 }
}
