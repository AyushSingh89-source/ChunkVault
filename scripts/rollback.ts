import { db } from "../packages/core";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const id = randomUUID(),
  c = await db.connect();
await c.query("begin");
await c.query("insert into users(id,email,password) values($1,$2,'disabled')", [
  id,
  id,
]);
await c.query("insert into jobs(kind) values($1)", [id]);
c.release(true);
assert.equal(
  (await db.query("select from users where id=$1", [id])).rowCount,
  0,
);
assert.equal(
  (await db.query("select from jobs where kind=$1", [id])).rowCount,
  0,
);
console.log("metadata and job rollback on disconnect passed");
await db.end();
