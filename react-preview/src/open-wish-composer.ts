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
  const title = composer.querySelector<HTMLInputElement>("#wishInput");
  if (title && !title.disabled) title.focus();
}
