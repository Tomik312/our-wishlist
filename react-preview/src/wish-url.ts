/** Empty string means omitted, null means invalid; otherwise returns a normalized HTTP(S) URL. */
export function normalizeWishUrl(value: unknown): string | null {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.length > 2048) return null;

  const candidate = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : "https://" + raw;
  try {
    const parsed = new URL(candidate);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}
