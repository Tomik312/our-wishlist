import { composerModalSelector } from "./open-wish-composer";

// A native sheet has its own scrolling context. A focused control can be
// clipped by its sticky header or a visual-only keyboard, even when WebKit
// considers focus() complete. Reveal it without moving the underlying page.
export function keepFocusedComposerFieldVisible(sheet: HTMLDialogElement) {
  const field = document.activeElement;
  const viewport = window.visualViewport;
  if (!sheet.hasAttribute("data-sheet-modal") || (viewport?.scale ?? 1) !== 1 ||
      !(field instanceof HTMLElement) || !field.matches("input:not([type=hidden]),textarea,select") || !sheet.contains(field)) return;
  const bounds = sheet.getBoundingClientRect();
  const rect = field.getBoundingClientRect();
  if (!rect.height || !bounds.height) return;
  const top = Math.max(bounds.top, sheet.querySelector(".wish-sheet-header")?.getBoundingClientRect().bottom ?? bounds.top) + 8;
  const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight)) -
    Math.max(8, parseFloat(getComputedStyle(sheet).paddingBottom) || 0);
  const delta = rect.bottom > bottom ? rect.bottom - bottom : rect.top < top ? rect.top - top : 0;
  if (Math.abs(delta) > 1) sheet.scrollBy({top:delta,behavior:"instant"});
}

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
      // A native sheet scrolls independently; never move the list behind it.
      const sheet = field.closest<HTMLDialogElement>(composerModalSelector);
      if (sheet) {
        keepFocusedComposerFieldVisible(sheet);
        return;
      }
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
  keepToastClearOfFocus(root, header, viewport);
}

// A live notification is allowed to move, rather than scrolling a user's
// draft or obscuring the field. Its normal fixed bottom inset (dock/safe area)
// remains the default. Recalculate only on focus, viewport/scroll or a toast
// change; nothing is measured while the toast is hidden.
function keepToastClearOfFocus(root: HTMLElement, header: HTMLElement | null, viewport: VisualViewport | null) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  let frame = 0;
  let clearance = 0;
  const setClearance = (value: number) => {
    if (value === clearance) return;
    clearance = value;
    if (value) toast.style.setProperty("--toast-focus-clearance", `${value}px`);
    else toast.style.removeProperty("--toast-focus-clearance");
  };
  const position = () => {
    frame = 0;
    const field = document.activeElement;
    if (!toast.classList.contains("show") || !(field instanceof HTMLElement) ||
      !root.contains(field) || !field.matches("input:not([type=hidden]), textarea, select") ||
      field.closest("[hidden], [inert]") || (viewport?.scale ?? 1) !== 1) {
      setClearance(0);
      return;
    }
    const rect = field.getBoundingClientRect();
    const box = toast.getBoundingClientRect();
    if (!rect.height || !box.height) { setClearance(0); return; }
    const layoutHeight = document.documentElement.clientHeight;
    const inset = parseFloat(getComputedStyle(toast).bottom) || 0;
    const defaultTop = layoutHeight - inset - box.height;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportBottom = Math.min(layoutHeight, viewportTop + (viewport?.height ?? window.innerHeight));
    // On mobile the topbar's padding is the resolved Telegram/device inset.
    const insetTop = header ? parseFloat(getComputedStyle(header).paddingTop) || 0 : 0;
    const ceiling = Math.max(viewportTop + insetTop, header?.getBoundingClientRect().bottom ?? viewportTop) + 8;
    // Keep the usual bottom clearance, including when a visual-only keyboard
    // shortens the visible viewport. Only choose the upper placement if needed.
    let top = viewportBottom - inset - box.height;
    if (rect.left < box.right && box.left < rect.right &&
      rect.top < top + box.height + 8 && rect.bottom + 8 > top &&
      ceiling <= top && ceiling + box.height + 8 <= rect.top) top = ceiling;
    setClearance(Math.max(0, Math.round(defaultTop - top)));
  };
  const schedule = () => {
    if (!toast.classList.contains("show")) {
      cancelAnimationFrame(frame);
      frame = 0;
      setClearance(0);
      return;
    }
    if (!frame) frame = requestAnimationFrame(position);
  };
  new MutationObserver(schedule).observe(toast, { attributes: true, attributeFilter: ["class"], childList: true, characterData: true, subtree: true });
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("scroll", schedule, { passive: true, capture: true });
  viewport?.addEventListener("resize", schedule, { passive: true });
  viewport?.addEventListener("scroll", schedule, { passive: true });
}
