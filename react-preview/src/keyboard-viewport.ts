// A soft keyboard can shrink only the visual viewport, leaving a focused field
// behind the keyboard. Do not follow ordinary scrolling, rotation, or pinch zoom.
export function keepFocusedWishFieldVisible(root: HTMLElement, header: HTMLElement | null) {
  const viewport = window.visualViewport;
  const read = () => ({ height: viewport?.height ?? window.innerHeight, width: window.innerWidth, scale: viewport?.scale ?? 1 });
  let previous = read();
  let pending = 0;
  let pendingField: HTMLElement | null = null;
  function resized() {
    const before = previous;
    const now = read();
    previous = now;
    if (now.width !== before.width || now.scale !== 1 || before.scale !== 1 || now.height > before.height + 1) {
      cancelAnimationFrame(pending);
      pending = 0;
      pendingField = null;
      return;
    }
    if (now.height >= before.height - .5 || (now.width > 760 && !matchMedia("(pointer:coarse)").matches)) return;
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !field.matches("input:not([type=hidden]), textarea, select") || !root.contains(field)) return;
    // Keep the first height in a resize burst: an intermediate visual viewport
    // may already exclude a field that was visible before the keyboard opened.
    if (pending && pendingField === field) return;
    cancelAnimationFrame(pending);
    pendingField = field;
    pending = requestAnimationFrame(() => {
      pending = 0;
      pendingField = null;
      if (field !== document.activeElement || field.closest("[hidden], [inert]") || !field.isConnected) return;
      const rect = field.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      if (!rect.height || rect.bottom < top || rect.top > top + before.height) return;
      const ceiling = Math.max(top, header?.getBoundingClientRect().bottom ?? top) + 8;
      const room = top + height - ceiling;
      const margin = Math.min(Math.max(8, parseFloat(getComputedStyle(field).scrollMarginBottom) || 0), Math.max(0, room - rect.height));
      const floor = top + height - margin;
      const delta = rect.bottom > floor ? rect.bottom - floor : rect.top < ceiling ? rect.top - ceiling : 0;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
    });
  }
  window.addEventListener("resize", resized, { passive: true });
  viewport?.addEventListener("resize", resized, { passive: true });
}
