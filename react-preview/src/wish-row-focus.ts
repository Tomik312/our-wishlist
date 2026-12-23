// Group headings are siblings of rows, not actions or valid focus-return targets.
export function adjacentWishRow(row: Element | null, direction: "nextElementSibling" | "previousElementSibling") {
  let candidate = row?.[direction] ?? null;
  while (candidate && !candidate.matches(".wish[data-wish-id]")) candidate = candidate[direction];
  return candidate;
}
