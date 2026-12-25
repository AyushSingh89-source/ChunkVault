import { client, account, upload } from "./http.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const user = { ...account(), email: "demo@chunkvault.local" };
if (fs.existsSync(".demo-login"))
  throw Error("Local account details already exist");
const a = client();
await a("register", user);
fs.writeFileSync(".demo-login", JSON.stringify(user, null, 2), {
  flag: "wx",
  mode: 0o600,
});
execFileSync("docker", [
  "compose",
  "exec",
  "-T",
  "api",
  "node",
  "scripts/admin.mjs",
  user.email,
]);
const space = (await a("me")).spaces[0].id;
for (const name of ["Projects", "Meeting notes"])
  await a("folders", { space, name });
const data = Buffer.from(
  "Welcome to ChunkVault!\nOpen Cluster health to inspect your replicas.\n",
);
const file = await upload(a, space, data, undefined, "Welcome.txt");
await upload(
  a,
  space,
  Buffer.concat([
    data,
    Buffer.from("Restore an earlier version from the file menu.\n"),
  ]),
  file,
  "Welcome.txt",
);
await a("files/" + file, { action: "favorite" });
await upload(a, space, data, undefined, "Getting started.txt");
console.log("Local admin seeded. Credentials saved in .demo-login.");
