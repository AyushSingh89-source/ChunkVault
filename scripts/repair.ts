import { db, tx } from "../packages/core";
import { reconcile, queue, work } from "../packages/repair";
import { read, rpc, sha } from "../packages/io";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const uid = randomUUID(),
  data = Buffer.from(uid),
  digest = sha(data),
  p = { uid, digest, bytes: data.length };
await db.query(
  "insert into users(id,email,password) values($1,$2,'disabled')",
  [uid, uid],
);
const id = (
  await db.query(
    "insert into chunks(uid,digest,bytes,refs) values($1,$2,$3,1) returning id",
    [uid, digest, data.length],
  )
).rows[0].id;
let offline = "";
try {
  const nodes = await tx((c) => reconcile(c, id, data));
  assert.equal(nodes.length, 2);
  assert((await rpc(nodes[0], p, "PATCH")).ok);
  assert.equal((await rpc(nodes[0], p)).status, 409);
  assert((await read({ ...p, nodes })).equals(data));
  await tx((c) => queue(c, id));
  await work();
  assert((await rpc(nodes[0], p)).ok);
  offline = nodes[1];
  await db.query("update nodes set mode='offline' where id=$1", [offline]);
  const repaired = await tx((c) => reconcile(c, id));
  assert.equal(repaired.length, 2);
  assert(!repaired.includes(offline));
  assert((await read({ ...p, nodes: repaired })).equals(data));
  console.log("corruption fallback, repair, failover OK", nodes, repaired);
} finally {
  await db.query("update nodes set mode='active' where id=$1", [offline]);
  for (const n of ["store1", "store2", "store3"]) await rpc(n, p, "DELETE");
  await db.query("delete from chunks where id=$1", [id]);
  await db.query("delete from users where id=$1", [uid]);
  await db.end();
}
