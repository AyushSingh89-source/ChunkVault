import { it, expect } from "vitest";
import request from "supertest";
import { service } from "../packages/core";
it("liveness works independently of dependencies", async () => {
  expect((await request(service()).get("/health")).body.ok).toBe(true);
});
