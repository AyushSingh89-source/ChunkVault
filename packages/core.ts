import pg from "pg";
import { createClient } from "redis";
import express from "express";
export const db = new pg.Pool({ max: 12, connectionTimeoutMillis: 5000 });
export const redis = createClient({ url: "redis://cache:6379" }).on(
  "error",
  () => console.error("cache unavailable"),
);
export type C = pg.PoolClient;
export async function tx<T>(fn: (c: C) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export function service() {
  const app = express();
  const boot = new Date();
  app.get("/health", (_, r) => r.json({ ok: true }));
  app.get("/ready", async (_, r) => {
    try {
      const result = await db.query(
        "select count(*) n from nodes where mode='active' and beat>=$1 and beat>now()-make_interval(secs=>$2)",
        [boot, Number(process.env.TIMEOUT || 30) / 2],
      );
      if (Number(result.rows[0].n) < Number(process.env.RF || 2)) throw Error();
      if (!redis.isReady || (await redis.ping()) !== "PONG") throw Error();
      r.json({ ok: true });
    } catch {
      r.sendStatus(503);
    }
  });
  return app;
}
export function start(app: express.Express) {
  void redis.connect();
  app.listen(3000, "0.0.0.0").requestTimeout = 120000;
}
