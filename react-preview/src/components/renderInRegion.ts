import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

// Only the compatibility bridge uses synchronous paint. Its follow-up code
// immediately looks for focus targets and transition origins in these regions.
const roots = new WeakMap<HTMLElement, Root>();
export function renderInRegion(host: HTMLElement, view: ReactNode) {
  let root = roots.get(host);
  if (!root) {
    root = createRoot(host);
    roots.set(host, root);
  }
  flushSync(() => root!.render(view));
}
