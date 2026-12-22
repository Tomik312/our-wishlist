type Source = { id: string; text: string; done: boolean; description?: string | null; category_id?: string | null };
export type Memory = { id: string; text: string; description: string; category: string | null };
const titles = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

// The schema has creation/planned dates, not a completion date. Do not invent a timeline.
export function collectMemories(rows: readonly Source[]): Memory[] {
  return rows.filter(wish => wish.done).map(wish => ({
    id: wish.id, text: wish.text, description: wish.description ?? "", category: wish.category_id ?? null
  })).sort((a,b) => titles.compare(a.text,b.text) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
