import { describe, expect, it } from "vitest";
import { reorder, type Placed } from "./reorder.ts";

const rows = (...ps: number[]): Placed[] => ps.map((position, i) => ({ id: "abcdefgh"[i], position }));
const order = (list: Placed[], changes: Map<string, number>) =>
  list
    .map((r) => ({ ...r, position: changes.get(r.id) ?? r.position }))
    .sort((a, b) => a.position - b.position)
    .map((r) => r.id)
    .join("");

describe("dragging rows", () => {
  const list = rows(1, 2, 3, 4);
  it("moves one row between two others, changing only that row", () => {
    const c = reorder(list, ["d"], "b", "before");
    expect([...c.keys()]).toEqual(["d"]);
    expect(order(list, c)).toBe("adbc");
  });
  it("moves to the top and the bottom", () => {
    expect(order(list, reorder(list, ["c"], "a", "before"))).toBe("cabd");
    expect(order(list, reorder(list, ["a"], "d", "after"))).toBe("bcda");
    expect(order(list, reorder(list, ["a"], null, "after"))).toBe("bcda");
  });
  it("moves several selected rows together, keeping their order", () => {
    expect(order(list, reorder(list, ["a", "c"], "d", "after"))).toBe("bdac");
  });
  it("renumbers when the list is shown in another order (sorted)", () => {
    const sorted = [list[2], list[0], list[3], list[1]]; // c a d b
    const c = reorder(sorted, ["b"], "a", "before");
    expect(order(list, c)).toBe("cbad");
  });
  it("does nothing when dropped onto itself", () => {
    expect(reorder(list, ["b"], "b", "after").size).toBe(0);
  });
  it("keeps working when positions get very close", () => {
    let l = rows(1, 1.0000001, 3);
    const c = reorder(l, ["c"], "b", "before");
    expect(order(l, c)).toBe("acb");
  });
});
