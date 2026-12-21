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

export function subscribeDashboard(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function useDashboard() {
  return useSyncExternalStore(subscribeDashboard, () => summary);
}
export function bindDashboard(onShow: typeof show, onOpen: typeof open) {
  show = onShow;
  open = onOpen;
}
function samePreview(a?: Preview, b?: Preview) {
  return a?.id === b?.id && a?.text === b?.text;
}

function copyPreview({ id, text }: Preview): Preview {
  return { id, text };
}

export function updateDashboard(next: Summary) {
  if (summary.total === next.total && summary.completed === next.completed
      && samePreview(summary.priority, next.priority)
      && summary.recent.length === next.recent.length
      && summary.recent.every((wish, index) => samePreview(wish, next.recent[index]))) return;

  // Copy the values used by React, not the mutable wishlist rows.
  summary = { total: next.total, completed: next.completed,
    priority: next.priority && copyPreview(next.priority), recent: next.recent.map(copyPreview) };
  flushSync(() => subscribers.forEach(notify => notify()));
}
export const dashboardActions = {
  openList: () => summary.total ? show("all") : open(),
  filter: (filter: Filter) => show(filter),
  openWish: (wish?: Preview) => { if (wish) show("all", String(wish.id)); }
};
