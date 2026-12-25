import { service, start, db } from "../packages/core";
import express from "express";
import { z } from "zod";
const app = service();
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
app.post("/internal/beat", async (req, res) => {
  if (req.headers.authorization !== process.env.INTERNAL)
    return res.sendStatus(403);
  const stats = z
    .object({
      id: z.string().regex(/^store[1-9]\d*$/),
      free: z.number(),
      capacity: z.number(),
      used: z.number(),
    })
    .passthrough()
    .parse(req.body);
  await db.query(
    "insert into nodes(id,stats) values($1,$2) on conflict(id) do update set beat=now(),stats=excluded.stats",
    [stats.id, stats],
  );
  res.sendStatus(204);
});
import { auth } from "./auth";
import { files } from "./files";
import { cluster } from "./cluster";
import { randomUUID } from "node:crypto";
app.use((q, r, next) => {
  const request = randomUUID(),
    t = Date.now();
  r.set("X-Request-ID", request);
  r.on("finish", () =>
    console.log(
      JSON.stringify({
        request,
        status: r.statusCode,
        method: q.method,
        ms: Date.now() - t,
      }),
    ),
  );
  next();
});
import { metrics } from "../packages/metrics";
metrics(app);
auth(app);
files(app);
cluster(app);
app.use(((e, q, r, next) => {
  if (r.headersSent) return r.destroy();
  const code =
    e instanceof z.ZodError || e.code === "22P02"
      ? 400
      : e.code === "23505"
        ? 409
        : e.status || 500;
  if (code === 500) console.error(e.code || e.name, e.stack?.split("\n")[1]);
  r.status(code).json({
    error:
      code === 400
        ? "Check your input"
        : e.code === "23505"
          ? "Already exists"
          : code === 500
            ? "Operation failed"
            : e.message,
  });
}) as express.ErrorRequestHandler);
start(app);
