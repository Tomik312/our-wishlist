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

// Only choose from the rendered view. Never reorder wishes or change their state.
export function randomWishIds<T extends Pick<SyncedWish, "id" | "done">>(visible: readonly T[], pending: ReadonlySet<string>) {
  return visible.filter(wish => !wish.done && !pending.has(wish.id)).map(wish => wish.id);
}

export function pickWishId(ids: readonly string[], random = Math.random): string | undefined {
  return ids.length ? ids[Math.floor(random() * ids.length)] : undefined;
}

export function summarizeWishes<T extends Orderable>(wishes: readonly T[]) {
  let priority: T | undefined;
  let completed = 0;
  const latest: T[] = [];
  for (const wish of wishes) {
    if (wish.done) completed++;
    else if (!priority || compareWishes(wish, priority, "priority-first") < 0) priority = wish;
    // Keep at most three so we can omit the priority wish and still show two recent wishes.
    const index = latest.findIndex(item => compareWishes(wish, item, "newest") < 0);
    if (index >= 0) latest.splice(index, 0, wish);
    else if (latest.length < 3) latest.push(wish);
    if (latest.length > 3) latest.pop();
  }
  return { total: wishes.length, completed, priority, recent: latest.filter(w => w.id !== priority?.id).slice(0, 2) };
}
