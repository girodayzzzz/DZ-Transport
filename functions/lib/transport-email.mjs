export function transportEmailEnabled(env) {
 return env.DZ_TRANSPORT_EMAIL_ENABLED==='true' && Boolean(env.RESEND_API_KEY && env.DZ_TRANSPORT_EMAIL_FROM);
}

export async function sendTransportEmail(env,{to,subject,text,key}) {
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
  headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':key},
  body:JSON.stringify({from:env.DZ_TRANSPORT_EMAIL_FROM,to:[to],subject,text})
 });
 return response.ok;
}
