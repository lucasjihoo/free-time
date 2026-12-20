export const runtime = 'nodejs';
import {database,tokenFrom,tokenHash,sameOrigin} from '../../auth-server';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:Request){
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 const token=tokenFrom(req);if(!token||!/^[a-f0-9]{64}$/.test(token))return reply({error:'로그인이 필요합니다.'},401);
 try{
 const b=await req.json() as {visible?:boolean;idleFor?:number};
 if(typeof b.visible!=='boolean'||typeof b.idleFor!=='number'||!Number.isFinite(b.idleFor)||b.idleFor<0)return reply({error:'잘못된 접속 상태입니다.'},400);
 const now=Date.now(),active=b.visible?now-Math.min(b.idleFor,86400000):0;
 const r=await database().prepare('UPDATE sessions SET last_seen=?,last_active=GREATEST(last_active,?) WHERE token_hash=? AND expires_at>?').bind(now,active,await tokenHash(token),now).run();
 if(!r.meta.changes)return reply({error:'다시 로그인해주세요.'},401);
 return reply({ok:true});
 }catch{return reply({error:'접속 상태를 갱신하지 못했습니다.'},400);}
}
