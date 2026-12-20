export const runtime = 'nodejs';
import {isUniqueViolation} from '../../../lib/server/database';
import bcrypt from 'bcryptjs';
import {database,newSession,sessionCookie,sessionUser,tokenFrom,tokenHash,sameOrigin,limit} from '../../auth-server';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200,cookie?:string)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
const validPassword=(p:unknown):p is string=>typeof p==='string'&&p.length>=10&&p.length<=72&&!bcrypt.truncates(p);
export async function GET(req:Request){
 const current=await sessionUser(req);if(current)return reply({signedIn:true});
 return reply({signedIn:false});
}
export async function POST(req:Request){
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 if(!req.headers.get('content-type')?.includes('application/json'))return reply({error:'잘못된 요청입니다.'},415);
 if(Number(req.headers.get('content-length')||0)>4096)return reply({error:'입력 내용이 너무 깁니다.'},413);
 try{
 const raw=await req.text();if(raw.length>4096)return reply({error:'입력 내용이 너무 깁니다.'},413);
 const b=JSON.parse(raw) as Record<string,string>,db=database();
 if(b.action==='logout'){
  const t=tokenFrom(req);if(t)await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await tokenHash(t)).run();
  return reply({ok:true},200,sessionCookie(req,'',0));
 }
 if(!['login','register','password'].includes(b.action))return reply({error:'잘못된 요청입니다.'},400);
 const ip=process.env.VERCEL==='1'?req.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim():null;
 if(!await limit('ip:'+await tokenHash(ip||'unknown'),ip?50:1000,900000))return reply({error:'요청이 너무 많습니다. 15분 후 다시 시도해주세요.'},429);
 const handle=typeof b.handle==='string'?b.handle.trim().toLowerCase():'';
 if(['login','register'].includes(b.action)&&! /^[a-z0-9_]{3,20}$/.test(handle))return reply({error:'아이디는 영문·숫자·밑줄 3~20자로 입력해주세요.'},400);
 if(typeof b.password!=='string'||b.password.length>72||bcrypt.truncates(b.password))return reply({error:'비밀번호는 UTF-8 기준 최대 72바이트까지 입력할 수 있어요.'},400);
 let uid:string;
 if(b.action==='login'){
  if(!await limit('login:'+await tokenHash(handle),10,900000))return reply({error:'로그인 시도가 너무 많습니다. 15분 후 다시 시도해주세요.'},429);
  const row=await db.prepare('SELECT p.uid,c.password_hash FROM profiles p JOIN credentials c ON p.uid=c.uid WHERE p.handle=?').bind(handle).first<{uid:string;password_hash:string}>();
  // Run a normal password comparison for unknown IDs as well.
  const hash=row?.password_hash||'$2b$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW';
  const match=await bcrypt.compare(b.password,hash);
  if(!row||!match)return reply({error:'아이디 또는 비밀번호가 올바르지 않습니다.'},401);
  uid=row.uid;
 }else{
  if(!validPassword(b.password))return reply({error:'비밀번호는 10자 이상, UTF-8 기준 72바이트 이하로 입력해주세요.'},400);
  if(b.password!==b.confirmPassword)return reply({error:'비밀번호 확인이 일치하지 않습니다.'},400);
  if(b.action==='register'){
   if(!await limit('register:'+await tokenHash(ip||'unknown'),ip?10:100,3600000))return reply({error:'가입 시도가 너무 많습니다. 1시간 후 다시 시도해주세요.'},429);
   if(typeof b.nickname!=='string'||!b.nickname.trim()||b.nickname.length>20||!/^#[0-9a-fA-F]{6}$/.test(b.color))return reply({error:'닉네임과 색상을 확인해주세요.'},400);
   const hash=await bcrypt.hash(b.password,12);uid='local:'+crypto.randomUUID();
   const s=await newSession();
   await db.batch([db.prepare('INSERT INTO profiles(uid,handle,nickname,color) VALUES(?,?,?,?)').bind(uid,handle,b.nickname.trim(),b.color),db.prepare('INSERT INTO credentials(uid,password_hash,created_at) VALUES(?,?,?)').bind(uid,hash,Date.now()),db.prepare('INSERT INTO sessions(token_hash,uid,expires_at) VALUES(?,?,?)').bind(s.hash,uid,s.expiry)]);
   return reply({ok:true},200,sessionCookie(req,s.token));
  }else{
   const current=await sessionUser(req);if(!current)return reply({error:'먼저 로그인해주세요.'},401);
   if(!await limit('password:'+await tokenHash(current),10,900000))return reply({error:'잠시 후 다시 시도해주세요.'},429);
   const row=await db.prepare('SELECT password_hash FROM credentials WHERE uid=?').bind(current).first<{password_hash:string}>();
   if(!row||typeof b.currentPassword!=='string'||b.currentPassword.length>72||!await bcrypt.compare(b.currentPassword,row.password_hash))return reply({error:'현재 비밀번호가 올바르지 않습니다.'},401);
   uid=current;const hash=await bcrypt.hash(b.password,12),s=await newSession();
   await db.batch([db.prepare('UPDATE credentials SET password_hash=? WHERE uid=?').bind(hash,uid),db.prepare('DELETE FROM sessions WHERE uid=?').bind(uid),db.prepare('INSERT INTO sessions(token_hash,uid,expires_at) VALUES(?,?,?)').bind(s.hash,uid,s.expiry)]);
   return reply({ok:true},200,sessionCookie(req,s.token));
  }
 }
 const s=await newSession(),old=tokenFrom(req);
 await db.batch([db.prepare('DELETE FROM sessions WHERE token_hash=? OR expires_at<=?').bind(old?await tokenHash(old):'',Date.now()),db.prepare('INSERT INTO sessions(token_hash,uid,expires_at) VALUES(?,?,?)').bind(s.hash,uid,s.expiry),db.prepare('DELETE FROM auth_limits WHERE expires_at<=?').bind(Date.now())]);
 return reply({ok:true},200,sessionCookie(req,s.token));
 }catch(e){if(isUniqueViolation(e))return reply({error:'이미 사용 중인 아이디입니다.'},409);return reply({error:'요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.'},500);}
}
