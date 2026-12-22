// A soft keyboard can shrink only the visual viewport, leaving a focused field
// behind the keyboard. Do not follow ordinary scrolling, rotation, or pinch zoom.
export function keepFocusedWishFieldVisible(root: HTMLElement, header: HTMLElement | null) {
  const viewport = window.visualViewport;
  const read = () => ({ height: viewport?.height ?? window.innerHeight, width: window.innerWidth, scale: viewport?.scale ?? 1 });
  let previous = read();
  let pending = 0;
  function resized() {
    const before = previous;
    const now = read();
    previous = now;
    if (now.width !== before.width || now.scale !== 1 || before.scale !== 1 || now.height > before.height + 1) {
      cancelAnimationFrame(pending);
      return;
    }
    if (now.height >= before.height - .5 || (now.width > 760 && !matchMedia("(pointer:coarse)").matches)) return;
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !field.matches("input:not([type=hidden]), textarea, select") || !root.contains(field)) return;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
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
