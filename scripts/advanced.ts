import { db, tx } from "../packages/core";
import {
  begin,
  receive,
  finish,
  progress,
  block,
  cancel,
} from "../packages/upload";
import { collect, plan, retire } from "../packages/maintenance";
import { randomUUID, randomBytes } from "node:crypto";
import { work } from "../packages/repair";
import { sha, rpc } from "../packages/io";
import { place, statusSQL, timeout } from "../packages/ring";
import assert from "node:assert/strict";
const u = randomUUID(),
  s = randomUUID(),
  o = randomUUID();
await db.query(
  "insert into users(id,email,password) values($1,$2,'disabled')",
  [u, u],
);
await db.query("insert into orgs values($1,'test')", [o]);
await db.query("insert into spaces values($1,$2,'test')", [s, o]);
await db.query("insert into access values($1,$2)", [u, s]);
await db.query("insert into quotas values($1,$1,null,$3),($2,null,$2,$3)", [
  u,
  o,
  block * 3,
]);
const nodes = (await db.query(statusSQL, [timeout])).rows;
let b = randomBytes(64);
while (
  !place(
    [...nodes.filter((n) => n.id !== "store4"), { ...nodes[0], id: "store4" }],
    sha(b),
    64,
  ).includes("store4")
)
  b = randomBytes(64);
const a = randomBytes(block);
const session = await begin(u, s, "first", block + 64);
await receive(u, session.id, 0, a, sha(a));
await assert.rejects(finish(u, session.id));
assert.equal((await progress(u, session.id)).parts.length, 1);
assert.equal(
  (await db.query("select from entries where uid=$1", [u])).rowCount,
  0,
);
await Promise.all([
  receive(u, session.id, 1, b, sha(b)),
  receive(u, session.id, 0, a, sha(a)),
]);
const file = await finish(u, session.id, sha(Buffer.concat([a, b])));
assert.equal(await finish(u, session.id), file);
const next = await begin(u, s, "copy", 64);
await receive(u, next.id, 0, b, sha(b));
await finish(u, next.id);
const part = (
  await db.query("select * from chunks where uid=$1 and digest=$2", [u, sha(b)])
).rows[0];
assert.equal(part.refs, "2");
const results = await Promise.allSettled([
  begin(u, s, "a", block),
  begin(u, s, "b", block),
]);
assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
for (const r of results)
  if (r.status === "fulfilled") await cancel(u, r.value.id);
console.log("EXPAND");
for (let i = 0; i < 45; i++) {
  if (
    (
      await db.query(
        "select from nodes where id='store4' and beat>now()-interval '10 seconds'",
      )
    ).rowCount
  )
    break;
  await new Promise((r) => setTimeout(r, 1000));
}
await plan();
for (let i = 0; i < 20; i++) {
  await work();
  await retire();
  if (
    (
      await db.query(
        "select from replicas where chunk=$1 and node='store4' and status='healthy'",
        [part.id],
      )
    ).rowCount
  )
    break;
}
assert((await rpc("store4", part, "HEAD")).ok);
await db.query("delete from entries where id=$1", [file]);
await collect(0);
assert.equal(
  (await db.query("select refs from chunks where id=$1", [part.id])).rows[0]
    .refs,
  "1",
);
await db.query("delete from entries where uid=$1", [u]);
await collect(0);
await collect(0);
assert.equal(
  (await db.query("select from chunks where uid=$1", [u])).rowCount,
  0,
);
console.log("resume, parallel, dedup, quotas, expansion, GC OK");
await db.end();
