import {database} from '../lib/server/database';
export {database} from '../lib/server/database';
const local=(req:Request)=>['localhost','127.0.0.1','[::1]'].includes(new URL(req.url).hostname);
const cookieName=(req:Request)=>local(req)?'moa_session':'__Host-moa_session';
export const tokenFrom=(req:Request)=>req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName(req)+'='))?.slice(cookieName(req).length+1);
export const tokenHash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
export const sessionCookie=(req:Request,token:string,age=604800)=>`${cookieName(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${local(req)?'':'; Secure'}`;
export async function sessionUser(req:Request){const token=tokenFrom(req);if(!token||! /^[a-f0-9]{64}$/.test(token))return null;const row=await database().prepare('SELECT uid FROM sessions WHERE token_hash=? AND expires_at>?').bind(await tokenHash(token),Date.now()).first<{uid:string}>();return row?.uid||null;}
export async function newSession(){const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');return {token,hash:await tokenHash(token),expiry:Date.now()+604800000};}
export function sameOrigin(req:Request){return req.headers.get('sec-fetch-site')!=='cross-site'&&(!req.headers.get('origin')||req.headers.get('origin')===new URL(req.url).origin);}
export async function limit(key:string,max:number,windowMs:number){const now=Date.now(),until=now+windowMs;const r=await database().prepare('INSERT INTO auth_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN auth_limits.expires_at<=? THEN 1 ELSE auth_limits.count+1 END, expires_at=CASE WHEN auth_limits.expires_at<=? THEN ? ELSE auth_limits.expires_at END RETURNING count').bind(key,until,now,now,until).first<{count:number}>();return !!r&&r.count<=max;}
