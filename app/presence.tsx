'use client';
import {useEffect} from 'react';
export type Presence='online'|'idle'|'offline';
export const presenceLabel=(status?:Presence)=>status==='online'?'온라인':status==='idle'?'자리 비움':'오프라인';
export function PresenceDot({status='offline'}:{status?:Presence}){return <span role="img" aria-label={presenceLabel(status)} title={presenceLabel(status)} className={'presence-dot '+status}/>;}
export function usePresence(uid:string,onFirstBeat:()=>void){
 useEffect(()=>{
  if(!uid)return;
  let lastActivity=Date.now(),lastSent=0,inFlight=false,stopped=false,first=true;
  async function beat(){
   if(stopped||inFlight||!navigator.onLine)return;
   inFlight=true;lastSent=Date.now();
   try{const r=await fetch('/api/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visible:document.visibilityState==='visible',idleFor:Date.now()-lastActivity})});if(r.status===401){stopped=true;onFirstBeat();}else if(r.ok&&first&&!stopped){first=false;onFirstBeat();}}catch{/* The server expires missed heartbeats automatically. */}finally{inFlight=false;}
  }
  function activity(){if(document.visibilityState!=='visible')return;const wasIdle=Date.now()-lastActivity>=300000;lastActivity=Date.now();if(wasIdle&&Date.now()-lastSent>1000)void beat();}
  function visibility(){if(document.visibilityState==='visible')lastActivity=Date.now();void beat();}
  const events=['pointermove','pointerdown','keydown','scroll','touchstart'];
  events.forEach(name=>window.addEventListener(name,activity,{passive:true}));
  document.addEventListener('visibilitychange',visibility);window.addEventListener('online',visibility);
  void beat();const timer=setInterval(beat,30000);
  return()=>{stopped=true;clearInterval(timer);events.forEach(name=>window.removeEventListener(name,activity));document.removeEventListener('visibilitychange',visibility);window.removeEventListener('online',visibility);};
 },[uid]);
}
