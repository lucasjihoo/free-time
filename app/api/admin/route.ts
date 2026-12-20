import {database,sameOrigin} from '../../auth-server';
import {withAuthCookies} from '../../../lib/server/supabase-auth';
import {currentMembership} from '../../../lib/server/membership';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status});
export async function GET(req:Request){return withAuthCookies(req,async()=>{
 const actor=await currentMembership(req);if(actor?.status!=='approved'||actor.role!=='admin')return reply({error:'관리자 로그인이 필요합니다.'},403);
 const members=await database().prepare('SELECT p.uid,p.handle,p.nickname,p.color,m.role,m.status,m.requested_at,m.reviewed_at,m.reason,u.email,(u.email_confirmed_at IS NOT NULL) AS email_verified FROM memberships m JOIN profiles p ON p.uid=m.uid LEFT JOIN auth.users u ON u.id=p.auth_user_id ORDER BY m.requested_at DESC,p.uid').all();
 const blocked=await database().prepare('SELECT b.email,b.uid,b.reason,b.blocked_at,p.handle,p.nickname FROM blocked_emails b LEFT JOIN profiles p ON p.uid=b.uid ORDER BY b.blocked_at DESC').all();
 return reply({uid:actor.uid,members:members.results,blocked:blocked.results});
});}
export async function POST(req:Request){return withAuthCookies(req,async()=>{
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 const actor=await currentMembership(req);if(actor?.status!=='approved'||actor.role!=='admin')return reply({error:'관리자만 사용할 수 있습니다.'},403);
 if(!req.headers.get('content-type')?.includes('application/json'))return reply({error:'잘못된 요청입니다.'},415);
 const raw=await req.text();if(raw.length>4096)return reply({error:'입력 내용이 너무 깁니다.'},413);
 let b:Record<string,unknown>;try{b=JSON.parse(raw);if(!b||typeof b!=='object')throw Error();}catch{return reply({error:'잘못된 요청입니다.'},400);}
 if(!['approve','reject','role','ban','unban'].includes(String(b.action))||typeof b.uid!=='string'||!b.uid||b.uid.length>200||b.reason!==undefined&&(typeof b.reason!=='string'||b.reason.length>500))return reply({error:'요청 내용을 확인해주세요.'},400);
 const result=await database().prepare('SELECT free_time.admin_membership_action(?,?,?,?,?) AS result').bind(actor.uid,String(b.action),b.uid,typeof b.role==='string'?b.role:'',typeof b.reason==='string'?b.reason.trim():'').first<{result:{ok?:boolean;error?:string;status?:number}}>();
 return reply(result?.result||{error:'처리 결과를 확인할 수 없습니다.'},result?.result.status||200);
});}
