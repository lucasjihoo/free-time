import {withAuthCookies} from '../../../lib/server/supabase-auth';
export const runtime = 'nodejs';
import {database,sessionUser,sameOrigin,limit} from '../../auth-server';
import {getRoom,isMember} from '../../room-server';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function GETImpl(req:Request){
 const uid=await sessionUser(req),db=database(),id=new URL(req.url).searchParams.get('id');
 if(id){const room=await getRoom(id);if(!room)return reply({error:'방을 찾을 수 없습니다.'},404);if(!uid||room.owner!==uid)return reply({error:'방장만 관리할 수 있습니다.'},403);
 const members=await db.prepare('SELECT m.uid,m.status,m.joined_at,p.nickname,p.handle,p.color,p.avatar_key FROM room_members m JOIN profiles p ON p.uid=m.uid WHERE m.room_id=? ORDER BY m.joined_at').bind(id).all();return reply({room,members:members.results});}
 const rooms=await db.prepare("SELECT r.*,p.nickname AS owner_name,p.handle AS owner_handle,(SELECT COUNT(*) FROM room_members WHERE room_id=r.id AND status='member') AS member_count,COALESCE((SELECT status FROM room_members WHERE room_id=r.id AND uid=?),'none') AS membership FROM rooms r JOIN profiles p ON p.uid=r.owner ORDER BY CASE WHEN r.id='moa-original' THEN 0 ELSE 1 END,r.created_at DESC").bind(uid||'').all();return reply({rooms:rooms.results});
}
async function POSTImpl(req:Request){
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 const uid=await sessionUser(req);if(!uid)return reply({error:'로그인해주세요.'},401);
 try{
 const b=await req.json() as Record<string,string>,db=database();
 if(b.action==='create'){
 if(!b.name?.trim()||b.name.length>50||(b.description||'').length>500||!['free','approval'].includes(b.join_mode))return reply({error:'방 이름(50자 이하), 소개(500자 이하), 입장 방식을 확인해주세요.'},400);
 if(!await limit('room-create:'+uid,10,3600000))return reply({error:'방 생성이 너무 잦습니다. 잠시 후 다시 시도해주세요.'},429);
 const id=crypto.randomUUID(),now=Date.now();await db.batch([db.prepare('INSERT INTO rooms(id,name,description,owner,join_mode,created_at) VALUES(?,?,?,?,?,?)').bind(id,b.name.trim(),b.description||'',uid,b.join_mode,now),db.prepare("INSERT INTO room_members(room_id,uid,status,joined_at) VALUES(?,?,'member',?)").bind(id,uid,now)]);return reply({ok:true,id,status:'member'});
 }
 const room=await getRoom(b.roomId||'');if(!room)return reply({error:'방을 찾을 수 없습니다.'},404);
 if(b.action==='join'){
 if(!await limit('room-join:'+uid,30,60000))return reply({error:'잠시 후 다시 시도해주세요.'},429);
 await db.prepare("INSERT INTO room_members(room_id,uid,status,joined_at) SELECT id,?,CASE WHEN join_mode='free' THEN 'member' ELSE 'pending' END,? FROM rooms WHERE id=? ON CONFLICT(room_id,uid) DO UPDATE SET status=CASE WHEN room_members.status='member' THEN 'member' ELSE excluded.status END,joined_at=CASE WHEN room_members.status='member' THEN room_members.joined_at ELSE excluded.joined_at END").bind(uid,Date.now(),room.id).run();
 const membership=await db.prepare('SELECT status FROM room_members WHERE room_id=? AND uid=?').bind(room.id,uid).first<{status:string}>();return reply({ok:true,id:room.id,status:membership?.status});
 }
 if(room.owner!==uid)return reply({error:'방장만 설정과 가입 요청을 관리할 수 있습니다.'},403);
 if(b.action==='settings'){
 if(!b.name?.trim()||b.name.length>50||(b.description||'').length>500||!['free','approval'].includes(b.join_mode))return reply({error:'방 설정을 확인해주세요.'},400);
 await db.prepare('UPDATE rooms SET name=?,description=?,join_mode=? WHERE id=? AND owner=?').bind(b.name.trim(),b.description||'',b.join_mode,room.id,uid).run();return reply({ok:true});
 }
 if(b.action==='approve'||b.action==='reject'){
 const result=await db.prepare("UPDATE room_members SET status=? WHERE room_id=? AND uid=? AND status='pending'").bind(b.action==='approve'?'member':'rejected',room.id,b.uid||'').run();if(!result.meta.changes)return reply({error:'이미 처리되었거나 없는 가입 요청입니다.'},409);return reply({ok:true});
 }
 return reply({error:'잘못된 요청입니다.'},400);
 }catch{return reply({error:'방 정보를 저장하지 못했습니다.'},500);}
}

export async function GET(req:Request){return withAuthCookies(req,()=>GETImpl(req));}

export async function POST(req:Request){return withAuthCookies(req,()=>POSTImpl(req));}
