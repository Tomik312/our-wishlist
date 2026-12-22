// Merge only fields that the author changed since opening this edit. A known
// conflicting partner update must not be silently overwritten. This client-side
// check does not claim to detect a server change that has not been observed.
type EditableWish = { text: string; url?: string | null; description?: string | null; planned_for?: string | null; estimated_price_kopecks?: number | null; category_id?: string | null };
type Field = keyof EditableWish;
type EditDecision =
  | { kind: "unchanged" }
  | { kind: "conflict"; field: Field }
  | { kind: "update"; patch: Partial<EditableWish> };

export function planWishEdit(opened: EditableWish, draft: EditableWish, latest: EditableWish): EditDecision {
  const patch: Partial<EditableWish> = {};
  for (const field of ["text", "description", "url", "category_id", "planned_for"] as const) {
    // Older builds and disabled rooms do not submit this field at all.
    if ((field === "category_id" || field === "planned_for") && !(field in draft)) continue;
    const before = opened[field] ?? "";
    const desired = draft[field] ?? "";
    const current = latest[field] ?? "";
    if (desired === before || desired === current) continue;
    if (current !== before) return { kind: "conflict", field };
    if (field === "text") patch.text = desired;
    else patch[field] = desired || null;
  }
  if (Object.hasOwn(draft,"estimated_price_kopecks")) {
    const before = opened.estimated_price_kopecks ?? null;
    const desired = draft.estimated_price_kopecks ?? null;
    const current = latest.estimated_price_kopecks ?? null;
    if (desired !== before && desired !== current) {
      if (current !== before) return {kind:"conflict", field:"estimated_price_kopecks"};
      patch.estimated_price_kopecks = desired;
    }
  }
  return Object.keys(patch).length ? { kind: "update", patch } : { kind: "unchanged" };
}
