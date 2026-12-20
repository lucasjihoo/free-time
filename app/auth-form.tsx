'use client';
import {useState,type FormEvent} from 'react';
import {KeyRound,UserPlus} from 'lucide-react';

export default function AuthForm({initialMode='login',onDone}:{initialMode?:string;onDone:(message:string)=>Promise<void>}){
 const stateMessages:Record<string,string>={pending:'이메일 인증을 완료했습니다. 관리자 승인이 필요합니다.',rejected:'관리자가 가입신청을 거부했습니다.',banned:'강제탈퇴된 계정입니다. 관리자에게 강퇴명단 해제를 요청해주세요.',withdrawn:'강퇴명단에서 해제되었습니다. 다시 가입신청해주세요.'};
 const [mode,setMode]=useState(initialMode==='auth-error'?'resend':stateMessages[initialMode]?'login':initialMode),[busy,setBusy]=useState(false),[error,setError]=useState(initialMode==='auth-error'?'인증 링크가 만료되었거나 올바르지 않습니다. 인증 메일 또는 비밀번호 재설정 메일을 다시 요청해주세요.':''),[info,setInfo]=useState(stateMessages[initialMode]||'');
 const emailOnly=mode==='forgot'||mode==='resend',changing=mode==='password'||mode==='reset-password';
 const loginLike=['login','admin-login','reapply'].includes(mode);
 function change(next:string){setMode(next);setError('');setInfo('');}
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');setInfo('');
  try{
   const values=Object.fromEntries(new FormData(e.currentTarget));
   const r=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,action:mode})});
   const d=await r.json() as {error?:string;message?:string;confirmationRequired?:boolean;approvalRequired?:boolean;emailSent?:boolean};if(!r.ok)throw Error(d.error||'요청을 처리하지 못했습니다.');
   if(d.confirmationRequired||d.emailSent||d.approvalRequired){setInfo(d.message||'이메일을 확인해주세요.');return;}
   if(mode==='admin-login'){window.location.assign('/admin');return;}
   await onDone(d.message||'로그인했습니다.');
  }catch(e){setError(e instanceof Error?e.message:'다시 시도해주세요.');}finally{setBusy(false);}
 }
 return <form onSubmit={submit} key={mode}>
  <div className="modal-icon">{mode==='register'?<UserPlus/>:<KeyRound/>}</div>
  <h2>{mode==='register'?'자유시간 가입신청':mode==='admin-login'?'관리자 로그인':mode==='reapply'?'다시 가입신청':changing?'새 비밀번호 설정':mode==='forgot'?'비밀번호를 잊으셨나요?':mode==='resend'?'인증 메일 다시 받기':'다시 만나 반가워요'}</h2>
  <p>{mode==='register'?'이메일 인증과 관리자 승인을 마치면 이용할 수 있어요.':mode==='admin-login'?'관리자 이메일 또는 아이디로 로그인해주세요.':mode==='reapply'?'기존 아이디와 비밀번호로 다시 신청해요. 관리자 승인이 필요합니다.':emailOnly?'가입신청에 사용한 이메일로 링크를 보내드려요.':changing?'10~128자의 새 비밀번호를 입력해주세요.':'자유시간 아이디와 비밀번호로 로그인해주세요.'}</p>
  {(loginLike||mode==='register')&&<label>{mode==='admin-login'?'이메일 또는 아이디':'아이디'}<input name="handle" required pattern={mode==='admin-login'?undefined:'[a-zA-Z0-9_]{3,20}'} minLength={3} maxLength={mode==='admin-login'?254:20} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder={mode==='admin-login'?'이메일 또는 아이디':'영문·숫자·밑줄 3~20자'}/></label>}
  {(mode==='register'||emailOnly)&&<label>이메일<input name="email" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com"/><small>본인 확인과 비밀번호 재설정에 사용하며 다른 회원에게 공개하지 않아요.</small></label>}
  {mode==='register'&&<><label>닉네임<input name="nickname" required maxLength={20} autoComplete="nickname" placeholder="어떻게 불러드릴까요?"/></label><label>나만의 색상<input name="color" type="color" defaultValue="#3478cb" className="signup-color"/></label></>}
  {mode==='password'&&<label>현재 비밀번호<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password"/></label>}
  {!emailOnly&&<label>{changing?'새 비밀번호':'비밀번호'}<input name="password" type="password" required minLength={loginLike?1:10} maxLength={128} autoComplete={loginLike?'current-password':'new-password'}/>{!loginLike&&<small>10~128자로 입력해주세요.</small>}</label>}
  {!emailOnly&&!loginLike&&<label>비밀번호 확인<input name="confirmPassword" type="password" required minLength={10} maxLength={128} autoComplete="new-password"/></label>}
  {error&&<div className="error" role="alert">{error}</div>}
  {info&&<p role="status">{info}</p>}
  <button className="primary full" disabled={busy}>{busy?'처리 중…':emailOnly?'이메일 보내기':['register','reapply'].includes(mode)?'가입신청하기':changing?'비밀번호 변경하기':mode==='admin-login'?'관리자 로그인':'로그인'}</button>
  {!changing&&<div className="auth-switch"><button type="button" disabled={busy} onClick={()=>change(mode==='login'?'register':'login')}>{mode==='login'?'아직 계정이 없나요? 가입신청':'일반 로그인으로 돌아가기'}</button><button type="button" disabled={busy} onClick={()=>change('reapply')}>신청 거부·강퇴명단 해제 후 다시 신청</button></div>}
  {!changing&&<div className="auth-switch"><button type="button" disabled={busy} onClick={()=>change('forgot')}>비밀번호 찾기</button><button type="button" disabled={busy} onClick={()=>change('resend')}>인증 메일 다시 받기</button></div>}
 </form>;
}
