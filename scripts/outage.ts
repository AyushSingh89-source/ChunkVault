import { db, tx } from "../packages/core";
import { reconcile } from "../packages/repair";
import { rpc, sha, read } from "../packages/io";
import { randomUUID } from "node:crypto";
import { place, statusSQL, timeout } from "../packages/ring";
import assert from "node:assert/strict";
const nodes = (await db.query(statusSQL, [timeout])).rows;
let uid: string;
do {
  uid = randomUUID();
} while (!place(nodes, sha(uid), 36).includes("store1"));
const p = { uid, digest: sha(uid), bytes: 36 };
await db.query(
  "insert into users(id,email,password) values($1,$2,'disabled')",
  [uid, uid],
);
const id = (
  await db.query(
    "insert into chunks(uid,digest,bytes,refs) values($1,$2,36,1) returning id",
    [uid, p.digest],
  )
).rows[0].id;
try {
  const initial = await tx((c) => reconcile(c, id, Buffer.from(uid)));
  assert(initial.includes("store1"));
  console.log("READY", initial);
  const t = Date.now();
  while (Date.now() - t < 75000) {
    await new Promise((r) => setTimeout(r, 2000));
    if (Date.now() - t < 8000) continue;
    const healthy = (
      await db.query(
        "select node from replicas where chunk=$1 and node!='store1' and status='healthy'",
        [id],
      )
    ).rows.map((x) => x.node);
    assert.equal((await read({ ...p, nodes: healthy })).toString(), uid);
    if (healthy.length === 2) {
      console.log("recovered ms", Date.now() - t);
      break;
    }
  }
  assert(Date.now() - t < 75000);
} finally {
  for (let i = 0; i < 30; i++) {
    try {
      await rpc("store1", p, "DELETE");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  for (const n of ["store2", "store3"]) await rpc(n, p, "DELETE");
  await db.query("delete from chunks where id=$1", [id]);
  await db.query("delete from users where id=$1", [uid]);
  await db.end();
}
