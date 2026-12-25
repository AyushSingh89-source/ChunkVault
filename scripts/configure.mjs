import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
const keys = ["SECRET", "INTERNAL", "DB_PASSWORD", "GRAFANA_PASSWORD"];
writeFileSync(
  ".env",
  keys.map((k) => k + "=" + randomBytes(32).toString("hex")).join("\n") +
    "\nDEV=false\n",
  { flag: "wx", mode: 0o600 },
);
console.log("Created local configuration. Keep .env private.");
