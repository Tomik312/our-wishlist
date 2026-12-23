/** Transient paint only; React still owns the button, its accessible state and the list.
 * Resolve after the acknowledged render: the chosen row can move or disappear while saving.
 */
export function indicateConfirmedWish(list: HTMLElement, id: string | number) {
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  if (document.hidden || preference.matches) return;
  const check = list.querySelector<HTMLButtonElement>(
    `[data-wish-id="${CSS.escape(String(id))}"] > .check-button[aria-pressed="true"]`
  );
  if (!check || check.closest('[hidden],[inert]') || check.hasAttribute('data-wish-confirmed')) return;
  check.setAttribute('data-wish-confirmed', '');
  // Do not let a previously confirmed wish animate again if motion is re-enabled
  // before the cleanup timer runs (e.g. after the WebView has been suspended).
  const finish = () => {
    check.removeAttribute('data-wish-confirmed');
    window.clearTimeout(timer);
    if (preference.removeEventListener) preference.removeEventListener('change', finish);
    else preference.removeListener(finish);
  };
  const timer = window.setTimeout(finish, 500);
  if (preference.addEventListener) preference.addEventListener('change', finish);
  else preference.addListener(finish);
}
