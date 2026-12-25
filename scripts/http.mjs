import { randomUUID, createHash } from "node:crypto";
import assert from "node:assert/strict";
export function client() {
  let cookie = "";
  return async (
    path,
    body,
    method = body ? "POST" : "GET",
    status = 200,
    headers = {},
  ) => {
    const bin = Buffer.isBuffer(body);
    const r = await fetch("http://127.0.0.1:5180/api/" + path, {
      method,
      headers: {
        cookie,
        "X-Vault": "1",
        ...(body
          ? {
              "Content-Type": bin
                ? "application/octet-stream"
                : "application/json",
            }
          : {}),
        ...headers,
      },
      body: bin ? body : JSON.stringify(body),
    });
    if (r.headers.has("set-cookie"))
      cookie = r.headers
        .getSetCookie()
        .map((v) => v.split(";")[0])
        .join("; ");
    if (r.status !== status)
      throw Error(path + " " + r.status + " " + (await r.text()).slice(0, 120));
    return r.headers.get("content-type")?.includes("json")
      ? r.json()
      : Buffer.from(await r.arrayBuffer());
  };
}
export const sha = (b) => createHash("sha256").update(b).digest("hex");
export const account = () => ({
  email: randomUUID() + "@example.org",
  password: randomUUID(),
});
export async function upload(
  a,
  space,
  data,
  file,
  name = "sample.bin",
  parallel = 3,
) {
  const u = await a("uploads", { space, name, bytes: data.length, file });
  for (let off = 0; off < data.length; off += u.block * parallel) {
    const batch = [];
    for (
      let i = off;
      i < Math.min(data.length, off + u.block * parallel);
      i += u.block
    ) {
      const b = data.subarray(i, i + u.block);
      batch.push(
        a("uploads/" + u.id + "/" + i / u.block, b, "PUT", 200, {
          "X-SHA256": sha(b),
        }),
      );
    }
    await Promise.all(batch);
  }
  return (await a("uploads/" + u.id, { digest: sha(data) })).file;
}
