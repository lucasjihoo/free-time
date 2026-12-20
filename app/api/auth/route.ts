import {sameOrigin} from '../../auth-server';
import {authContext,currentAuthUser,anonymousAuthClient,withAuthCookies,reportAuthError} from '../../../lib/server/supabase-auth';
import {supabaseAdmin} from '../../../lib/server/supabase-admin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status});
const emailOK=(email:unknown):email is string=>typeof email==='string'&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const passwordOK=(password:unknown):password is string=>typeof password==='string'&&password.length>=10&&password.length<=128;
function failure(operation:string,error:{code?:string;status?:number;name?:string}){
 reportAuthError(operation,error);
 if(error.status===429)return reply({error:'요청이 너무 많습니다. 잠시 후 다시 시도해주세요.'},429);
 if(error.code==='email_not_confirmed')return reply({error:'이메일 인증을 완료한 후 로그인해주세요.'},403);
 if(operation==='login'||operation==='password-check')return reply({error:'아이디 또는 비밀번호가 올바르지 않습니다.'},401);
 if(error.code==='weak_password')return reply({error:'더 강한 비밀번호를 입력해주세요.'},400);
 if(error.code==='user_already_exists')return reply({error:'이미 가입한 이메일입니다. 로그인하거나 비밀번호를 재설정해주세요.'},409);
 if(error.code==='unexpected_failure')return reply({error:'가입 정보를 저장하지 못했습니다. 아이디 중복 또는 서버 설정을 확인해주세요.'},500);
 return reply({error:'인증 요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.'},error.status&&error.status<500?400:503);
}
export async function GET(req:Request){return withAuthCookies(req,async()=>{const user=await currentAuthUser(req);return reply({signedIn:!!user?.email_confirmed_at});});}
export async function POST(req:Request){return withAuthCookies(req,async()=>{
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 if(!req.headers.get('content-type')?.includes('application/json'))return reply({error:'잘못된 요청입니다.'},415);
 const raw=await req.text();if(raw.length>4096)return reply({error:'입력 내용이 너무 깁니다.'},413);
 let b:Record<string,unknown>;try{b=JSON.parse(raw);if(!b||typeof b!=='object')throw Error();}catch{return reply({error:'잘못된 요청입니다.'},400);}
 if(!['register','login','logout','password','forgot','reset-password','resend'].includes(String(b.action)))return reply({error:'잘못된 요청입니다.'},400);
 const client=authContext(req).client,origin=new URL(req.url).origin;
 if(b.action==='logout'){
  const {error}=await client.auth.signOut({scope:'global'});if(error)return failure('logout',error);
  return reply({ok:true});
 }
 if(b.action==='register'){
  const handle=typeof b.handle==='string'?b.handle.trim().toLowerCase():'';
  if(!/^[a-z0-9_]{3,20}$/.test(handle)||typeof b.nickname!=='string'||!b.nickname.trim()||b.nickname.length>20||typeof b.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(b.color))return reply({error:'아이디, 닉네임과 색상을 확인해주세요.'},400);
  if(!emailOK(b.email))return reply({error:'인증 메일을 받을 이메일 주소를 입력해주세요.'},400);
  if(!passwordOK(b.password)||b.password!==b.confirmPassword)return reply({error:'비밀번호는 10~128자로 입력하고 확인란과 일치해야 합니다.'},400);
  const {data,error}=await client.auth.signUp({email:b.email.trim().toLowerCase(),password:b.password,options:{data:{handle,nickname:b.nickname.trim(),color:b.color},emailRedirectTo:origin+'/auth/callback'}});
  if(error)return failure('register',error);
  return reply({ok:true,confirmationRequired:!data.session,message:data.session?'가입을 환영합니다.':'가입을 요청한 브라우저에서 이메일의 인증 링크를 열어주세요. 이미 가입한 이메일이라면 로그인해주세요.'});
 }
 if(b.action==='login'){
  const handle=typeof b.handle==='string'?b.handle.trim().toLowerCase():'';
  if(!/^[a-z0-9_]{3,20}$/.test(handle)||typeof b.password!=='string'||!b.password||b.password.length>128)return reply({error:'아이디와 비밀번호를 확인해주세요.'},400);
  const lookup=await supabaseAdmin().rpc('free_time_login_email',{requested_handle:handle});
  if(lookup.error)throw lookup.error;
  // Always make an Auth request. Neither response reveals the mapped email.
  const email=typeof lookup.data==='string'?lookup.data:'unknown-user@invalid.example';
  const {error}=await client.auth.signInWithPassword({email,password:b.password});
  if(error)return failure('login',error);
  return reply({ok:true});
 }
 if(b.action==='forgot'||b.action==='resend'){
  if(!emailOK(b.email))return reply({error:'가입한 이메일 주소를 입력해주세요.'},400);
  const email=b.email.trim().toLowerCase();
  const result=b.action==='forgot'?await client.auth.resetPasswordForEmail(email,{redirectTo:origin+'/auth/callback?next=recovery'}):await client.auth.resend({type:'signup',email,options:{emailRedirectTo:origin+'/auth/callback'}});
  if(result.error){reportAuthError(String(b.action),result.error);if(!result.error.status||result.error.status===429||result.error.status>=500)return failure(String(b.action),result.error);}
  return reply({ok:true,emailSent:true,message:'가입 정보가 일치하면 이메일로 링크를 보냈습니다. 받은편지함과 스팸함을 확인하고, 요청한 브라우저에서 링크를 열어주세요.'});
 }
 const user=await currentAuthUser(req);if(!user?.email||!user.email_confirmed_at)return reply({error:'먼저 로그인하거나 이메일의 비밀번호 재설정 링크를 열어주세요.'},401);
 if(!passwordOK(b.password)||b.password!==b.confirmPassword)return reply({error:'새 비밀번호는 10~128자로 입력하고 확인란과 일치해야 합니다.'},400);
 if(b.action==='password'){
  if(typeof b.currentPassword!=='string'||!b.currentPassword||b.currentPassword.length>128)return reply({error:'현재 비밀번호를 입력해주세요.'},400);
  const verifier=anonymousAuthClient();
  const check=await verifier.auth.signInWithPassword({email:user.email,password:b.currentPassword});
  if(check.error)return failure('password-check',check.error);
  try{if(check.data.user?.id!==user.id)return reply({error:'현재 비밀번호를 확인해주세요.'},401);}finally{await verifier.auth.signOut({scope:'local'});}
 }
 const {error}=await client.auth.updateUser({password:b.password});if(error)return failure('password',error);
 await client.auth.signOut({scope:'global'});
 return reply({ok:true,reauthenticate:true,message:'비밀번호를 변경했습니다. 새 비밀번호로 다시 로그인해주세요.'});
});}
