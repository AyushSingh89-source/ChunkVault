import { spawn, execFileSync } from "node:child_process";
const p = spawn("docker", [
  "compose",
  "exec",
  "-T",
  "api",
  "node",
  "--import",
  "tsx",
  "scripts/advanced.ts",
]);
p.stdout.on("data", (b) => {
  console.log(b.toString());
  if (b.toString().includes("EXPAND"))
    execFileSync("docker", [
      "compose",
      "--profile",
      "expansion",
      "up",
      "-d",
      "--no-build",
      "store4",
    ]);
});
p.stderr.pipe(process.stderr);
p.on("exit", (code) => (process.exitCode = code));
