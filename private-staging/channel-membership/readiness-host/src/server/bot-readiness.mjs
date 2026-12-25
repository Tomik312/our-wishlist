// Diagnostic-only, server side. No member lookup for ordinary users, no mutations,
// no access grant, no retries. Call with trusted staging configuration only.
export async function checkTestBotChannel(config, fetcher = globalThis.fetch) {
  const {token, expectedBot, channel} = config ?? {};
  const name = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
  if (typeof token !== 'string' || !/^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(token) ||
      typeof expectedBot !== 'string' || !name.test(expectedBot) ||
      typeof channel !== 'string' || channel[0] !== '@' || !name.test(channel.slice(1)) ||
      typeof fetcher !== 'function') return {status:'not_configured'};

  const signal = AbortSignal.timeout(6000);
  const sameName = (a,b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
  const validBot = b => Number.isSafeInteger(b?.id) && b.id > 0 && b.is_bot === true && sameName(b.username,expectedBot);
  const query = async (method, body) => {
    // All method names and destination are fixed by this module. Never log the URL.
    const res = await fetcher('https://api.telegram.org/bot'+token+'/'+method, {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body),
      redirect:'error', cache:'no-store', signal
    });
    if (res?.status !== 200 || signal.aborted) throw new Error('unavailable');
    const data = await res.json();
    if (signal.aborted || data?.ok !== true || !data.result || typeof data.result !== 'object') throw new Error('unavailable');
    return data.result;
  };

  try {
    const bot = await query('getMe',{});
    if (!validBot(bot)) return {status:'wrong_bot'};
    const chat = await query('getChat',{chat_id:channel});
    if (chat.type !== 'channel' || !Number.isSafeInteger(chat.id) || chat.id >= 0 ||
        !sameName(chat.username,channel.slice(1))) return {status:'wrong_channel'};
    const own = await query('getChatMember',{chat_id:chat.id,user_id:bot.id});
    if (!validBot(own.user) || own.user.id !== bot.id) return {status:'unavailable'};
    if (own.status !== 'administrator') return {status:'not_admin'};
    if (own.can_manage_chat !== true) return {status:'unavailable'};
    // can_be_edited describes the requesting bot's relationship, not an admin capability.
    // Unknown can_* capability true/malformed is also not allowed.
    if (Object.entries(own).some(([key,value]) => key.startsWith('can_') &&
        key !== 'can_manage_chat' && key !== 'can_be_edited' && value !== false)) return {status:'excess_permissions'};
    return {status:'ready',channelId:chat.id};
  } catch {
    return {status:'unavailable'}; // Never return raw Telegram data, messages, credentials, or error URLs.
  }
}
