import { account, client, upload } from "./http.mjs";
import assert from "node:assert/strict";
const a = client(),
  b = client(),
  user = account(),
  friend = account();
await a("register", user);
await b("register", friend);
await a("refresh", {});
const space = (await a("me")).spaces[0].id;
const folder = await a("folders", { name: "Notes", space });
const file = await upload(a, space, Buffer.from("first"));
await b("download/" + file, undefined, "GET", 403);
await b("admin", undefined, "GET", 403);
await a("files/" + file, { action: "move", parent: folder.id });
await upload(a, space, Buffer.from("second"), file);
const versions = await a("versions/" + file);
assert.equal(versions.length, 2);
assert.equal(
  (
    await a("download/" + file, undefined, "GET", 206, { Range: "bytes=1-3" })
  ).toString(),
  "eco",
);
await a("files/" + file, { action: "version", version: versions[1].id });
assert.equal((await a("download/" + file)).toString(), "first");
const { token } = await a("shares", {
  file,
  password: "secret123",
  permission: "download",
  remaining: 1,
});
await b("public", { token, password: "wrong" }, "POST", 403);
assert.equal(
  (await b("public", { token, password: "secret123" })).toString(),
  "first",
);
await b("public", { token, password: "secret123" }, "POST", 403);
await a("shares", { file, email: friend.email, permission: "read" });
const { id } = (await b("shares"))[0];
await b("shared", { id });
await a("shares/" + id, undefined, "DELETE");
await b("shared", { id }, "POST", 403);
for (const action of ["favorite", "trash", "restore", "trash", "purge"])
  await a("files/" + file, { action });
await a("logout", {});
await a("me", undefined, "GET", 401);
await a("login", user);
await a("signout-all", {});
await a("me", undefined, "GET", 401);
console.log(
  "accounts, isolation, range, versions, shares, trash, sessions passed",
);
