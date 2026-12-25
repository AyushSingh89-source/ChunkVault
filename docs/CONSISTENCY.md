# Consistency
PostgreSQL serializes changes to a chunk using SELECT FOR UPDATE. Unique pending jobs and transactional row locks prevent two consumers committing the same task concurrently. Jobs can execute more than once after a crash. The transfer protocol tolerates repeated writes and deletes.

Under partition, a client without the metadata service cannot authorize reads or publish files. Replicas improve availability only where an authoritative manifest and a valid copy are reachable. A partitioned node retains bytes. Distinct disks within Docker share one machine and provide no host disaster protection.

A database rollback cannot undo a disk write. Upload intents must precede transfer. Scans and retry jobs reconcile physical state. Disk utilization, health and repair are eventually consistent. There is no leader election or consensus protocol. Locking across network calls increases contention during outages. Short deadlines and small batches bound common cases.
