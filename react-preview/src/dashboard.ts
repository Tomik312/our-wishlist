import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type WishPreview = { id: string | number; text: string; done: boolean; priority: number; category_id?: string | null; planned_for?: string | null };
type Preview = WishPreview;
type Summary = {
  total: number;
  completed: number;
  featured: Preview[];
  recent: Preview[];
};
type Filter = "all" | "active" | "done";
let summary: Summary = { total: 0, completed: 0, featured: [], recent: [] };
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
  return a?.id === b?.id && a?.text === b?.text && a?.done === b?.done && a?.priority === b?.priority && a?.category_id === b?.category_id && a?.planned_for === b?.planned_for;
}

function copyPreview({ id, text, done, priority, category_id, planned_for }: Preview): Preview {
  return { id, text, done, priority, category_id, planned_for };
}

function sameRows(a: Preview[], b: Preview[]) {
  return a.length === b.length && a.every((wish, i) => samePreview(wish, b[i]));
}

export function updateDashboard(next: Summary) {
  if (summary.total === next.total && summary.completed === next.completed
      && sameRows(summary.featured, next.featured) && sameRows(summary.recent, next.recent)) return;

  // Copy the values used by React, not the mutable wishlist rows.
  summary = { total: next.total, completed: next.completed,
    featured: next.featured.map(copyPreview), recent: next.recent.map(copyPreview) };
  flushSync(() => subscribers.forEach(notify => notify()));
}
export const dashboardActions = {
  openList: () => summary.total ? show("all") : open(),
  filter: (filter: Filter) => show(filter),
  openWish: (wish?: Preview) => { if (wish) show("all", String(wish.id)); }
};
