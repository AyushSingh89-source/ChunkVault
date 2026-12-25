import { Express, Request, Response } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import argon from "argon2";
import { randomBytes, randomUUID } from "node:crypto";
import cookies from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { db, tx, C } from "../packages/core";
import { sha } from "../packages/io";
import { check } from "../packages/upload";
import mail from "nodemailer";
const secret = process.env.SECRET!;
const email = z.string().trim().toLowerCase().email().max(254),
  pass = z.string().min(10).max(128);
export const hash = (s: string) =>
  argon.hash(s, {
    type: argon.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
export const token = () => randomBytes(32).toString("hex");
export const uid = (r: Response) => r.locals.user.id as string;
export const log = async (
  c: C,
  event: string,
  id: string | null,
  detail: any = {},
) => {
  await c.query("insert into audit(uid,event,detail) values($1,$2,$3)", [
    id,
    event,
    detail,
  ]);
};
export async function workspace(c: C, id: string, name: string) {
  const org = randomUUID(),
    space = randomUUID();
  await c.query("insert into orgs values($1,$2)", [org, name]);
  await c.query("insert into members values($1,$2)", [org, id]);
  await c.query("insert into spaces values($1,$2,$3)", [space, org, name]);
  await c.query("insert into access values($1,$2)", [id, space]);
  await c.query("insert into quotas values($1,null,$1,10737418240)", [org]);
  return space;
}
const opts = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.SECURE === "true",
  path: "/api",
};
async function issue(id: string, r: Response) {
  const sid = randomUUID(),
    refresh = jwt.sign({ id, sid, type: "refresh" }, secret, {
      expiresIn: "7d",
    });
  await db.query(
    "insert into tokens values($1,$2,$3,'session',now()+interval '7 days')",
    [sid, id, sha(refresh)],
  );
  r.cookie("refresh", refresh, { ...opts, maxAge: 604800000 });
  r.cookie(
    "access",
    jwt.sign({ id, sid, type: "access" }, secret, { expiresIn: "15m" }),
    { ...opts, maxAge: 900000 },
  );
  r.json({ ok: true });
}
function verify(t: string, type: string) {
  try {
    const v = jwt.verify(t, secret, {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;
    if (v.type === type) return v;
  } catch {}
  throw Object.assign(Error("Sign in required"), { status: 401 });
}
export function auth(app: Express) {
  app.set("trust proxy", 1);
  app.use(cookies());
  app.use((q, r, next) => {
    r.set({
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    if (q.method !== "GET" && q.get("X-Vault") !== "1")
      return r.sendStatus(403);
    next();
  });
  app.use(rateLimit({ windowMs: 60000, limit: 1200 }));
  app.use(
    ["/login", "/register", "/forgot", "/reset", "/public"],
    rateLimit({ windowMs: 60000, limit: 25 }),
  );
  app.post("/register", async (q, r) => {
    const e = email.parse(q.body.email),
      password = await hash(pass.parse(q.body.password));
    const id = await tx(async (c) => {
      const id = randomUUID();
      await c.query("insert into users values($1,$2,$3,false)", [
        id,
        e,
        password,
      ]);
      await c.query("insert into quotas values($1,$1,null,5368709120)", [id]);
      await workspace(c, id, "Personal");
      return id;
    });
    await issue(id, r);
  });
  app.post("/login", async (q, r) => {
    const user = (
      await db.query("select * from users where email=$1", [
        email.parse(q.body.email),
      ])
    ).rows[0];
    check(
      user && (await argon.verify(user.password, pass.parse(q.body.password))),
      "Invalid credentials",
      401,
    );
    await issue(user.id, r);
  });
  app.post("/refresh", async (q, r) => {
    const v = verify(q.cookies.refresh, "refresh");
    check(
      (
        await db.query(
          "delete from tokens where id=$1 and digest=$2 and expires>now() returning uid",
          [v.sid, sha(q.cookies.refresh)],
        )
      ).rowCount,
      "Session expired",
      401,
    );
    await issue(v.id, r);
  });
  app.post("/logout", async (q, r) => {
    await db.query("delete from tokens where digest=$1", [
      sha(q.cookies.refresh || ""),
    ]);
    r.clearCookie("access", opts)
      .clearCookie("refresh", opts)
      .json({ ok: true });
  });
  app.post("/forgot", async (q, r) => {
    const e = email.parse(q.body.email),
      t = token();
    const out = await db.query(
      "insert into tokens(uid,digest,kind,expires) select id,$1,'reset',now()+interval '15 minutes' from users where email=$2",
      [sha(t), e],
    );
    if (out.rowCount)
      void mail
        .createTransport({ host: process.env.SMTP || "mail", port: 1025 })
        .sendMail({
          from: "vault@localhost",
          to: e,
          subject: "ChunkVault reset",
          text: "One-time reset code: " + t,
        })
        .catch(() => console.error("Mail delivery failed"));
    r.json({ ok: true });
  });
  app.post("/reset", async (q, r) => {
    const password = await hash(pass.parse(q.body.password));
    await tx(async (c) => {
      const row = (
        await c.query(
          "delete from tokens where kind='reset' and digest=$1 and expires>now() returning uid",
          [sha(q.body.token)],
        )
      ).rows[0];
      check(row, "Expired code", 400);
      await c.query("update users set password=$1 where id=$2", [
        password,
        row.uid,
      ]);
      await c.query("delete from tokens where uid=$1", [row.uid]);
    });
    r.json({ ok: true });
  });
  app.use(async (q, r, next) => {
    if (q.path === "/public") return next();
    const v = verify(q.cookies.access, "access");
    r.locals.user = (
      await db.query(
        "select u.id,email,admin from users u join tokens t on uid=u.id where u.id=$1 and t.id=$2 and kind='session' and expires>now()",
        [v.id, v.sid],
      )
    ).rows[0];
    check(r.locals.user, "Session expired", 401);
    next();
  });
  app.post("/signout-all", async (_, r) => {
    await db.query("delete from tokens where uid=$1", [uid(r)]);
    r.json({ ok: true });
  });
  app.post("/spaces", async (q, r) =>
    r.json(
      await tx((c) =>
        workspace(
          c,
          uid(r),
          z.string().trim().min(1).max(60).parse(q.body.name),
        ),
      ),
    ),
  );
}
