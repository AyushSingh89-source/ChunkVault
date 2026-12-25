import { C, db, tx } from "./core";
import { rpc, Part, read, sha } from "./io";
import { place, statusSQL, timeout } from "./ring";
export const rf = Number(process.env.RF || 2);
if (!Number.isInteger(rf) || rf < 1 || rf > 20) throw Error("RF");
export const lock = async (c: C, id: string) =>
  (await c.query("select * from chunks where id=$1 for update", [id])).rows[0];
export async function queue(c: C, id: string, kind = "repair") {
  await c.query(
    "insert into jobs(kind,chunk) values($1,$2) on conflict do nothing",
    [kind, id],
  );
}
export async function reconcile(c: C, id: string, input?: Buffer) {
  const p = await lock(c, id);
  if (!p) return [];
  const nodes = (await c.query(statusSQL, [timeout])).rows;
  const desired = place(nodes, p.digest, p.bytes, rf);
  const known = (await c.query("select * from replicas where chunk=$1", [id]))
    .rows;
  const good: string[] = [];
  for (const row of known) {
    const n = nodes.find((n) => n.id === row.node);
    if (!n || n.status === "unavailable") continue;
    try {
      const res = await rpc(row.node, p, "HEAD");
      if (res.ok) {
        good.push(row.node);
        await mark(c, id, row.node, "healthy");
        continue;
      }
      if (row.status !== "corrupt") {
        await c.query("insert into audit(event,detail) values('corrupt',$1)", [
          { chunk: id, node: row.node, status: res.status },
        ]);
      }
      await mark(c, id, row.node, "corrupt");
    } catch {
      await mark(c, id, row.node, "pending");
    }
  }
  const valid = () =>
    good.filter((x) => nodes.some((n) => n.id === x && n.status === "active"));
  const targets = place(nodes, p.digest, p.bytes, nodes.length);
  for (const node of targets) {
    if (
      valid().length >= rf &&
      (!desired.includes(node) || !(await migrating(c)))
    )
      continue;
    if (good.includes(node)) continue;
    try {
      input ??= await read({ ...p, nodes: good });
      if (sha(input) !== p.digest || input.length !== p.bytes)
        throw Error("invalid");
      if (
        !(await rpc(node, p, "PUT", input)).ok ||
        !(await rpc(node, p, "HEAD")).ok
      )
        continue;
      await mark(c, id, node, "healthy");
      good.push(node);
      await c.query("insert into audit(event,detail) values('replicated',$1)", [
        { chunk: id, node },
      ]);
    } catch {
      continue;
    }
  }
  if (valid().length < rf) await queue(c, id);
  if (
    desired.length === rf &&
    desired.every((n) => good.includes(n)) &&
    (await migrating(c))
  ) {
    await c.query(
      "update replicas set status='retiring' where chunk=$1 and not(node=any($2)) and status!='retiring'",
      [id, desired],
    );
  }
  return valid();
}
async function migrating(c: C) {
  return (
    (await c.query("select 1 from settings where key='pause' and value='true'"))
      .rowCount === 0
  );
}
async function mark(c: C, id: string, node: string, status: string) {
  await c.query(
    "insert into replicas values($1,$2,$3,now()) on conflict(chunk,node) do update set status=excluded.status,verified=now()",
    [id, node, status],
  );
}
export async function schedule() {
  await db.query(
    `insert into jobs(kind,chunk)
select 'repair',c.id from chunks c where (c.refs>0 or exists(select from parts where chunk=c.id)) and
(not exists(select from replicas where chunk=c.id) or exists(select from replicas r join nodes n on n.id=r.node where r.chunk=c.id and r.status!='retiring' and (r.status in ('corrupt','pending') or n.mode!='active' or n.beat<now()-make_interval(secs=>$1) or r.verified<now()-make_interval(secs=>$2))))
on conflict do nothing`,
    [timeout, Number(process.env.SCAN || 900)],
  );
}
export async function work() {
  return tx(async (c) => {
    const job = (
      await c.query(
        `select * from jobs where done is null and due<=now() and (kind!='migration' or not exists(select from settings where key='pause' and value='true')) order by (kind='repair') desc,
        (select count(*) from replicas r join nodes n on n.id=r.node
         where r.chunk=jobs.chunk and r.status='healthy' and n.mode='active'
         and n.beat>now()-make_interval(secs=>$1)),due,id limit 1 for update skip locked`,
        [timeout],
      )
    ).rows[0];
    if (!job) return false;
    const referenced =
      job.chunk &&
      (
        await c.query(
          "select 1 from chunks where id=$1 and (refs>0 or exists(select 1 from parts where chunk=$1))",
          [job.chunk],
        )
      ).rowCount;
    const ok = !referenced || (await reconcile(c, job.chunk)).length >= rf;
    if (ok)
      await c.query("update jobs set done=now(),error=null where id=$1", [
        job.id,
      ]);
    else {
      await c.query(
        "update jobs set attempts=attempts+1,error='Insufficient verified replicas',due=now()+make_interval(secs=>least(300,power(2,least(9,attempts)))) where id=$1",
        [job.id],
      );
      if (job.attempts === 4)
        await c.query(
          "insert into audit(event,detail) values('repair_alert',$1)",
          [{ job: job.id }],
        );
    }
    return true;
  });
}
