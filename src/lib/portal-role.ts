import type {SupabaseClient,User} from '@supabase/supabase-js';

export function approvedRole(client:SupabaseClient,userId:string,role:'admin'|'partner'|'operator') {
 return client.from('user_roles').select('id').eq('user_id',userId).eq('role',role).eq('approved',true).maybeSingle();
}

export async function accountPortal(
 client:SupabaseClient,user:User,configuration:{manager?:boolean;partner?:boolean;operator?:boolean}
):Promise<'manager'|'operator'|'carrier'|'account'|'customer'> {
 if(user.email_confirmed_at) {
  if(configuration.manager && (await approvedRole(client,user.id,'admin')).data?.id) return 'manager';
  if(configuration.operator && (await approvedRole(client,user.id,'operator')).data?.id) return 'operator';
  if(configuration.partner) {
   if((await approvedRole(client,user.id,'partner')).data?.id) return 'carrier';
   if(user.user_metadata.dz_signup_intent==='carrier') return 'account';
  }
 }
 return 'customer';
}

/** These links use the same role checks as account routing. The destinations still enforce MFA and access. */
export async function workspacePortals(client:SupabaseClient,user:User,configuration:{manager?:boolean;partner?:boolean;operator?:boolean}) {
 if(!user.email_confirmed_at) return [];
 const [manager,carrier,operator]=await Promise.all([
  configuration.manager && approvedRole(client,user.id,'admin'),
  configuration.partner && approvedRole(client,user.id,'partner'),
  configuration.operator && approvedRole(client,user.id,'operator')
 ]);
 return [
  'customer',
  ...(manager && manager.data?.id ? ['manager'] : []),
  ...(carrier && carrier.data?.id ? ['carrier'] : []),
  ...(configuration.operator && ((operator && operator.data?.id) || (manager && manager.data?.id)) ? ['operator'] : [])
 ];
}
