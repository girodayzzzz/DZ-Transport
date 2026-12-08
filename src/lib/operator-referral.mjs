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

export function operatorReferralLink(register,kind,token,invitation) {
 const url=new URL(register);
 url.searchParams.set('role',kind);
 url.hash=new URLSearchParams({[invitation?'invite':'ref']:token}).toString();
 return url.href;
}
