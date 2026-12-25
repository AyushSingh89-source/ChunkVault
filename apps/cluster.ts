import { cache } from "../packages/metrics";
import { Express } from "express";
import { uid, log } from "./auth";
import { db, tx, redis } from "../packages/core";
import { rpc } from "../packages/io";
import { statusSQL, timeout, ring, point, place } from "../packages/ring";
import { rf, queue } from "../packages/repair";
import { check } from "../packages/upload";
import { z } from "zod";
export function cluster(app: Express) {
  app.get("/events", (q, r) => {
    r.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    r.flushHeaders();
    const timer = setInterval(async () => {
      try {
        const last = (await db.query("select max(id) id from audit")).rows[0]
          .id;
        r.write("data: " + JSON.stringify({ last }) + "\n\n");
      } catch {
        r.end();
      }
    }, 5000);
    q.on("close", () => clearInterval(timer));
  });
  app.use("/admin", (_, r, next) => {
    check(r.locals.user.admin, "Administrator required", 403);
    next();
  });
  app.get("/admin", async (_, r) => {
    const cached = await redis.get("overview");
    cache.inc({ result: cached ? "hit" : "miss" });
    if (cached) return r.json(JSON.parse(cached));
    const rows = async (s: string) => (await db.query(s)).rows;
    const nodes = (await db.query(statusSQL, [timeout])).rows;
    const chunks = await rows(
      `select c.id,c.bytes,c.digest,c.refs,coalesce(json_agg(r) filter(where r.node is not null),'[]') replicas from chunks c left join replicas r on r.chunk=c.id group by c.id order by touched desc limit 500`,
    );
    const data = {
      nodes,
      ring: ring(nodes),
      rf,
      dev: process.env.DEV === "true",
      chunks: chunks.map((p) => ({
        ...p,
        x: point(p.digest),
        target: place(nodes, p.digest, p.bytes, rf),
      })),
      jobs: await rows("select * from jobs order by id desc limit 100"),
      audit: await rows("select * from audit order by id desc limit 100"),
      users: await rows(
        "select u.id,email,admin,cap from users u join quotas q on q.uid=u.id",
      ),
      spaces: await rows(
        "select s.id,s.name,org,cap from spaces s join quotas q using(org)",
      ),
      settings: await rows("select * from settings"),
    };
    await redis.setEx("overview", 2, JSON.stringify(data));
    r.json(data);
  });
  app.post("/admin", async (q, r) => {
    const b = q.body;
    await tx(async (c) => {
      switch (b.action) {
        case "member": {
          const member = (
            await c.query("select id from users where email=lower($1)", [
              b.email,
            ])
          ).rows[0];
          check(member, "Unknown account");
          const space = z.string().uuid().parse(b.space);
          await c.query(
            "insert into members select org,$1 from spaces where id=$2 on conflict do nothing",
            [member.id, space],
          );
          await c.query(
            "insert into access values($1,$2) on conflict do nothing",
            [member.id, space],
          );
          await log(c, "workspace_grant", uid(r), { space, member: member.id });
          break;
        }
        case "quota":
          await c.query("update quotas set cap=$1 where id=$2", [
            z.coerce.number().int().positive().parse(b.cap),
            b.id,
          ]);
          break;
        case "pause":
          await c.query(
            "insert into settings values('pause',$1) on conflict(key) do update set value=$1",
            [String(!!b.pause)],
          );
          break;
        case "mode":
          if (b.mode === "offline") check(process.env.DEV === "true");
          if (b.mode === "removed")
            check(
              !(await c.query("select from replicas where node=$1", [b.node]))
                .rowCount,
              "Drain replicas first",
            );
          await c.query("update nodes set mode=$1 where id=$2", [
            z
              .enum(["active", "draining", "removed", "offline", "recovering"])
              .parse(b.mode),
            b.node,
          ]);
          break;
        case "corrupt": {
          check(process.env.DEV === "true");
          const p = (
            await c.query(
              "select c.* from chunks c join replicas on chunk=c.id where c.id=$1 and node=$2 and status='healthy' for update",
              [b.id, b.node],
            )
          ).rows[0];
          check(p && p.uid === uid(r), "Use your own test chunk");
          const others = (
            await c.query(
              "select node from replicas where chunk=$1 and node!=$2 and status='healthy'",
              [p.id, b.node],
            )
          ).rows;
          check(
            others.length && (await rpc(others[0].node, p, "HEAD")).ok,
            "Missing backup",
          );
          check((await rpc(b.node, p, "PATCH")).ok);
          await queue(c, p.id);
          break;
        }
        case "scan":
          await c.query(
            "insert into jobs(kind,chunk) select 'repair',id from chunks where refs>0 on conflict do nothing",
          );
          break;
        default:
          check(false);
      }
      await log(c, "admin_" + b.action, uid(r), { node: b.node, id: b.id });
    });
    await redis.del("overview");
    r.json({ ok: true });
  });
}
