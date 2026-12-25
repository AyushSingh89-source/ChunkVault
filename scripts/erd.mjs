import fs from "node:fs";
const sql = fs.readFileSync("database/001.sql", "utf8");
let graph =
  "# Database relationships\n\nEach edge connects a referenced table to its dependent rows. Nullable keys permit missing parents.\n\n```mermaid\nerDiagram\n";
for (const [, table, fields] of sql.matchAll(/CREATE TABLE (\w+)\((.+)\);/g)) {
  for (const [, field, parent] of fields.matchAll(
    /(\w+) [^,]*?references (\w+)/g,
  ))
    graph += `  ${parent} |o--o{ ${table} : ${field}\n`;
  if (!fields.includes("references")) graph += "  " + table + "\n";
}
fs.writeFileSync(
  "docs/ER.md",
  graph + "  versions |o--o| entries : current_version\n```\n",
);
