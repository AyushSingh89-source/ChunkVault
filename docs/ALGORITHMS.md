# Placement and chunking
Fixed 4 MiB slices allow direct indexing and predictable memory. Insertions near the beginning can shift every subsequent boundary. Content-defined boundaries would improve reuse after edits at extra CPU cost.
The ring sorts 128 SHA-256 positions per node. Lookup walks clockwise from the hashed key, skipping duplicate nodes and nodes without headroom. Adding a node steals adjacent intervals. Modulo hashing can remap keys throughout the entire keyspace. This implementation rebuilds a small ring per decision. Cache sorted snapshots and use binary search for larger clusters.
A replica row records actual location. A ring position is a proposal only. Physical hosts can share a failure domain even with separate volumes.
