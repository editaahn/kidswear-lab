import test from "node:test";
import assert from "node:assert/strict";
import {createHash,createHmac} from "node:crypto";
import {validCron} from "../lib/digest-auth.ts";

test("Cron accepts only a fresh digest signature", () => {
  const key = createHash("sha256").update("sample").digest("hex");
  const sig = createHmac("sha256", key).update("kkomafit:POST:/api/digest:1800000000").digest("hex");
  const header = "Digest 1800000000." + sig;
  const now = 1800000000000;
  assert.ok(validCron(header, "sample", now));
  for (const offset of [-61000,61000]) assert.ok(!validCron(header, "sample", now + offset));
  assert.ok(!validCron(header, "wrong", now));
  assert.ok(!validCron(null, "sample", now));
  assert.ok(!validCron(header.replace("1800","1801"), "sample", now));
});
