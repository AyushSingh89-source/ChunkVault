import { it, expect } from "vitest";
import { Readable } from "node:stream";
import { split, reconstruct, range, sha, Part } from "../packages/io";
for (const n of [0, 1, 8, 19, 104857600])
  it("roundtrip " + n, async () => {
    const size = n > 100 ? 4194304 : 8;
    const data = Buffer.alloc(n, 91),
      parts: Part[] = [],
      blocks: Buffer[] = [];
    for await (const b of split(
      Readable.from([data.subarray(0, 3), data.subarray(3)]),
      size,
    )) {
      blocks.push(b);
      parts.push({ uid: "", digest: sha(b), bytes: b.length, nodes: [] });
    }
    expect(parts.length).toEqual(Math.ceil(n / size));
    let j = 0,
      count = 0;
    for await (const b of reconstruct(
      parts,
      0,
      n,
      sha(data),
      async () => blocks[j++],
    ))
      count += b.length;
    expect(count).toBe(n);
    if (n) {
      j = 0;
      const r = reconstruct(parts, 0, n, "wrong", async () => blocks[j++]);
      await expect(
        (async () => {
          for await (const b of r) void b;
        })(),
      ).rejects.toThrow("bad file");
    }
  });
it("range", () => {
  expect(range("bytes=-4", 10)).toEqual([6, 10]);
  expect(() => range("bytes=10-", 10)).toThrow();
});
