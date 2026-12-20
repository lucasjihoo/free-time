import {withAuthCookies} from '../../../lib/server/supabase-auth';
export const runtime = 'nodejs';
import {database,sessionUser,sameOrigin,limit} from '../../auth-server';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const peerOK=async(peer:string,uid:string)=>peer!==uid&&!!await database().prepare("SELECT uid FROM memberships WHERE uid=? AND status='approved'").bind(peer).first();
async function GETImpl(req:Request){
 const uid=await sessionUser(req);if(!uid)return reply({error:'로그인이 필요합니다.'},401);
 const db=database(),q=new URL(req.url).searchParams,peer=q.get('peer');
 if(!peer){const rows=await db.prepare('WITH mine AS (SELECT *,CASE WHEN sender=? THEN recipient ELSE sender END AS peer FROM chat_messages WHERE sender=? OR recipient=?), ranked AS (SELECT *,ROW_NUMBER() OVER (PARTITION BY peer ORDER BY seq DESC) AS rank,SUM(CASE WHEN recipient=? AND read_at=0 THEN 1 ELSE 0 END) OVER (PARTITION BY peer) AS unread FROM mine) SELECT peer,body,created_at,unread FROM ranked WHERE rank=1 ORDER BY seq DESC').bind(uid,uid,uid,uid).all();return reply({conversations:rows.results});}
 if(!await peerOK(peer,uid))return reply({error:'대화 상대를 찾을 수 없습니다.'},404);
 const before=q.get('before'),after=q.get('after'),cursor=Number(before||after||0);
 if((before&&after)||!Number.isSafeInteger(cursor)||cursor<0)return reply({error:'잘못된 대화 위치입니다.'},400);
 const direction=after?'ASC':'DESC',condition=before?' AND seq<?':after?' AND seq>?':'';
 const statement=db.prepare(`SELECT seq,sender,recipient,body,created_at,read_at FROM chat_messages WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?))${condition} ORDER BY seq ${direction} LIMIT 51`);
 const rows=await (condition?statement.bind(uid,peer,peer,uid,cursor):statement.bind(uid,peer,peer,uid)).all();
 const messages=rows.results.slice(0,50);if(!after)messages.reverse();
 const read=await db.prepare('SELECT COALESCE(MAX(seq),0) AS through FROM chat_messages WHERE sender=? AND recipient=? AND read_at>0').bind(uid,peer).first<{through:number}>();
 return reply({messages,hasMore:rows.results.length>50,peerReadThrough:read?.through||0});
}
async function POSTImpl(req:Request){
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 const uid=await sessionUser(req);if(!uid)return reply({error:'로그인이 필요합니다.'},401);
 try{
 const raw=await req.text();if(raw.length>12000)return reply({error:'메시지가 너무 깁니다.'},413);
 const b=JSON.parse(raw) as {action:string;peer:string;body:string;clientId:string;through:number},db=database();
 if(typeof b.peer!=='string'||!await peerOK(b.peer,uid))return reply({error:'대화 상대를 찾을 수 없습니다.'},404);
 if(b.action==='read'){
 if(!Number.isSafeInteger(b.through)||b.through<0)return reply({error:'잘못된 읽음 위치입니다.'},400);
 await db.prepare('UPDATE chat_messages SET read_at=? WHERE sender=? AND recipient=? AND seq<=? AND read_at=0').bind(Date.now(),b.peer,uid,b.through).run();return reply({ok:true});
 }
 if(b.action!=='send'||typeof b.body!=='string'||!b.body.trim()||b.body.length>2000||typeof b.clientId!=='string'||!/^[a-f0-9-]{36}$/.test(b.clientId))return reply({error:'메시지는 1~2,000자로 입력해주세요.'},400);
 const previous=await db.prepare('SELECT seq,sender,recipient,body,created_at,read_at FROM chat_messages WHERE sender=? AND client_id=?').bind(uid,b.clientId).first();
 if(previous)return previous.recipient===b.peer&&previous.body===b.body.trim()?reply({message:previous}):reply({error:'다른 메시지에 사용된 전송 번호입니다.'},409);
 if(!await limit('chat:'+uid,60,60000))return reply({error:'메시지를 너무 빠르게 보내고 있어요. 잠시 후 다시 시도해주세요.'},429);
 await db.prepare('INSERT INTO chat_messages(sender,recipient,body,created_at,client_id) VALUES(?,?,?,?,?) ON CONFLICT(sender,client_id) DO NOTHING').bind(uid,b.peer,b.body.trim(),Date.now(),b.clientId).run();
 const message=await db.prepare('SELECT seq,sender,recipient,body,created_at,read_at FROM chat_messages WHERE sender=? AND client_id=?').bind(uid,b.clientId).first();
 if(message?.recipient!==b.peer||message?.body!==b.body.trim())return reply({error:'전송 번호가 중복되었습니다.'},409);
 return reply({message});
 }catch{return reply({error:'메시지를 처리하지 못했습니다. 다시 시도해주세요.'},500);}
}

export async function GET(req:Request){return withAuthCookies(req,()=>GETImpl(req));}

export async function POST(req:Request){return withAuthCookies(req,()=>POSTImpl(req));}
