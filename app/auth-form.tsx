'use client';
import {useState,type FormEvent} from 'react';
import {KeyRound,UserPlus} from 'lucide-react';

export default function AuthForm({initialMode='login',onDone}:{initialMode?:string;onDone:(message:string)=>Promise<void>}){
 const [mode,setMode]=useState(initialMode==='auth-error'?'resend':initialMode),[busy,setBusy]=useState(false),[error,setError]=useState(initialMode==='auth-error'?'인증 링크가 만료되었거나 올바르지 않습니다. 가입 인증 메일 또는 비밀번호 재설정 메일을 다시 요청해주세요.':''),[info,setInfo]=useState('');
 const emailOnly=mode==='forgot'||mode==='resend',changing=mode==='password'||mode==='reset-password';
 function change(next:string){setMode(next);setError('');setInfo('');}
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');setInfo('');
  try{
   const values=Object.fromEntries(new FormData(e.currentTarget));
   const r=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,action:mode})});
   const d=await r.json() as {error?:string;message?:string;confirmationRequired?:boolean;emailSent?:boolean};if(!r.ok)throw Error(d.error||'요청을 처리하지 못했습니다.');
   if(d.confirmationRequired||d.emailSent){setInfo(d.message||'이메일을 확인해주세요.');return;}
   await onDone(d.message||'로그인했습니다.');
  }catch(e){setError(e instanceof Error?e.message:'다시 시도해주세요.');}finally{setBusy(false);}
 }
 return <form onSubmit={submit} key={mode}>
  <div className="modal-icon">{mode==='register'?<UserPlus/>:<KeyRound/>}</div>
  <h2>{mode==='register'?'자유시간에 오신 걸 환영해요':changing?'새 비밀번호 설정':mode==='forgot'?'비밀번호를 잊으셨나요?':mode==='resend'?'가입 인증 메일 다시 받기':'다시 만나 반가워요'}</h2>
  <p>{mode==='register'?'이메일로 가입하고, 아이디로 로그인해요.':emailOnly?'가입할 때 입력한 이메일로 링크를 보내드려요.':changing?'10~128자의 새 비밀번호를 입력해주세요.':'자유시간 아이디와 비밀번호로 로그인해주세요.'}</p>
  {['login','register'].includes(mode)&&<label>아이디<input name="handle" required pattern="[a-zA-Z0-9_]{3,20}" minLength={3} maxLength={20} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="영문·숫자·밑줄 3~20자"/></label>}
  {(mode==='register'||emailOnly)&&<label>이메일<input name="email" type="email" required maxLength={254} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com"/><small>본인 확인과 비밀번호 재설정에 사용하며 다른 회원에게 공개하지 않아요.</small></label>}
  {mode==='register'&&<><label>닉네임<input name="nickname" required maxLength={20} autoComplete="nickname" placeholder="어떻게 불러드릴까요?"/></label><label>나만의 색상<input name="color" type="color" defaultValue="#3478cb" className="signup-color"/></label></>}
  {mode==='password'&&<label>현재 비밀번호<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password"/></label>}
  {!emailOnly&&<label>{changing?'새 비밀번호':'비밀번호'}<input name="password" type="password" required minLength={mode==='login'?1:10} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'}/>{mode!=='login'&&<small>10~128자로 입력해주세요.</small>}</label>}
  {!emailOnly&&mode!=='login'&&<label>비밀번호 확인<input name="confirmPassword" type="password" required minLength={10} maxLength={128} autoComplete="new-password"/></label>}
  {error&&<div className="error" role="alert">{error}</div>}
  {info&&<p role="status">{info}</p>}
  <button className="primary full" disabled={busy}>{busy?'처리 중…':emailOnly?'이메일 보내기':mode==='register'?'이메일로 가입하기':changing?'비밀번호 변경하기':'로그인'}</button>
  {!changing&&<div className="auth-switch"><button type="button" disabled={busy} onClick={()=>change(mode==='login'?'register':'login')}>{mode==='login'?'아직 계정이 없나요? 회원가입':'로그인으로 돌아가기'}</button></div>}
  {!changing&&<div className="auth-switch"><button type="button" disabled={busy} onClick={()=>change('forgot')}>비밀번호 찾기</button><button type="button" disabled={busy} onClick={()=>change('resend')}>인증 메일 다시 받기</button></div>}
 </form>;
}
