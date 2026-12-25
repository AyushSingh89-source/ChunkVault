import { execFileSync } from "node:child_process";
function docker(...args) {
  return execFileSync("docker", ["compose", ...args], {
    encoding: "utf8",
  }).trim();
}
const test = async (method) => {
  const { createHash, createHmac } = require("node:crypto");
  const data = "persist\x00me",
    path =
      "/chunks/" +
      "f".repeat(36) +
      "/" +
      createHash("sha256").update(data).digest("hex"),
    t = String(Math.floor(Date.now() / 1000));
  const res = await fetch("http://store1:9000" + path, {
    method,
    headers: {
      "X-Time": t,
      Authorization: createHmac("sha256", process.env.INTERNAL)
        .update([method, path, t, "store1"].join("\n"))
        .digest("hex"),
    },
    body: method === "PUT" ? data : undefined,
  });
  if (!res.ok || (method === "GET" && (await res.text()) !== data))
    throw Error(String(res.status));
};
for (const method of ["PUT", "GET", "DELETE"]) {
  if (method === "GET") docker("restart", "store1");
  docker(
    "exec",
    "-T",
    "api",
    "node",
    "-e",
    "(" + test.toString() + ')("' + method + '")',
  );
  console.log(method, "ok");
}
