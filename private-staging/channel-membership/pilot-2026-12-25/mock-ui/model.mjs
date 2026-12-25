// Display state only. It never grants access and contains no identities or Telegram data.
export const TTL = 60_000;
export const STATES = ['not_member','checking','member','unavailable','disabled','expired'];
const ANSWERS = ['member','not_member','unavailable'];
export const initial = () => ({kind:'not_member', epoch:0, deadline:null});
function point(kind,epoch,now){return {kind,epoch,deadline:kind==='member'?now+TTL:null};}
export function step(prev, ev, now) {
  switch(ev.type) {
  case 'preview': return STATES.includes(ev.kind)?point(ev.kind,prev.epoch+1,now):prev;
  case 'retry': return ['not_member','member','unavailable','expired'].includes(prev.kind)?point('checking',prev.epoch+1,now):prev;
  case 'answer': return prev.kind==='checking' && ev.epoch===prev.epoch && ANSWERS.includes(ev.kind)?point(ev.kind,prev.epoch,now):prev;
  case 'tick': return prev.kind==='member' && now>=prev.deadline?point('expired',prev.epoch+1,now):prev;
  default:return prev;
  }
}
