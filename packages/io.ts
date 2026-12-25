import { createHash, createHmac } from "node:crypto";
export const sha = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex");
export type Part = {
  uid: string;
  digest: string;
  bytes: number;
  nodes: string[];
  id?: string;
};
export async function* split(source: AsyncIterable<Buffer>, size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 16777216)
    throw Error("block");
  let b = Buffer.alloc(size),
    n = 0;
  for await (const data of source) {
    let off = 0;
    while (off < data.length) {
      const len = data.copy(b, n, off);
      off += len;
      n += len;
      if (n === size) {
        yield b;
        b = Buffer.alloc(size);
        n = 0;
      }
    }
  }
  if (n) yield b.subarray(0, n);
}
export async function rpc(
  node: string,
  p: Pick<Part, "uid" | "digest">,
  method = "GET",
  body?: Buffer,
) {
  if (!/^store[1-9]\d*$/.test(node)) throw Error("node");
  const path = "/chunks/" + p.uid + "/" + p.digest,
    t = String(Math.floor(Date.now() / 1000));
  const auth = createHmac("sha256", process.env.INTERNAL!)
    .update([method, path, t, node].join("\n"))
    .digest("hex");
  return fetch("http://" + node + ":9000" + path, {
    method,
    headers: { Authorization: auth, "X-Time": t },
    body: body as any,
    signal: AbortSignal.timeout(15000),
  });
}
export async function read(p: Part) {
  for (const node of p.nodes)
    try {
      const r = await rpc(node, p);
      if (r.ok) {
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length === p.bytes && sha(b) === p.digest) return b;
      }
    } catch {}
  throw Error("No verified replica available");
}
export function range(header: string | undefined, size: number) {
  if (!header) return [0, size];
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m) throw Error("range");
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])),
    end = m[1] && m[2] ? Math.min(size, Number(m[2]) + 1) : size;
  if (start >= end) throw Error("range");
  return [start, end];
}
export async function* reconstruct(
  parts: Part[],
  start = 0,
  end = Infinity,
  expected?: string,
  get: (p: Part) => Promise<Buffer> = read,
) {
  const h = createHash("sha256");
  let offset = 0;
  for (let i = 0; i < parts.length; i += 3) {
    const batch = parts
      .slice(i, i + 3)
      .map((p) => {
        const a = start - offset,
          b = end - offset;
        offset += p.bytes;
        return { p, a: Math.max(0, a), b: Math.min(b, p.bytes) };
      })
      .filter((x) => x.a < x.b);
    const data = await Promise.all(batch.map((x) => get(x.p)));
    for (const [j, b] of data.entries()) {
      const x = batch[j];
      if (sha(b) !== x.p.digest || b.length !== x.p.bytes)
        throw Error("bad chunk");
      const slice = b.subarray(x.a, x.b);
      h.update(slice);
      if (
        expected &&
        i + 3 >= parts.length &&
        j === data.length - 1 &&
        h.copy().digest("hex") !== expected
      )
        throw Error("bad file");
      yield slice;
    }
  }
  const digest = h.digest("hex");
  if (expected && digest !== expected) throw Error("bad file");
  return digest;
}
