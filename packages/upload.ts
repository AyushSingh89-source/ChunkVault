import { C, tx, db } from "./core";
import { sha, reconstruct } from "./io";
import { reconcile, rf, lock } from "./repair";
import { createHash } from "node:crypto";
import { timeout } from "./ring";
export function check(
  value: any,
  message = "Not available",
  status = 409,
): asserts value {
  if (!value) throw Object.assign(Error(message), { status });
}
export const block = Number(process.env.BLOCK || 4194304);
check(Number.isInteger(block) && block >= 65536 && block <= 16777216);
export const active =
  "state not in ('completed','cancelled','expired') and expires>now()";
export async function quota(c: C, uid: string, space: string, extra: number) {
  const org = (
    await c.query(
      "select org from spaces join access on space=id where uid=$1 and id=$2",
      [uid, space],
    )
  ).rows[0]?.org;
  check(org, "Workspace denied", 403);
  const limits = (
    await c.query(
      "select * from quotas where uid=$1 or org=$2 order by id for update",
      [uid, org],
    )
  ).rows;
  check(limits.length === 2, "Quota missing");
  for (const q of limits) {
    const { used, reserved } = (
      await c.query(
        `select
 (select coalesce(sum(bytes),0) from versions v join entries e on e.id=v.file join spaces s on s.id=e.space where e.uid=$1 or s.org=$2) used,
 (select coalesce(sum(bytes),0) from uploads u join spaces s on s.id=u.space where (u.uid=$1 or s.org=$2) and ${active}) reserved`,
        [q.uid, q.org],
      )
    ).rows[0];
    check(
      Number(used) + Number(reserved) + extra <= Number(q.cap),
      "Quota exceeded",
      413,
    );
  }
}
export async function begin(
  uid: string,
  space: string,
  name: string,
  bytes: number,
  parent?: string,
  file?: string,
) {
  return tx(async (c) => {
    check(
      Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= 2147483648,
      "Invalid size",
      400,
    );
    await quota(c, uid, space, bytes);
    if (parent || file)
      check(
        (
          await c.query(
            "select id from entries where uid=$1 and space=$2 and id=$3 and folder=$4 and deleted is null",
            [uid, space, file || parent, !file],
          )
        ).rowCount,
        "Invalid destination",
        403,
      );
    return (
      await c.query(
        "insert into uploads(uid,space,name,bytes,parent,file,block) values($1,$2,$3,$4,$5,$6,$7) returning *",
        [uid, space, name, bytes, file ? null : parent, file, block],
      )
    ).rows[0];
  });
}
async function session(c: C, uid: string, id: string) {
  const u = (
    await c.query(
      `select * from uploads where uid=$1 and id=$2 and ${active} for update`,
      [uid, id],
    )
  ).rows[0];
  check(u, "Inactive upload", 404);
  return u;
}
export async function receive(
  uid: string,
  id: string,
  i: number,
  data: Buffer,
  digest: string,
) {
  check(data.length && sha(data) === digest, "Invalid checksum", 422);
  const key = await tx(async (c) => {
    const u = await session(c, uid, id);
    check(
      Number.isInteger(i) &&
        i >= 0 &&
        data.length === Math.min(u.block, Number(u.bytes) - i * u.block),
      "Invalid length",
      422,
    );
    const chunk = (
      await c.query(
        "insert into chunks(uid,digest,bytes) values($1,$2,$3) on conflict(uid,digest,bytes) do update set touched=now() returning id",
        [uid, digest, data.length],
      )
    ).rows[0].id;
    check(
      (
        await c.query(
          "insert into parts values($1,$2,$3) on conflict(upload,idx) do update set chunk=excluded.chunk where parts.chunk=excluded.chunk",
          [id, i, chunk],
        )
      ).rowCount,
      "Different content",
    );
    await c.query("update uploads set state='uploading' where id=$1", [id]);
    return chunk;
  });
  const nodes = await tx((c) => reconcile(c, key, data));
  check(nodes.length >= rf, "Replication incomplete, retry", 503);
  return nodes;
}
export async function manifest(c: C, key: string, upload = false) {
  return (
    await c.query(
      `select p.idx,ch.*,array(select r.node from replicas r join nodes n on n.id=r.node where r.chunk=ch.id and r.status='healthy' and n.mode not in ('offline','removed') and n.beat>now()-make_interval(secs=>$2) order by r.node) nodes from ${upload ? "parts" : "manifest"} p join chunks ch on ch.id=p.chunk where p.${upload ? "upload" : "version"}=$1 order by p.idx`,
      [key, timeout],
    )
  ).rows;
}
export async function finish(uid: string, id: string, expected?: string) {
  try {
    return await tx(async (c) => {
      const prior = (
        await c.query(
          "select file,state from uploads where uid=$1 and id=$2 for update",
          [uid, id],
        )
      ).rows[0];
      if (prior?.state === "completed") return prior.file;
      const u = await session(c, uid, id);
      await quota(c, uid, u.space, 0);
      await c.query("update uploads set state='verifying' where id=$1", [id]);
      let parts = await manifest(c, id, true);
      check(
        parts.length === Math.ceil(Number(u.bytes) / u.block) &&
          parts.every((p, i) => p.idx === i),
        "Missing chunks",
      );
      await c.query("update uploads set state='replicating' where id=$1", [id]);
      for (const key of [...new Set<string>(parts.map((p) => p.id))].sort())
        check(
          (await reconcile(c, key)).length >= rf,
          "Insufficient replicas",
          503,
        );
      parts = await manifest(c, id, true);
      const h = createHash("sha256");
      for await (const b of reconstruct(parts)) h.update(b);
      const digest = h.digest("hex");
      check(!expected || digest === expected, "File checksum mismatch", 422);
      const file =
        u.file ||
        (
          await c.query(
            "insert into entries(uid,space,parent,name) values($1,$2,$3,$4) returning id",
            [uid, u.space, u.parent, u.name],
          )
        ).rows[0].id;
      check(
        (
          await c.query(
            "select id from entries where id=$1 and uid=$2 and deleted is null for update",
            [file, uid],
          )
        ).rowCount,
      );
      const v = (
        await c.query(
          "insert into versions(file,bytes,digest) values($1,$2,$3) returning id",
          [file, u.bytes, digest],
        )
      ).rows[0];
      await c.query(
        "insert into manifest select $2,idx,chunk from parts where upload=$1",
        [id, v.id],
      );
      await c.query("update entries set current_version=$1 where id=$2", [
        v.id,
        file,
      ]);
      await c.query(
        "update uploads set state='completed',file=$1 where id=$2",
        [file, id],
      );
      await c.query("delete from parts where upload=$1", [id]);
      return file;
    });
  } catch (e) {
    await db.query(
      `update uploads set state='failed' where uid=$1 and id=$2 and ${active}`,
      [uid, id],
    );
    throw e;
  }
}
export async function progress(uid: string, id: string) {
  return tx(async (c) => {
    const u = await session(c, uid, id),
      parts = await manifest(c, id, true);
    const good = [];
    for (const p of parts)
      if ((await reconcile(c, p.id)).length >= rf)
        good.push({ idx: p.idx, digest: p.digest });
    return { ...u, parts: good };
  });
}
export async function cancel(uid: string, id: string) {
  await tx(async (c) => {
    await session(c, uid, id);
    await c.query("update uploads set state='cancelled' where id=$1", [id]);
    await c.query("delete from parts where upload=$1", [id]);
  });
}
