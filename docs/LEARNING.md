# Learning path

Start by signing in and uploading a small text file. Open its version history and change one line. Then open the cluster view as an administrator. Look for the digest, replica locations and completed jobs.

1. **Follow the bytes.** Read apps/web/lib.tsx, then packages/upload.ts, packages/io.ts and services/main.go. The browser reads slices, Express accepts one bounded binary body at a time, and Go streams to disk. A 100 MiB file uses 25 full 4 MiB slices. A zero-byte file needs no physical chunk.
2. **Follow the references.** In database/001.sql, entries locate the current version. Versions reference ordered manifest rows. Multiple rows can refer to the same chunk. The trigger counts references including repeated blocks within a single file. Each replica points to one storage node.
3. **Test the ring.** Run npm test and inspect tests/ring.test.ts. Draw four virtual positions per physical node on paper and add a node. Only adjacent intervals move in the basic ring. Capacity filters can change more placements.
4. **Break one boundary.** Run scripts/crash.mjs in a test stack. Restarting Express loses memory. PostgreSQL retains the session and accepted parts. A bad whole-file digest rolls back publication while leaving the upload retryable.
5. **Observe repair.** Compare the desired nodes with recorded locations. A worker can safely retry copying bytes because the destination key is deterministic. The old copy remains until replacements have been verified and committed.
6. **Measure the cost.** A 10 MiB file has two full chunks and a 2 MiB tail. At replication factor two it consumes about 20 MiB of content when all chunks are new. A copy increases logical usage and shares the stored chunks. Deleting only one file does not free shared bytes.
7. **Explain trade-offs.** Row locks make concurrency understandable at the cost of holding database connections during network calls. The worker polls instead of requiring a separate message broker. Docker volumes demonstrate node isolation while sharing a host failure domain.

Try this read-only consistency check in PostgreSQL. An empty result means the stored counts match the manifest rows.

```sql
SELECT c.id, c.refs, count(m.chunk) AS actual
FROM chunks c LEFT JOIN manifest m ON m.chunk=c.id
GROUP BY c.id HAVING c.refs <> count(m.chunk);
```

A matching count does not validate the bytes on disk. Use a separate integrity scan to check those.
