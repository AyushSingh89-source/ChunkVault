# Test guide

Use a disposable local database and disks. The integration scripts create synthetic accounts and files. Recovery drills restart services and can change cluster placement. Do not run these scripts against production. Default ports, 4 MiB chunks and two replicas are assumed. Install the locked dependencies using npm ci. Run these commands at the repository root.

```powershell
npm test
npm run build
npm audit
docker run --rm -v "${PWD}/services:/src" -w /src golang:1.25-bookworm go test -race ./...
docker compose up -d --build --wait
docker compose exec -T db psql -U vault -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/check.sql
node scripts/persist.mjs
docker compose exec -T api node --import tsx scripts/round.ts
docker compose exec -T api node --import tsx scripts/placement.ts
node scripts/api.mjs
node scripts/reset.mjs
node scripts/workspace.mjs
node scripts/crash.mjs
docker compose exec -T api node --import tsx scripts/rollback.ts
docker compose exec -T api node --import tsx scripts/replay.ts
npx playwright install chromium
node scripts/browser.mjs
```

* persist restarts one node and verifies identical data. round reconstructs a full file and a partial range. placement verifies presence and absence on the expected physical nodes.
* api checks authorization, sessions, downloads, owner operations and revocable sharing. reset reads the Mailpit API. workspace checks cross-member isolation and copy accounting.
* crash restarts the gateway backend and worker during an upload. rollback drops a database connection inside a transaction. replay injects failures after writing replicas and deleting the first copy during cleanup. This models transaction loss, without cutting power to physical disks.
* browser uses an independent Chromium context for a link recipient. It promotes one disposable account through the local admin script and saves screenshots. It also checks that the 390-pixel view does not overflow.
* For fault drills see FAILURE_RECOVERY.md. For throughput, latency and configuration see BENCHMARKS.md.

The GitHub workflow exercises a subset on Ubuntu. No remote workflow result is implied by a local pass.

Additional regression cases:

* node scripts/edges.mjs checks zero-byte objects, nested trash, a one-use link and simultaneous publication of the same upload.
* node scripts/resume-browser.mjs commits a chunk, refreshes Chromium, selects the source again and checks that the only resumed PUT is for the missing index. It compares the reconstructed file digest.
* node scripts/seed.mjs creates a local admin and sample versions. It refuses to replace an existing .demo-login file.
