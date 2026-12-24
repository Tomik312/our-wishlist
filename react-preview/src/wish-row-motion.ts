import {adjacentWishRow} from "./wish-row-focus";

const idle = () => {};
const title = (row: Element | null) => row?.querySelector<HTMLElement>(".wish-text");
const onScreen = (r: DOMRect) => r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;

// Record only the affected label. No per-render measurements, full-list FLIP,
// text clones or animated hit targets. React can move/remove the row immediately.
export function prepareWishShift(list: HTMLElement, id: string | number, kind: "priority" | "trash" | "delete") {
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (document.hidden || preference.matches || list.closest("[hidden],[inert]")) return idle;
  const row = list.querySelector<HTMLElement>(`.wish[data-wish-id="${CSS.escape(String(id))}"]`);
  if (!row) return idle;
  const removed = kind !== "priority";
  const label = title(removed ? adjacentWishRow(row, "nextElementSibling") : row);
  // Dashboard previews can expand above the list when its first priority appears.
  // Measure list-local offsets so an upward reorder never looks like a downward one.
  const oldTop = label ? label.getBoundingClientRect().top - list.getBoundingClientRect().top : undefined;
  const oldScroll = window.scrollY;

  // Fade only an acknowledged archive while the existing reload is in flight.
  // Never wait for paint or insert a ghost of a removed partner's private wish.
  const leaving = kind === "trash" ? title(row) : null;
  if (leaving && onScreen(leaving.getBoundingClientRect())) leaving.setAttribute("data-duet-leaving", "");

  return (sameView = true) => {
    leaving?.removeAttribute("data-duet-leaving");
    if (!sameView || document.hidden || preference.matches || list.closest("[hidden],[inert]") ||
        Math.abs(window.scrollY - oldScroll) > 2 || (removed && list.contains(row))) return;
    const target = label && list.contains(label) ? label :
      removed ? list.querySelector<HTMLElement>(".wish-list-blank strong") : null;
    if (!target || !target.animate) return;
    const bounds = target.getBoundingClientRect();
    if (!onScreen(bounds)) return;
    const dy = target === label && oldTop !== undefined ? oldTop - (bounds.top - list.getBoundingClientRect().top) : 8;
    if (Math.abs(dy) < 1) return;
    const shift = Math.max(-18, Math.min(18, dy));
    let animation: Animation;
    try {
      animation = target.animate([{transform:`translateY(${shift}px)`,opacity:.68},{transform:"none",opacity:1}],
        {duration:220, easing:"cubic-bezier(.2,.76,.24,1)"});
    } catch { return; } // A WebView without working WAAPI still renders normally.
    animation.id = "duet-row-" + kind;
    const stop = () => { if (preference.matches || document.hidden) animation.cancel(); };
    preference.addEventListener?.("change", stop);
    document.addEventListener("visibilitychange", stop);
    animation.onfinish = animation.oncancel = () => {
      preference.removeEventListener?.("change", stop);
      document.removeEventListener("visibilitychange", stop);
    };
  };
}
