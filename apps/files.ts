import express, { Express, Response } from "express";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { db, tx, C } from "../packages/core";
import { uid, hash, token, log } from "./auth";
import {
  begin,
  finish,
  progress,
  receive,
  cancel,
  active,
  quota,
  manifest,
  check,
} from "../packages/upload";
import { sha, range, reconstruct } from "../packages/io";
import argon from "argon2";
const id = z.string().uuid(),
  name = z
    .string()
    .trim()
    .min(1)
    .max(180)
    .refine((s) => !/[\\/\x00-\x1f]/.test(s) && ![".", ".."].includes(s));
async function own(c: C, user: string, key: string) {
  const e = (
    await c.query("select * from entries where id=$1 and uid=$2 for update", [
      id.parse(key),
      user,
    ])
  ).rows[0];
  check(e, "Access denied", 403);
  return e;
}
const visible = `not exists (
  with recursive ancestry as (
    select id,parent,deleted from entries where id=e.id
    union all
    select f.id,f.parent,f.deleted from entries f join ancestry a on f.id=a.parent
  ) select 1 from ancestry where deleted is not null
)`;
async function stream(
  r: Response,
  file: string,
  version?: string,
  preview = false,
) {
  const v = (
    await db.query(
      `select v.*,e.name from entries e join versions v on v.file=e.id where e.id=$1 and ${visible} and v.id=coalesce($2,e.current_version)`,
      [file, version],
    )
  ).rows[0];
  check(v, "File unavailable", 404);
  let a, b;
  try {
    [a, b] = range(r.req.get("range"), Number(v.bytes));
  } catch {
    r.set("Content-Range", "bytes */" + v.bytes);
    return r.sendStatus(416);
  }
  const partial = !!r.req.get("range");
  if (partial)
    r.status(206).set("Content-Range", `bytes ${a}-${b - 1}/${v.bytes}`);
  const parts = await tx((c) => manifest(c, v.id));
  check(
    parts.every((p) => p.nodes.length),
    "No available replicas",
    503,
  );
  r.set({
    "Content-Type": "application/octet-stream",
    "Content-Length": String(b - a),
    "Accept-Ranges": "bytes",
    "X-SHA256": v.digest,
    "Content-Disposition":
      (preview ? "inline" : "attachment") +
      "; filename*=UTF-8''" +
      encodeURIComponent(v.name).replaceAll("'", "%27"),
  });
  await pipeline(reconstruct(parts, a, b, partial ? undefined : v.digest), r);
}
export function files(app: Express) {
  app.get("/me", async (_, r) => {
    const u = uid(r);
    const spaces = (
      await db.query(
        "select s.* from spaces s join access a on a.space=s.id where uid=$1 order by name",
        [u],
      )
    ).rows;
    const usage = (
      await db.query(
        `select cap,
(select coalesce(sum(bytes),0) from versions join entries on file=entries.id where uid=$1) logical,
(select coalesce(sum(bytes),0) from chunks where uid=$1 and refs>0) physical,
(select coalesce(sum(bytes),0) from replicas join chunks on chunk=chunks.id where uid=$1 and status='healthy') replicated,
(select coalesce(sum(bytes),0) from uploads where uid=$1 and ${active}) reserved from quotas where uid=$1`,
        [u],
      )
    ).rows[0];
    r.json({ ...r.locals.user, spaces, usage });
  });
  app.get("/files", async (q, r) => {
    const u = uid(r),
      s = id.parse(q.query.space);
    check(
      (await db.query("select 1 from access where uid=$1 and space=$2", [u, s]))
        .rowCount,
      "Workspace denied",
      403,
    );
    const list = (
      await db.query(
        `select e.*,v.bytes,v.digest from entries e left join versions v on e.current_version=v.id where uid=$1 and space=$2 order by e.created desc,e.id limit 500 offset $3`,
        [
          u,
          s,
          z.coerce
            .number()
            .int()
            .nonnegative()
            .parse(q.query.offset || 0),
        ],
      )
    ).rows;
    r.json(list);
  });
  app.post("/folders", async (q, r) => {
    const u = uid(r),
      b = q.body;
    r.json(
      await tx(async (c) => {
        await quota(c, u, id.parse(b.space), 0);
        if (b.parent) {
          const p = await own(c, u, b.parent);
          check(p.folder && p.space === b.space && !p.deleted);
        }
        return (
          await c.query(
            "insert into entries(uid,space,parent,name,folder) values($1,$2,$3,$4,true) returning *",
            [u, b.space, b.parent, name.parse(b.name)],
          )
        ).rows[0];
      }),
    );
  });
  app.post("/files/:key", async (q, r) => {
    const u = uid(r),
      b = q.body;
    await tx(async (c) => {
      await c.query("select id from users where id=$1 for update", [u]);
      const e = await own(c, u, q.params.key);
      switch (b.action) {
        case "favorite":
          await c.query(
            "update entries set favorite=not favorite where id=$1",
            [e.id],
          );
          break;
        case "rename":
          await c.query("update entries set name=$1 where id=$2", [
            name.parse(b.name),
            e.id,
          ]);
          break;
        case "trash":
        case "restore":
          await c.query("update entries set deleted=$1 where id=$2", [
            b.action === "trash" ? new Date() : null,
            e.id,
          ]);
          break;
        case "purge":
          check(e.deleted);
          await c.query("delete from entries where id=$1", [e.id]);
          break;
        case "move":
        case "copy": {
          let parent = b.parent;
          while (parent) {
            check(parent !== e.id, "Folder cycle");
            const p = await own(c, u, parent);
            check(p.folder && p.space === e.space && !p.deleted);
            parent = p.parent;
          }
          if (b.action === "move") {
            await c.query("update entries set parent=$1 where id=$2", [
              b.parent,
              e.id,
            ]);
            break;
          }
          check(!e.folder);
          const v = (
            await c.query("select * from versions where id=$1", [
              e.current_version,
            ])
          ).rows[0];
          await quota(c, u, e.space, Number(v.bytes));
          const f = (
            await c.query(
              "insert into entries(uid,space,parent,name) values($1,$2,$3,$4) returning id",
              [u, e.space, b.parent, name.parse(b.name)],
            )
          ).rows[0];
          const copy = (
            await c.query(
              "insert into versions(file,bytes,digest) values($1,$2,$3) returning id",
              [f.id, v.bytes, v.digest],
            )
          ).rows[0];
          await c.query(
            "insert into manifest select $1,idx,chunk from manifest where version=$2",
            [copy.id, v.id],
          );
          await c.query("update entries set current_version=$1 where id=$2", [
            copy.id,
            f.id,
          ]);
          break;
        }
        case "version":
        case "drop":
          check(
            (
              await c.query("select from versions where id=$1 and file=$2", [
                id.parse(b.version),
                e.id,
              ])
            ).rowCount,
          );
          if (b.action === "drop") {
            check(e.current_version !== b.version, "Current version");
            await c.query("delete from versions where id=$1", [b.version]);
          } else
            await c.query("update entries set current_version=$1 where id=$2", [
              b.version,
              e.id,
            ]);
          break;
        default:
          check(false, "Invalid action", 400);
      }
      await log(c, b.action, u, { file: e.id });
    });
    r.json({ ok: true });
  });
  app.get("/versions/:key", async (q, r) =>
    r.json(
      (
        await db.query(
          "select v.* from versions v join entries e on e.id=v.file where e.uid=$1 and e.id=$2 order by v.created desc",
          [uid(r), id.parse(q.params.key)],
        )
      ).rows,
    ),
  );
  app.get("/download/:key", async (q, r) => {
    const key = id.parse(q.params.key);
    check(
      (
        await db.query(
          "update entries set recent=now() where id=$1 and uid=$2",
          [key, uid(r)],
        )
      ).rowCount,
      "Private file",
      403,
    );
    await stream(
      r,
      key,
      id.optional().parse(q.query.version),
      !!q.query.preview,
    );
  });
  app.post("/uploads", async (q, r) => {
    const b = q.body;
    r.json(
      await begin(
        uid(r),
        id.parse(b.space),
        name.parse(b.name),
        b.bytes,
        b.parent,
        id.optional().parse(b.file),
      ),
    );
  });
  app.get("/uploads", async (_, r) =>
    r.json(
      (
        await db.query(
          `select * from uploads where uid=$1 and ${active} order by created desc`,
          [uid(r)],
        )
      ).rows,
    ),
  );
  app.get("/uploads/:key", async (q, r) =>
    r.json(await progress(uid(r), id.parse(q.params.key))),
  );
  app.put(
    "/uploads/:key/:idx",
    express.raw({ type: "application/octet-stream", limit: "16mb" }),
    async (q, r) =>
      r.json(
        await receive(
          uid(r),
          id.parse(q.params.key),
          Number(q.params.idx),
          z.instanceof(Buffer).parse(q.body),
          q.get("X-SHA256") || "",
        ),
      ),
  );
  app.post("/uploads/:key", async (q, r) =>
    r.json({
      file: await finish(uid(r), id.parse(q.params.key), q.body?.digest),
    }),
  );
  app.delete("/uploads/:key", async (q, r) => {
    await cancel(uid(r), id.parse(q.params.key));
    r.json({ ok: true });
  });
  app.post("/shares", async (q, r) => {
    const b = q.body,
      u = uid(r),
      raw = token(),
      pw = b.password
        ? await hash(z.string().min(6).max(100).parse(b.password))
        : null;
    await tx(async (c) => {
      const e = await own(c, u, b.file);
      check(!e.folder && !e.deleted);
      const who = b.email
        ? (
            await c.query("select id from users where email=lower($1)", [
              b.email,
            ])
          ).rows[0]?.id
        : null;
      check(!b.email || who, "Unknown recipient", 404);
      await c.query(
        "insert into shares(file,recipient,token,password,expires,remaining,permission) values($1,$2,$3,$4,$5,$6,$7)",
        [
          e.id,
          who,
          who ? null : sha(raw),
          pw,
          b.expires || null,
          b.remaining
            ? z.coerce.number().int().positive().parse(b.remaining)
            : null,
          z.enum(["read", "download"]).parse(b.permission),
        ],
      );
      await log(c, "share", u, { file: e.id });
    });
    r.json({ token: b.email ? null : raw });
  });
  app.get("/shares", async (_, r) =>
    r.json(
      (
        await db.query(
          `select s.id,file,e.name,recipient,s.password is not null protected,expires,remaining,permission,e.uid=$1 owned from shares s join entries e on file=e.id where (e.uid=$1 or recipient=$1) and ${visible}`,
          [uid(r)],
        )
      ).rows,
    ),
  );
  app.delete("/shares/:key", async (q, r) => {
    await db.query(
      "delete from shares where id=$1 and file in (select id from entries where uid=$2)",
      [id.parse(q.params.key), uid(r)],
    );
    r.json({ ok: true });
  });
  app.post(["/public", "/shared"], async (q, r) => {
    const b = q.body,
      pub = q.path === "/public",
      user = pub ? null : uid(r);
    const share = await tx(async (c) => {
      const s = (
        await c.query(
          `select * from shares where ${pub ? "token=$1" : "id=$1 and recipient=$2"} and (expires is null or expires>now()) and (remaining is null or remaining>0) for update`,
          pub
            ? [sha(z.string().length(64).parse(b.token))]
            : [id.parse(b.id), user],
        )
      ).rows[0];
      check(
        s &&
          (!s.password ||
            (await argon.verify(s.password, String(b.password || "")))),
        "Invalid or expired share",
        403,
      );
      check(
        (
          await c.query(`select 1 from entries e where id=$1 and ${visible}`, [
            s.file,
          ])
        ).rowCount,
        "File unavailable",
        404,
      );
      await c.query("update shares set remaining=remaining-1 where id=$1", [
        s.id,
      ]);
      await log(c, "share_access", user, { share: s.id });
      return s;
    });
    r.set("X-Permission", share.permission);
    await stream(r, share.file, undefined, share.permission === "read");
  });
}
