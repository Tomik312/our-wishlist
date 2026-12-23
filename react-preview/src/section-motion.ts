// Treat the menu as a four-page booklet. Only the title and its caption
// settle into place; controls, forms and long wish lists stay put.
const order = ["wishes", "memories", "connection", "support"] as const;
type Page = typeof order[number];
let cancelCurrent: (() => void) | undefined;

export function presentSectionTurn(previous: Page, next: Page) {
  cancelCurrent?.();
  if (previous === next || document.hidden || !Element.prototype.animate) return;
  const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (preference.matches) return;
  const view = document.querySelector<HTMLElement>(`[data-app-view="${next}"]:not([hidden])`);
  const heading = view?.querySelector<HTMLElement>("h1");
  if (!heading) return;
  const caption = heading.parentElement?.querySelector<HTMLElement>(":scope > p");
  const sign = (order.indexOf(next) > order.indexOf(previous) ? 1 : -1) * (document.dir === "rtl" ? -1 : 1);
  const playing = new Set<Animation>();

  function release() {
    preference.removeEventListener?.("change", stopIfNeeded);
    document.removeEventListener("visibilitychange", stopIfNeeded);
    if (cancelCurrent === stop) cancelCurrent = undefined;
  }
  function stop() {
    for (const animation of playing) animation.cancel();
    playing.clear();
    release();
  }
  function stopIfNeeded() {
    if (preference.matches || document.hidden) stop();
  }
  function play(node: Element, id: string, dx: number, startOpacity: number, duration: number) {
    // No fill, no forced layout and no work on the JS thread between frames.
    const animation = node.animate([
      {transform:`translateX(${dx * sign}px)`,opacity:startOpacity},
      {transform:"translateX(0px)",opacity:1}
    ], {duration, easing:"cubic-bezier(.18,.72,.24,1)"});
    animation.id = "duet-section-" + id;
    playing.add(animation);
    animation.onfinish = animation.oncancel = () => {
      playing.delete(animation);
      if (!playing.size) release();
    };
  }
  // Focus, semantics and the loaded data never depend on animation support.
  try {
    cancelCurrent = stop;
    preference.addEventListener?.("change", stopIfNeeded);
    document.addEventListener("visibilitychange", stopIfNeeded);
    play(heading, "title", 12, .72, 230);
    if (caption) play(caption, "caption", 5, .82, 185);
  } catch {
    stop();
  }
}
