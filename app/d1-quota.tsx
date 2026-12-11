'use client';
import {useState,useEffect} from 'react';
import {apiFetch} from './session-client';
export default function D1Quota(){
 const [data,set]=useState<{reads?:number;missing?:boolean;at?:number;day?:string}>({});
 useEffect(()=>{
  let active=true;
  async function load(){
   if(document.hidden)return;
   try{const r=await apiFetch('/api/d1-quota');const v=await r.json();if(active)set(v||{});}
   catch{if(active)set({});}
  }
  load();
  const id=setInterval(load,300000);
  document.addEventListener('visibilitychange',load);
  return ()=>{active=false;clearInterval(id);document.removeEventListener('visibilitychange',load);};
 },[]);
 const n=data.day===new Date().toISOString().slice(0,10)?data.reads:undefined;
 const limit=5000000, warn=n!==undefined&&n>=4000000;
 return <aside role={warn?'alert':'status'} style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:12,padding:'12px 16px',margin:'12px 0',borderRadius:12,background:'#101b29',fontSize:13,color:warn?'#ffbd60':'#cceaff'}}>
 <strong>D1 · Дневни четения</strong>
 {n===undefined?<span>{data.missing?'За статистика добави D1_ANALYTICS_TOKEN в Cloudflare Workers.':'Няма актуални данни'}</span>:<>
 <progress aria-label="Използван дневен лимит" max={limit} value={Math.min(limit,n)} style={{accentColor:warn?'#ffad42':'#21cec2'}}/>
 <b>{Math.floor(n/5000)/10}% {warn&&(n>=limit?'· Изчерпан лимит':'· Достигнати 80%')}</b>
 <span>Остават {Math.max(0,limit-n).toLocaleString('bg-BG')} от 5 000 000</span>
 <span>Към {new Date(data.at!).toLocaleTimeString('bg-BG',{timeZone:'Europe/Sofia'})} · Обновяване на лимита в 00:00 UTC</span></>}
 <a style={{color:'inherit'}} href="https://dash.cloudflare.com/b19bf45754c7abbc3ebe3331899bc27d/workers/d1/databases/b4eacd44-7a5e-4284-8d9a-07858849da3d/metrics" target="_blank" rel="noreferrer">Cloudflare ↗</a>
 </aside>;
}
