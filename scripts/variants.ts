import { block, begin, finish, receive, manifest } from "../packages/upload";
import { db, tx } from "../packages/core";
import { rf } from "../packages/repair";
import { sha, reconstruct } from "../packages/io";
import { randomBytes, randomUUID } from "node:crypto";
import { workspace } from "../apps/auth";
import assert from "node:assert/strict";
const uid = randomUUID();
const space = await tx(async (c) => {
  await c.query(
    "insert into users(id,email,password) values($1,$2,'disabled')",
    [uid, uid],
  );
  await c.query("insert into quotas values($1,$1,null,1073741824)", [uid]);
  return workspace(c, uid, "Benchmark");
});
const bytes = 10 * 1048576;
const data = randomBytes(bytes),
  digest = sha(data);
const start = Date.now();
const u = await begin(uid, space, "benchmark.bin", bytes);
for (let i = 0; i < bytes; i += block) {
  const b = data.subarray(i, i + block);
  await receive(uid, u.id, i / block, b, sha(b));
}
const file = await finish(uid, u.id, digest);
const mid = Date.now();
const parts = await tx(async (c) =>
  manifest(
    c,
    (await c.query("select current_version from entries where id=$1", [file]))
      .rows[0].current_version,
  ),
);
assert(parts.every((p) => p.nodes.length >= rf));
let n = 0;
for await (const b of reconstruct(parts, 0, bytes, digest)) n += b.length;
assert.equal(n, bytes);
console.log(
  JSON.stringify({
    bytes,
    rf,
    block,
    count: parts.length,
    uploadMs: mid - start,
    downloadMs: Date.now() - mid,
  }),
);
await db.query("delete from entries where id=$1", [file]);
await db.end();
