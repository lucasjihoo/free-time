import {database,sameOrigin} from '../../auth-server';
import {authContext,currentAuthUser,anonymousAuthClient,withAuthCookies,reportAuthError} from '../../../lib/server/supabase-auth';
import {supabaseAdmin} from '../../../lib/server/supabase-admin';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status});
export async function POST(req:Request){return withAuthCookies(req,async()=>{
 if(!sameOrigin(req))return reply({error:'허용되지 않은 요청입니다.'},403);
 if(!req.headers.get('content-type')?.includes('application/json'))return reply({error:'잘못된 요청입니다.'},415);
 const user=await currentAuthUser(req);if(!user?.email)return reply({error:'로그인이 필요합니다.'},401);
 const raw=await req.text();if(raw.length>4096)return reply({error:'입력 내용이 너무 깁니다.'},413);
 let b:Record<string,unknown>;try{b=JSON.parse(raw);if(!b||typeof b!=='object')throw Error();}catch{return reply({error:'잘못된 요청입니다.'},400);}
 if(b.action!=='withdraw'||b.confirmation!=='회원탈퇴')return reply({error:'확인란에 회원탈퇴를 입력해주세요.'},400);
 if(typeof b.currentPassword!=='string'||!b.currentPassword||b.currentPassword.length>128)return reply({error:'현재 비밀번호를 입력해주세요.'},400);
 const verifier=anonymousAuthClient();
 const checked=await verifier.auth.signInWithPassword({email:user.email,password:b.currentPassword});
 if(checked.error){
  if(checked.error.status===429)return reply({error:'요청이 너무 많습니다. 잠시 후 다시 시도해주세요.'},429);
  if(checked.error.status&&checked.error.status>=500)throw checked.error;
  return reply({error:'현재 비밀번호가 올바르지 않습니다.'},401);
 }
 try{if(checked.data.user?.id!==user.id)return reply({error:'본인 계정을 확인할 수 없습니다.'},403);}finally{await verifier.auth.signOut({scope:'local'});}
 const token=crypto.randomUUID();
 const started=await database().prepare('SELECT free_time.start_self_withdrawal(?,?) AS result').bind(user.id,token).first<{result:{ok?:boolean;uid?:string;error?:string;status?:number}}>();
 if(!started?.result.ok)return reply(started?.result||{error:'탈퇴 요청을 처리하지 못했습니다.'},started?.result.status||503);
 const uid=started.result.uid!;
 const {error}=await supabaseAdmin().auth.admin.deleteUser(user.id);
 if(error&&error.code!=='user_not_found'&&error.status!==404){
  reportAuthError('self-withdraw',error);
  if(!error.status||error.name==='AuthRetryableFetchError')return reply({error:'탈퇴 처리 결과를 확인하지 못했습니다. 1분 후 다시 시도해주세요. 다시 로그인하면 탈퇴 화면으로 이동합니다.'},503);
  // Restore only this attempt. A stale response must not cancel a newer retry.
  const restored=await database().prepare("UPDATE memberships SET status='approved',withdrawal_token=NULL,withdrawal_started=NULL WHERE uid=? AND status='withdrawing' AND withdrawal_token=? RETURNING uid").bind(uid,token).first();
  const exists=await database().prepare('SELECT 1 FROM profiles WHERE uid=? AND auth_user_id=?').bind(uid,user.id).first();
  if(restored||exists)return reply({error:'인증 계정을 삭제하지 못했습니다. 잠시 후 다시 시도해주세요.'},503);
 }
 // Auth has deleted every server-side session. Clear this browser's cookies too.
 const signedOut=await authContext(req).client.auth.signOut({scope:'local'});
 if(signedOut.error)reportAuthError('withdraw-signout',signedOut.error);
 return reply({ok:true,message:'회원탈퇴가 완료되었습니다.'});
});}
