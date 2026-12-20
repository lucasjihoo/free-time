'use client';
import {useState,type FormEvent} from 'react';
import {KeyRound,UserPlus} from 'lucide-react';

export default function AuthForm({initialMode='login',onDone}:{initialMode?:string;onDone:(message:string)=>Promise<void>}){
 const [mode,setMode]=useState(initialMode),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();setBusy(true);setError('');
  try{
   const values=Object.fromEntries(new FormData(e.currentTarget));
   const r=await fetch('/api/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,action:mode})});
   const d=await r.json() as {error?:string};if(!r.ok)throw Error(d.error);
   await onDone(mode==='password'?'비밀번호를 변경했어요. 다른 기기에서는 다시 로그인해주세요.':mode==='register'?'가입을 환영해요! 나만의 하루를 채워보세요.':'로그인했어요.');
  }catch(e){setError(e instanceof Error?e.message:'다시 시도해주세요.');}finally{setBusy(false);}
 }
 return <form onSubmit={submit} key={mode}>
  <div className="modal-icon">{mode==='register'?<UserPlus/>:<KeyRound/>}</div>
  <h2>{mode==='register'?'자유시간에 오신 걸 환영해요':mode==='password'?'비밀번호 변경':'다시 만나 반가워요'}</h2>
  <p>{mode==='register'?'나만의 아이디로 함께할 시간을 만들어보세요.':mode==='password'?'현재 비밀번호를 확인한 뒤 새 비밀번호를 설정해요.':'자유시간 아이디와 비밀번호로 로그인해주세요.'}</p>
  {['login','register'].includes(mode)&&<label>아이디<input name="handle" required pattern="[a-zA-Z0-9_]{3,20}" minLength={3} maxLength={20} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="영문·숫자·밑줄 3~20자"/></label>}
  {mode==='register'&&<><label>닉네임<input name="nickname" required maxLength={20} autoComplete="nickname" placeholder="어떻게 불러드릴까요?"/></label><label>나만의 색상<input name="color" type="color" defaultValue="#3478cb" className="signup-color"/></label></>}
  {mode==='password'&&<label>현재 비밀번호<input name="currentPassword" type="password" required maxLength={72} autoComplete="current-password"/></label>}
  <label>{mode==='password'?'새 비밀번호':'비밀번호'}<input name="password" type="password" required minLength={mode==='login'?1:10} maxLength={72} autoComplete={mode==='login'?'current-password':'new-password'}/>{mode!=='login'&&<small>10자 이상 · 영문 기준 최대 72자 (한글은 1자당 3바이트)</small>}</label>
  {mode!=='login'&&<label>비밀번호 확인<input name="confirmPassword" type="password" required minLength={10} maxLength={72} autoComplete="new-password"/></label>}
  {error&&<div className="error" role="alert">{error}</div>}
  <button className="primary full" disabled={busy}>{busy?'처리 중…':mode==='register'?'가입하고 시작하기':mode==='password'?'비밀번호 변경하기':'로그인'}</button>
  {['login','register'].includes(mode)&&<div className="auth-switch"><button type="button" disabled={busy} onClick={()=>{setMode(mode==='login'?'register':'login');setError('');}}>{mode==='login'?'아직 계정이 없나요? 회원가입':'이미 계정이 있나요? 로그인'}</button></div>}
 </form>;
}
