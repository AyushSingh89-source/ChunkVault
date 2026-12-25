import { client, account, upload, sha } from "./http.mjs";
import assert from "node:assert/strict";
const a = client();
await a("register", account());
const space = (await a("me")).spaces[0].id;
const folder = await a("folders", { space, name: "Archive" });
const sub = await a("folders", { space, name: "Nested", parent: folder.id });
const file = await upload(a, space, Buffer.alloc(0));
assert.equal((await a("download/" + file)).length, 0);
await a("files/" + file, { action: "move", parent: sub.id });
const grant = await a("shares", { file, remaining: 1, permission: "download" });
await a("files/" + folder.id, { action: "trash" });
await a("public", grant, "POST", 404);
await a("files/" + folder.id, { action: "restore" });
assert.equal((await a("public", grant)).length, 0);
const session = await a("uploads", { space, name: "race.bin", bytes: 1 });
const b = Buffer.from("A");
await a("uploads/" + session.id + "/0", b, "PUT", 200, { "X-SHA256": sha(b) });
const results = await Promise.all(
  [1, 2].map(() => a("uploads/" + session.id, { digest: sha(b) })),
);
assert.equal(results[0].file, results[1].file);
assert.equal((await a("versions/" + results[0].file)).length, 1);
console.log(
  "empty file, nested trash, share allowance and concurrent commit passed",
);
