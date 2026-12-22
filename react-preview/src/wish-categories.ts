// Fixed stable IDs are shared with the nullable SQL CHECK; labels can evolve independently.
export const categories = { outdoors:"Прогулки", food:"Еда", culture:"Культура",
  creative:"Творчество", travel:"Поездки", things:"Покупки" } as const;
export type CategoryId = keyof typeof categories;
export const normalizeCategory = (value: unknown): CategoryId | null =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(categories, value) ? value as CategoryId : null;
export function categoryLabel(value: unknown) {
  const key = normalizeCategory(value);
  return key ? categories[key] : "Без категории";
}
export const legacyWishColumns = "id, text, done, url, description, priority, created_at";
export const categoryWishColumns = legacyWishColumns + ", category_id";
export function missingCategoryColumn(err?: {code?: string; message?: string} | null): boolean {
  return !!err && (err.code === "42703" || err.code === "PGRST204") && /\bcategory_id\b/i.test(err.message ?? "");
}
