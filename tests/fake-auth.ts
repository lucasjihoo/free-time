// Supabase network boundary only. App SQL and profile triggers run in PostgreSQL.
import {randomUUID} from 'node:crypto';
import {testPool} from './postgres';
type Account={id:string;email:string;email_confirmed_at:string|null;password:string};
type Cookies={getAll:()=>{name:string;value:string}[];setAll:(cookies:{name:string;value:string;options:Record<string,unknown>}[])=>void};
export const accounts=new Map<string,Account>(),sessions=new Map<string,string>();
export const calls:{operation:string;args:unknown}[]=[];
export let refreshNext=false;
export const requestRefresh=()=>{refreshNext=true;};
let failDeletion=false;
export const failNextAuthDeletion=()=>{failDeletion=true;};
export function fakeClient(cookies?:Cookies){
 let token=cookies?.getAll().find(c=>c.name==='sb-test-auth-token')?.value||'';
 const user=()=>accounts.get(sessions.get(token)||'');
 const issue=(id:string)=>{token=randomUUID();sessions.set(token,id);cookies?.setAll([{name:'sb-test-auth-token',value:token,options:{httpOnly:true,sameSite:'lax',path:'/'}}]);};
 const error=(code:string,status=400)=>({data:{user:null,session:null},error:{code,status}});
 return {
  async rpc(name:string,args?:{requested_handle:string}){
   if(name==='free_time_login_email')return {data:(await testPool.query('SELECT u.email FROM free_time.profiles p JOIN auth.users u ON p.auth_user_id=u.id WHERE p.handle=lower($1)',[args?.requested_handle])).rows[0]?.email||null,error:null};
   return {data:(await testPool.query('SELECT uid FROM free_time.profiles WHERE auth_user_id=$1',[user()?.id||null])).rows[0]?.uid||null,error:null};
  },
  auth:{
   admin:{async deleteUser(id:string){calls.push({operation:'admin.deleteUser',args:{id}});if(failDeletion){failDeletion=false;return error('unexpected_failure',500);}const a=accounts.get(id);if(!a)return error('user_not_found',404);await testPool.query('DELETE FROM auth.users WHERE id=$1',[id]);accounts.delete(id);for(const [key,value] of sessions)if(value===id)sessions.delete(key);return {data:{user:a},error:null};},async updateUserById(id:string,args:{email_confirm:boolean}){calls.push({operation:'admin.updateUserById',args:{id,...args}});const a=accounts.get(id);if(!a)return error('user_not_found',404);if(args.email_confirm){a.email_confirmed_at=new Date().toISOString();await testPool.query('UPDATE auth.users SET email_confirmed_at=$1 WHERE id=$2',[a.email_confirmed_at,id]);}return {data:{user:a},error:null};}},
   async signUp(args:{email:string;password:string;options:{data:unknown}}){
    calls.push({operation:'signUp',args});const id=randomUUID();
    if([...accounts.values()].some(a=>a.email===args.email))return error('user_already_exists');
    try{await testPool.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3)',[id,args.email,JSON.stringify(args.options.data)]);}catch{return error('unexpected_failure',500);}
    const a={id,email:args.email,password:args.password,email_confirmed_at:new Date().toISOString()};accounts.set(id,a);await testPool.query('UPDATE auth.users SET email_confirmed_at=$1 WHERE id=$2',[a.email_confirmed_at,id]);issue(id);
    return {data:{user:a,session:{access_token:token}},error:null};
   },
   async signInWithPassword(args:{email:string;password:string}){
    calls.push({operation:'signInWithPassword',args});
    const a=[...accounts.values()].find(a=>a.email===args.email&&a.password===args.password);
    if(!a)return error('invalid_credentials');if(!a.email_confirmed_at)return error('email_not_confirmed');
    issue(a.id);return {data:{user:a,session:{access_token:token}},error:null};
   },
   async getUser(){const a=user();if(a&&refreshNext){refreshNext=false;issue(a.id);}return {data:{user:a||null},error:a?null:{code:'session_not_found',status:401}};},
   async signOut({scope}:{scope:string}){calls.push({operation:'signOut',args:{scope}});const a=user();if(scope==='global'&&a)for(const [key,id] of sessions)if(id===a.id)sessions.delete(key);sessions.delete(token);cookies?.setAll([{name:'sb-test-auth-token',value:'',options:{maxAge:0,path:'/',httpOnly:true,sameSite:'lax'}}]);return {error:null};},
   async updateUser(args:{password:string}){calls.push({operation:'updateUser',args});const a=user();if(!a)return error('session_not_found',401);a.password=args.password;return {data:{user:a},error:null};},
   async resetPasswordForEmail(email:string,options:unknown){calls.push({operation:'resetPasswordForEmail',args:{email,options}});return {error:null};},
   async resend(args:unknown){calls.push({operation:'resend',args});return {error:null};},
   async verifyOtp(args:{token_hash:string;type:string}){calls.push({operation:'verifyOtp',args});const a=accounts.get(args.token_hash);if(!a)return error('otp_expired');a.email_confirmed_at=new Date().toISOString();await testPool.query('UPDATE auth.users SET email_confirmed_at=$1 WHERE id=$2',[a.email_confirmed_at,a.id]);issue(a.id);return {data:{user:a},error:null};},
   async exchangeCodeForSession(code:string){calls.push({operation:'exchangeCodeForSession',args:code});const a=accounts.get(code);if(!a)return error('flow_state_not_found');a.email_confirmed_at=new Date().toISOString();await testPool.query('UPDATE auth.users SET email_confirmed_at=$1 WHERE id=$2',[a.email_confirmed_at,a.id]);issue(a.id);return {data:{user:a},error:null};},
  },
 };
}
