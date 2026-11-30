// Dragging rows to a new place. Rows keep a "position" number and views without a sort show rows
// in that order. Moving rows gives just them new numbers between their new neighbours; if the
// list isn't in position order (e.g. it's sorted by a column), everything shown is renumbered.

export interface Placed {
  id: string;
  position: number;
}

/**
 * New positions after moving the rows `moving` (kept in the order they're shown) to just before or
 * after `targetId` in `list` (the rows as shown). Returns only the rows whose position changes.
 */
export function reorder(list: Placed[], moving: string[], targetId: string | null, side: "before" | "after"): Map<string, number> {
  const set = new Set(moving);
  const movers = list.filter((r) => set.has(r.id));
  const rest = list.filter((r) => !set.has(r.id));
  const out = new Map<string, number>();
  if (!movers.length || (targetId && set.has(targetId))) return out;
  let at = targetId ? rest.findIndex((r) => r.id === targetId) : rest.length;
  if (at < 0) at = rest.length;
  else if (targetId && side === "after") at++;
  const next = [...rest.slice(0, at), ...movers, ...rest.slice(at)];

  const inOrder = rest.every((r, i) => i === 0 || rest[i - 1].position < r.position);
  if (inOrder) {
    const lo = rest[at - 1]?.position;
    const hi = rest[at]?.position;
    const n = movers.length;
    let place: ((i: number) => number) | null = null;
    if (lo === undefined && hi === undefined) place = (i) => i + 1;
    else if (lo === undefined) place = (i) => hi! - (n - i);
    else if (hi === undefined) place = (i) => lo + i + 1;
    else if ((hi - lo) / (n + 1) > 1e-6) place = (i) => lo + ((hi - lo) * (i + 1)) / (n + 1);
    if (place) {
      movers.forEach((r, i) => {
        const p = place!(i);
        if (p !== r.position) out.set(r.id, p);
      });
      return out;
    }
  }
  // Not in position order (or no room left between neighbours): number everything as shown.
  next.forEach((r, i) => {
    if (r.position !== i + 1) out.set(r.id, i + 1);
  });
  return out;
}
