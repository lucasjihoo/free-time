import {database} from '../lib/server/database';
import {authContext,currentAuthUser} from '../lib/server/supabase-auth';
export {database} from '../lib/server/database';
export async function sessionUser(req:Request){
 const user=await currentAuthUser(req);if(!user||!user.email_confirmed_at)return null;
 const {data,error}=await authContext(req).client.rpc('free_time_identity');
 if(error)throw error;
 return typeof data==='string'?data:null;
}
export function sameOrigin(req:Request){return req.headers.get('sec-fetch-site')!=='cross-site'&&(!req.headers.get('origin')||req.headers.get('origin')===new URL(req.url).origin);}
// Application action quotas only. Authentication rate limiting belongs to Supabase.
export async function limit(key:string,max:number,windowMs:number){const now=Date.now(),until=now+windowMs;const r=await database().prepare('INSERT INTO auth_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN auth_limits.expires_at<=? THEN 1 ELSE auth_limits.count+1 END, expires_at=CASE WHEN auth_limits.expires_at<=? THEN ? ELSE auth_limits.expires_at END RETURNING count').bind(key,until,now,now,until).first<{count:number}>();return !!r&&r.count<=max;}
