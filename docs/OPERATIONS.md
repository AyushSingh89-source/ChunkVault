# Deployment and recovery

## Start

Use Linux containers with Docker Compose. Node 22 is needed for host helper scripts. The Go build runs inside Docker. Start from the project directory. Preserve .env across restarts. A fresh checkout should run node scripts/configure.mjs once before initializing PostgreSQL. Existing installations should reuse their original secrets.

```powershell
docker compose up --build -d --wait
docker compose ps
Invoke-RestMethod http://127.0.0.1:5180/api/ready
docker compose --profile monitoring up -d --wait
docker compose --profile expansion up -d --build --wait
```

The first command starts three independent stores, database, Redis, Mailpit, API, worker and Nginx. The optional profiles add Grafana and Prometheus or a fourth disk. For more nodes, copy the store4 service, assign the next store number as service name and ID, and use a new named volume. Keep node names stable.

Use `docker compose --profile monitoring --profile expansion stop` to pause the stack. Stopping a service leaves its volume intact. Avoid volume deletion on any installation containing real files. PostgreSQL runs database/001.sql during initial volume creation. For later schema changes add numbered migrations and apply them using psql with ON_ERROR_STOP after a backup. Editing the initial SQL does not migrate an existing volume.

## Configuration

| Variable | Default | Meaning |
|---|---:|---|
| BLOCK | 4194304 | Bytes per new session, between 64 KiB and 16 MiB |
| RF | 2 | Verified distinct nodes required per chunk |
| CAPACITY | 10737418240 | Per-node soft byte budget |
| THRESHOLD | 0.85 | Maximum target utilization for new placement |
| HEARTBEAT / TIMEOUT | 5 / 30 | Report period and unavailability deadline in seconds |
| READS / WRITES | 6 / 3 | Per-node concurrent I/O slots |
| SCAN | 900 | Age in seconds before rechecking replicas |
| PACE | 200 | Milliseconds between worker jobs |
| KEEP / TRASH | 20 / 30 | Versions retained including current, and trash lifetime in days |
| GRACE | 3600 | Minimum chunk age for unreferenced cleanup in seconds |
| DEV / SECURE | false / false | Fault simulation and HTTPS-only cookies |

Keep RF within the available healthy node count. Lowering RF can remove surplus copies. Lowering KEEP or TRASH can permanently delete history. Review backups before changing them.

## Backup

This is an offline consistency procedure. Schedule downtime. Keep archives outside the repository with restricted permissions and encryption. The commands assume the three-node default and a fresh backup directory. Include store4 and all additional disks when present.

```powershell
$backup = New-Item -ItemType Directory -Path "../vault-backup-$(Get-Date -Format yyyyMMddHHmmss)"
docker compose stop web api worker store1 store2 store3
docker compose exec -T db pg_dump -U vault -Fc -f /tmp/vault.dump vault
docker compose cp db:/tmp/vault.dump "$backup/vault.dump"
foreach ($node in 'store1','store2','store3') {
  $container = docker compose ps -a -q $node
  docker run --rm --volumes-from "${container}:ro" -v "${backup}:/backup" alpine:3.22 tar -C /data -czf "/backup/$node.tgz" .
}
Get-ChildItem $backup -File | Get-FileHash
docker compose up -d --wait
```

Check every exit code, list each archive with tar and preserve the hashes, node configuration and secrets separately. Redis is disposable. The metadata dump contains user details and credential hashes. Never commit it.

## Restore drill

Use an isolated machine or a separate Compose project with unused ports and **empty volumes**. Do not overwrite a running vault. Verify archive hashes before extracting. Start only db and cache. Create the target node containers with docker compose create store1 store2 store3. Set $backup to the absolute backup directory.

```powershell
docker compose cp "$backup/vault.dump" db:/tmp/vault.dump
docker compose exec -T db pg_restore -U vault -d vault --clean --if-exists --no-owner --exit-on-error /tmp/vault.dump
foreach ($node in 'store1','store2','store3') {
  $container = docker compose ps -a -q $node
  docker run --rm --volumes-from $container -v "${backup}:/backup:ro" alpine:3.22 tar -C /data -xzf "/backup/$node.tgz"
}
docker compose up -d --wait
```

Restore all copies before starting workers. Run an admin scan, compare a known file digest, inspect under-replication and run the reference query in LEARNING.md. Redirect traffic only after validating permissions and restored versions. These steps are a runbook. A full disaster restore has not been certified.

## Troubleshooting

| Symptom | Check |
|---|---|
| 502 during startup | Wait for API startup and gateway DNS refresh. Inspect docker compose logs api web |
| 503 or failed readiness | Check Redis, database, recent heartbeats, RF, free space and node modes |
| Pending migration | Confirm pause is off, replacements are reachable and capacity allows placement |
| Failed recovery | Inspect audit events and job attempts. Recover from backup if all copies are gone |
| Empty graphs | Enable monitoring, inspect Prometheus targets, then wait for multiple scrapes |
| Sign-in lost | Keep the same hostname, check cookie security and verify the signing key has not changed |
| Port conflict | Change the loopback mapping and update the integration test base URL |
