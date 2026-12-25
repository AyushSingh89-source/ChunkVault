# Architecture

A logical file keeps its identity across updates. One current pointer chooses an immutable version. Each manifest maps a zero-based index to a per-owner chunk. Replica rows track physical placement separately. A shared link grants access through the API and never exposes a node address.

```mermaid
flowchart TB
  client[React client] -->|same origin HTTP| web[Nginx gateway]
  web -->|static assets| client
  web -->|JSON, binary streams, SSE| api
  subgraph control[Control plane]
    api[Express API and placement coordinator]
    worker[Background worker]
    pg[(PostgreSQL)]
    redis[(Redis)]
    api -->|transactions| pg
    api -->|short lived cluster overview| redis
    worker -->|poll and lock jobs| pg
    api --> mail[Mailpit]
  end
  subgraph data[Data plane]
    a[Go store1] --> va[(disk1)]
    b[Go store2] --> vb[(disk2)]
    c[Go store3] --> vc[(disk3)]
    d[Optional store4] --> vd[(disk4)]
  end
  api -->|signed PUT, GET, HEAD| data
  worker -->|verify, copy, retire| data
  data -->|heartbeats| api
  prom[Prometheus] -->|scrape| api
  prom -->|scrape| data
  graf[Grafana] --> prom
```

The gateway publishes port 5180 on loopback. The local test inbox and optional observability tools also publish loopback ports. Database, Redis, coordinator and storage ports stay inside Docker. The API and worker share a TypeScript image and run different processes. The client sends slices through the gateway. Replication uses the coordinator or worker to relay one verified chunk at a time between independent Go servers. No direct browser-to-disk path exists.

## Upload

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant P as PostgreSQL
    participant N as Selected stores
    B->>A: Create session with logical byte count
    A->>P: Lock quotas, reserve bytes in uploads
    A-->>B: Session ID and block size
    loop Missing indices in bounded batches
        B->>A: PUT bytes and SHA-256
        A->>P: Upsert owner chunk and part intent
        A->>N: Verify existing replicas with HEAD
        opt Replica missing or corrupt
            A->>N: Signed PUT and verification
        end
        A->>P: Record verified locations
        A-->>B: Confirm index or return retryable 503
    end
    B->>A: Finalize with file digest
    A->>P: Lock session and recheck quota
    A->>N: Revalidate replicas and read ordered content
    A->>P: Commit version, manifest, pointer and session state
    A-->>B: File ID
```

The browser incrementally hashes slices in order even when transfer requests overlap. A session stores its original block size across configuration changes. Reopening an upload verifies existing parts and compares selected local bytes with their digests. The browser skips those indexes. For a new session repeated content can still cross the gateway, but deduplication avoids writing additional physical copies.

## Download and repair

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    participant P as PostgreSQL
    participant S as Storage nodes
    participant W as Worker
    B->>A: Request current or historical version
    A->>P: Check owner or share and resolve manifest
    loop Windows of at most three ordered chunks
        A->>S: GET recorded replica
        alt Missing or checksum failure
            A->>S: Try next recorded replica
        end
        A->>A: Verify hash, slice range and maintain order
        A-->>B: Stream verified bytes
    end
    W->>P: Scan for expired heartbeats and stale verifications
    W->>S: HEAD replicas and read a good source
    W->>S: Write and verify replacement
    W->>P: Commit placement and mark surplus retiring
    W->>S: Recheck desired copies and delete surplus
```

A degraded read can succeed before the next scrub detects damage. A read failure does not synchronously schedule every repair. Scheduled scans, topology changes or an administrative scan initiate reconciliation. Inability to verify enough copies blocks publication. Losing every replica requires backup restoration.

## Limits of this deployment

PostgreSQL is the metadata authority. Its failure prevents authorization and manifest operations. The API is a single coordinator and carries the data traffic. Redis caches the cluster overview and participates in readiness. An outage can delay recovery and degrade management. All Docker volumes share a physical host. File durability across independent hosts needs separate hardware and operational controls.

See [database relationships](ER.md), [storage engine](STORAGE_ENGINE.md), [algorithms](ALGORITHMS.md) and [consistency](CONSISTENCY.md).
