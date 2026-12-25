# Database relationships

Each edge connects a referenced table to its dependent rows. Nullable keys permit missing parents.

```mermaid
erDiagram
  users
  orgs
  orgs |o--o{ members : org
  users |o--o{ members : uid
  orgs |o--o{ spaces : org
  users |o--o{ access : uid
  spaces |o--o{ access : space
  users |o--o{ quotas : uid
  orgs |o--o{ quotas : org
  users |o--o{ tokens : uid
  users |o--o{ entries : uid
  spaces |o--o{ entries : space
  entries |o--o{ entries : parent
  entries |o--o{ versions : file
  users |o--o{ chunks : uid
  versions |o--o{ manifest : version
  chunks |o--o{ manifest : chunk
  nodes
  chunks |o--o{ replicas : chunk
  nodes |o--o{ replicas : node
  users |o--o{ uploads : uid
  spaces |o--o{ uploads : space
  entries |o--o{ uploads : parent
  entries |o--o{ uploads : file
  uploads |o--o{ parts : upload
  chunks |o--o{ parts : chunk
  entries |o--o{ shares : file
  users |o--o{ shares : recipient
  users |o--o{ audit : uid
  chunks |o--o{ jobs : chunk
  settings
  versions |o--o| entries : current_version
```
