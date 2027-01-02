import test from "node:test";
import assert from "node:assert/strict";
import { matches, validPreferences, due } from "../lib/alerts.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const prefs = {
  scope: "favorites",
  brands: ["테스트"],
  fresh: true,
  closing: false, frequency:"daily", hour:10,
};
test("기존 구독은 전체 브랜드의 새 행사만 받는다", () => {
  assert.equal(matches(null, "기타", false), true);
  assert.equal(matches(null, "기타", true), false);
});
test("대상과 알림 종류를 독립적으로 필터링한다", () => {
  assert.equal(matches(prefs, "테스트", false), true);
  assert.equal(matches(prefs, "기타", false), false);
  assert.equal(matches(prefs, "테스트", true), false);
  const all = { ...prefs, scope: "all", fresh: false, closing: true };
  assert.equal(matches(all, "기타", true), false);
  assert.equal(matches(all, "테스트", false), false);
  assert.equal(matches({ ...all, fresh: true }, "기타", false), true);
  assert.equal(matches({ ...prefs, brands: [] }, "테스트", false), false);
  assert.equal(validPreferences({ ...prefs, fresh: false }), false);
  assert.equal(validPreferences({ ...prefs, scope: "unknown" }), false);
});
test("푸시 클릭 시 외부 주소 대신 꼬마핏 카드로 이동한다", () => {
  const handlers = {};
  let url;
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: {
      addEventListener: (type, fn) => (handlers[type] = fn),
      clients: { openWindow: (value) => (url = value) },
    },
  });
  const click = (data) =>
    handlers.notificationclick({
      notification: { data, close() {} },
      waitUntil() {},
    });
  const id = crypto.randomUUID();
  click(id);
  assert.equal(url, "/?utm_source=push#event-" + id);
  click("https://example.org/");
  assert.equal(url, "/");
});

test("신규 할인만 매일 한국 시간으로 발송한다", () => {
  assert.equal(due(prefs, new Date("2026-12-25T01:00:00Z")), true);
  assert.equal(due(prefs, new Date("2026-12-25T02:00:00Z")), false);
  assert.equal(validPreferences({...prefs, closing:true}), false);
  for (const frequency of ["instant","weekends","weekdays"]) {
    assert.equal(validPreferences({...prefs, frequency}), false);
  }
  assert.equal(matches({...prefs,frequency:"weekdays"}, "테스트", false), false);
});

test("같은 날 구독별 중복 발송 방지", async () => {
  const {DatabaseSync} = await import("node:sqlite");
  const {claimDay} = await import("../lib/push.ts");
  const db = new DatabaseSync(":memory:");
  db.exec("create table subscriptions(endpoint text primary key,last_sent text); insert into subscriptions(endpoint) values ('a'),('b')");
  assert.equal(claimDay(db,"a","2026-12-25"),true);
  assert.equal(claimDay(db,"a","2026-12-25"),false);
  assert.equal(claimDay(db,"b","2026-12-25"),true);
  assert.equal(claimDay(db,"a","2026-12-26"),true);
  db.close();
});

test("공동 행사 참여 브랜드 중 하나만 구독해도 일치", () => {
  assert.equal(matches(prefs,"가상, 테스트",false),true);
  assert.equal(matches(prefs,"가상, 테스트키즈",false),false);
  assert.equal(matches({...prefs,brands:["가상","테스트"]},"가상, 테스트",false),true);
});
