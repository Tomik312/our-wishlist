import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { resolveSupportForum, resolveSupportOwnerId } from "./support-forum.mjs";

const SUPPORT_OWNER_TELEGRAM_ID = 7498076977;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: Uint8Array, value: string) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(value)));
}

async function validateTelegramInitData(raw: string, botToken: string) {
  const params = new URLSearchParams(raw);
  const receivedHash = params.get("hash");
  const authDateValue = params.get("auth_date");
  const authDate = Number(authDateValue);
  const userRaw = params.get("user");
  if (
    !receivedHash ||
    !/^[0-9a-f]{64}$/i.test(receivedHash) ||
    params.getAll("hash").length !== 1 ||
    params.getAll("auth_date").length !== 1 ||
    params.getAll("user").length !== 1 ||
    !Number.isSafeInteger(authDate) ||
    authDate <= 0 ||
    !userRaw
  ) {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 30 || now - authDate > 86400) {
    return null;
  }

  const checkString = Array.from(params.entries())
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  const calculatedHash = hex(await hmac(secretKey, checkString));
  if (calculatedHash.length !== receivedHash.length) {
    return null;
  }
  let mismatch = 0;
  for (let i = 0; i < calculatedHash.length; i++) {
    mismatch |= calculatedHash.charCodeAt(i) ^ receivedHash.charCodeAt(i);
  }
  if (mismatch !== 0) return null;
  try {
    return JSON.parse(userRaw);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
    const legacyServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secretKeys = secretKeysRaw ? JSON.parse(secretKeysRaw) : {};
    const serviceKey = secretKeys.default || legacyServiceKey;
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!supabaseUrl || !serviceKey || !botToken) {
      console.error("API configuration missing", {
        url: Boolean(supabaseUrl), serviceKey: Boolean(serviceKey), botToken: Boolean(botToken)
      });
      return json({ error: "Server configuration is incomplete" }, 503);
    }

    const authHeader = req.headers.get("Authorization") || "";
    const accessToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!accessToken) return json({ error: "Authentication required" }, 401);

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data: authData, error: authError } = await admin.auth.getUser(accessToken);
    if (authError) {
      // A failure to verify the caller is never permission to proceed. Do not equate
      // a transport failure, provider throttling, or outage with a revoked token.
      const status = authError.status ?? 0;
      const credentialError = status === 401 || status === 403 ||
        ([400, 404, 422].includes(status) &&
          ["bad_jwt", "session_expired", "session_not_found", "user_not_found"].includes(authError.code ?? ""));
      if (!credentialError) {
        console.error("OurWishlist Auth unavailable");
        return json({ code: "auth_unavailable", error: "Сервис входа временно недоступен." }, 503);
      }
      return json({ error: "Invalid session" }, 401);
    }
    if (!authData?.user) return json({ error: "Invalid session" }, 401);
    const userId = authData.user.id;

    const declaredLength = Number(req.headers.get("content-length") || "0");
    if (Number.isFinite(declaredLength) && declaredLength > 16 * 1024) {
      return json({ error: "Request body is too large" }, 413);
    }
    const reader = req.body?.getReader();
    if (!reader) return json({ error: "Request body is required" }, 400);
    const bodyChunks: Uint8Array[] = [];
    let bodyBytesLength = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bodyBytesLength += value.byteLength;
      if (bodyBytesLength > 16 * 1024) {
        await reader.cancel();
        return json({ error: "Request body is too large" }, 413);
      }
      bodyChunks.push(value);
    }
    const bodyBytes = new Uint8Array(bodyBytesLength);
    let bodyOffset = 0;
    for (const chunk of bodyChunks) {
      bodyBytes.set(chunk, bodyOffset);
      bodyOffset += chunk.byteLength;
    }
    let body: Record<string, unknown>;
    try {
      const parsedBody = JSON.parse(new TextDecoder().decode(bodyBytes));
      if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
        return json({ error: "Invalid request body" }, 400);
      }
      body = parsedBody as Record<string, unknown>;
    } catch {
      return json({ error: "Invalid JSON request body" }, 400);
    }
    const initData = typeof body.initData === "string" ? body.initData : "";
    const telegramUser = await validateTelegramInitData(initData, botToken);
    if (!telegramUser || !Number.isSafeInteger(telegramUser.id) || telegramUser.id <= 0) {
      // The Supabase bearer was accepted. Refreshing it cannot renew the Telegram launch.
      return json({ code: "telegram_reopen_required", error: "Закройте мини-приложение и откройте его снова в Telegram." }, 403);
    }

    const action = body.action;
    if (action === "register") {
      const firstName = String(telegramUser.first_name || "").trim();
      const lastName = String(telegramUser.last_name || "").trim();
      const displayName = (firstName + " " + lastName).trim().slice(0, 80) || "Участник";

      // One Supabase anonymous identity must not silently switch Telegram accounts.
      const { data: existingIdentity, error: identityReadError } = await admin
        .from("wishlist_device_identities")
        .select("telegram_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (identityReadError) throw identityReadError;
      if (existingIdentity && String(existingIdentity.telegram_id) !== String(telegramUser.id)) {
        return json({ error: "Эта сессия уже привязана к другому Telegram-аккаунту. Открой приложение в отдельном профиле браузера." }, 409);
      }
      if (!existingIdentity) {
        const { error: identityInsertError } = await admin
          .from("wishlist_device_identities")
          .insert({ user_id: userId, telegram_id: telegramUser.id });
        if (identityInsertError) {
          // A simultaneous registration may have created the same mapping.
          const { data: racedIdentity, error: racedReadError } = await admin
            .from("wishlist_device_identities")
            .select("telegram_id")
            .eq("user_id", userId)
            .maybeSingle();
          if (racedReadError) throw racedReadError;
          if (!racedIdentity || String(racedIdentity.telegram_id) !== String(telegramUser.id)) {
            throw identityInsertError;
          }
        }
      }

      const { data: canonicalProfile, error: profileReadError } = await admin
        .from("wishlist_profiles")
        .select("user_id, active_room_id")
        .eq("telegram_id", telegramUser.id)
        .maybeSingle();
      if (profileReadError) throw profileReadError;

      let canonicalUserId = userId;
      let canonicalActiveRoomId: string | null = canonicalProfile?.active_room_id
        ? String(canonicalProfile.active_room_id)
        : null;
      if (canonicalProfile) {
        canonicalUserId = canonicalProfile.user_id;
        const { error: profileUpdateError } = await admin
          .from("wishlist_profiles")
          .update({
            chat_id: telegramUser.id,
            display_name: displayName,
            username: telegramUser.username || null,
            photo_url: telegramUser.photo_url || null,
            updated_at: new Date().toISOString()
          })
          .eq("telegram_id", telegramUser.id);
        if (profileUpdateError) throw profileUpdateError;
      } else {
        const profilePayload = {
          user_id: userId,
          telegram_id: telegramUser.id,
          chat_id: telegramUser.id,
          display_name: displayName,
          username: telegramUser.username || null,
          photo_url: telegramUser.photo_url || null,
          updated_at: new Date().toISOString()
        };

        const { error: profileInsertError } = await admin
          .from("wishlist_profiles")
          .insert(profilePayload);

        if (profileInsertError) {
          // Two devices can register the same Telegram account at almost the same
          // time. The unique Telegram ID constraint chooses one canonical profile.
          if (profileInsertError.code !== "23505") throw profileInsertError;

          const { data: racedProfile, error: racedProfileReadError } = await admin
            .from("wishlist_profiles")
            .select("user_id, active_room_id")
            .eq("telegram_id", telegramUser.id)
            .maybeSingle();

          if (racedProfileReadError) throw racedProfileReadError;
          if (!racedProfile) throw profileInsertError;

          canonicalUserId = racedProfile.user_id;
          canonicalActiveRoomId = racedProfile.active_room_id
            ? String(racedProfile.active_room_id)
            : null;

          // Keep the canonical Telegram profile current while this device uses
          // its own Supabase identity and mirrors the canonical room memberships.
          const { error: racedProfileUpdateError } = await admin
            .from("wishlist_profiles")
            .update({
              chat_id: telegramUser.id,
              display_name: displayName,
              username: telegramUser.username || null,
              photo_url: telegramUser.photo_url || null,
              updated_at: new Date().toISOString()
            })
            .eq("telegram_id", telegramUser.id);

          if (racedProfileUpdateError) throw racedProfileUpdateError;
        }
      }

      // A Telegram account can have memberships attached to several anonymous
      // Supabase sessions (phone, desktop, or a re-created WebView). Reconcile
      // from every verified session, not only the canonical profile's session.
      const { data: telegramDevices, error: telegramDevicesError } = await admin
        .from("wishlist_device_identities")
        .select("user_id")
        .eq("telegram_id", telegramUser.id);
      if (telegramDevicesError) throw telegramDevicesError;

      const accountUserIds = Array.from(new Set([
        userId,
        canonicalUserId,
        ...(telegramDevices || []).map((device: { user_id: string }) => String(device.user_id))
      ]));
      const { data: accountMemberships, error: accountMembershipError } = await admin
        .from("wishlist_members")
        .select("room_id, user_id")
        .in("user_id", accountUserIds);
      if (accountMembershipError) throw accountMembershipError;

      const accountRoomIds = Array.from(new Set(
        (accountMemberships || []).map((membership: { room_id: string }) => String(membership.room_id))
      ));
      const ownedRoomIds = new Set((accountMemberships || [])
        .filter((row: { user_id: string }) => row.user_id === userId)
        .map((row: { room_id: string }) => String(row.room_id)));
      // On a normal reopen nothing needs to be written. New devices still
      // mirror every missing membership before the final authoritative read.
      const deviceMemberships = accountRoomIds.filter(room => !ownedRoomIds.has(room))
        .map((room_id) => ({ room_id, user_id: userId }));
      if (deviceMemberships.length) {
        const { error: mirrorError } = await admin
          .from("wishlist_members")
          .upsert(deviceMemberships, { onConflict: "room_id,user_id", ignoreDuplicates: true });
        if (mirrorError) throw mirrorError;
      }

      // The last room explicitly selected on any device is shared at the
      // Telegram-account level. Accept it only when a verified device is a member.
      const requestedActiveRoomId = typeof body.activeRoomId === "string"
        ? body.activeRoomId.trim()
        : "";
      let activeRoomId = canonicalActiveRoomId && accountRoomIds.includes(canonicalActiveRoomId)
        ? canonicalActiveRoomId
        : null;
      if (!activeRoomId && requestedActiveRoomId && accountRoomIds.includes(requestedActiveRoomId)) {
        // A saved choice is only a fallback. Since the profile read, another
        // device may have explicitly chosen a room (or restored it first).
        const preference = admin.from("wishlist_profiles")
          .update({ active_room_id: requestedActiveRoomId, updated_at: new Date().toISOString() })
          .eq("telegram_id", telegramUser.id);
        const { data: savedChoice, error: activeRoomError } = await (canonicalActiveRoomId === null
          ? preference.is("active_room_id", null)
          : preference.eq("active_room_id", canonicalActiveRoomId))
          .select("active_room_id").maybeSingle();
        if (activeRoomError) throw activeRoomError;
        if (savedChoice) {
          activeRoomId = requestedActiveRoomId;
        } else {
          const { data: latest, error: latestError } = await admin.from("wishlist_profiles")
            .select("active_room_id").eq("telegram_id", telegramUser.id).maybeSingle();
          if (latestError) throw latestError;
          activeRoomId = latest?.active_room_id ? String(latest.active_room_id) : null;
        }
      }

      const { data: ownMemberships, error: ownMembershipError } = await admin
        .from("wishlist_members")
        .select("room_id")
        .eq("user_id", userId);
      if (ownMembershipError) throw ownMembershipError;
      // Membership can change between the account-wide read and this device's
      // final read. Never return an active room missing from the response.
      if (activeRoomId && !(ownMemberships || []).some((row: { room_id: string }) => String(row.room_id) === activeRoomId)) {
        activeRoomId = null;
      }
      return json({
        ok: true,
        displayName,
        canonicalUserId,
        activeRoomId,
        rooms: (ownMemberships || []).map((row: { room_id: string }) => ({ room_id: row.room_id }))
      });
    }

    // Every non-registration action must use the Telegram identity bound to this
    // Supabase session during registration. A valid but unrelated initData must
    // never be enough to act as another Telegram participant.
    const { data: deviceIdentity, error: deviceIdentityError } = await admin
      .from("wishlist_device_identities")
      .select("telegram_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (deviceIdentityError) throw deviceIdentityError;
    if (!deviceIdentity || String(deviceIdentity.telegram_id) !== String(telegramUser.id)) {
      return json({ error: "Telegram identity does not match this session" }, 403);
    }

    if (action === "support") {
      const topics: Record<string, string> = {
        bug: "Сообщить об ошибке", idea: "Предложить улучшение", usability: "Рассказать о неудобстве"
      };
      const topic = typeof body.topic === "string" ? topics[body.topic] : null;
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!topic || !message || message.length > 1500) {
        return json({ error: "Выберите тему и напишите сообщение до 1500 символов." }, 400);
      }
      const ownerId = resolveSupportOwnerId(Deno.env.get("OURWISHLIST_SUPPORT_OWNER_ID"), SUPPORT_OWNER_TELEGRAM_ID);
      const forumTarget = await resolveSupportForum(
        Deno.env.get("OURWISHLIST_SUPPORT_FORUM"),
        body.topic as string,
        ownerId,
        async (method, chatId) => {
          const check = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: chatId }),
            signal: AbortSignal.timeout(3500)
          });
          const payload = await check.json();
          return check.ok && payload.ok === true ? payload.result : null;
        }
      );
      let destination: { chat_id: number | string; message_thread_id?: number };
      if (forumTarget) {
        destination = forumTarget;
      } else {
        const { data: recipient, error: recipientError } = await admin.from("wishlist_profiles")
          .select("chat_id").eq("telegram_id", ownerId).maybeSingle();
        if (recipientError) throw recipientError;
        if (!recipient?.chat_id) return json({ error: "Поддержка временно недоступна." }, 503);
        destination = { chat_id: recipient.chat_id };
      }
      const senderName = String(telegramUser.first_name || "Пользователь").slice(0, 80);
      const username = telegramUser.username ? " (@" + String(telegramUser.username).slice(0, 32) + ")" : "";
      const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...destination,
          text: `OurWishlist — ${topic}\nОт: ${senderName}${username}\nTelegram ID: ${telegramUser.id}\n\n${message}`,
          link_preview_options: { is_disabled: true }
        }),
        signal: AbortSignal.timeout(10_000)
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        console.error("Support delivery failed:", response.status);
        return json({ error: "Не удалось доставить обращение. Попробуйте позже." }, 502);
      }
      return json({ ok: true, sent: true });
    }

    const roomId = typeof body.roomId === "string" ? body.roomId : "";
    if (!roomId) return json({ error: "Room is required" }, 400);
    const { data: ownMembership, error: membershipError } = await admin
      .from("wishlist_members").select("room_id")
      .eq("room_id", roomId).eq("user_id", userId).maybeSingle();
    if (membershipError) throw membershipError;
    if (!ownMembership) return json({ error: "You are not a member of this room" }, 403);

    if (action === "set_active_room") {
      const { error: activeRoomError } = await admin
        .from("wishlist_profiles")
        .update({
          active_room_id: roomId,
          updated_at: new Date().toISOString()
        })
        .eq("telegram_id", telegramUser.id);
      if (activeRoomError) throw activeRoomError;
      return json({ ok: true, activeRoomId: roomId });
    }

    if (action === "profiles") {
      const { data: members, error: membersError } = await admin
        .from("wishlist_members").select("user_id").eq("room_id", roomId);
      if (membersError) throw membersError;
      const memberIds = Array.from(new Set((members || []).map((m: { user_id: string }) => String(m.user_id))));
      if (!memberIds.length) return json({ profiles: [] });

      // Membership rows belong to individual Supabase device sessions. The
      // canonical Telegram profile may belong to a different session user_id.
      // Resolve every room member through the verified device -> Telegram map.
      const [identityResult, directProfileResult] = await Promise.all([
        admin.from("wishlist_device_identities")
          .select("user_id, telegram_id")
          .in("user_id", memberIds),
        admin.from("wishlist_profiles")
          .select("user_id, telegram_id, display_name, username, photo_url")
          .in("user_id", memberIds)
      ]);
      if (identityResult.error) throw identityResult.error;
      if (directProfileResult.error) throw directProfileResult.error;

      const identityByUserId = new Map();
      for (const identity of identityResult.data || []) {
        identityByUserId.set(String(identity.user_id), String(identity.telegram_id));
      }

      const directProfilesByUserId = new Map();
      const telegramIds = new Set();
      for (const profile of directProfileResult.data || []) {
        directProfilesByUserId.set(String(profile.user_id), profile);
        if (profile.telegram_id) telegramIds.add(String(profile.telegram_id));
      }
      for (const telegramId of identityByUserId.values()) telegramIds.add(telegramId);

      const profilesByTelegramId = new Map();
      if (telegramIds.size) {
        const { data: canonicalProfiles, error: canonicalProfilesError } = await admin
          .from("wishlist_profiles")
          .select("user_id, telegram_id, display_name, username, photo_url")
          .in("telegram_id", Array.from(telegramIds));
        if (canonicalProfilesError) throw canonicalProfilesError;
        for (const profile of canonicalProfiles || []) {
          profilesByTelegramId.set(String(profile.telegram_id), profile);
        }
      }

      const profiles = [];
      const seenTelegramIds = new Set();
      for (const memberId of memberIds) {
        const telegramId = identityByUserId.get(memberId) ||
          (directProfilesByUserId.get(memberId)?.telegram_id
            ? String(directProfilesByUserId.get(memberId).telegram_id)
            : null);
        const profile = (telegramId && profilesByTelegramId.get(telegramId)) ||
          directProfilesByUserId.get(memberId);
        if (!profile) continue;

        const profileKey = telegramId || `user:${profile.user_id}`;
        if (seenTelegramIds.has(profileKey)) continue;
        seenTelegramIds.add(profileKey);
        profiles.push({
          user_id: profile.user_id,
          display_name: profile.display_name,
          username: profile.username,
          photo_url: profile.photo_url
        });
      }
      return json({ profiles });
    }

    if (action === "notify") {
      const event = typeof body.event === "string" ? body.event : "";
      if (!["new_wish", "completed_wish", "reopened_wish"].includes(event)) {
        return json({ error: "Unsupported event" }, 400);
      }
      const wishText = String(body.wishText || "").trim().slice(0, 500);
      if (!wishText) return json({ error: "Wish text is required" }, 400);

      const { data: members, error: membersError } = await admin
        .from("wishlist_members").select("user_id").eq("room_id", roomId);
      if (membersError) throw membersError;
      const memberIds = Array.from(new Set((members || []).map((m: { user_id: string }) => String(m.user_id))));
      const [identityResult, directProfileResult] = await Promise.all([
        memberIds.length
          ? admin.from("wishlist_device_identities")
            .select("user_id, telegram_id")
            .in("user_id", memberIds)
          : Promise.resolve({ data: [], error: null }),
        memberIds.length
          ? admin.from("wishlist_profiles")
            .select("user_id, telegram_id, chat_id")
            .in("user_id", memberIds)
          : Promise.resolve({ data: [], error: null })
      ]);
      if (identityResult.error) throw identityResult.error;
      if (directProfileResult.error) throw directProfileResult.error;

      const recipientTelegramIds = new Set();
      for (const identity of identityResult.data || []) {
        const telegramId = String(identity.telegram_id);
        if (telegramId !== String(telegramUser.id)) recipientTelegramIds.add(telegramId);
      }
      for (const profile of directProfileResult.data || []) {
        if (profile.telegram_id && String(profile.telegram_id) !== String(telegramUser.id)) {
          recipientTelegramIds.add(String(profile.telegram_id));
        }
      }
      if (!recipientTelegramIds.size) return json({ ok: true, sent: false, reason: "no_other_member" });

      const { data: canonicalRecipientProfiles, error: recipientsError } = await admin
        .from("wishlist_profiles").select("telegram_id, chat_id")
        .in("telegram_id", Array.from(recipientTelegramIds));
      if (recipientsError) throw recipientsError;

      const recipientsByTelegramId = new Map();
      for (const profile of directProfileResult.data || []) {
        if (profile.telegram_id && String(profile.telegram_id) !== String(telegramUser.id)) {
          recipientsByTelegramId.set(String(profile.telegram_id), profile);
        }
      }
      for (const profile of canonicalRecipientProfiles || []) {
        if (String(profile.telegram_id) !== String(telegramUser.id)) {
          recipientsByTelegramId.set(String(profile.telegram_id), profile);
        }
      }
      const recipients = Array.from(recipientsByTelegramId.values());
      if (!recipients.length) return json({ ok: true, sent: false, reason: "recipient_not_linked" });

      const { data: sender } = await admin
        .from("wishlist_profiles").select("display_name")
        .eq("telegram_id", telegramUser.id).maybeSingle();
      const senderName = sender?.display_name || "Участник";
      const message = event === "new_wish"
        ? `✨ ${senderName} добавил(а) новое желание:\n«${wishText}»`
        : event === "completed_wish"
          ? `💗 ${senderName} отметил(а) желание выполненным:\n«${wishText}»`
          : `🌷 ${senderName} снова открыл(а) желание:\n«${wishText}»`;

      let sent = 0;
      for (const recipient of recipients) {
        const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: recipient.chat_id, text: message }),
          signal: AbortSignal.timeout(10_000)
        });
        if (response.ok) sent++;
        else console.error("Telegram notification failed:", response.status);
      }
      return json({ ok: true, sent: sent > 0, recipientCount: recipients.length, sentCount: sent });
    }

    return json({ error: "Unknown action" }, 400);
  } catch {
    // Diagnostic text from providers can include request URLs and personal fields.
    console.error("OurWishlist API request failed");
    return json({ error: "Не удалось выполнить запрос. Попробуйте позже." }, 500);
  }
});
