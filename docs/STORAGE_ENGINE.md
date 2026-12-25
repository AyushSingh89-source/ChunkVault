# Storage engine

A node is an HTTP process with one mounted /data volume. Object keys combine an owner UUID and a SHA-256 digest. Two directory levels spread entries across directories. Names from the file manager never become disk paths.

PUT streams into a temporary sibling through a SHA-256 writer. On mismatch, oversize or an interrupted body the temporary copy is discarded. A successful write flushes the file, renames it, then flushes the directory. A retry may replace the inode with identical content. Readers hold the opened inode during verification and streaming. A failed checksum returns 409 before sending bytes. DELETE tolerates absence.

HMAC credentials bind method, path, Unix timestamp and node ID. They expire after 60 seconds. This does allow short-window replay inside the trusted network. Protect the shared key and use TLS across hosts. SHA-256 detects changes and provides no confidentiality.

To exercise persistence, run node scripts/persist.mjs against an isolated development stack. This restarts store1 and uses a reserved synthetic owner. Run the Go race suite with go test -race ./... from services on Linux with GCC.
