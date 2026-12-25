import { service, start } from "../packages/core";
import { schedule, work } from "../packages/repair";
import { collect, plan, retire } from "../packages/maintenance";
import { setTimeout as delay } from "node:timers/promises";

start(service());

async function tick() {
  let busy = false;
  try {
    await schedule();
    await plan();
    // Two bounded consumers claim independent rows using SKIP LOCKED.
    // Poll immediately after a full batch instead of sleeping with a backlog.
    for (let i = 0; i < 5; i++) {
      const results = await Promise.allSettled([work(), work()]);
      for (const result of results) {
        if (result.status === "rejected") throw result.reason;
      }
      busy = results.some(result => result.status === "fulfilled" && result.value);
      if (!busy) break;
      await delay(Number(process.env.PACE || 200));
    }
    await retire();
    await collect();
  } catch (e) {
    busy = false;
    console.error("worker", (e as Error).message);
  }
  setTimeout(tick, busy ? 100 : 3000);
}
void tick();
