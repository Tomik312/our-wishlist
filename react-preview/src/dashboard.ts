import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

type Preview = { id: string | number; text: string };
type Summary = {
  total: number;
  completed: number;
  priority?: Preview;
  recent: Preview[];
};
type Filter = "all" | "active" | "done";
let summary: Summary = { total: 0, completed: 0, recent: [] };
let show: (filter: Filter, id?: string) => void = () => {};
let open: () => void = () => {};
const subscribers = new Set<() => void>();

function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function useDashboard() {
  return useSyncExternalStore(subscribe, () => summary);
}
export function bindDashboard(onShow: typeof show, onOpen: typeof open) {
  show = onShow;
  open = onOpen;
}
export function updateDashboard(next: Summary) {
  summary = next;
  flushSync(() => subscribers.forEach(notify => notify()));
}
export const dashboardActions = {
  openList: () => summary.total ? show("all") : open(),
  filter: (filter: Filter) => show(filter),
  openWish: (wish?: Preview) => { if (wish) show("all", String(wish.id)); }
};
