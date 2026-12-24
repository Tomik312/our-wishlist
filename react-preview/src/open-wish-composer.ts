export const composerPhone = "(max-width: 760px)";
export const composerModalSelector = "#addWishComposer[data-sheet-modal]";

export function closeComposerSheet(sheet: HTMLDialogElement | null) {
  if (!sheet) return;
  if (sheet.hasAttribute("open")) {
    if (typeof sheet.close === "function") sheet.close();
    else sheet.removeAttribute("open");
  }
  sheet.removeAttribute("data-sheet-modal");
  document.documentElement.removeAttribute("data-wish-sheet-modal");
}

// Native dialog predates the :modal selector on some of our supported browsers.
// A browser without showModal/close can still use the same accessible inline form.
export function showComposerSheet(sheet: HTMLDialogElement, wantsModal: boolean) {
  const modal = wantsModal && typeof sheet.showModal === "function" && typeof sheet.close === "function";
  if (sheet.hasAttribute("open") && sheet.hasAttribute("data-sheet-modal") === modal) return false;
  closeComposerSheet(sheet);
  if (modal) {
    sheet.showModal();
    sheet.setAttribute("data-sheet-modal", "");
    document.documentElement.setAttribute("data-wish-sheet-modal", "");
  } else {
    sheet.setAttribute("open", "");
  }
  return true;
}

// Restore the draft in the opening gesture. Native <details> toggle events run
// later: applying these changes there can undo the user's next tap or focus.
export function openWishComposer(composer: HTMLDetailsElement | null) {
  if (!composer) return;
  if (!composer.open) {
    const group = composer.querySelector<HTMLDetailsElement>("#wishUrlDisclosure");
    if (group && Array.from(group.querySelectorAll<HTMLInputElement>("input")).some(field => field.value.trim())) {
      group.open = true;
    }
    composer.open = true;
  }
  // Enter the native top layer in the initiating gesture so iOS can open its keyboard.
  const sheet = composer.querySelector<HTMLDialogElement>("dialog");
  if (sheet) showComposerSheet(sheet, matchMedia(composerPhone).matches);
  const title = composer.querySelector<HTMLInputElement>("#wishInput");
  if (title && !title.disabled) title.focus({preventScroll: sheet?.hasAttribute("data-sheet-modal")});
}
