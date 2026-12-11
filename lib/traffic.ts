import {db,get} from './store';
import {initialSites} from './defaults';
export function trafficDay(at=Date.now()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at));
 const part=(type:string)=>parts.find(p=>p.type===type)?.value;
 return `${part('year')}-${part('month')}-${part('day')}`;
}
export function trafficDays(at=Date.now()){
 const today=Date.parse(trafficDay(at)+'T12:00:00Z');
 return Array.from({length:30},(_,i)=>new Date(today-(29-i)*86400000).toISOString().slice(0,10));
}
export async function receiveTraffic(req:Request){
 const origin=req.headers.get('origin')||'';
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store'};
 if(req.method!=='POST'||!origin||origin==='null')return new Response(null,{status:405});
 const sites=await get('sites',initialSites);
 const matching=sites.filter(s=>new URL(s.url).origin===origin);
 if(!matching.length)return new Response(null,{status:403});
 if(Number(req.headers.get('content-length')||0)>256)return new Response(null,{status:413,headers});
 const raw=await req.text();if(raw.length>256)return new Response(null,{status:413,headers});
 let event:any;try{event=JSON.parse(raw);}catch{return new Response(null,{status:400,headers});}
 // Only aggregate counts, no identifiers, URLs, IP addresses or cookies stored.
 const site=matching.find(s=>s.id===event?.site);
 if(!site||typeof event.visit!=='boolean')return new Response(null,{status:400,headers});
 await db().prepare('INSERT INTO site_traffic(site_id,origin,day,visits,views) VALUES(?,?,?,?,1) ON CONFLICT(site_id,origin,day) DO UPDATE SET visits=visits+excluded.visits,views=views+1').bind(site.id,origin,trafficDay(),event.visit?1:0).run();
 return new Response(null,{status:204,headers});
}
export async function trafficSnapshot(sites:typeof initialSites){
 const days=trafficDays();
 const rows=await db().prepare('SELECT site_id,origin,day,visits,views FROM site_traffic WHERE day>=? AND day<=?').bind(days[0],days[29]).all<{site_id:string;origin:string;day:string;visits:number;views:number}>();
 return Object.fromEntries(sites.map(s=>{const origin=new URL(s.url).origin;const records=rows.results.filter(r=>r.site_id===s.id&&r.origin===origin);const by=new Map(records.map(r=>[r.day,r]));return [s.id,{days:days.map(day=>({day,visits:by.get(day)?.visits??null,views:by.get(day)?.views??null}))}];}));
}
