const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const operatorIdentifier=value=>typeof value==='string' && uuid.test(value);

export function operatorSignupReferral(hash) {
 const fragment=new URLSearchParams(hash.replace(/^#/,''));
 const token=fragment.get('invite');
 const code=fragment.get('ref');
 return {
  ...(operatorIdentifier(token) ? {dz_operator_invite:token} : {}),
  ...(operatorIdentifier(code) ? {dz_operator_ref:code} : {})
 };
}

const referralKey='dzt-operator-referral';

export function rememberOperatorReferral(storage,hash,now=Date.now()) {
 const current=operatorSignupReferral(hash);
 try {
  const saved=JSON.parse(storage.getItem(referralKey) ?? 'null');
  const referral={
   ...(saved?.expires>now ? operatorSignupReferral(saved.fragment) : {}),
   ...current
  };
  if(Object.keys(current).length) {
   const fragment=new URLSearchParams({invite:referral.dz_operator_invite ?? '',ref:referral.dz_operator_ref ?? ''});
   storage.setItem(referralKey,JSON.stringify({fragment:fragment.toString(),expires:now+7*24*60*60*1000}));
  }
  return referral;
 } catch {
  return current;
 }
}

export function forgetOperatorReferral(storage) {
 try {storage.removeItem(referralKey);} catch {}
}

export function operatorReferralLink(register,kind,token,invitation) {
 const url=new URL(register);
 url.searchParams.set('role',kind);
 url.hash=new URLSearchParams({[invitation?'invite':'ref']:token}).toString();
 return url.href;
}
