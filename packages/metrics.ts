import { db } from "./core";
import { Express } from "express";
import {
  Histogram,
  Counter,
  Gauge,
  register,
  collectDefaultMetrics,
} from "prom-client";
import { rf } from "./repair";
import { timeout } from "./ring";
collectDefaultMetrics();
const latency = new Histogram({
  name: "vault_latency_seconds",
  help: "HTTP time",
  labelNames: ["result"],
  buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60],
});
const traffic = new Counter({
  name: "vault_bytes_total",
  help: "File transfer bytes",
  labelNames: ["direction"],
});
export const cache = new Counter({
  name: "vault_cache_total",
  help: "Cluster cache",
  labelNames: ["result"],
});
const downloads = new Gauge({
  name: "vault_downloads",
  help: "Concurrent file reads",
});
export function metrics(app: Express) {
  app.get("/metrics", async (_, r) => {
    const {
      rows: [values],
    } = await db.query(
      `with live as (select id from nodes where mode='active' and beat>now()-make_interval(secs=>$1))
select (select count(*) from live) available,
(select count(*) from uploads where state in ('pending','uploading','verifying','replicating')) uploads,
(select count(*) from chunks where refs>0) chunks,
(select count(*) from replicas where status='healthy') healthy,
(select count(*) from audit where event='corrupt') incidents,
(select count(*) from chunks c where refs>0 and (select count(*) from replicas where chunk=c.id and status='healthy' and node in(select id from live))<$2) under,
(select count(*) from jobs where done is null) queue,
(select coalesce(avg(extract(epoch from done-created)),0) from jobs where kind='repair') recovery_seconds,
(select coalesce(max(extract(epoch from now()-created)),0) from jobs where done is null) delay_seconds,
(select count(*) from jobs where kind='migration' and done is null) migrating,
(select coalesce(sum(refs*bytes)::numeric/nullif(sum(bytes),0),0) from chunks where refs>0) dedup_ratio`,
      [timeout, rf],
    );
    let data = await register.metrics();
    for (const [key, v] of Object.entries(values))
      data += "vault_" + key + " " + v + "\n";
    for (const row of (await db.query("select * from nodes")).rows)
      data +=
        'vault_utilization{node="' +
        row.id +
        '"} ' +
        row.stats.used / row.stats.capacity +
        "\n";
    r.type(register.contentType).send(data);
  });
  app.use((q, r, next) => {
    const end = latency.startTimer(),
      down = /^\/(download|public|shared)\b/.test(q.path);
    if (down) downloads.inc();
    r.on("close", () => {
      end({
        result: r.writableFinished && r.statusCode < 400 ? "ok" : "error",
      });
      if (down) downloads.dec();
      if (
        r.statusCode < 300 &&
        r.writableFinished &&
        (down || q.method === "PUT")
      )
        traffic.inc(
          { direction: down ? "download" : "upload" },
          Number(down ? r.get("Content-Length") : q.get("Content-Length")) || 0,
        );
    });
    next();
  });
}
