import { checkTestBotChannel } from '../../server/bot-readiness.mjs';
const origin='https://ourwishlist-private-staging.vercel.app';
const path='/api/channel-readiness/check';
const headers={
  'content-type':'application/json; charset=utf-8','cache-control':'private, no-store, max-age=0',
  'content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-frame-options':'DENY',
  'x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'
};
const response=(status,code)=>new Response(JSON.stringify({status:code}),{status,headers});
export function createHandler(readToken=()=>process.env.OWL_STAGING_TEST_BOT_TOKEN,probe=checkTestBotChannel) {
  return async request=>{
    const url=new URL(request.url);
    if(url.origin!==origin||url.pathname!==path||url.search) return response(404,'unavailable');
    if(request.method!=='POST') return response(405,'unavailable');
    if(request.headers.get('origin')!==origin || (request.headers.has('sec-fetch-site')&&request.headers.get('sec-fetch-site')!=='same-origin')) return response(403,'unavailable');
    if(request.body!==null || (request.headers.has('content-length')&&request.headers.get('content-length')!=='0')) return response(400,'unavailable');
    try{
      const result=await probe({token:readToken(),expectedBot:'testwishlistbot',channel:'@dsad865'});
      // Only fixed result codes; never return numeric IDs, properties or API responses.
      const codes=['ready','not_configured','wrong_bot','wrong_channel','not_admin','excess_permissions','unavailable'];
      const code=codes.includes(result?.status)?result.status:'unavailable';
      return response(code==='ready'?200:503,code);
    }catch{return response(503,'unavailable');}
  };
}
export default {fetch:createHandler()};
