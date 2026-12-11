import handler from 'vinext/server/fetch-handler';
import {authenticated,sameOrigin,allowedAttempt,verifyPassword,createSession,cookie,logout} from '../lib/auth';
import {loginPage} from '../lib/login-page';
import {collect} from '../lib/collect';
import {put,snapshot} from '../lib/store';
import {receiveTraffic,trafficDays} from '../lib/traffic';
import {publicIntegrations} from '../lib/integrations';
function secure(r:Response){const headers=new Headers(r.headers);headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','DENY');headers.set('Referrer-Policy','same-origin');return new Response(r.body,{status:r.status,headers});}
const initialized = new Set<string>();
async function ensureSchema(database:D1Database, scope:'auth'|'traffic'='auth'){
 if(initialized.has(scope))return;
 const statements = [
  "CREATE TABLE IF NOT EXISTS auth_sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, version TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS auth_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS site_traffic ( site_id TEXT NOT NULL, origin TEXT NOT NULL, day TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(site_id, origin, day) )",
  "CREATE INDEX IF NOT EXISTS site_traffic_day ON site_traffic(day)"
];
 const selected = scope==='auth' ? statements.slice(0,2) : statements.slice(2);
 await database.batch(selected.map(statement=>database.prepare(statement)));
 initialized.add(scope);
}
let quotaCache:{day:string;at:number;reads:number}|undefined;
async function quota(token?:string){
 const day=new Date().toISOString().slice(0,10);
 if(!token)return Response.json({missing:true});
 if(quotaCache?.day===day && Date.now()-quotaCache.at<300000)return Response.json(quotaCache);
 try{
  const query=`query { viewer { accounts(filter:{accountTag:"b19bf45754c7abbc3ebe3331899bc27d"}) { d1AnalyticsAdaptiveGroups(limit:1,filter:{date_geq:"${day}",date_leq:"${day}"}) { sum { rowsRead } } } } }`;
  const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(6000)});
  const data:any=await r.json();
  const rows=data?.data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups;
  if(!r.ok||data?.errors?.length||!Array.isArray(rows))throw Error();
  const reads=rows.length?rows[0]?.sum?.rowsRead:0;
  if(!Number.isFinite(reads)||reads<0)throw Error();
  quotaCache={day,reads,at:Date.now()};
  return Response.json(quotaCache);
 }catch{return Response.json({unavailable:true},{status:503});}
}
export default {
 async fetch(req:Request,env:Cloudflare.Env,ctx:ExecutionContext){
  const url=new URL(req.url);const path=url.pathname;
  if(!env.APP_ORIGIN||!env.OWNER_PASSWORD_HASH||!env.DB)return new Response('Configure APP_ORIGIN, OWNER_PASSWORD_HASH and DB.',{status:503});
  if(url.origin!==env.APP_ORIGIN)return new Response('Invalid origin',{status:403});
  let stage='initial';
  try{
   if(path==='/login'){
    if(req.method==='GET')return secure(new Response(loginPage(),{headers:{'Content-Type':'text/html; charset=utf-8'}}));
    if(req.method!=='POST')return new Response(null,{status:405});
    if(!sameOrigin(req))return new Response(null,{status:403});
    if(Number(req.headers.get('content-length')||0)>2048)return new Response(null,{status:413});
    stage='login-schema';
    await ensureSchema(env.DB);
    stage='login-attempt';
    if(!await allowedAttempt(req))return secure(new Response(loginPage(true),{status:429,headers:{'Content-Type':'text/html; charset=utf-8','Retry-After':'900'}}));
    stage='login-body';
    const raw=await req.text();if(raw.length>2048)return new Response(null,{status:413});const data=new URLSearchParams(raw);const password=data.get('password')||'';
    stage='login-password';
    const valid=password.length<=256&&await verifyPassword(password,env.OWNER_PASSWORD_HASH);
    if(!valid||data.get('username')!==env.OWNER_USERNAME)return secure(new Response(loginPage(true),{status:401,headers:{'Content-Type':'text/html; charset=utf-8'}}));
    stage='login-session';
    return secure(new Response(null,{status:303,headers:{Location:'/', 'Set-Cookie':cookie(await createSession())}}));
   }
   if(path==='/api/traffic/event'){stage='traffic';await ensureSchema(env.DB,'traffic');return secure(await receiveTraffic(req));}
   stage='authentication';
   if(!await authenticated(req.headers.get('cookie')||''))return secure(path.startsWith('/api/')?Response.json({error:'Unauthorized'},{status:401}):new Response(null,{status:303,headers:{Location:'/login'}}));
   if(!['GET','HEAD','OPTIONS'].includes(req.method)&&!sameOrigin(req))return new Response(null,{status:403});
   if(path==='/api/d1-quota'&&req.method==='GET')return secure(await quota((env as Cloudflare.Env & {D1_ANALYTICS_TOKEN?:string}).D1_ANALYTICS_TOKEN));
   if(path==='/logout'){
    if(req.method!=='POST')return new Response(null,{status:405});await logout(req.headers.get('cookie')||'');return secure(new Response(null,{status:303,headers:{Location:'/login','Set-Cookie':cookie('',0)}}));
   }
   // Serve frequent dashboard data directly: skip Next/Vinext SSR for this JSON endpoint.
   if(path==='/api/state'&&req.method==='GET'){
    stage='state-snapshot';
    const state=await snapshot();
    stage='state-sanitize';
    state.integrations=publicIntegrations(state.integrations);
    stage='state-serialize';
    return secure(Response.json(state));
   }
   stage='page-render';
   return secure(await handler.fetch(req,env,ctx));
  }catch(error){
   // Never log cookies, authorization headers, URLs with query strings or credentials.
   console.error('DCC_WORKER_FAILURE',JSON.stringify({stage,path,errorType:error instanceof Error?error.name:typeof error}));
   return secure(Response.json({error:'Временна сървърна грешка.',stage},{status:503}));
  }
 },
 async scheduled(_controller:ScheduledController,env:Cloudflare.Env,_ctx:ExecutionContext){
  await ensureSchema(env.DB);
  await ensureSchema(env.DB,'traffic');
  await collect();await put('scheduler',{enabled:true,intervalMinutes:1,lastRun:Date.now(),provider:'Cloudflare Cron'});
  await env.DB.batch([env.DB.prepare('DELETE FROM site_traffic WHERE day < ?').bind(trafficDays()[0]),env.DB.prepare('DELETE FROM auth_sessions WHERE expires<?').bind(Date.now()),env.DB.prepare('DELETE FROM auth_attempts WHERE expires<?').bind(Date.now())]);
 }
};
