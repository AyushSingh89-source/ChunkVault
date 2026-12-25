# Failure recovery drills

Use synthetic content in a disposable development project. Start with three stores, RF=2 and the default chunk size. Allow the queue to empty before starting another drill. The scripts make real changes and can temporarily affect all files.

## Checksum corruption

In PowerShell, temporarily override DEV for the three storage containers. For the browser simulator also recreate the API with DEV=true. The saved configuration should normally keep DEV=false.

```powershell
try {
  $env:DEV = "true"
  docker compose up -d --wait api store1 store2 store3
  docker compose exec -T api node --import tsx scripts/repair.ts
} finally {
  $env:DEV = "false"
  docker compose up -d --wait api store1 store2 store3
}
```

The drill writes a synthetic chunk, damages one copy via a signed PATCH and checks for HTTP 409. The alternate copy must match the source. A repair job verifies the failure, logs an incident and replaces the damaged content. The script also excludes one node from placement to test failover. In the dashboard only an administrator's own chunk with a verified backup is eligible for intentional corruption.

## Storage process outage

Run `node scripts/outage.mjs`. A synthetic chunk is placed on store1 and a second node. The harness stops store1 through Compose and polls surviving copies. The worker detects the missing heartbeat and restores the replica count on other nodes. The harness starts store1 again. If the harness is interrupted, run `docker compose up -d --wait store1`.

A heartbeat timeout is temporary. Draining is a planned move. Set a node to draining from Storage nodes, leave it running while its replacements are copied, and inspect the replica map. Wait until **all** old replica rows are gone, including expired or unreferenced chunks awaiting cleanup. Then mark the node removed and stop that service. A removed node continues to be excluded until an administrator returns it to active mode. Never delete the old volume until integrity and backup checks pass.

## Expansion

Use `docker compose --profile expansion up --build -d --wait`. The fourth disk receives its own 128 virtual positions. Migration jobs record progress. The worker verifies replacement locations before committing retirement, then checks them again before deletion. The pause control stops elective moves between operations. Repair for durability can still run. PACE controls job spacing rather than an exact network rate.

For an automated expansion and cleanup drill run `node scripts/expand.mjs` on a fresh three-store test dataset. This harness creates fixtures, adds store4 and invokes collection with zero grace. Keep it isolated from real files. Worker job claims use SKIP LOCKED and a uniqueness constraint. Retry delays grow to five minutes. Repair alerts appear in audit history. A persistent missing source requires restoring a backup.

See [benchmarks](BENCHMARKS.md) for measured times and [operations](OPERATIONS.md) for backup and restore.
