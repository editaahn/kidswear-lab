import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { publicOrigin } from "../lib/site-origin.ts";

test("GitHub digest token audience and cron URL match the production origin", () => {
  const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
  const workflow = read("../../.github/workflows/web-push.yml");
  assert.equal(workflow.match(/^ +SITE: (.+)$/m)?.[1], publicOrigin);
  assert.ok(workflow.includes('"audience=$SITE"'));
  assert.ok(read("../push-cron.sql").includes(`'${publicOrigin}/api/digest'`));
});
