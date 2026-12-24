// Isolated server-side candidate: reports one observation, never grants access.
// verifiedUserId comes from the authenticated identity binding, not request JSON.
// getChatMember(params, signal) -> { status: HTTP status, body: parsed Bot API response }.
export async function probeChannelMembership(policy, verifiedUserId, getChatMember, timeoutMs = 2500) {
  if (policy?.mode === 'off') return 'disabled';
  // Pin a numeric chat ID: usernames can change. Operators must separately
  // verify that this is the intended channel and the bot is an administrator.
  const channelId = policy?.channelId;
  if (policy?.mode !== 'required' || !Number.isSafeInteger(channelId) || channelId >= 0 ||
      !Number.isSafeInteger(verifiedUserId) || verifiedUserId <= 0 ||
      typeof getChatMember !== 'function' || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000) {
    return 'unavailable';
  }

  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
    });
    const response = await Promise.race([
      deadline,
      getChatMember({ chat_id: channelId, user_id: verifiedUserId }, controller.signal)
    ]);
    if (controller.signal.aborted || response?.status !== 200 || response.body?.ok !== true) return 'unavailable';
    const member = response.body.result;
    if (member?.user?.id !== verifiedUserId || member.user.is_bot !== false) return 'unavailable';
    switch (member.status) {
      case 'member':
        if (member.until_date !== undefined && (!Number.isSafeInteger(member.until_date) ||
            member.until_date <= Math.floor(Date.now() / 1000))) return 'unavailable';
        return 'member';
      case 'creator': case 'administrator': return 'member';
      case 'left': case 'kicked': return 'not_member';
      case 'restricted':
        if (member.is_member === true) return 'member';
        if (member.is_member === false) return 'not_member';
        return 'unavailable';
      default: return 'unavailable';
    }
  } catch {
    // Never echo raw Telegram errors, links, IDs or token-bearing URLs.
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}
