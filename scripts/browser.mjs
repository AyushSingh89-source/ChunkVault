import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { account } from "./http.mjs";
import fs from "node:fs";
const browser = await chromium.launch({ args: ["--disable-gpu"] });
const p = await browser.newPage({ viewport: { width: 1360, height: 900 } });
const url = "http://127.0.0.1:5180";
const u = account(),
  errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("response", (r) => {
  if (r.status() >= 400 && r.status() !== 401) console.log(r.status(), r.url());
});
p.setDefaultTimeout(10000);
const text = (s) => p.getByText(s, { exact: true }).first();
const click = (s) => text(s).click();
const button = (s) =>
  p.getByRole("button", { name: s, exact: true }).last().click();
const shot = async (n) => {
  await p.waitForTimeout(350);
  await p.screenshot({ path: "docs/screenshots/" + n + ".png" });
};
fs.mkdirSync("docs/screenshots", { recursive: true });
try {
  await p.goto(url);
  await text("Create a vault").waitFor();
  await shot("landing");
  await click("Create a vault");
  await p.fill("[name=email]", u.email);
  await p.fill("[name=password]", u.password);
  await click("Continue");
  await text("New folder").waitFor();
  execFileSync("docker", [
    "compose",
    "exec",
    "-T",
    "api",
    "node",
    "scripts/admin.mjs",
    u.email,
  ]);
  await p.reload();
  await text("Cluster health").waitFor();
  for (const n of ["Design", "Project notes"]) {
    await button("New folder");
    await p.fill("[name=name]", n);
    await button("New folder");
    await text(n).waitFor();
  }
  const file = {
    name: "Overview.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("ChunkVault test preview"),
  };
  await p.locator("input[multiple]").setInputFiles([
    file,
    {
      ...file,
      name: "Worklog.csv",
      buffer: Buffer.from("item,count\nreports,3"),
    },
  ]);
  await text("Worklog.csv").waitFor();
  await p.waitForTimeout(4700);
  await shot("dashboard");
  await click(file.name);
  await button("Preview");
  await text("ChunkVault test preview").waitFor();
  await click("Close preview");
  await p
    .locator(".modal input[type=file]")
    .setInputFiles({ ...file, buffer: Buffer.from("Updated") });
  await text("Overview.txt saved").waitFor();
  await click(file.name);
  await button("Restore");
  await click(file.name);
  await button("Share");
  await button("Share");
  await text("Copy link").waitFor();
  const link = await p.locator("input[readonly]").inputValue();
  const guest = await browser.newPage();
  await guest.goto(link);
  const download = guest.waitForEvent("download", { timeout: 10000 });
  await guest.getByText("Open file").click();
  if (
    fs.readFileSync(await (await download).path(), "utf8") !==
    "ChunkVault test preview"
  )
    throw Error("share mismatch");
  await guest.close();
  await p.reload();
  await click(file.name);
  await button("Move to trash");
  await click("Trash");
  await click(file.name);
  await button("Restore");
  await click("Cluster health");
  await text("Placement ring").waitFor();
  await shot("cluster");
  for (const route of [
    "storage-nodes",
    "replication",
    "hash-ring",
    "recovery",
    "administration",
    "uploads",
    "analytics",
    "settings",
    "recent",
    "favorites",
    "shared",
    "my-files",
  ]) {
    await p.goto(url + "/" + route);
    await p.locator("main h1").waitFor();
    if (route === "analytics")
      await p.locator(".recharts-surface").first().waitFor();
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("mobile");
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
  console.log("browser workflows passed");
} catch (e) {
  await shot("debug");
  console.log(errors, (await p.locator("body").innerText()).slice(-600));
  throw e;
} finally {
  await browser.close();
}
