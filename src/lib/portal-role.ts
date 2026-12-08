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
