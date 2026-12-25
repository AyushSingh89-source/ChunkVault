import { client, account, sha } from "./http.mjs";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const a = client();
await a("register", account());
const space = (await a("me")).spaces[0].id;
const u = await a("uploads", { space, name: "restart.bin", bytes: 4194305 });
const part = randomBytes(4194304),
  last = Buffer.from("Z");
const path = "uploads/" + u.id;
await a(path + "/0", part, "PUT", 200, { "X-SHA256": sha(part) });
execFileSync("docker", ["compose", "restart", "api", "worker"]);
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try {
    await a("ready");
    break;
  } catch {}
}
assert.equal((await a(path)).parts[0].digest, sha(part));
await a(path + "/1", last, "PUT", 200, { "X-SHA256": sha(last) });
await a(path, { digest: "invalid" }, "POST", 422);
assert.equal((await a("files?space=" + space)).length, 0);
const bytes = Buffer.concat([part, last]);
const { file } = await a(path, { digest: sha(bytes) });
assert((await a("download/" + file)).equals(bytes));
console.log("restart, failed manifest rollback, resume and digest verified");
