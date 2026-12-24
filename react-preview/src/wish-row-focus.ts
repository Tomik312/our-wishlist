// Group headings are siblings of rows, not actions or valid focus-return targets.
export function adjacentWishRow(row: Element | null, direction: "nextElementSibling" | "previousElementSibling") {
  let candidate = row?.[direction] ?? null;
  while (candidate && !candidate.matches(".wish[data-wish-id]")) candidate = candidate[direction];
  return candidate;
}

// A native disabled check can blur to the document during a write. The list's
// neutral row fallback prevents Enter from reaching another wish; once the
// operation settles, return to that same check only if the user did not move.
export function retainWishCheckFocus(list: HTMLElement, id: string | number) {
  const doc = list.ownerDocument, button = doc.activeElement;
  if (!(button instanceof HTMLButtonElement) || !button.matches(".check-button")) return () => {};
  const row = button.parentElement;
  if (!row || row.parentElement !== list || row.dataset.wishId !== String(id)) return () => {};

  const tracking = new AbortController();
  const options = { capture: true, signal: tracking.signal };
  const cancel = () => tracking.abort();
  doc.addEventListener("focusin", event => {
    if (event.target !== button && event.target !== row) cancel();
  }, options);
  doc.addEventListener("pointerdown", cancel, options);
  doc.addEventListener("keydown", event => {
    if (event.key === "Tab" || event.key === "Escape") cancel();
  }, options);

  return (restore: boolean) => {
    const uninterrupted = !tracking.signal.aborted;
    tracking.abort();
    if (!restore || !uninterrupted || doc.hidden || button.disabled || !button.isConnected
        || button.parentElement !== row || row.parentElement !== list || row.closest("[hidden],[inert]")) return;
    if (doc.activeElement === row || doc.activeElement === doc.body) button.focus({ preventScroll: true });
  };
}
