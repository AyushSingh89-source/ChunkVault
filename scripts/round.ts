import { split, sha, rpc, reconstruct, Part } from "../packages/io";
import { Readable } from "node:stream";
import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const uid = randomUUID(),
  data = randomBytes(10485760),
  parts: Part[] = [];
try {
  for await (const b of split(Readable.from(data), 4194304)) {
    const p = {
      uid,
      bytes: b.length,
      digest: sha(b),
      nodes: ["store" + (parts.length + 1)],
    };
    parts.push(p);
    assert((await rpc(p.nodes[0], p, "PUT", b)).ok);
  }
  for (const [a, b] of [
    [0, data.length],
    [4000000, 8500000],
  ]) {
    const result = [];
    for await (const part of reconstruct(
      parts,
      a,
      b,
      a ? undefined : sha(data),
    ))
      result.push(part);
    assert(Buffer.concat(result).equals(data.subarray(a, b)));
  }
  console.log(
    "verified",
    parts.map((p) => p.bytes),
  );
} finally {
  for (const p of parts) await rpc(p.nodes[0], p, "DELETE");
}
