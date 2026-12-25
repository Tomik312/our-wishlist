import { checkTestBotChannel } from '../../server/bot-readiness.mjs';
const origin='https://ourwishlist-private-staging.vercel.app';
const path='/api/channel-readiness/check';
const headers={
  'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, max-age=0',
  'content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-frame-options':'DENY',
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'
};
const response=(status,detail)=>new Response(JSON.stringify(detail),{status,headers});
async function emptyBody(request){
  if(request.headers.has('content-length')&&request.headers.get('content-length')!=='0')return false;
  if(request.body===null)return true;
  // Some runtime adapters construct a zero-byte stream for an empty POST.
  // Accept only end-of-stream, with a bounded read. No request parameter is used.
  const reader=request.body.getReader();
  let timer;
  try{
    const first=await Promise.race([reader.read(),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)})]);
    return first?.done===true;
  }catch{return false;}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}
export function createHandler(readToken=()=>process.env.OWL_STAGING_TEST_BOT_TOKEN,probe=checkTestBotChannel,log=detail=>console.info('owl-channel-readiness-v2',JSON.stringify(detail))) {
  return async request=>{
    const report=(http,detail)=>{try{log(detail)}catch{}return response(http,detail)};
    const url=new URL(request.url);
    if(url.origin!==origin||url.pathname!==path||url.search) return report(404,{status:'request_host'});
    if(request.method!=='POST') return report(405,{status:'request_method'});
    if(request.headers.get('origin')!==origin || (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')) return report(403,{status:'request_origin'});
    if(!await emptyBody(request)) return report(400,{status:'request_body'});
    try{
      const result=await probe({token:readToken(),expectedBot:'testwishlistbot',channel:'@dsad865'});
      // Only fixed result codes; never return numeric IDs, properties or API responses.
      const codes=['ready','not_configured','wrong_bot','wrong_channel','not_admin','excess_permissions','unavailable'];
      const code=codes.includes(result?.status)?result.status:'unavailable';
      const detail={status:code};
      if(code==='unavailable'&&['bot','channel','rights'].includes(result?.phase)&&
        ['network','timeout','api_400','api_401','api_403','api_404','api_429','api_5xx','api_other','malformed'].includes(result?.reason)){
        detail.phase=result.phase;detail.reason=result.reason;
      }
      return report(code==='ready'?200:503,detail);
    }catch{return report(503,{status:'unavailable'});}
  };
}
export default {fetch:createHandler()};
