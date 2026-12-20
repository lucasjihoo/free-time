import {database,sessionUser,sameOrigin} from '../../auth-server';
import {withAuthCookies} from '../../../lib/server/supabase-auth';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(req:Request){return withAuthCookies(req,async()=>{
 if(!sameOrigin(req))return Response.json({error:'허용되지 않은 요청입니다.'},{status:403});
 const uid=await sessionUser(req);if(!uid)return Response.json({error:'로그인이 필요합니다.'},{status:401});
 const b=await req.json().catch(()=>null) as {visible?:boolean;idleFor?:number}|null;
 if(!b||typeof b.visible!=='boolean'||typeof b.idleFor!=='number'||!Number.isFinite(b.idleFor)||b.idleFor<0)return Response.json({error:'잘못된 접속 상태입니다.'},{status:400});
 const now=Date.now(),active=b.visible?now-Math.min(b.idleFor,86400000):0;
 await database().prepare('INSERT INTO user_presence(uid,last_seen,last_active) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET last_seen=excluded.last_seen,last_active=GREATEST(user_presence.last_active,excluded.last_active)').bind(uid,now,active).run();
 return Response.json({ok:true});
});}
