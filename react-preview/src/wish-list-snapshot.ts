export type Wish = {
  id: string | number;
  text: string;
  description?: string;
  done: boolean;
  priority?: number;
  category_id?: string | null;
  planned_for?: string | null;
  estimated_price_kopecks?: number | null;
};

export type RowState = { wish: Wish; editing: boolean; pending: boolean; url: string };
export type RowsState<A> = { kind: "rows"; rows: RowState[]; groupPriorities: boolean; actions: A };
type Snapshot<A> = RowsState<A> & { capabilities: number };

function sameRow(a: RowState, b: RowState) {
  const x = a.wish, y = b.wish;
  // All fields forwarded to WishRow, including values mutated in place by the controller.
  return a.editing === b.editing && a.pending === b.pending && a.url === b.url
    && x.id === y.id && x.text === y.text && x.description === y.description && x.done === y.done
    && x.priority === y.priority && x.category_id === y.category_id
    && x.planned_for === y.planned_for && x.estimated_price_kopecks === y.estimated_price_kopecks;
}

function sameActions<A extends Record<string, unknown>>(a: A, b: A) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

// Own the scalar snapshot. Reuse unchanged rows and allocate no new projection
// when filtering or unrelated partner events leave the visible result unchanged.
export function snapshotWishRows<A extends Record<string, unknown>>(
  previous: Snapshot<A> | undefined, current: RowsState<A>, capabilities: number
): Snapshot<A> {
  const old = previous?.rows;
  let rows: RowState[] | undefined = old && old.length === current.rows.length ? undefined : [];
  let byId: Map<Wish["id"], RowState> | undefined;
  for (let i = 0; i < current.rows.length; i++) {
    const row = current.rows[i];
    let prior = old?.[i];
    if (prior && prior.wish.id !== row.wish.id) {
      // A filter or sort can move existing rows. Build the lookup only when
      // their positions actually differ, never in the unchanged fast path.
      if (!byId) {
        byId = new Map();
        for (const item of old!) byId.set(item.wish.id, item);
      }
      prior = byId.get(row.wish.id);
      rows ??= old!.slice(0, i);
    } else if (!prior && byId) prior = byId.get(row.wish.id);
    if (prior && sameRow(prior, row)) rows?.push(prior);
    else {
      rows ??= old!.slice(0, i);
      rows.push({ ...row, wish: { ...row.wish } });
    }
  }
  if (!rows && previous && previous.groupPriorities === current.groupPriorities
      && previous.capabilities === capabilities && sameActions(previous.actions, current.actions)) return previous;
  return { ...current, rows: rows ?? old!, actions: { ...current.actions }, capabilities };
}
