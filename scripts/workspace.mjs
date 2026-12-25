import { client, account, upload } from "./http.mjs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const a = client(),
  b = client(),
  one = account(),
  two = account();
await a("register", one);
await b("register", two);
execFileSync("docker", [
  "compose",
  "exec",
  "-T",
  "api",
  "node",
  "scripts/admin.mjs",
  one.email,
]);
await a("spaces", { name: "Team" });
const space = (await a("me")).spaces.find((s) => s.name === "Team").id;
await b("files?space=" + space, undefined, "GET", 403);
await a("admin", { action: "member", email: two.email, space });
const file = await upload(a, space, Buffer.from("private"));
assert.equal((await b("files?space=" + space)).length, 0);
await b("download/" + file, undefined, "GET", 403);
await b("folders", { space, name: "Mine" });
await a("files/" + file, { action: "copy", name: "second.bin", parent: null });
assert.equal((await a("me")).usage.logical, "14");
assert.equal((await a("me")).usage.physical, "7");
const expired = await a("shares", {
  file,
  permission: "download",
  expires: "2001-01-01",
});
assert.equal((await a("shares")).length, 1);
await b("public", { token: expired.token }, "POST", 403);
console.log("workspace grant, privacy, copy and storage accounting passed");
