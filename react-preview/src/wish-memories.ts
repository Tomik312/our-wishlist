type Source = { id: string; text: string; done: boolean; description?: string | null; category_id?: string | null; completed_at?: string | null };
export type Memory = { id: string; text: string; description: string; category: string | null; completedAt: number | null };
const titles = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

// Only a server-recorded instant can date a memory. Old snapshots contain none.
function completionTime(value: Source["completed_at"]): number | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const day = value.slice(0,10);
  return new Date(day+"T00:00:00Z").toISOString().slice(0,10) === day ? time : null;
}
export function collectMemories(rows: readonly Source[]): Memory[] {
  return rows.filter(wish => wish.done).map(wish => ({
    id: wish.id, text: wish.text, description: wish.description ?? "", category: wish.category_id ?? null,
    completedAt: completionTime(wish.completed_at)
  })).sort((a,b) => a.completedAt !== b.completedAt
    ? (b.completedAt ?? -Infinity) - (a.completedAt ?? -Infinity)
    : titles.compare(a.text,b.text) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Use the reader's calendar day for a real moment; it is not the wish's planned day.
export function memoryDay(time: number | null): string | null {
  if (time === null) return null;
  const date = new Date(time);
  return [String(date.getFullYear()).padStart(4,"0"),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}

type SourceView = { session: number; ready: boolean; pending: boolean; rows: readonly Source[] };
let read: () => SourceView = () => ({ session: 0, ready: false, pending: true, rows: [] });
let open: (id: string) => void = () => {};
let revision = 0;
const listeners = new Set<() => void>();
export function bindMemories(source: typeof read, select: typeof open) { read = source; open = select; }
export function readMemories() { return read(); }
export function openMemory(id: string) { open(id); }
export function subscribeMemories(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function memoryRevision() { return revision; }
export function notifyMemories() { revision++; listeners.forEach(listener => listener()); }
