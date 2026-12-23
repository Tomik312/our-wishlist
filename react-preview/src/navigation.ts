import { presentSectionTurn } from "./section-motion";
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Screen = "wishes" | "memories" | "connection" | "support";
let screen: Screen = "wishes";
let onIntent: (next: Screen) => void = () => {};
const subscribers = new Set<() => void>();

function subscribe(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}
export function useScreen() {
  return useSyncExternalStore(subscribe, () => screen);
}
export function selectScreen(next: Screen) {
  if (screen === next) return;
  const previous = screen;
  screen = next;
  flushSync(() => subscribers.forEach(notify => notify()));
  presentSectionTurn(previous, next);
}
export function bindScreenNavigation(navigate: (next: Screen) => void) {
  onIntent = navigate;
}
// A shortcut may itself disappear as soon as the target opens.
export function openSharedAccess() {
  onIntent("connection");
  document.getElementById("connectionHeading")?.focus({ preventScroll: true });
}
export function navigationProps(target: Screen, active: Screen) {
  const selected = target === active;
  return { className: selected ? "sidebar-link is-active" : "sidebar-link",
    "aria-current": selected ? "page" as const : undefined, onClick: () => {
      onIntent(target);
      // A chosen destination is a page change, not a dismissal. Start reading
      // at its heading; Escape/backdrop still take people back to the menu.
      if (selected) return;
      const heading = document.querySelector<HTMLElement>(`[data-app-view="${target}"]:not([hidden]) h1`);
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    } };
}
export function screenProps(target: Screen, active: Screen) {
  const hidden = target !== active;
  return { hidden, inert: hidden, "aria-hidden": hidden };
}
