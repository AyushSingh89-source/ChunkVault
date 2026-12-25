# Security boundaries

ChunkVault is a local development stack. Only the gateway and local debugging tools publish ports, bound to loopback. Mailpit receives password reset codes. Anyone who can read that mailbox can reset accounts. Grafana allows anonymous viewing. Do not expose these ports to an untrusted network.

## Credentials

Generate independent random values before creating volumes. Run the following once from the root if .env does not exist.

```powershell
node scripts/configure.mjs
```

The generated .env and .demo-login are ignored by Git and Docker. Protect them with file permissions. Never paste them into reports. The development fallbacks in Compose are predictable. If migrating to another environment, inject a secret manager, rotate service credentials and configure a real SMTP transport. Changing DB_PASSWORD in .env alone does not rotate an existing PostgreSQL role password.

Passwords and link passwords use Argon2id. Browser sessions use HTTP-only SameSite Strict cookies. Access JWTs expire after 15 minutes, refresh JWTs after seven days. Refresh rotates the session. Logout, global sign-out and completed password reset invalidate the corresponding server-side records. Only digests of reset, refresh and public share tokens are persisted. Password reset codes expire in 15 minutes.

The browser sends X-Vault on mutations. Cross-origin requests cannot supply this custom header without a successful CORS preflight. Nginx and Express do not grant cross-origin access. Use a trusted TLS terminator and SECURE=true for HTTPS. Restrict ingress to the gateway and replace shared service keys with per-service identities or mTLS before multi-host deployment.

## Content and access

* A workspace grants a quota and namespace. Each file remains owner-private until explicitly shared. An administrator manages nodes, limits and membership. Promotion requires local Docker access.
* Public tokens travel in URL fragments and are submitted in POST bodies. Avoid recording request bodies. Issued links can be revoked. An accepted transfer consumes a use even if the recipient disconnects. Read mode opens a viewer. Any recipient receiving bytes could save them.
* Downloads use octet-stream and headers that prevent content sniffing. Text is inserted with textContent. The browser restricts previews to a small list of media and plain text formats, with a 32 MiB limit. No server-side document execution or malware scanner is included.
* The node verifies a short-lived HMAC over method, object path, timestamp and destination. Internal heartbeats use a shared secret. Keep Docker networking private. DEV=false disables intentional corruption and simulated offline commands. Local fault drills can affect availability.
* SHA-256 protects integrity given trustworthy metadata. Uploads are stored in plaintext. Use encrypted block volumes, encrypted backups and protected database credentials. A compromised metadata authority could replace both checksums and placement records.

## Operational limits

Rate limits are process-local. Expensive password hashing, upload concurrency and long transactions require load controls on shared deployments. Add centralized auditing, key rotation, independent backup tests and security review before handling sensitive material.
