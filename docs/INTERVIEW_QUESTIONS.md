# Placement interview guide

## A short introduction

I built a file manager backed by three Go storage processes. The TypeScript coordinator stores metadata in PostgreSQL. A client uploads independently verifiable 4 MiB slices and can resume after interruption. Each published version needs two verified copies of every chunk. I tested corruption, process restarts, node loss and adding a fourth node on one laptop.

## Questions to practice

**Why separate metadata from file bytes?** PostgreSQL provides constraints and transactions for identity, permissions and manifests. Independent disks let workers place and repair content without rewriting a whole logical file. The extra complexity is coordinating database state with disk writes.

**Why use Go and TypeScript?** Go provides streaming I/O and bounded concurrency with channels. TypeScript lets the API and browser express related data structures. Runtime validation still matters because TypeScript types disappear at runtime.

**What is a virtual node?** One physical server occupies many positions on a sorted circle. The coordinator starts at a key's position and walks clockwise, skipping duplicates. Requiring different physical IDs prevents two positions on the same server counting as two replicas.

**How do retries avoid double counting?** The primary key on upload and index prevents duplicate attachment. The unique checksum, byte count and owner identify an existing chunk. The reference trigger only runs when committed manifest rows change. A second finalization waits for the first and returns the existing file.

**What if the API crashes after a node writes the bytes?** The pending upload already identifies the intended chunk. A retry can PUT identical bytes and record successful replicas. The replay test interrupts a transaction after transfer. Unreferenced data has a grace period before disk cleanup.

**How do two uploads compete for the last available megabyte?** Transactions lock both quota rows in a stable order and recalculate used and reserved bytes. Once the first reservation commits, the second sees it and can reject the request.

**Why keep recorded replicas if the ring is deterministic?** Placement depends on current membership and capacity. A node can join while an older chunk still lives on previous nodes. Changing a formula does not move bytes.

**Can the system tolerate two failures?** It depends on which physical copies were lost. Two replicas permit a read with one surviving copy. If all copies of a required chunk are lost, that version needs backup recovery.

**How does a range request work?** Convert the inclusive HTTP range to a half-open interval, identify overlapping chunks, verify their entire contents and return only the requested bytes in order. Large ranges remain bounded by a small retrieval window.

**How do you prevent corrupted downloads?** The node verifies the opened file before sending it. The coordinator independently hashes the received chunk and falls back to another recorded replica. Full reconstruction checks the version digest before releasing the final block.

**Can a checksum hide file contents?** No. A hash helps detect changed bytes. Confidentiality requires access control and encryption. Per-owner object paths prevent users from asking whether someone else stored a known file.

**What was a real failure during testing?** A cold start returned 503 before enough storage nodes registered. I changed readiness to require fresh heartbeats. A separate workspace regression caught missing SQL placeholders and now asserts both forbidden access and authorized membership.

**Where is the bottleneck?** The gateway handles all bytes and publication rereads the content. A single PostgreSQL instance handles all metadata. Report local numbers with hardware, sample size and cache state. Avoid generalizing a single run to a service-level objective.

**What would you improve first?** Automate restore drills, move file transfer off the API using restricted short-lived grants, measure lock contention and isolate storage onto separate hosts. Add metadata failover before introducing multi-region placement.
