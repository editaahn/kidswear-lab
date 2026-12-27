import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { digest } from "../lib/digest.mjs";
const start = Date.parse("2026-12-25T00:45Z");
const deal = { id: crypto.randomUUID(), brand: "A", title: "겨울 할인" };
const another = { ...deal, id: crypto.randomUUID() };
const other = { ...deal, id: crypto.randomUUID(), brand: "B" };
function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "create table subscriptions(endpoint text primary key,auth text,p256dh text,preferences text,created text,last_sent text,sent_through integer)",
  );
  for (const scope of ["all", "favorites"])
    db.prepare(
      "insert into subscriptions(endpoint,auth,p256dh,preferences,created) values(?,?,?,?,?)",
    ).run(
      "https://fcm.googleapis.com/" + scope,
      "x".repeat(22),
      "y".repeat(87),
      JSON.stringify({
        scope,
        brands: ["A"],
        fresh: true,
        closing: false,
        frequency: "daily",
        hour: 10,
      }),
      "2026-12-25 00:30:00",
    );
  return (minute, items, send) =>
    digest(db, items, new Date(start + minute * 60000), send);
}
test("첫 목록, 시간, 철회, 브랜드 묶음, 중복 및 다음날 이월", async (t) => {
  const run = setup(t);
  const sent = [];
  const send = async (sub, json) => sent.push(JSON.parse(json));
  const old = { ...deal, id: crypto.randomUUID() };
  const withdrawn = { ...deal, id: crypto.randomUUID() };
  assert.equal((await run(0, [old], send)).eligible, 0);
  const items = [old, deal, another, other];
  assert.equal((await run(10, [...items, withdrawn], send)).eligible, 0);
  assert.equal((await run(15, items)).eligible, 2);
  assert.equal(sent.length, 0);
  await Promise.all([run(16, items, send), run(16, items, send)]);
  assert.equal(sent.length, 2);
  assert.match(sent[0].title, /3건/);
  assert.match(sent[1].title, /2건/);
  assert.ok([deal.id, another.id].includes(sent[1].id));
  const late = { ...deal, id: crypto.randomUUID() };
  assert.equal((await run(20, [...items, late], send)).eligible, 0);
  await run(1455, [...items, late], send);
  assert.equal(sent.length, 4);
  assert.equal(sent[2].id, late.id);
});
test("만료 구독만 삭제하고 불확실한 실패는 당일 재발송하지 않는다", async (t) => {
  const run = setup(t);
  await run(0, []);
  const result = await run(15, [deal], async (sub) => {
    throw { statusCode: sub.endpoint.endsWith("all") ? 410 : 503 };
  });
  assert.equal(result.failed, 1);
  assert.equal(result.expired, 1);
  const again = await run(17, [deal]);
  assert.equal(again.subscriptions, 1);
  assert.equal(again.eligible, 0);
});
