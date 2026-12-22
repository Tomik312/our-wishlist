export const MAX_KOPECKS = 999_999_999;
export function isWishPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_KOPECKS;
}
// undefined = invalid input, null = deliberately unset; 0 is a valid estimate.
export function parseWishPrice(input: string): number | null | undefined {
  if (input.length > 32) return undefined;
  const text = input.trim();
  if (!text) return null;
  const match = /^(\d{1,7}|\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,2})(?:[,.](\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  const n = Number(match[1].replace(/\s/g,"")) * 100 + Number((match[2] ?? "").padEnd(2,"0"));
  return isWishPrice(n) ? n : undefined;
}
export function editWishPrice(value: unknown): string {
  if (!isWishPrice(value)) return "";
  return String(Math.trunc(value / 100)) + (value % 100 ? "," + String(value % 100).padStart(2,"0") : "");
}
// Lazily reused: a default-off build or a list without prices pays no formatting cost.
const currency = new Map<number, Intl.NumberFormat>();
export function formatWishPrice(value: unknown): string {
  if (!isWishPrice(value)) return "";
  const digits = value % 100 ? 2 : 0;
  let format = currency.get(digits);
  if (!format) {
    format = new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",minimumFractionDigits:digits,maximumFractionDigits:digits});
    currency.set(digits,format);
  }
  return format.format(value/100);
}
export function missingPriceColumn(e?: {code?: string;message?: string}|null): boolean {
  return !!e && ["42703","PGRST204"].includes(e.code ?? "") && /\bestimated_price_kopecks\b/i.test(e.message ?? "");
}
