import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const MINI_APP_URL = "https://tomik312.github.io/our-wishlist/?v=4cc20de93371e51b3dd422c7cd16dd24faee330d";
const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const TELEGRAM_REQUEST_TIMEOUT_MS = 10_000;

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index++) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

async function readBoundedBody(req: Request) {
  const declaredLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BODY_BYTES) {
    return { error: "too_large" as const };
  }

  const reader = req.body?.getReader();
  if (!reader) return { error: "missing" as const };

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_WEBHOOK_BODY_BYTES) {
      await reader.cancel();
      return { error: "too_large" as const };
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder().decode(bytes) };
}

async function telegramRequest(method: string, botToken: string, body: unknown) {
  return await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS)
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("OurWishlist Telegram webhook is running", { status: 200 });
  }

  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");

  if (!botToken || !webhookSecret) {
    console.error("Telegram configuration check:", {
      TELEGRAM_BOT_TOKEN_present: Boolean(botToken),
      TELEGRAM_WEBHOOK_SECRET_present: Boolean(webhookSecret)
    });
    return new Response("Bot is not configured", { status: 503 });
  }

  const suppliedSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!constantTimeEqual(suppliedSecret, webhookSecret)) {
    return new Response("Forbidden", { status: 403 });
  }

  try {
    const body = await readBoundedBody(req);
    if ("error" in body) {
      return new Response(body.error === "too_large" ? "Payload too large" : "Missing request body", {
        status: body.error === "too_large" ? 413 : 400
      });
    }

    let update: Record<string, unknown>;
    try {
      const parsed = JSON.parse(body.text);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return new Response("Invalid update", { status: 400 });
      }
      update = parsed as Record<string, unknown>;
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const message = update.message && typeof update.message === "object"
      ? update.message as Record<string, unknown>
      : null;
    const messageText = message?.text;
    if (typeof messageText !== "string" || !/^\/start(?:@\w+)?(?:\s|$)/.test(messageText)) {
      return new Response("ok", { status: 200 });
    }

    const chat = message?.chat && typeof message.chat === "object"
      ? message.chat as Record<string, unknown>
      : null;
    const chatId = chat?.id;
    if (typeof chatId !== "number" || !Number.isSafeInteger(chatId)) {
      return new Response("Invalid Telegram chat", { status: 400 });
    }

    // Keep Telegram's persistent chat menu pointed at the same versioned Mini App
    // as the fresh /start inline button, including on mobile Telegram WebViews.
    try {
      const menuResponse = await telegramRequest("setChatMenuButton", botToken, {
        chat_id: chatId,
        menu_button: {
          type: "web_app",
          text: "Открыть вишлист",
          web_app: { url: MINI_APP_URL }
        }
      });
      const menuResult = await menuResponse.json().catch(() => null);
      if (!menuResponse.ok || !menuResult?.ok) {
        console.error("Telegram setChatMenuButton failed:", menuResponse.status, menuResult?.description ?? "Unknown error");
      }
    } catch (menuError) {
      console.error("Telegram menu button update failed:", menuError);
    }

    const greeting =
      "Привет! 💗\n\n" +
      "Добро пожаловать в OurWishlist — наше маленькое место для больших желаний. ✨\n\n" +
      "Добавляйте то, о чём мечтаете, отмечайте исполненное и радуйтесь каждому желанию вместе!\n\n" +
      "Нажимай на кнопку ниже, чтобы открыть наш список 💞";

    const response = await telegramRequest("sendMessage", botToken, {
      chat_id: chatId,
      text: greeting,
      reply_markup: {
        inline_keyboard: [[{
          text: "💗 Открыть наш вишлист",
          web_app: { url: MINI_APP_URL }
        }]]
      }
    });
    const sendResult = await response.json().catch(() => null);

    if (!response.ok || !sendResult?.ok) {
      console.error("Telegram sendMessage failed:", response.status, sendResult?.description ?? "Unknown error");
      return new Response("Telegram API error", { status: 502 });
    }

    return new Response("ok", { status: 200 });
  } catch (error) {
    console.error("Webhook error:", error);
    return new Response("Bad request", { status: 400 });
  }
});
