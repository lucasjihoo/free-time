import {beforeAll,afterAll,describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
vi.mock('server-only',()=>({}));
vi.mock('../lib/server/connection.mjs',async()=>{
  const {testPool}=await import('./postgres');return {getPool:()=>testPool};
});
const photos=vi.hoisted(()=>new Map<string,Blob>());
vi.mock('../lib/server/storage',()=>({avatarStorage:()=>({
  async upload(key:string,bytes:Uint8Array,options:{contentType:string}){photos.set(key,new Blob([Uint8Array.from(bytes)],{type:options.contentType}));return {data:{path:key},error:null};},
  async download(key:string){return {data:photos.get(key)||null,error:photos.has(key)?null:Error('Not found')};},
  async remove(keys:string[]){keys.forEach(key=>photos.delete(key));return {data:[],error:null};},
})}));
import * as auth from '../app/api/auth/route';
import * as rooms from '../app/api/rooms/route';
import * as data from '../app/api/data/route';
import * as chat from '../app/api/chat/route';
import * as presence from '../app/api/presence/route';
import * as avatar from '../app/api/avatar/route';
import {database,compileQuery} from '../lib/server/database';
import {pg} from './postgres';

const handlers:Record<string,{GET?:(r:Request)=>Promise<Response>;POST?:(r:Request)=>Promise<Response>}>=
  {'/api/auth':auth,'/api/rooms':rooms,'/api/data':data,'/api/chat':chat,'/api/presence':presence,'/api/avatar':avatar};
type User={cookie:string;uid:string;handle:string};
const password=randomBytes(20).toString('hex');
const users:User[]=[];
async function call(path:string,user?:User,body?:unknown,extra:Record<string,string>={}){
  const request=new Request('http://localhost:3000'+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(user?{cookie:user.cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...extra},
    ...(body!==undefined?{body:JSON.stringify(body)}:{}),
  });
  const route=handlers[path.split('?')[0]],handler=body===undefined?route.GET:route.POST;
  const response=await handler!(request);
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')||''};
}
const room=(u:User,body:unknown)=>call('/api/rooms',u,body);
const snapshot=(u:User,id:string)=>call('/api/data?room='+id,u);
const write=(u:User,id:string,body:Record<string,unknown>)=>call('/api/data',u,{...body,roomId:id});

beforeAll(async()=>{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000100_free_time.sql',import.meta.url),'utf8'));
  for(const name of ['alice','bob','charlie']){
    const result=await call('/api/auth',undefined,{action:'register',handle:name,password,confirmPassword:password,nickname:name,color:'#2465c4'});
    expect(result.status,result.data.error).toBe(200);
    const user={cookie:result.cookie.split(';')[0],uid:'',handle:name};
    user.uid=(await call('/api/data',user)).data.uid;users.push(user);
  }
});
afterAll(async()=>{await pg.close();});

describe('Next.js APIs backed by PostgreSQL',()=>{
 it('keeps browser roles out of credentials and all application tables',async()=>{
   const result=await pg.query<{allowed:boolean}>("SELECT has_schema_privilege('anon','free_time','USAGE') AS allowed");
   expect(result.rows[0].allowed).toBe(false);
   await pg.exec('SET ROLE authenticated');
   await expect(pg.query('SELECT * FROM free_time.credentials')).rejects.toThrow();
   await pg.exec('RESET ROLE');
   expect(compileQuery("SELECT '?' FROM profiles WHERE uid=?")).toBe("SELECT '?' FROM free_time.profiles WHERE uid=$1");
 });
 it('enforces username/password sessions, duplicate IDs, rate limits and rejects platform-header claims',async()=>{
   const a=users[0];
   expect((await call('/api/data')).status).toBe(401);
   expect((await call('/api/data',undefined,undefined,{'oai-authenticated-user-id':a.uid})).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'claim',password,confirmPassword:password},{'oai-authenticated-user-id':a.uid})).status).toBe(400);
   expect((await call('/api/auth',undefined,undefined,{'oai-authenticated-user-id':a.uid})).data).toEqual({signedIn:false});
   expect((await call('/api/auth',undefined,{action:'register',handle:'ALICE',password,confirmPassword:password,nickname:'dup',color:'#2465c4'})).status).toBe(409);
   const saved=await database().prepare('SELECT password_hash FROM credentials WHERE uid=?').bind(a.uid).first<{password_hash:string}>();
   expect(saved!.password_hash).not.toBe(password);
   expect((await call('/api/auth',undefined,{action:'login',handle:'alice',password:'wrong-password'})).status).toBe(401);
   const login=await call('/api/auth',undefined,{action:'login',handle:'ALICE',password});
   expect(login.status).toBe(200);expect(login.cookie).toContain('HttpOnly');expect(login.cookie).toContain('SameSite=Lax');
   expect((await call('/api/auth',a,{action:'logout'},{origin:'https://elsewhere.example'})).status).toBe(403);
   for(let i=0;i<10;i++)expect((await call('/api/auth',undefined,{action:'login',handle:'unknown',password})).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'login',handle:'unknown',password})).status).toBe(429);
 });
 it('handles free/approval rooms, owner controls and event isolation',async()=>{
   const [a,b,c]=users;
   const created=await room(a,{action:'create',name:'우리의 방',join_mode:'approval',owner:c.uid});expect(created.status,created.data.error).toBe(200);
   const id=created.data.id;
   expect((await call('/api/rooms')).data.rooms[0].owner).toBe(a.uid);
   expect((await room(b,{action:'join',roomId:id})).data.status).toBe('pending');
   expect((await snapshot(b,id)).status).toBe(403);
   expect((await room(c,{action:'approve',roomId:id,uid:b.uid})).status).toBe(403);
   expect((await room(a,{action:'approve',roomId:id,uid:b.uid})).status).toBe(200);
   expect((await snapshot(b,id)).status).toBe(200);
   await room(c,{action:'join',roomId:id});expect((await room(a,{action:'reject',roomId:id,uid:c.uid})).status).toBe(200);
   expect((await snapshot(c,id)).status).toBe(403);
   expect((await call('/api/rooms?id='+id,b)).status).toBe(403);
   expect((await room(b,{action:'settings',roomId:id,name:'hijack',join_mode:'free'})).status).toBe(403);
   expect((await room(a,{action:'settings',roomId:id,name:'자유 입장',join_mode:'free'})).status).toBe(200);
   expect((await room(c,{action:'join',roomId:id})).data.status).toBe('member');
   const event={action:'event',title:'일정',date:'2027-01-02',time:'10:00'};
   expect((await write(a,id,event)).status).toBe(200);
   const saved=(await snapshot(a,id)).data.events[0];
   expect((await write(b,id,{...event,id:saved.id})).status).toBe(403);
   const other=(await room(a,{action:'create',name:'다른 방',join_mode:'free'})).data.id;
   expect((await snapshot(b,other)).status).toBe(403);
   expect((await snapshot(a,other)).data.events).toEqual([]);
   expect((await call('/api/data',a)).data.events).toEqual([]);
   expect((await write(a,other,{action:'delete',id:saved.id})).status).toBe(403);
   expect((await write(a,id,{...event,id:saved.id,title:'수정'})).status).toBe(200);
 });
 it('accepts letters atomically, including simultaneous accept/decline requests',async()=>{
   const [a,b,c]=users;
   const id=(await room(a,{action:'create',name:'편지 방',join_mode:'free'})).data.id;
   await room(b,{action:'join',roomId:id});
   const proposal={action:'letter',recipient:b.uid,title:'초대',body:'private contents',event_title:'만남',event_date:'2027-03-01',event_time:'12:00'};
   expect((await write(a,id,{...proposal,recipient:c.uid})).status).toBe(403);
   expect((await write(a,id,proposal)).status).toBe(200);
   const letter=(await snapshot(b,id)).data.letters[0];
   const responses=await Promise.all([1,2,3].map(()=>write(b,id,{action:'respond',id:letter.id,status:'accepted'})));
   expect(responses.map(r=>r.status).sort()).toEqual([200,409,409]);
   const events=(await snapshot(a,id)).data.events;expect(events).toHaveLength(2);expect(events.every((e:{note:string})=>e.note==='')).toBe(true);
   await room(c,{action:'join',roomId:id});expect((await snapshot(c,id)).data.letters).toEqual([]);
   await write(a,id,{...proposal,title:'경쟁'});
   const competing=(await snapshot(b,id)).data.letters.find((l:{title:string})=>l.title==='경쟁');
   const race=await Promise.all(['accepted','declined'].map(status=>write(b,id,{action:'respond',id:competing.id,status})));
   expect(race.map(r=>r.status).sort()).toEqual([200,409]);
   const state=(await snapshot(b,id)).data;const final=state.letters.find((l:{id:string})=>l.id===competing.id);
   expect(state.events.filter((e:{id:string})=>e.id.startsWith('letter:'+competing.id+':'))).toHaveLength(final.status==='accepted'?2:0);
 });
 it('preserves private chat, idempotent sending, read state and presence',async()=>{
   const [a,b,c]=users;const body={action:'send',peer:b.uid,body:'Hello',clientId:randomUUID()};
   const sent=await Promise.all([1,2,3].map(()=>call('/api/chat',a,body)));
   expect(sent.every(r=>r.status===200)).toBe(true);expect(new Set(sent.map(r=>r.data.message.seq)).size).toBe(1);
   expect((await call('/api/chat?peer='+a.uid,b)).data.messages).toHaveLength(1);
   expect((await call('/api/chat?peer='+a.uid,c)).data.messages).toEqual([]);
   expect((await call('/api/chat',b)).data.conversations[0].unread).toBe(1);
   await call('/api/chat',b,{action:'read',peer:a.uid,through:sent[0].data.message.seq});
   expect((await call('/api/chat',b)).data.conversations[0].unread).toBe(0);
   expect((await call('/api/chat',a,{...body,body:'Conflict'})).status).toBe(409);
   expect((await call('/api/presence',a,{visible:true,idleFor:0})).status).toBe(200);
   const profile=(await call('/api/data',a)).data.users.find((u:{uid:string})=>u.uid===a.uid);
   expect(profile.presence).toBe('online');expect(profile.token_hash).toBeUndefined();
   await database().prepare('UPDATE sessions SET last_active=? WHERE uid=?').bind(Date.now()-301000,a.uid).run();
   expect((await call('/api/data',a)).data.users.find((u:{uid:string})=>u.uid===a.uid).presence).toBe('idle');
 });
 it('uploads private avatars through the server with validation and owner-only mutation',async()=>{
   const [a,b]=users;const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64');
   async function upload(bytes:Uint8Array,type:string){const form=new FormData();form.append('photo',new Blob([Uint8Array.from(bytes)],{type}),'photo');form.append('uid',b.uid);return avatar.POST(new Request('http://localhost:3000/api/avatar',{method:'POST',headers:{cookie:a.cookie},body:form}));}
   expect((await upload(new TextEncoder().encode('<svg/>'),'image/svg+xml')).status).toBe(400);
   expect((await upload(png,'image/png')).status).toBe(200);
   const profiles=(await call('/api/data',a)).data.users;
   expect(profiles.find((u:{uid:string})=>u.uid===b.uid).avatar_key).toBe('');
   const response=await avatar.GET(new Request('http://localhost:3000/api/avatar?user='+a.uid,{headers:{cookie:b.cookie}}));
   expect(response.status).toBe(200);expect(response.headers.get('content-type')).toBe('image/png');expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
   expect((await avatar.GET(new Request('http://localhost:3000/api/avatar?user='+a.uid))).status).toBe(401);
   expect((await call('/api/avatar',a,{action:'remove',uid:b.uid})).status).toBe(200);expect(photos.size).toBe(0);
 });
 it('revokes all old sessions on password change and persists login credentials',async()=>{
   const a=users[0],nextPassword=randomBytes(20).toString('hex');
   const other=await call('/api/auth',undefined,{action:'login',handle:a.handle,password});
   const changed=await call('/api/auth',a,{action:'password',currentPassword:password,password:nextPassword,confirmPassword:nextPassword});
   expect(changed.status).toBe(200);
   expect((await call('/api/data',a)).status).toBe(401);
   expect((await call('/api/data',{...a,cookie:other.cookie.split(';')[0]})).status).toBe(401);
   const current={...a,cookie:changed.cookie.split(';')[0]};
   expect((await call('/api/data',current)).status).toBe(200);
   expect((await call('/api/auth',current,{action:'logout'})).status).toBe(200);
   expect((await call('/api/data',current)).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'login',handle:a.handle,password:nextPassword})).status).toBe(200);
 });
});
