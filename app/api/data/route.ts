import {withAuthCookies} from '../../../lib/server/supabase-auth';
export const runtime = 'nodejs';
import {getRoom,isMember,allProfiles} from '../../room-server';
import {sessionUser,sameOrigin} from '../../auth-server';
import {database,isUniqueViolation} from '../../../lib/server/database';
export const dynamic = 'force-dynamic';
const db = database;
const json = (x: unknown, status = 200) => Response.json(x, {status, headers:{'Cache-Control':'no-store'}});
const textOK = (v:unknown,max:number):v is string => typeof v==='string' && v.trim().length>0 && v.length<=max;
const dateOK = (v:unknown):v is string => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;
const timeOK = (v:unknown):v is string => typeof v==='string' && /^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$/.test(v);
async function GETImpl(req: Request) {
 const uid = await sessionUser(req);
 if (!uid) return json({error:'로그인이 필요합니다.'},401);
 const roomId=new URL(req.url).searchParams.get('room');
 const users=await allProfiles();
 if(!roomId)return json({uid,users:users.results,events:[],letters:[],memberIds:[]});
 const room=await getRoom(roomId);if(!room)return json({error:'방을 찾을 수 없습니다.'},404);
 if(!await isMember(roomId,uid))return json({error:'방에 가입하거나 방장의 승인을 받아주세요.'},403);
 const [events,letters,members]=await Promise.all([db().prepare('SELECT * FROM events WHERE room_id=? ORDER BY date,time').bind(roomId).all(),db().prepare('SELECT * FROM letters WHERE room_id=? AND (sender=? OR recipient=?) ORDER BY created DESC').bind(roomId,uid,uid).all(),db().prepare("SELECT uid FROM room_members WHERE room_id=? AND status='member'").bind(roomId).all()]);
 return json({uid,users:users.results,events:events.results,letters:letters.results,room,memberIds:members.results.map(m=>m.uid)});
}
async function POSTImpl(req: Request) {
 const uid = await sessionUser(req);
 if (!uid) return json({error:'로그인이 필요합니다.'},401);
 if (!sameOrigin(req)) return json({error:'허용되지 않은 요청입니다.'},403);
 try {
 const b=await req.json() as Record<string,string>;
 if(b.action==='profile'){
  if(!textOK(b.nickname,20)||!/^[a-zA-Z0-9_]{3,20}$/.test(b.handle)||!/^#[0-9a-fA-F]{6}$/.test(b.color))return json({error:'닉네임, 아이디(영문·숫자·밑줄 3~20자), 색상을 확인해주세요.'},400);
  await db().prepare('INSERT INTO profiles(uid,handle,nickname,color) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET handle=excluded.handle,nickname=excluded.nickname,color=excluded.color').bind(uid,b.handle.toLowerCase(),b.nickname.trim(),b.color).run();
 }else{
  if(!await db().prepare('SELECT uid FROM profiles WHERE uid=?').bind(uid).first())return json({error:'먼저 프로필을 만들어주세요.'},400);
  const roomId=b.roomId;if(!roomId||!await isMember(roomId,uid))return json({error:'이 방의 멤버만 이용할 수 있습니다.'},403);
  if(b.action==='event'){
   if(!textOK(b.title,80)||!dateOK(b.date)||!timeOK(b.time||'')||(b.note||'').length>1000)return json({error:'일정 제목, 날짜와 시간을 확인해주세요.'},400);
   if(b.id){const r=await db().prepare('UPDATE events SET title=?,date=?,time=?,note=? WHERE id=? AND owner=? AND room_id=?').bind(b.title.trim(),b.date,b.time||'',b.note||'',b.id,uid,roomId).run();if(!r.meta.changes)return json({error:'수정 권한이 없습니다.'},403);}
   else await db().prepare('INSERT INTO events(id,owner,title,date,time,note,room_id) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),uid,b.title.trim(),b.date,b.time||'',b.note||'',roomId).run();
  }else if(b.action==='delete'){
   const r=await db().prepare('DELETE FROM events WHERE id=? AND owner=? AND room_id=?').bind(b.id,uid,roomId).run();if(!r.meta.changes)return json({error:'삭제 권한이 없습니다.'},403);
  }else if(b.action==='letter'){
   if(!textOK(b.title,80)||!textOK(b.body,3000)||b.recipient===uid||!await db().prepare('SELECT uid FROM profiles WHERE uid=?').bind(b.recipient||'').first())return json({error:'받는 사람과 편지 내용을 확인해주세요.'},400);
   if(!await isMember(roomId,b.recipient))return json({error:'같은 방의 멤버에게만 편지를 보낼 수 있습니다.'},403);
   if(!textOK(b.event_title,80)||!dateOK(b.event_date)||!timeOK(b.event_time||''))return json({error:'캘린더에 등록할 약속 이름, 날짜와 시간을 확인해주세요.'},400);
   await db().prepare('INSERT INTO letters(id,sender,recipient,title,body,created,event_title,event_date,event_time,room_id) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),uid,b.recipient,b.title.trim(),b.body.trim(),new Date().toISOString(),b.event_title.trim(),b.event_date,b.event_time||'',roomId).run();
  }else if(b.action==='respond'){
   if(!['accepted','declined'].includes(b.status))return json({error:'응답이 올바르지 않습니다.'},400);
   if(b.status==='declined'){
    const r=await db().prepare("UPDATE letters SET status='declined' WHERE id=? AND recipient=? AND status='pending' AND room_id=?").bind(b.id,uid,roomId).run();if(!r.meta.changes)return json({error:'이미 응답했거나 권한이 없는 편지입니다.'},409);
   }else{
    const letter=await db().prepare("SELECT * FROM letters WHERE id=? AND recipient=? AND status='pending' AND room_id=?").bind(b.id,uid,roomId).first<{sender:string;recipient:string;event_title:string;event_date:string;event_time:string}>();
    if(!letter)return json({error:'이미 응답했거나 권한이 없는 편지입니다.'},409);
    // Old letters have no appointment fields. Only these can get details at acceptance.
    const title=letter.event_title||b.event_title,date=letter.event_date||b.event_date,time=letter.event_date?letter.event_time:(b.event_time||'');
    if(!textOK(title,80)||!dateOK(date)||!timeOK(time))return json({error:'이전 편지에는 약속 정보가 없어요. 약속 이름과 날짜를 정해주세요.'},400);
    // The pending -> accepted update locks the letter. Only the winning request
    // inserts events, in the same PostgreSQL statement/transaction. A competing
    // accept or decline cannot leave partial or duplicate appointments.
    const result=await db().prepare(`WITH accepted AS (
      UPDATE letters SET status='accepted',event_title=?,event_date=?,event_time=?
      WHERE id=? AND recipient=? AND status='pending' AND room_id=?
      RETURNING id,sender,recipient,room_id,event_title,event_date,event_time
    ), inserted AS (
      INSERT INTO events(id,owner,title,date,time,note,room_id)
      SELECT 'letter:' || accepted.id || ':' || target.side,target.owner,
        event_title,event_date,event_time,'',room_id
      FROM accepted CROSS JOIN LATERAL
        (VALUES (accepted.sender,'sender'),(accepted.recipient,'recipient')) AS target(owner,side)
      RETURNING id
    ) SELECT count(*)::integer AS count FROM inserted`).bind(title.trim(),date,time,b.id,uid,roomId).first<{count:number}>();
    if(result?.count!==2)return json({error:'이미 응답한 편지입니다.'},409);
    return json({ok:true,eventDate:date});
   }
  }else return json({error:'잘못된 요청입니다.'},400);
 }
 return json({ok:true});
 }catch(e){if(isUniqueViolation(e))return json({error:'이미 사용 중인 아이디이거나 처리된 요청입니다.'},409);return json({error:'저장하지 못했습니다. 잠시 후 다시 시도해주세요.'},500);}
}

export async function GET(req:Request){return withAuthCookies(req,()=>GETImpl(req));}

export async function POST(req:Request){return withAuthCookies(req,()=>POSTImpl(req));}
