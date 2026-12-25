import { chromium } from "playwright";
import { account, sha } from "./http.mjs";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
const browser = await chromium.launch({ args: ["--disable-gpu"] });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(45000);
  const url = "http://127.0.0.1:5180/api/";
  const headers = { "X-Vault": "1" };
  const reg = await p.request.post(url + "register", {
    data: account(),
    headers,
  });
  assert.equal(reg.status(), 200);
  const space = (await (await p.request.get(url + "me")).json()).spaces[0].id;
  const buffer = randomBytes(4194423),
    name = "resumable.bin";
  const u = await (
    await p.request.post(url + "uploads", {
      headers,
      data: { space, name, bytes: buffer.length },
    })
  ).json();
  assert.equal(u.block, 4194304);
  const first = buffer.subarray(0, u.block);
  const initial = await p.request.put(url + "uploads/" + u.id + "/0", {
    headers: {
      ...headers,
      "X-SHA256": sha(first),
      "Content-Type": "application/octet-stream",
    },
    data: first,
  });
  assert.equal(initial.status(), 200);
  await p.goto("http://127.0.0.1:5180/uploads");
  await p.getByText(name).waitFor();
  await p.reload();
  const sent = [];
  p.on("request", (r) => {
    if (r.method() === "PUT") sent.push(r.url());
  });
  await p
    .getByLabel("Resume with original file")
    .setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await p.getByText(name + " saved").waitFor();
  assert.deepEqual(sent, [url + "uploads/" + u.id + "/1"]);
  const files = await (
    await p.request.get(url + "files?space=" + space)
  ).json();
  const downloaded = await (
    await p.request.get(url + "download/" + files[0].id)
  ).body();
  assert.equal(sha(downloaded), sha(buffer));
  console.log(
    "refresh resumed exactly one missing block and reconstructed the file",
  );
} finally {
  await browser.close();
}
