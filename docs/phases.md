# Delivery and acceptance record

The checks below were run locally using generated data. The project was developed in dependency order. Later regressions triggered additional fixes and reruns.

| Phase | Implementation and decision | Evidence and remaining risk |
|---|---|---|
| 1. Foundation | Independent Compose project, PostgreSQL schema, SQL constraints, Redis, typed services, CI and separate volumes | Initial eight services passed readiness. Schema and reference checks ran inside a rollback. Mailpit was added with authentication. GitHub Actions has not run remotely. |
| 2. Storage | Go streaming I/O, signed object operations, bounded concurrency, atomic rename and persistent disks | Go race suite and repeated writes passed. Invalid, unauthorized and corrupt objects rejected. Data survived a restart. These are same-host disks. |
| 3. Reconstruction | Fixed blocks, checksum validation and ordered three-chunk windows | Empty, small, partial and 100 MiB cases plus distributed 10 MiB full and partial reads passed. Fixed an initial TypeScript Buffer mismatch. |
| 4. Placement | 128 virtual positions per node and distinct physical destinations | Registration and signed HEAD checks confirmed correct placement. Ring stability, draining and capacity filters tested. |
| 5. Repair | Persisted work, backoff, heartbeats, replica verification and development fault injection | Corrupt copy returned 409. Fallback and repair passed. A later outage rerun missed its 75-second deadline. See BENCHMARKS.md for the results and worker changes. |
| 6. Advanced storage | Durable parts, per-owner reuse, quota locks, background retirement and deletion | Fixed a bigint test assumption and ambiguous retention column. Passed parallel retries, resume, simultaneous reservations, expansion, drain, trigger counts and interrupted cleanup. |
| 7. API | Authenticated owner namespaces, workspace membership, links, history and trash | Two-user access tests, Mailpit resets, expiry and revocation passed. Fixed missing SQL parameters in workspace listing. Added regression checks for nested trash and duplicate concurrent publication. |
| 8. Browser | React views, upload queue, real topology and responsive controls | Chromium verified registration, file upload, preview, history, guest download, trash and mobile width. Corrected a clipped selector. A refresh sent only the missing part. |
| 9. Measurement | Prometheus, provisioned Grafana, k6, HTTP and engine benchmarks | Local tests, TypeScript build, race suite and load runs recorded. Cold startup failures resulted in a stricter readiness probe. Analytics loads on demand. Vite warns about client directives in third-party dependencies. |
| 10. Delivery | Setup, source guide, security, backup procedure, failure demonstrations, diagrams, screenshots and interview material | See README.md and TESTS.md. Disaster recovery on a separate host, 500 MiB transfers and cloud deployment remain unverified. |

Use scripts only on a development stack. Background cleanup retains history for the configured window, so a test environment can accumulate synthetic users and historical audit records.
