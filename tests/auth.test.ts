import { it, expect } from "vitest";
import { auth } from "../apps/auth";
import { service } from "../packages/core";
import request from "supertest";
it("missing CSRF header rejected before credential use", async () => {
  const app = service();
  auth(app);
  expect((await request(app).post("/login")).status).toBe(403);
});
