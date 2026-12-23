import type { SyncedWish } from "./wish-sync";

type SortMode = "newest" | "oldest" | "active-first" | "done-first" | "priority-first";
type Orderable = Pick<SyncedWish, "id" | "done" | "priority" | "created_at">;

function submillisecondMicros(timestamp: string): number {
  // PostgreSQL timestamptz has up to six fractional digits; Date.parse keeps three.
  const digits = /\.\d{3}(\d{1,3})/.exec(timestamp)?.[1];
  return digits ? Number(digits.padEnd(3, "0")) : 0;
}

function compareCreatedAt(a: string | null, b: string | null): number {
  if (a === b) return 0;
  const timeA = Date.parse(a ?? "");
  const timeB = Date.parse(b ?? "");
  const diff = (timeA || 0) - (timeB || 0);
  if (diff) return diff;
  return (a && Number.isFinite(timeA) ? submillisecondMicros(a) : 0)
       - (b && Number.isFinite(timeB) ? submillisecondMicros(b) : 0);
}

export function compareWishes(a: Orderable, b: Orderable, mode: SortMode): number {
  if (mode === "priority-first" || mode === "active-first" || mode === "done-first") {
    const status = Number(a.done) - Number(b.done);
    if (status) return mode === "done-first" ? -status : status;
    if (mode === "priority-first" && a.priority !== b.priority) return b.priority - a.priority;
  }
  const time = compareCreatedAt(a.created_at, b.created_at);
  if (time) return mode === "newest" || mode === "priority-first" ? -time : time;
  // Supabase UUIDs have a stable ordering regardless of device locale or event arrival.
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Keep only enough candidates for the two postcards and two distinct recent rows.
function addNewest<T extends Orderable>(items: T[], wish: T, limit: number) {
  const index = items.findIndex(item => compareWishes(wish, item, "newest") < 0);
  if (index >= 0) items.splice(index, 0, wish);
  else if (items.length < limit) items.push(wish);
  if (items.length > limit) items.pop();
}
export function summarizeWishes<T extends Orderable>(wishes: readonly T[]) {
  const featured: T[] = [], latest: T[] = [];
  let completed = 0;
  for (const wish of wishes) {
    if (wish.done) completed++;
    else if (wish.priority === 3) addNewest(featured, wish, 2);
    addNewest(latest, wish, 4);
  }
  const recent = latest.filter(wish => !featured.some(card => card.id === wish.id)).slice(0, 2);
  return { total: wishes.length, completed, featured, recent };
}
