import { spawn, execFileSync } from "node:child_process";
const dir = spawn("docker", [
  "compose",
  "exec",
  "-T",
  "api",
  "node",
  "--import",
  "tsx",
  "scripts/outage.ts",
]);
const run = (action) => execFileSync("docker", ["compose", action, "store1"]);
dir.stdout.on("data", (b) => {
  console.log(b.toString());
  if (b.toString().includes("READY")) run("stop");
  if (b.toString().includes("recovered")) run("start");
});
dir.stderr.pipe(process.stderr);
dir.on("exit", (code) => {
  run("start");
  process.exitCode = code;
});
