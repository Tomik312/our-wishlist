type Searchable = {text?: string | null; description?: string | null};
type Cached = {text: Searchable["text"]; description: Searchable["description"]; folded: string};

export function wishMatchesSearch(wish: Searchable, term: string): boolean {
  return (String(wish.text || "") + " " + String(wish.description || "")).toLocaleLowerCase().includes(term);
}

// A search session may reuse a long lowercase projection across keystrokes or
// unrelated Realtime events. Never persist it in storage or retain the row;
// callers discard the matcher as soon as the query clears or the room changes.
export function createWishSearchMatcher(maxFoldedChars = 1_000_000) {
  const values = new WeakMap<Searchable, Cached>();
  // Bound cumulative new strings, even if a single search session sees many
  // replacements. Replaced/deleted rows may still be reclaimed by the GC.
  let remaining = maxFoldedChars;
  return (wish: Searchable, term: string): boolean => {
    const cached = values.get(wish);
    if (cached && cached.text === wish.text && cached.description === wish.description) {
      return cached.folded.includes(term);
    }
    const folded = (String(wish.text || "") + " " + String(wish.description || "")).toLocaleLowerCase();
    if (folded.length <= remaining) {
      remaining -= folded.length;
      values.set(wish, {text: wish.text, description: wish.description, folded});
    } else {
      values.delete(wish);
    }
    return folded.includes(term);
  };
}
