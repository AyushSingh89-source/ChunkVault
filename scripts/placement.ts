import { db } from "../packages/core";
import { statusSQL, timeout, place } from "../packages/ring";
import { sha, rpc } from "../packages/io";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const uid = randomUUID(),
  body = Buffer.from(uid),
  digest = sha(body);
const nodes = (await db.query(statusSQL, [timeout])).rows;
const selected = place(nodes, digest, body.length);
assert.equal(selected.length, 2);
for (const node of selected) {
  assert((await rpc(node, { uid, digest }, "PUT", body)).ok);
}
for (const node of nodes) {
  assert.equal(
    (await rpc(node.id, { uid, digest }, "HEAD")).ok,
    selected.includes(node.id),
  );
}
for (const node of selected) await rpc(node, { uid, digest }, "DELETE");
console.log("placement verified", selected);
await db.end();
