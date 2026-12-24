// Source-only prerequisite for a *separate* protected staging project.
// The build emits no panel code, credentials, Auth client, database, or network logic.
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const policy="default-src 'none'; script-src 'self' https://telegram.org; style-src 'self'; connect-src 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'none'";
const config={
 framework:null,buildCommand:'',installCommand:'',outputDirectory:'public',
 headers:[{source:'/(.*)',headers:Object.entries({
  'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow',
  'Content-Security-Policy':policy,'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
 }).map(([key,value])=>({key,value}))}]
};
const files={
 'index.html':`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">
<title>OurWishlist · Проверка стенда</title><link rel="stylesheet" href="./owner-preflight.css">
<script src="https://telegram.org/js/telegram-web-app.js?65"></script><script type="module" src="./owner-preflight.mjs"></script>
</head><body><main><p class="label">OurWishlist · Staging</p><h1>Панель закрыта.</h1>
<p>Это проверка совместимости Telegram с закрытым хостом. Доступ к данным не выдан.</p>
<p role="status">Проверяем среду…</p>
<p class="hint">Проверка не авторизует владельца, не создаёт аккаунты и не отправляет сообщения.</p></main></body></html>`,
 'owner-preflight.css':`*{box-sizing:border-box}html{color-scheme:light dark}body{margin:0;background:#f8f4f1;color:#30272a;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}main{max-width:38rem;margin:0 auto;padding:max(1.5rem,env(safe-area-inset-top)) max(1.2rem,env(safe-area-inset-right)) max(2rem,env(safe-area-inset-bottom)) max(1.2rem,env(safe-area-inset-left))}.label{font-size:.85rem;letter-spacing:.04em;color:#903d5a}h1{font-size:clamp(1.9rem,7vw,2.7rem);line-height:1.15;letter-spacing:-.035em}[role=status]{border-inline-start:3px solid #bb7892;padding-inline-start:1rem;margin-block:1.5rem}.hint{font-size:.9rem;opacity:.8}@media(prefers-color-scheme:dark){body{background:#242224;color:#f1e7eb}.label{color:#e8a7bc}}`,
 'owner-preflight.mjs':`const status=document.querySelector('[role=status]');
// Never display, transmit, log or persist the launch value. Presence is not authentication.
const app=window.Telegram?.WebApp;
status.textContent=!window.isSecureContext?'HTTPS не подтверждён.':!app?'Telegram SDK недоступен.':typeof app.initData==='string'&&app.initData.length>0?'Данные запуска присутствуют. Подпись не проверялась.':'Данные запуска отсутствуют. Откройте через тестового бота.';
try{app?.ready?.()}catch{}
window.addEventListener('pagehide',()=>{status.textContent='Откройте проверку заново.'});`,
 'robots.txt':'User-agent: *\nDisallow: /\n'
};
export const routePaths=Object.freeze(['/','/index.html','/owner-preflight.mjs','/owner-preflight.css','/robots.txt']);
export async function buildPreflight(){
 const root=await mkdtemp(join(tmpdir(),'owl-owner-preflight-'));
 const pub=join(root,'public');await mkdir(pub);
 await writeFile(join(root,'vercel.json'),JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx'});
 for(const [name,data] of Object.entries(files))await writeFile(join(pub,name),data,{mode:0o600,flag:'wx'});
 return root;
}
function gateRedirect(location){
 try{
  const url=new URL(location);
  return url.protocol==='https:'&&url.host==='vercel.com'&&!url.username&&!url.password&&
   ['/sso-api','/login','/login/'].includes(url.pathname);
 }catch{return false}
}
/** Anonymous observation only, NOT authorization or attestation of Vercel settings.
 * Run only for explicitly approved URLs of the dedicated project. Paired signed-in
 * checks are required to distinguish a protected deployment from a broken route.
 */
export async function probeAnonymous(origin,fetchImpl=globalThis.fetch){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app\/?$/.test(origin))throw Error('Use an exact HTTPS origin of the dedicated Vercel project');
 const result=[];
 for(const path of routePaths){
  try{
   const r=await fetchImpl(new URL(path,origin),{method:'GET',redirect:'manual',credentials:'omit',
    cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
   const blocked=[401,403].includes(r.status)||([302,303,307,308].includes(r.status)&&gateRedirect(r.headers.get('location')));
   result.push({path,status:r.status,blocked});
   try{await r.body?.cancel()}catch{}
  }catch{result.push({path,status:null,blocked:false})}
 }
 return result;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length===3&&process.argv[2]==='build')console.log(await buildPreflight());
  else if(process.argv.length===4&&process.argv[2]==='anonymous'){
   const observed=await probeAnonymous(process.argv[3]);
   console.log(JSON.stringify({observed,manualVerificationRequired:true},null,2));
   if(observed.some(x=>!x.blocked))process.exitCode=1;
  }else{console.error('Usage: preflight.mjs build | anonymous <dedicated-origin>');process.exitCode=2}
 }catch{console.error('Preflight failed. Check the exact project, origin and local permissions.');process.exitCode=2}
}
