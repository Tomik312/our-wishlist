import type { SyncedWish } from "./wish-sync";

type SortMode = "newest" | "oldest" | "active-first" | "done-first" | "priority-first";
type Orderable = Pick<SyncedWish, "id" | "done" | "priority" | "created_at">;

function submillisecondMicros(timestamp: string): number {
  // PostgreSQL timestamptz has up to six fractional digits; Date.parse keeps three.
  const digits = /\.\d{3}(\d{1,3})/.exec(timestamp)?.[1];
  return digits ? Number(digits.padEnd(3, "0")) : 0;
}

// A sort and the postcard summary compare each row many times. Keep parsed
// instants only while their source rows live, and re-check the raw value because
// a controller reconciliation may change a row in place.
type Instant = { source: string | null; ms: number; micros: number };
const instants = new WeakMap<Orderable, Instant>();
function instant(row: Orderable): Instant {
  const source = row.created_at;
  const cached = instants.get(row);
  if (cached && cached.source === source) return cached;
  const time = source ? Date.parse(source) : NaN;
  const value = { source, ms: time || 0,
    micros: source && Number.isFinite(time) ? submillisecondMicros(source) : 0 };
  instants.set(row, value);
  return value;
}

function compareCreatedAt(a: Orderable, b: Orderable): number {
  if (a.created_at === b.created_at) return 0;
  const left = instant(a), right = instant(b);
  return left.ms - right.ms || left.micros - right.micros;
}

export function compareWishes(a: Orderable, b: Orderable, mode: SortMode): number {
  if (mode === "priority-first" || mode === "active-first" || mode === "done-first") {
    const status = Number(a.done) - Number(b.done);
    if (status) return mode === "done-first" ? -status : status;
    if (mode === "priority-first" && a.priority !== b.priority) return b.priority - a.priority;
  }
  const time = compareCreatedAt(a, b);
  if (time) return mode === "newest" || mode === "priority-first" ? -time : time;
  // Supabase UUIDs have a stable ordering regardless of device locale or event arrival.
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Keep only enough candidates for the two priority rows and two distinct recent rows.
function addNewest<T extends Orderable>(items: T[], wish: T, limit: number) {
  const length = items.length;
  // Existing slots are ordered newest first. Shift at most four references;
  // don't allocate an intermediate array for each accepted candidate.
  let index = 0;
  while (index < length && compareWishes(wish, items[index], "newest") >= 0) index++;
  if (index >= limit) return;
  for (let i = Math.min(length, limit - 1); i > index; i--) items[i] = items[i-1];
  items[index] = wish;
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
