// The SDK is loaded by the host, so describe only the selected wishlist columns.
type WishRow = {
  id: string;
  category_id?: string | null;
  planned_for?: string | null;
  estimated_price_kopecks?: number | null;
  text: string;
  done?: boolean | null;
  url?: string | null;
  description?: string | null;
  priority?: number | string | null;
  created_at?: string | null;
};

export type SyncedWish = {
  id: string;
  category_id?: string | null;
  planned_for?: string | null;
  estimated_price_kopecks?: number | null;
  text: string;
  done: boolean;
  url: string | null;
  description: string;
  priority: 1 | 2 | 3;
  created_at: string | null;
};

type WishEvent =
  | { eventType: "INSERT" | "UPDATE"; new?: WishRow | null }
  | { eventType: "DELETE"; old?: { id?: string } | null };

type WishChange =
  | { kind: "refresh" | "unchanged" }
  | { kind: "delete"; id: string }
  | { kind: "append"; wish: SyncedWish }
  | { kind: "replace"; index: number; wish: SyncedWish };

function normalizeRow(row: WishRow, fallbackCreatedAt: string | null = null, withCategory = true, withPlans=true, withPrice=true): SyncedWish {
  const priority = Number(row.priority);
  const wish: SyncedWish = {
    id: row.id, text: row.text, done: Boolean(row.done), url: row.url || null,
    description: row.description || "", priority: priority === 1 || priority === 3 ? priority : 2,
    created_at: row.created_at || fallbackCreatedAt
  };
  if (withPlans && row.planned_for !== undefined) wish.planned_for = row.planned_for;
  if (withPrice && row.estimated_price_kopecks !== undefined) wish.estimated_price_kopecks = row.estimated_price_kopecks;
  if (withCategory && row.category_id !== undefined) wish.category_id = row.category_id;
  return wish;
}

export function readWishSnapshot(rows: readonly WishRow[] | null, excludedIds: ReadonlySet<string>): SyncedWish[] {
  const snapshot: SyncedWish[] = [];
  for (const row of rows ?? []) {
    if (!excludedIds.has(row.id)) snapshot.push(normalizeRow(row));
  }
  return snapshot;
}

function sameWish(a: SyncedWish, b: SyncedWish): boolean {
  return a.id === b.id && a.text === b.text && a.done === b.done &&
    a.url === b.url && a.description === b.description && a.priority === b.priority &&
    (a.estimated_price_kopecks ?? null) === (b.estimated_price_kopecks ?? null) &&
    a.created_at === b.created_at && (a.planned_for ?? null) === (b.planned_for ?? null) && (a.category_id ?? null) === (b.category_id ?? null);
}

export function sameWishSnapshot(a: readonly SyncedWish[], b: readonly SyncedWish[]): boolean {
  return a.length === b.length && a.every((row, i) => sameWish(row, b[i]));
}

// Return a decision; the controller owns the request generation, DOM and any I/O.
export function resolveWishChange(current: readonly SyncedWish[], event: WishEvent | null | undefined, withCategory = false, withPlans=false, options: {withPrice?: boolean} = {}): WishChange {
  if (event?.eventType === "DELETE") {
    return event.old?.id ? { kind: "delete", id: event.old.id } : { kind: "refresh" };
  }
  if (event?.eventType !== "INSERT" && event?.eventType !== "UPDATE") return { kind: "refresh" };
  const row = event.new;
  if (!row?.id || typeof row.text !== "string") return { kind: "refresh" };
  const index = current.findIndex(item => item.id === row.id);
  if (index < 0) {
    return event.eventType === "UPDATE" ? { kind: "refresh" } : { kind: "append", wish: normalizeRow(row, null, withCategory, withPlans, !!options.withPrice) };
  }
  const previous = current[index];
  const wish = normalizeRow(row, previous.created_at, withCategory, withPlans, !!options.withPrice);
  if(withPlans && row.planned_for===undefined && previous.planned_for!==undefined) wish.planned_for=previous.planned_for;
  if (withCategory && row.category_id === undefined && previous.category_id !== undefined) wish.category_id = previous.category_id;
  if (options.withPrice && row.estimated_price_kopecks === undefined && previous.estimated_price_kopecks !== undefined) wish.estimated_price_kopecks = previous.estimated_price_kopecks;
  return sameWish(previous, wish) ? { kind: "unchanged" } : { kind: "replace", index, wish };
}
