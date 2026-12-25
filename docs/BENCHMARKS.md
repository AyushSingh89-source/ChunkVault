# Local measurements

Windows, Intel i5-1135G7, eight logical processors, 7.70 GiB usable RAM. Docker Desktop Linux engine 29.10.2 had 3.68 GiB allocated. GateFlow and DocIntel remained running. Compose limits were 256 MiB for API and PostgreSQL each, 192 for the worker, 96 per storage node, 64 each for Redis, Mailpit and the web gateway, 256 each for Prometheus and Grafana. Monitoring was enabled. These are single observations with substantial host contention. Use repeated controlled trials before drawing comparative conclusions.

## HTTP file transfers

Run `node scripts/bench.mjs` for the full local matrix. Passing a label runs the shorter cases. The script uses random data, measures session creation through publication, downloads through Nginx and checks SHA-256. Each row reports wall time across the indicated clients. The benchmark client itself buffers test data. The application transfers bounded chunks. Default in [results.jsonl](results.jsonl) refers to the first run with four live stores. The block size was 4 MiB with two replicas.

| Stores | MiB per file | Clients | Parallel chunks per client | Upload ms | Download ms | Aggregate write MiB/s | Aggregate read MiB/s |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 4 | 1 | 1 | 1 | 590 | 42 | 1.69 | 23.81 |
| 4 | 10 | 1 | 1 | 7129 | 376 | 1.40 | 26.60 |
| 4 | 10 | 1 | 3 | 1702 | 341 | 5.88 | 29.33 |
| 4 | 10 | 2 | 2 | 6023 | 409 | 3.32 | 48.90 |
| 4 | 100 | 1 | 3 | 38579 | 3518 | 2.59 | 28.43 |
| 3 | 1 | 1 | 1 | 210 | 34 | 4.76 | 29.41 |
| 3 | 10 | 1 | 1 | 788 | 336 | 12.69 | 29.76 |
| 3 | 10 | 1 | 3 | 825 | 186 | 12.12 | 53.76 |
| 3 | 10 | 2 | 2 | 1204 | 371 | 16.61 | 53.91 |

The duplicate 100 MiB upload added 100 MiB logical data while reusing 100 MiB of existing chunks. This second transfer is excluded from the throughput timings. An API cgroup memory.peak reading during the first test sequence was 153,124,864 bytes. It covers container lifetime up to sampling, including non-benchmark work. The 500 MiB case was skipped because of limited free RAM. The initial cold attempt returned 503 before enough heartbeats arrived. Readiness now requires fresh reports from the replication quorum of eligible nodes.

## Engine variants

The [variant script](../scripts/variants.ts) exercises the TypeScript storage libraries inside a separate API container, bypassing HTTP ingress. Each case transfers one 10 MiB file sequentially on four stores. The worker retained its default policy. [Raw results](variants.jsonl).

| Block MiB | Replicas | Chunks | Write ms | Read ms |
|---:|---:|---:|---:|---:|
| 1 | 2 | 10 | 5119 | 260 |
| 4 | 2 | 3 | 2528 | 308 |
| 4 | 3 | 3 | 10431 | 248 |

## Availability

* With a 30 second heartbeat timeout, scripts/outage.mjs observed restored redundancy at 32,068 ms after stopping store1. Poll interval was two seconds. One synthetic 36-byte object was used.
* Draining store4 left 33 referenced chunks with 66 healthy placements on the other three nodes. The final migration batch spanned 24.936 seconds from first job creation to last completion. This excludes subsequent disk deletion. Retirement and collection were also called manually during this drill.
* Three k6 users requested /api/ready for 15 seconds with 200 ms think time. The [startup run](k6-startup.txt) failed 18 of 55 checks. The [steady run](k6.txt) passed 222 of 222, median 3.25 ms and p95 5.43 ms. This tests readiness only. File latency appears separately above.
* Run the probe from the project directory in PowerShell with `docker run --rm --network chunkvault_default -v "${PWD}/scripts:/scripts:ro" grafana/k6:1.4.2 run --quiet /scripts/load.js`.

Separate trials changed more than one variable, including cache warmth and host load. These measurements cannot establish scaling behavior or production service levels.

### Repeat outage trials

The same store1 outage harness later observed 60,129 ms with more stored fixtures and logged unavailable-node cleanup failures. Retirement now skips stale nodes and recovery work takes priority over elective migrations. A subsequent trial exceeded the unchanged 75-second assertion. The harness restarted store1. Metadata inspection after recovery showed zero under-replicated live objects. The elapsed time alone cannot identify one root cause.

The final worker claims up to two jobs concurrently and polls again after 100 ms when a batch fills. With the original 75-second assertion and 30-second heartbeat timeout, the repeat trial observed two healthy replacement copies at **32,313 ms**. Final checks found zero outstanding jobs, zero under-replicated live chunks and zero discrepancies between stored reference counts and manifest rows. This is one passing local trial, not a recovery-time guarantee.
