# HTTP API

Base URL for the local gateway is http://127.0.0.1:5180/api. Use one origin consistently because cookies are host scoped. Set `X-Vault: 1` on all mutations. Send JSON unless the endpoint expects a binary body. Preserve session cookies and replace them after refresh. IDs are UUIDs except for nodes and numeric job IDs.

## Minimal upload

The [HTTP test client](../scripts/http.mjs) is a runnable example for Node 22. To reproduce, start Compose and run the following in a browser console on the application origin while signed in.

```js
const call = async (path, body) => {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {'X-Vault':'1', 'Content-Type':'application/json'},
    body: JSON.stringify(body)
  })
  if (!r.ok) throw Error(await r.text())
  return r.json()
}
const space = (await call('me')).spaces[0].id
const data = new TextEncoder().encode('hello')
const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
  b => b.toString(16).padStart(2, '0')).join('')
const u = await call('uploads', { space, name: crypto.randomUUID()+'.txt', bytes: data.length })
const put = await fetch('/api/uploads/'+u.id+'/0', {
  method:'PUT', headers:{'X-Vault':'1','X-SHA256':digest,'Content-Type':'application/octet-stream'}, body:data
})
if (!put.ok) throw Error(await put.text())
const result = await call('uploads/'+u.id, { digest })
console.log('/api/download/'+result.file)
```

The example has one chunk. For longer files, hash each slice independently and feed the full ordered bytes through an incremental SHA-256 object. Concatenated digest strings give a different hash.

## Endpoints

| Method | Route | Request and response |
|---|---|---|
| GET | /health, /ready | Process liveness or fresh active nodes, database and cache |
| POST | /register, /login | email and password of 10–128 characters. Sets cookies |
| POST | /refresh, /logout, /signout-all | Rotate credentials, revoke this session or revoke all sessions |
| POST | /forgot, /reset | email to request a code, then token and new password |
| GET | /me | Account, workspaces and byte counts |
| POST | /spaces | name for a new organization and workspace |
| GET | /files?space=ID&offset=0 | Up to 500 owned entries, including trash |
| POST | /folders | space, name and optional parent |
| POST | /files/ID | action from the list below |
| GET | /versions/ID | All retained versions of one owned file |
| POST | /uploads | space, name, bytes, optional parent and file for an update |
| GET | /uploads, /uploads/ID | Active sessions or one session with verified part indexes and digests |
| PUT | /uploads/ID/INDEX | Zero-based binary slice with X-SHA256. Returns verified nodes |
| POST | /uploads/ID | digest of the original file. Returns file ID after commit |
| DELETE | /uploads/ID | Cancel pending work and release its reservation |
| GET | /download/ID | Optional version query and one HTTP Range header. Returns binary data |
| POST | /shares | file, permission (download or read), optional email, password, expires, remaining |
| GET | /shares | Own links plus private grants received |
| DELETE | /shares/ID | Owner revocation |
| POST | /public, /shared | Public token or private share id plus optional password. Returns binary |
| GET | /events | Authenticated SSE invalidation feed |
| GET | /admin | Cached cluster snapshot including latest 500 chunks and 100 jobs |
| POST | /admin | Administrative action and target fields |

File actions are favorite, rename (name), move (parent or null), copy (name and parent), trash, restore, purge, version (version ID) and drop (non-current version ID). Copy creates a new file using the current version's manifest. Folder trees are movable. Copy applies to files.

Admin actions are member (email and space), quota (user or organization id and cap in bytes), mode (node and mode), pause (boolean pause), scan and development-only corrupt (owner's chunk id and node). Changing the mode to offline is also development-only.

A 400 signals invalid input, 401 expired authentication, 403 denied access, 404 a missing or inactive resource, 409 a conflict, 413 size or quota limits, 416 an unsatisfiable range, 422 a rejected chunk or checksum, 429 rate limiting and 503 insufficient availability. A stream can end early if every replica fails after headers. Validate received length and X-SHA256 for complete downloads. The digest on a range response describes the full version.
