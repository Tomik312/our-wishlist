// Install-only diagnostic route: deliberately does not read runtime secrets or enable any gate.
import {createNativeGateHandler,nativeGateConfigFromEnv} from '../../server/gate.mjs';
const handler=createNativeGateHandler(nativeGateConfigFromEnv({}));
export default {async fetch(request){
 const result=new URL(request.url).pathname==='/api/owner-native-gate/observe'?await handler(request):new Response('{"ok":false}',{status:404,headers:{'content-type':'application/json; charset=utf-8'}});
 const headers=new Headers(result.headers);headers.set('Cache-Control','private, no-store, max-age=0');headers.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");headers.set('X-Frame-Options','DENY');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','no-referrer');headers.set('X-Robots-Tag','noindex, nofollow');
 return new Response(result.body,{status:result.status,headers});
}};
