import { account, client, upload, sha } from "./http.mjs";
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import assert from "node:assert/strict";
const a = client();
await a("register", account());
const space = (await a("me")).spaces[0].id;
const run = async (size, parallel, clients, repeat = false) => {
  const data = Array.from({ length: clients }, () =>
    randomBytes(size * 1048576),
  );
  const start = performance.now();
  const ids = await Promise.all(
    data.map((b, i) =>
      upload(a, space, b, undefined, String(Date.now()) + "-" + i, parallel),
    ),
  );
  const mid = performance.now();
  const out = await Promise.all(ids.map((id) => a("download/" + id)));
  const end = performance.now();
  out.forEach((b, i) => assert.equal(sha(data[i]), sha(b)));
  if (repeat) await upload(a, space, data[0], undefined, "duplicate.bin");
  const usage = (await a("me")).usage;
  const result = {
    profile: process.argv[2] || "default",
    size,
    parallel,
    clients,
    uploadMs: Math.round(mid - start),
    downloadMs: Math.round(end - mid),
    saved: usage.logical - usage.physical,
  };
  console.log(result);
  fs.appendFileSync("docs/results.jsonl", JSON.stringify(result) + "\n");
  for (const id of ids)
    for (const action of ["trash", "purge"]) await a("files/" + id, { action });
};
await run(1, 1, 1);
await run(10, 1, 1);
await run(10, 3, 1);
await run(10, 2, 2);
if (!process.argv[2]) await run(100, 3, 1, true);
