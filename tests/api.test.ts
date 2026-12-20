import {beforeAll,afterAll,describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
vi.mock('server-only',()=>({}));
vi.mock('@supabase/ssr',async(importOriginal)=>{const actual=await importOriginal<typeof import('@supabase/ssr')>();const {fakeClient}=await import('./fake-auth');return {...actual,createServerClient:(_url:unknown,_key:unknown,options:any)=>fakeClient(options.cookies)};});
vi.mock('@supabase/supabase-js',async()=>{const {fakeClient}=await import('./fake-auth');return {createClient:()=>fakeClient()};});
import {accounts,calls,requestRefresh,failNextAuthDeletion} from './fake-auth';
import * as confirm from '../app/auth/confirm/route';
import * as callback from '../app/auth/callback/route';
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
import * as admin from '../app/api/admin/route';
import * as accountApi from '../app/api/account/route';
import * as rooms from '../app/api/rooms/route';
import * as data from '../app/api/data/route';
import * as chat from '../app/api/chat/route';
import * as presence from '../app/api/presence/route';
import * as avatar from '../app/api/avatar/route';
import {database,compileQuery} from '../lib/server/database';
import {pg} from './postgres';

const handlers:Record<string,{GET?:(r:Request)=>Promise<Response>;POST?:(r:Request)=>Promise<Response>}>=
  {'/api/account':accountApi,'/api/admin':admin,'/api/auth':auth,'/api/rooms':rooms,'/api/data':data,'/api/chat':chat,'/api/presence':presence,'/api/avatar':avatar};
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
  process.env.SUPABASE_URL='https://test.supabase.co';process.env.SUPABASE_PUBLISHABLE_KEY='test-public';process.env.SUPABASE_SECRET_KEY='test-secret';
  await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;");
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000100_free_time.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000300_supabase_auth.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000400_member_approval.sql',import.meta.url),'utf8'));
  await call('/api/auth',undefined,{action:'register',handle:'site_admin',email:'resumetson@gmail.com',password,confirmPassword:password,nickname:'site_admin',color:'#2465c4'});
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000500_no_email_confirmation.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000600_fresh_registration_after_unban.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../supabase/migrations/20261220000700_self_withdrawal.sql',import.meta.url),'utf8'));
  for(const name of ['alice','bob','charlie']){
    const result=await call('/api/auth',undefined,{action:'register',handle:name,email:name+'@example.test',password,confirmPassword:password,nickname:name,color:'#2465c4'});
    expect(result.status,result.data.error).toBe(200);
    expect(result.data.confirmationRequired).toBe(false);expect(result.data.approvalRequired).toBe(true);
    const account=[...accounts.values()].find(a=>a.email===name+'@example.test')!;
    const verified=await confirm.GET(new Request('http://localhost:3000/auth/confirm?type=signup&token_hash='+account.id));
    const user={cookie:verified.headers.get('set-cookie')!.split(';')[0],uid:'',handle:name};
    await pg.query("UPDATE free_time.memberships SET status='approved' WHERE uid=$1",[account.id]);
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
 it('uses verified Supabase identity and ignores legacy sessions or platform-header claims',async()=>{
   const a=users[0];
   expect((await call('/api/data')).status).toBe(401);
   expect((await call('/api/data',undefined,undefined,{'oai-authenticated-user-id':a.uid,cookie:'free_time_session=forged'})).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'claim',password,confirmPassword:password})).status).toBe(400);
   expect((await call('/api/auth',undefined,{action:'login',handle:'alice',password:'wrong-password'})).status).toBe(401);
   const login=await call('/api/auth',undefined,{action:'login',handle:'ALICE',password});
   expect(login.status).toBe(200);expect(login.cookie).toContain('HttpOnly');expect(login.cookie).toContain('SameSite=Lax');expect(JSON.stringify(login.data)).not.toContain('@example.test');
   expect((await pg.query('SELECT * FROM free_time.credentials')).rows).toEqual([]);
   expect((await pg.query('SELECT * FROM free_time.sessions')).rows).toEqual([]);
   expect((await call('/api/auth',a,{action:'logout'},{origin:'https://elsewhere.example'})).status).toBe(403);
   requestRefresh();const refreshed=await call('/api/data',a);expect(refreshed.status).toBe(200);expect(refreshed.cookie).toContain('sb-test-auth-token=');
 });
 it('requires administrator approval and rolls back duplicate handles without attaching identities',async()=>{
   const b={action:'register',handle:'pending',email:'pending@example.test',password,confirmPassword:password,nickname:'pending',color:'#2465c4'};
   expect((await call('/api/auth',undefined,{...b,email:''})).status).toBe(400);
   expect((await call('/api/auth',undefined,b)).data.confirmationRequired).toBe(false);
   expect((await call('/api/auth',undefined,{action:'login',handle:b.handle,password})).status).toBe(403);
   const before=(await pg.query('SELECT * FROM auth.users')).rows.length;
   expect((await call('/api/auth',undefined,{...b,email:'another@example.test',handle:'ALICE'})).status).toBe(500);
   expect((await pg.query('SELECT * FROM auth.users')).rows.length).toBe(before);
   const account=[...accounts.values()].find(a=>a.email===b.email)!;
   const response=await callback.GET(new Request('http://localhost:3000/auth/callback?code='+account.id+'&next=https://evil.example'));
   expect(response.headers.get('location')).toBe('http://localhost:3000/?membership=pending');
   expect((await call('/api/auth',undefined,{action:'login',handle:b.handle,password})).data.code).toBe('MEMBERSHIP_PENDING');
   const invalid=await confirm.GET(new Request('http://localhost:3000/auth/confirm?type=recovery&token_hash=bad'));
   expect(invalid.headers.get('location')).toBe('http://localhost:3000/?auth=error');
 });
 it('keeps email lookup server-only and identity RPC scoped to the JWT subject',async()=>{
   const a=users[0];
   await pg.exec('SET ROLE anon');await expect(pg.query("SELECT public.free_time_login_email('alice')")).rejects.toThrow();await pg.exec('RESET ROLE');
   await pg.exec('SET ROLE authenticated');await expect(pg.query("SELECT public.free_time_login_email('alice')")).rejects.toThrow();await pg.exec('RESET ROLE');
   await pg.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[a.uid]);await pg.exec('SET ROLE authenticated');
   expect((await pg.query<{uid:string}>('SELECT public.free_time_identity() AS uid')).rows[0].uid).toBe(a.uid);await pg.exec('RESET ROLE');
   expect((await call('/api/data',a)).data.users.every((u:any)=>u.email===undefined&&u.auth_user_id===undefined)).toBe(true);
 });
 it('supports recovery email, confirmation resend, and recovery password changes via Supabase',async()=>{
   expect((await call('/api/auth',undefined,{action:'forgot',email:'nobody@example.test'})).data.emailSent).toBe(true);
   expect((await call('/api/auth',undefined,{action:'resend',email:'pending@example.test'})).data.emailSent).toBe(true);
   expect(calls.find(c=>c.operation==='resetPasswordForEmail')).toMatchObject({args:{options:{redirectTo:'http://localhost:3000/auth/callback?next=recovery'}}});
   expect((await call('/api/auth',undefined,{action:'reset-password',password,confirmPassword:password})).status).toBe(401);
   const account=[...accounts.values()].find(a=>a.email==='pending@example.test')!;
   const response=await confirm.GET(new Request('http://localhost:3000/auth/confirm?type=recovery&token_hash='+account.id));
   expect(response.headers.get('location')).toBe('http://localhost:3000/?reset-password=1');
   const result=await call('/api/auth',{uid:account.id,handle:'pending',cookie:response.headers.get('set-cookie')!.split(';')[0]},{action:'reset-password',password,confirmPassword:password});
   expect(result.data.reauthenticate).toBe(true);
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
   await database().prepare('UPDATE user_presence SET last_active=? WHERE uid=?').bind(Date.now()-301000,a.uid).run();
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
 it('allows login after approval without opening any email link',async()=>{
   const before=calls.filter(c=>c.operation==='verifyOtp').length;
   const registration=await call('/api/auth',undefined,{action:'register',handle:'no_email',email:'no-email@example.test',password,confirmPassword:password,nickname:'No Email',color:'#2465c4'});
   expect(registration.data).toMatchObject({confirmationRequired:false,approvalRequired:true});
   const account=[...accounts.values()].find(a=>a.email==='no-email@example.test')!;
   expect((await call('/api/auth',undefined,{action:'login',handle:'no_email',password})).data.code).toBe('MEMBERSHIP_PENDING');
   const adminLogin=await call('/api/auth',undefined,{action:'admin-login',handle:'resumetson@gmail.com',password});
   expect(adminLogin.status).toBe(200);
   const operator={uid:'',handle:'site_admin',cookie:adminLogin.cookie.split(';')[0]};
   expect((await call('/api/admin',operator,{action:'approve',uid:account.id})).status).toBe(200);
   expect((await call('/api/auth',undefined,{action:'login',handle:'no_email',password})).status).toBe(200);
   expect(calls.filter(c=>c.operation==='verifyOtp')).toHaveLength(before);
 });
 it('never grants new administrator privileges based on an unverified email or metadata',async()=>{
   const id=randomUUID();
   await pg.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3)',[id,'resumetson@gmail.com',JSON.stringify({handle:'bootstrap_spoof',role:'admin',status:'approved'})]);
   expect((await pg.query('SELECT role,status FROM free_time.memberships WHERE uid=$1',[id])).rows[0]).toEqual({role:'member',status:'pending'});
 });
 it('supports administrator approval, rejection, roles, bans and explicit reapplication',async()=>{
   async function applicant(handle:string,email:string){
    const existing=[...accounts.values()].find(a=>a.email===email);
    if(existing){const signedIn=await call('/api/auth',undefined,{action:'login',handle,password});expect(signedIn.status).toBe(200);return {cookie:signedIn.cookie.split(';')[0],uid:existing.id,handle};}
    const result=await call('/api/auth',undefined,{action:'register',handle,email,password,confirmPassword:password,nickname:handle,color:'#2465c4',role:'admin',status:'approved'});
    expect(result.status,result.data.error).toBe(200);expect(result.data.approvalRequired).toBe(true);
    const account=[...accounts.values()].find(a=>a.email===email)!;
    const verified=await confirm.GET(new Request('http://localhost:3000/auth/confirm?type=signup&token_hash='+account.id));
    return {cookie:verified.headers.get('set-cookie')!.split(';')[0],uid:account.id,handle};
   }
   expect((await call('/api/admin')).status).toBe(403);
   expect((await call('/api/admin',users[1])).status).toBe(403);
   const owner=await applicant('site_admin','resumetson@gmail.com');
   const adminLogin=await call('/api/auth',undefined,{action:'admin-login',handle:'resumetson@gmail.com',password});
   expect(adminLogin.status,adminLogin.data.error).toBe(200);expect(adminLogin.data.role).toBe('admin');
   const review=(body:unknown,actor=owner)=>call('/api/admin',actor,body);
   expect((await review({action:'role',uid:owner.uid,role:'member'})).status).toBe(409);
   expect((await review({action:'ban',uid:owner.uid})).status).toBe(409);
   expect((await call('/api/admin',owner,{action:'approve',uid:users[1].uid},{origin:'https://elsewhere.example'})).status).toBe(403);
   const member=await applicant('applicant','application@example.test');
   expect((await call('/api/auth',undefined,{action:'login',handle:member.handle,password})).data.code).toBe('MEMBERSHIP_PENDING');
   expect((await call('/api/data',member)).status).toBe(401);
   expect((await call('/api/chat',member)).status).toBe(401);
   expect((await room(member,{action:'create',name:'Denied',join_mode:'free'})).status).toBe(401);
   expect((await review({action:'approve',uid:member.uid,actor:owner.uid},member)).status).toBe(403);
   expect((await call('/api/data',users[1])).data.users.some((u:{uid:string})=>u.uid===member.uid)).toBe(false);
   const pending=(await call('/api/admin',owner)).data.members.find((m:{uid:string})=>m.uid===member.uid);
   expect(pending).toMatchObject({status:'pending',role:'member',email:'application@example.test',email_verified:true});
   // A pre-existing applicant who never confirmed their email is activated on approval.
   accounts.get(member.uid)!.email_confirmed_at=null;
   await pg.query('UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1',[member.uid]);
   const approvals=await Promise.all([1,2].map(()=>review({action:'approve',uid:member.uid})));
   expect(approvals.map(r=>r.status).sort()).toEqual([200,409]);
   expect(calls.some(c=>c.operation==='admin.updateUserById')).toBe(true);
   const admitted=await call('/api/auth',undefined,{action:'login',handle:member.handle,password});
   expect(admitted.status).toBe(200);expect(admitted.data.role).toBe('member');
   member.cookie=admitted.cookie.split(';')[0];
   expect((await call('/api/data',member)).status).toBe(200);
   expect((await call('/api/auth',undefined,{action:'admin-login',handle:member.handle,password})).status).toBe(403);
   expect((await review({action:'role',uid:member.uid,role:'admin'})).status).toBe(200);
   expect((await call('/api/admin',member)).status).toBe(200);
   expect((await review({action:'role',uid:member.uid,role:'member'})).status).toBe(200);
   expect((await call('/api/admin',member)).status).toBe(403);
   const rejected=await applicant('rejected','rejected@example.test');
   expect((await review({action:'reject',uid:rejected.uid,reason:'Review declined'})).status).toBe(200);
   expect((await call('/api/auth',undefined,{action:'login',handle:rejected.handle,password})).data.code).toBe('MEMBERSHIP_REJECTED');
   expect((await call('/api/auth',undefined,{action:'reapply',handle:rejected.handle,password})).data.approvalRequired).toBe(true);
   const previousUid=member.uid;
   const previousRoom=(await room(member,{action:'create',name:'Previous private room',join_mode:'approval'})).data.id;
   await call('/api/chat',member,{action:'send',peer:users[1].uid,body:'Private old identity',clientId:randomUUID()});
   expect((await review({action:'ban',uid:member.uid,reason:'Policy violation'})).status).toBe(200);
   expect(accounts.has(previousUid)).toBe(false);
   expect((await pg.query('SELECT auth_user_id FROM free_time.profiles WHERE uid=$1',[previousUid])).rows[0]).toEqual({auth_user_id:null});
   expect((await call('/api/data',member)).status).toBe(401);
   expect((await call('/api/chat',member)).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'login',handle:member.handle,password})).data.code).toBe('MEMBERSHIP_BANNED');
   expect((await call('/api/auth',undefined,{action:'reapply',handle:member.handle,password})).status).toBe(403);
   expect((await call('/api/auth',undefined,{action:'register',handle:'new_handle',email:'APPLICATION@example.test',password,confirmPassword:password,nickname:'new',color:'#2465c4'})).data.code).toBe('MEMBERSHIP_BANNED');
   await expect(pg.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3)',[randomUUID(),'APPLICATION@example.test',JSON.stringify({handle:'direct_bypass',role:'admin'})])).rejects.toThrow('Registration is blocked');
   expect((await call('/api/admin',owner)).data.blocked.some((b:{uid:string})=>b.uid===member.uid)).toBe(true);
   expect((await review({action:'unban',uid:member.uid})).status).toBe(200);
   expect((await pg.query('SELECT * FROM free_time.blocked_emails WHERE uid=$1',[previousUid])).rows).toHaveLength(0);
   expect((await pg.query('SELECT * FROM free_time.memberships WHERE uid=$1',[previousUid])).rows).toHaveLength(0);
   const freshPassword='brand-new-password-for-new-account';
   const application={action:'register',handle:member.handle,email:'APPLICATION@example.test',password:freshPassword,confirmPassword:freshPassword,nickname:'New member',color:'#f07832'};
   const joined=await call('/api/auth',undefined,application);
   expect(joined.status,joined.data.error).toBe(200);expect(joined.data.approvalRequired).toBe(true);
   const fresh=[...accounts.values()].find(a=>a.email==='application@example.test')!;
   expect(fresh.id).not.toBe(previousUid);
   expect((await call('/api/auth',undefined,{action:'login',handle:member.handle,password:freshPassword})).data.code).toBe('MEMBERSHIP_PENDING');
   member.uid=fresh.id;
   expect((await review({action:'approve',uid:member.uid})).status).toBe(200);
   const freshLogin=await call('/api/auth',undefined,{action:'login',handle:member.handle,password:freshPassword});
   expect(freshLogin.status).toBe(200);member.cookie=freshLogin.cookie.split(';')[0];
   expect((await snapshot(member,previousRoom)).status).toBe(403);
   expect((await call('/api/chat?peer='+users[1].uid,member)).data.messages).toEqual([]);
   expect((await call('/api/auth',undefined,{action:'login',handle:member.handle,password})).status).toBe(401);
   // Failed Auth deletion keeps the block intact; unban retries before clearing it.
   const interrupted=await applicant('retry_cleanup','retry-cleanup@example.test');
   await review({action:'approve',uid:interrupted.uid});
   failNextAuthDeletion();
   expect((await review({action:'ban',uid:interrupted.uid})).status).toBe(503);
   expect((await pg.query('SELECT * FROM free_time.blocked_emails WHERE uid=$1',[interrupted.uid])).rows).toHaveLength(1);
   failNextAuthDeletion();
   expect((await review({action:'unban',uid:interrupted.uid})).status).toBe(503);
   expect((await pg.query('SELECT * FROM free_time.blocked_emails WHERE uid=$1',[interrupted.uid])).rows).toHaveLength(1);
   expect((await review({action:'unban',uid:interrupted.uid})).status).toBe(200);
   expect(accounts.has(interrupted.uid)).toBe(false);
   await pg.exec('SET ROLE authenticated');
   await expect(pg.query("UPDATE free_time.memberships SET role='admin'")).rejects.toThrow();
   await expect(pg.query("SELECT free_time.admin_membership_action('x','role','x','admin','')")).rejects.toThrow();
   await pg.exec('RESET ROLE');
   expect((await pg.query('SELECT * FROM free_time.member_audit')).rows.length).toBeGreaterThan(5);
   expect((await review({action:'role',uid:member.uid,role:'admin'})).status).toBe(200);
   const demotions=await Promise.all([owner.uid,member.uid].map(uid=>review({action:'role',uid,role:'member'})));
   expect(demotions.filter(r=>r.status===200)).toHaveLength(1);
   expect((await pg.query("SELECT uid FROM free_time.memberships WHERE status='approved' AND role='admin'")).rows).toHaveLength(1);
 });
 it('withdraws only the authenticated member, deletes Auth and cleans membership atomically',async()=>{
   const administrator=(await pg.query<{auth_user_id:string}>("SELECT p.auth_user_id FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid WHERE m.role='admin' AND m.status='approved'")).rows[0];
   const adminAccount=accounts.get(administrator.auth_user_id)!;
   const adminLogin=await call('/api/auth',undefined,{action:'admin-login',handle:adminAccount.email,password:adminAccount.password});
   const operator={uid:adminAccount.id,handle:'admin',cookie:adminLogin.cookie.split(';')[0]};
   const withdrawal={action:'withdraw',currentPassword:password,confirmation:'회원탈퇴'};
   expect((await call('/api/account',undefined,withdrawal)).status).toBe(401);
   const last=await call('/api/account',operator,{...withdrawal,currentPassword:adminAccount.password});
   expect(last.status).toBe(409);expect(accounts.has(operator.uid)).toBe(true);
   const registration=await call('/api/auth',undefined,{action:'register',handle:'leaving_member',email:'leaving@example.test',password,confirmPassword:password,nickname:'Leaving',color:'#2465c4'});
   expect(registration.status).toBe(200);
   const leavingAccount=[...accounts.values()].find(a=>a.email==='leaving@example.test')!;
   expect((await call('/api/admin',operator,{action:'approve',uid:leavingAccount.id})).status).toBe(200);
   const login=await call('/api/auth',undefined,{action:'login',handle:'leaving_member',password});
   const leaving={uid:leavingAccount.id,handle:'leaving_member',cookie:login.cookie.split(';')[0]};
   expect((await call('/api/account',leaving,withdrawal,{origin:'https://elsewhere.example'})).status).toBe(403);
   expect((await call('/api/account',leaving,{...withdrawal,currentPassword:'incorrect-password'})).status).toBe(401);
   expect((await call('/api/account',leaving,{...withdrawal,confirmation:'wrong'})).status).toBe(400);
   await call('/api/presence',leaving,{visible:true,idleFor:0});
   const ownedRoom=(await room(leaving,{action:'create',name:'Preserved history',join_mode:'approval'})).data.id;
   failNextAuthDeletion();
   expect((await call('/api/account',leaving,withdrawal)).status).toBe(503);
   expect(accounts.has(leaving.uid)).toBe(true);
   expect((await call('/api/data',leaving)).status).toBe(200);
   const result=await call('/api/account',leaving,{...withdrawal,uid:users[1].uid});
   expect(result.status,result.data.error).toBe(200);expect(result.cookie).toContain('Max-Age=0');
   expect(accounts.has(leaving.uid)).toBe(false);expect(accounts.has(users[1].uid)).toBe(true);
   expect((await pg.query('SELECT * FROM free_time.memberships WHERE uid=$1',[leaving.uid])).rows).toHaveLength(0);
   expect((await pg.query('SELECT * FROM free_time.user_presence WHERE uid=$1',[leaving.uid])).rows).toHaveLength(0);
   expect((await pg.query('SELECT * FROM free_time.blocked_emails WHERE uid=$1',[leaving.uid])).rows).toHaveLength(0);
   expect((await pg.query("SELECT * FROM free_time.member_audit WHERE target=$1 AND action='self_withdraw'",[leaving.uid])).rows).toHaveLength(1);
   expect((await call('/api/data',leaving)).status).toBe(401);
   const freshPassword='fresh-password-after-self-withdrawal';
   const fresh=await call('/api/auth',undefined,{action:'register',handle:'leaving_member',email:'leaving@example.test',password:freshPassword,confirmPassword:freshPassword,nickname:'New applicant',color:'#2465c4'});
   expect(fresh.status).toBe(200);
   const freshAccount=[...accounts.values()].find(a=>a.email==='leaving@example.test')!;
   expect(freshAccount.id).not.toBe(leaving.uid);
   expect((await pg.query('SELECT owner FROM free_time.rooms WHERE id=$1',[ownedRoom])).rows[0]).toEqual({owner:leaving.uid});
   await pg.exec('SET ROLE authenticated');
   await expect(pg.query('SELECT free_time.start_self_withdrawal($1,$2)',[freshAccount.id,randomUUID()])).rejects.toThrow();
   await pg.exec('RESET ROLE');
 });
 it('serializes self-withdrawal with administrator demotion and can retry expired attempts',async()=>{
   const admins=(await pg.query<{auth_user_id:string}>("SELECT p.auth_user_id FROM free_time.memberships m JOIN free_time.profiles p ON p.uid=m.uid WHERE m.role='admin' AND m.status='approved'")).rows;
   const adminAccount=accounts.get(admins[0].auth_user_id)!;
   // An expired attempt remains ineligible for normal app access, but can be claimed again.
   const candidate=[...accounts.values()].find(a=>a.email==='leaving@example.test')!;
   await pg.query("UPDATE free_time.memberships SET status='withdrawing',withdrawal_started=$1,withdrawal_token=$2 WHERE uid=$3",[Date.now()-61000,randomUUID(),candidate.id]);
   const resumed=await pg.query<{result:{ok:boolean}}> ('SELECT free_time.start_self_withdrawal($1,$2) AS result',[candidate.id,randomUUID()]);
   expect(resumed.rows[0].result.ok).toBe(true);
   const duplicate=await pg.query<{result:{status:number}}> ('SELECT free_time.start_self_withdrawal($1,$2) AS result',[candidate.id,randomUUID()]);
   expect(duplicate.rows[0].result.status).toBe(409);
   const resumeLogin=await call('/api/auth',undefined,{action:'login',handle:'leaving_member',password:candidate.password});
   expect(resumeLogin.data.code).toBe('MEMBERSHIP_WITHDRAWING');
   expect(resumeLogin.cookie).toContain('sb-test-auth-token=');
   await pg.query("UPDATE free_time.memberships SET status='approved',role='admin',withdrawal_started=NULL,withdrawal_token=NULL WHERE uid=$1",[candidate.id]);
   const decisions=await Promise.all([
    database().prepare('SELECT free_time.start_self_withdrawal(?,?) AS result').bind(candidate.id,randomUUID()).first<{result:{ok?:boolean}}>(),
    database().prepare('SELECT free_time.admin_membership_action(?,?,?,?,?) AS result').bind(adminAccount.id,'role',adminAccount.id,'member','').first<{result:{ok?:boolean}}>(),
   ]);
   expect(decisions.filter(d=>d?.result.ok)).toHaveLength(1);
   expect((await pg.query("SELECT uid FROM free_time.memberships WHERE role='admin' AND status='approved'")).rows).toHaveLength(1);
 });
 it('delegates password changes and global sign-out to Supabase',async()=>{
   const a=users[0],nextPassword=randomBytes(20).toString('hex');
   const other=await call('/api/auth',undefined,{action:'login',handle:a.handle,password});
   const changed=await call('/api/auth',a,{action:'password',currentPassword:password,password:nextPassword,confirmPassword:nextPassword});
   expect(changed.status).toBe(200);
   expect((await call('/api/data',a)).status).toBe(401);
   expect((await call('/api/data',{...a,cookie:other.cookie.split(';')[0]})).status).toBe(401);
   expect(changed.data.reauthenticate).toBe(true);
   expect(calls.some(c=>c.operation==='updateUser')).toBe(true);
   const fresh=await call('/api/auth',undefined,{action:'login',handle:a.handle,password:nextPassword});
   const current={...a,cookie:fresh.cookie.split(';')[0]};
   expect((await call('/api/data',current)).status).toBe(200);
   expect((await call('/api/auth',current,{action:'logout'})).status).toBe(200);
   expect((await call('/api/data',current)).status).toBe(401);
   expect((await call('/api/auth',undefined,{action:'login',handle:a.handle,password:nextPassword})).status).toBe(200);
 });
});
