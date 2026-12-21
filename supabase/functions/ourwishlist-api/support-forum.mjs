const topicKeys = ["bug", "idea", "usability"];

/** @param {string | undefined} raw @param {number} fallback */
export function resolveSupportOwnerId(raw, fallback) {
  if (!raw || !/^[1-9]\d{0,15}$/.test(raw)) return fallback;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : fallback;
}

/**
 * @param {string | undefined} raw
 * @param {string} topic
 * @param {number} ownerId
 * @param {(method: string, id: string) => Promise<any>} request
 */
export async function resolveSupportForum(raw, topic, ownerId, request) {
  if (!raw || !topicKeys.includes(topic)) return null;
  try {
    const config = JSON.parse(raw);
    const chatId = config?.chat_id;
    if (typeof chatId !== "string" || !/^-[1-9]\d{0,15}$/.test(chatId) ||
      !Number.isSafeInteger(Number(chatId))) return null;

    const ids = topicKeys.map(key => config.topics?.[key]);
    if (ids.some(id => !Number.isSafeInteger(id) || id < 2) ||
      new Set(ids).size !== topicKeys.length) return null;

    const [chat, count, admins] = await Promise.all([
      request("getChat", chatId),
      request("getChatMemberCount", chatId),
      request("getChatAdministrators", chatId)
    ]);
    if (String(chat?.id) !== chatId || chat?.type !== "supergroup" || chat?.is_forum !== true ||
      chat?.username || chat?.active_usernames?.length || count !== 2 ||
      !Array.isArray(admins) ||
      !admins.some(admin => admin?.status === "creator" && admin?.user?.id === ownerId)) return null;

    return { chat_id: chatId, message_thread_id: config.topics[topic] };
  } catch {
    // When verification fails, the caller keeps the existing private delivery.
    return null;
  }
}
