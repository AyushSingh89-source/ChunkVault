import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { db, tx } from "../packages/core";
import { reconcile } from "../packages/repair";
import { rpc, sha } from "../packages/io";
import { collect } from "../packages/maintenance";
const uid = randomUUID(),
  b = Buffer.from(uid);
await db.query(
  "insert into users(id,email,password) values($1,$2,'disabled')",
  [uid, uid],
);
const p = (
  await db.query(
    "insert into chunks(uid,digest,bytes) values($1,$2,$3) returning *",
    [uid, sha(b), b.length],
  )
).rows[0];
let nodes: string[] = [];
await assert.rejects(
  tx(async (c) => {
    nodes = await reconcile(c, p.id, b);
    throw Error("transfer done, transaction interrupted");
  }),
  /transaction interrupted/,
);
assert.equal(nodes.length, 2);
assert.equal(
  (await db.query("select from replicas where chunk=$1", [p.id])).rowCount,
  0,
);
for (const n of nodes) assert((await rpc(n, p, "HEAD")).ok);
await tx((c) => reconcile(c, p.id, b));
await assert.rejects(
  tx(async (c) => {
    await c.query("select from chunks where id=$1 and refs=0 for update", [
      p.id,
    ]);
    assert((await rpc(nodes[0], p, "DELETE")).ok);
    throw Error("partial cleanup");
  }),
  /partial cleanup/,
);
await db.query(
  "update chunks set touched=now()-interval '2 days' where id=$1",
  [p.id],
);
await collect(86400);
assert.equal(
  (await db.query("select from chunks where id=$1", [p.id])).rowCount,
  0,
);
for (const n of nodes) assert.equal((await rpc(n, p, "HEAD")).status, 404);
await db.query("delete from users where id=$1", [uid]);
await db.end();
console.log("replication rollback and partial GC replay passed");
