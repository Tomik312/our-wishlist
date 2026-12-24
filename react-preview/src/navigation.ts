import { dashboardActions } from "./dashboard";
import { trash, trashBuild } from "./trash-rollout";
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
// These are entry points into the existing wishlist, not extra screens or copies of room state.
export type WishShortcut = "list" | "calendar" | "generator" | "categories" | "trash";
export function openWishShortcut(target: WishShortcut) {
  onIntent("wishes"); // synchronously restores the main view and releases a mobile drawer's inert state
  if (target === "list") { dashboardActions.filter("all"); return; }
  if (target === "trash") { if (trashBuild) void trash.open(); return; }
  const calendar = target === "calendar";
  const details = calendar
    ? document.querySelector<HTMLDetailsElement>("#sharedPlanHost:not([hidden]) details.shared-plans")
    : document.querySelector<HTMLDetailsElement>("#wishlistTools");
  if (!details) return;
  const focusControl = () => {
    if (!details.open || details.closest("[hidden],[inert]")) return;
    const control = details.querySelector<HTMLElement>(
      calendar ? ":scope > summary" : target === "categories" ? "#wishCategoryFilter" : "#wishIdeaNext");
    if (control && !control.closest("[hidden]")) {
      control.focus({preventScroll:true});
      control.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
    }
  };
  if (details.open) { focusControl(); return; }
  // Existing toggle listeners reveal the popover and synchronize ARIA. Focus only afterwards.
  details.addEventListener("toggle", focusControl, {once:true});
  details.open = true;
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
