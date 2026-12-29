import test from "node:test";
import assert from "node:assert/strict";
import { acceptsOrigin, publicOrigin, siteOrigin } from "../lib/site-origin.ts";

test("custom and previous hosts accept only same-origin production requests", () => {
  const old = "https://kkomafit.vercel.app";
  const req = (host, origin = host) => new Request(host, { headers: { origin } });
  process.env.VERCEL_ENV = "production";
  assert.equal(siteOrigin(old), publicOrigin);
  assert.ok(acceptsOrigin(req(publicOrigin), old));
  assert.ok(acceptsOrigin(req(old), old));
  assert.ok(!acceptsOrigin(req(old, publicOrigin), old));
  assert.ok(!acceptsOrigin(req(publicOrigin + ".example.org"), old));
  process.env.VERCEL_ENV = "preview";
  assert.ok(!acceptsOrigin(req(publicOrigin), old));
});
