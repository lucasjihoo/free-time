'use client';
import {useState,type FormEvent} from 'react';
export default function WithdrawForm({onCancel,onBusyChange}:{onCancel:()=>void;onBusyChange:(busy:boolean)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);onBusyChange(true);setError('');try{
  const values=Object.fromEntries(new FormData(e.currentTarget));
  const r=await fetch('/api/account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,action:'withdraw'})});
  const d=await r.json();if(!r.ok)throw Error(d.error||'탈퇴하지 못했습니다.');
  window.location.replace('/?account=withdrawn');
 }catch(e){setError(e instanceof Error?e.message:'다시 시도해주세요.');setBusy(false);onBusyChange(false);}}
 return <form onSubmit={submit} className="withdraw-form"><h2>회원탈퇴</h2><p>탈퇴하면 로그인 계정이 삭제되고 모든 기기에서 이 계정을 이용할 수 없게 됩니다.</p><div className="withdraw-notice">작성한 일정·편지·채팅은 기존 참여자의 기록으로 남습니다. 다시 가입해도 이전 계정의 개인 기록과 권한은 복구되지 않습니다.</div><label>현재 비밀번호<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password" disabled={busy}/></label><label>확인란에 ‘회원탈퇴’를 입력해주세요<input name="confirmation" required pattern="회원탈퇴" autoComplete="off" placeholder="회원탈퇴" disabled={busy}/></label>{error&&<p className="error" role="alert">{error}</p>}<div className="form-actions"><button type="button" className="outline" disabled={busy} onClick={onCancel}>취소</button><button type="submit" className="primary withdraw-submit" disabled={busy}>{busy?'탈퇴 처리 중…':'회원탈퇴하기'}</button></div></form>;
}
