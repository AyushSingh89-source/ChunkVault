import { db, tx } from "./core";
import { lock, rf, queue, reconcile } from "./repair";
import { statusSQL, timeout, place } from "./ring";
import { rpc } from "./io";
export async function collect(grace = Number(process.env.GRACE || 3600)) {
  await db.query(
    `with expired as (update uploads set state='expired' where expires<=now() and state not in ('completed','expired','cancelled') returning id) delete from parts where upload in(select id from expired)`,
  );
  await db.query(
    "delete from entries where deleted<now()-make_interval(days=>$1)",
    [Number(process.env.TRASH || 30)],
  );
  await db.query(
    "delete from versions where id in (select id from (select v.id,row_number() over(partition by file order by v.created desc) k from versions v join entries e on file=e.id where v.id!=current_version) t where k>=$1)",
    [Number(process.env.KEEP || 20)],
  );
  await db.query("delete from tokens where expires<now()");
  // During a partition retain unreferenced metadata so every disk can be cleaned on return.
  const inventory = (await db.query(statusSQL, [timeout])).rows;
  if (inventory.some((n) => n.mode !== "removed" && n.status === "unavailable"))
    return;
  await tx(async (c) => {
    const p = (
      await c.query(
        `select * from chunks where refs=0 and touched<now()-make_interval(secs=>$1) and not exists(select from parts where chunk=chunks.id) and not exists(select from jobs where chunk=chunks.id and done is null) order by touched limit 1 for update skip locked`,
        [grace],
      )
    ).rows[0];
    if (!p) return;
    if ((await c.query("select from parts where chunk=$1", [p.id])).rowCount)
      return;
    for (const n of (
      await c.query("select id from nodes where mode!='removed'")
    ).rows)
      if (!(await rpc(n.id, p, "DELETE")).ok) throw Error("deletion pending");
    await c.query("delete from chunks where id=$1", [p.id]);
  });
}
export async function plan() {
  const nodes = (await db.query(statusSQL, [timeout])).rows;
  const snapshot =
    rf +
    JSON.stringify(
      nodes.map((n) => [
        n.id,
        n.status,
        n.stats.used / n.stats.capacity >=
          Number(process.env.THRESHOLD || 0.85),
      ]),
    );
  await tx(async (c) => {
    if (
      !(
        await c.query(
          "insert into settings values('topology',$1) on conflict(key) do update set value=$1 where settings.value!=$1",
          [snapshot],
        )
      ).rowCount
    )
      return;
    await c.query(
      `insert into jobs(kind,chunk)
       select 'migration',id from chunks c where refs>0
       and not exists(select 1 from jobs j where j.chunk=c.id and j.done is null)
       on conflict do nothing`,
    );
  });
}
export async function retire() {
  await tx(async (c) => {
    if (
      (await c.query("select from settings where key='pause' and value='true'"))
        .rowCount
    )
      return;
    const row = (
      await c.query(
        "select r.* from replicas r join nodes n on n.id=r.node where r.status='retiring' and n.mode not in ('offline','removed') and n.beat>now()-make_interval(secs=>$1) order by verified limit 1",
        [timeout / 2],
      )
    ).rows[0];
    if (!row) return;
    const p = await lock(c, row.chunk);
    if (!p) return;
    const wanted = place(
      (await c.query(statusSQL, [timeout])).rows,
      p.digest,
      p.bytes,
      rf,
    );
    if (wanted.includes(row.node) || wanted.length < rf) {
      await queue(c, p.id);
      return;
    }
    for (const n of wanted) if (!(await rpc(n, p, "HEAD")).ok) return;
    if (
      (
        await c.query(
          "select from replicas where chunk=$1 and status='healthy' and node=any($2)",
          [p.id, wanted],
        )
      ).rowCount !== rf
    )
      return;
    if ((await rpc(row.node, p, "DELETE")).ok)
      await c.query(
        "delete from replicas where chunk=$1 and node=$2 and status='retiring'",
        [p.id, row.node],
      );
  });
}
