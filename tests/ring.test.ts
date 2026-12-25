import { it, expect } from "vitest";
import { place, ring } from "../packages/ring";
const nodes = [1, 2, 3, 4].map((i) => ({
  id: "store" + i,
  status: "active",
  stats: { free: 100, used: 0, capacity: 100 },
}));
it("distinct, stable, minimal changes on join", () => {
  expect(ring(nodes).length).toBe(512);
  for (let i = 0; i < 300; i++) {
    const a = place(nodes.slice(0, 3), String(i), 1),
      b = place(nodes, String(i), 1);
    expect(new Set(a).size).toBe(2);
    if (b[0] !== "store4") expect(b[0]).toBe(a[0]);
  }
});
it("exclude draining and full", () => {
  expect(
    place([{ ...nodes[0], status: "draining" }, nodes[1]], "a", 1),
  ).toEqual(["store2"]);
  expect(place(nodes, "b", 90)).toEqual([]);
});
