import { account, client } from "./http.mjs";
import assert from "node:assert/strict";
const a = client(),
  u = account();
await a("register", u);
await a("forgot", { email: u.email });
await new Promise((r) => setTimeout(r, 1300));
const base = "http://127.0.0.1:8027/api/v1/";
const items = await (await fetch(base + "messages")).json();
const m = items.messages.find((m) => m.To[0].Address === u.email);
assert(m);
const data = await (await fetch(base + "message/" + m.ID)).json();
const token = data.Text.match(/[a-f0-9]{64}/)[0];
const password = account().password;
await a("reset", { token, password });
await a("reset", { token, password }, "POST", 400);
await a("me", undefined, "GET", 401);
await a("login", { email: u.email, password });
console.log("reset and revocation passed");
