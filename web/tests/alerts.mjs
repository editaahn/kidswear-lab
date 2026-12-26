import test from "node:test";
import assert from "node:assert/strict";
import { matches, validPreferences, due } from "../lib/alerts.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const prefs = {
  scope: "favorites",
  brands: ["테스트"],
  fresh: true,
  closing: false,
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
  assert.equal(matches(all, "기타", true), true);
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
  assert.equal(url, "/#event-" + id);
  click("https://example.org/");
  assert.equal(url, "/");
});

test("한국 시간 토요일 자정부터 주말 설정 적용", () => {
  const midnight = new Date("2026-12-25T15:00:00Z");
  const schedule = {...prefs, frequency: "weekends", hour: 0};
  assert.equal(due(schedule, midnight), true);
  assert.equal(due({...schedule, frequency: "weekdays"}, midnight), false);
  assert.equal(due({...schedule, hour: 1}, midnight), false);
  assert.equal(due({...schedule, frequency: "daily"}, midnight), true);
  assert.equal(due(prefs, midnight), true);
  assert.equal(validPreferences({...schedule, hour: 24}), false);
  assert.equal(validPreferences({...schedule, frequency: "invalid"}), false);
});
