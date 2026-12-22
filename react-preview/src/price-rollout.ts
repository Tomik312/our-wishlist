import {useSyncExternalStore} from "react";
// Supported by the shipped client, but only visible after a successful room projection.
const override = import.meta.env.VITE_OURWISHLIST_PRICE;
export const priceReleaseEnabled = override === undefined || override === "1";
let available = false;
const listeners = new Set<() => void>();
export const hasPrices = () => available;
export function setPriceAvailability(value: boolean) {
  const next = priceReleaseEnabled && value;
  if (next === available) return;
  available = next;
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {listeners.add(fn);return () => {listeners.delete(fn);};};
export const usePrices = () => useSyncExternalStore(subscribe, hasPrices);
