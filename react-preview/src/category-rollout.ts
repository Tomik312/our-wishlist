import { useSyncExternalStore } from "react";
// Compiled release switch. UI appears only after a successful category-capable read.
const releaseDefault = true;
const override = import.meta.env.VITE_OURWISHLIST_CATEGORIES;
export const categoryReleaseEnabled = override === undefined ? releaseDefault : override === "1";
let available = false;
const listeners = new Set<() => void>();
export const hasCategories = () => available;
export function setCategoryAvailability(value: boolean) {
  const next = categoryReleaseEnabled && value;
  if (next === available) return;
  available = next; for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener); return () => { listeners.delete(listener); };
};
export const useCategories = () => useSyncExternalStore(subscribe, hasCategories);
