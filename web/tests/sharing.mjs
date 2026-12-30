import test from "node:test";
import assert from "node:assert/strict";
import {
  brandDeals,
  sharePath,
  imagePath,
  weekSummary,
  weekHighlights,
  weekly,
} from "../lib/domain.ts";

const week = "2026-12-28";
const today = "2026-12-30";
const brand = "가상 키즈 & Co.";
const sale = {
  id: "1",
  brand,
  title: "겨울 행사",
  terms: "최대 30% 할인",
  start: week,
  end: today,
  url: "https://example.org/",
};
const future = { ...sale, id: "2", start: "2027-01-09", end: "2027-01-15" };
const permanent = { ...sale, id: "3", start: "", end: "", kind: "상설 할인" };
const expired = { ...sale, id: "4", end: "2026-12-29" };
const other = { ...sale, id: "5", brand: "다른 브랜드" };

test("share URLs stay on site and keep a brand in one path segment", () => {
  assert.equal(sharePath("event", sale.id), "/share/event/1");
  assert.equal(sharePath("week", week), "/share/week/" + week);
  const name = brand + "/#?%";
  for (const path of [sharePath("brand", name), imagePath("brand", name)]) {
    const url = new URL(path, "https://example.org");
    assert.equal(decodeURIComponent(url.pathname.split("/").at(-1)), name);
    assert.equal(url.search + url.hash, "");
  }
});

test("brand pages include future weeks and omit ended or unrelated deals", () => {
  const rows = [other, future, permanent, expired, sale];
  assert.deepEqual(brandDeals(rows, brand, today), [sale, permanent, future]);
  assert.deepEqual(brandDeals(rows, "신규", today), []);
});

test("shared week counts all deals and highlights up to three distinct brands", () => {
  const rows = weekly(
    [
      sale,
      permanent,
      expired,
      future,
      other,
      { ...sale, id: "6", brand: "세번째" },
      { ...sale, id: "7", brand: "네번째" },
    ],
    week,
    today,
  );
  const summary = weekSummary(rows, week);
  assert.equal(summary.range, "12.28 – 01.03");
  assert.equal(summary.counts, "4개 브랜드 · 행사 5건");
  assert.deepEqual(
    weekHighlights(rows, today).map((x) => x.id),
    ["1", "5", "6"],
  );
  assert.equal(weekSummary([], week).counts, "0개 브랜드 · 행사 0건");
});

test("today's highlights keep the first eligible rate per normalized brand", () => {
  const rows = [
    expired,
    { ...other, start: "2026-12-31", end: "2027-01-01" },
    { ...sale, terms: "특가" },
    { ...sale, id: "8", title: "겨울 20% 쿠폰" },
    { ...sale, id: "9", brand: "가상키즈&CO.", title: "50% 할인" },
    { ...permanent, brand: "상설", terms: "면 100% · 최대 35％ 할인" },
  ];
  assert.deepEqual(
    weekHighlights(rows, today).map((x) => [x.id, x.discount]),
    [
      ["8", "20% 쿠폰"],
      ["3", "최대 35% 할인"],
    ],
  );
});

test("do not fill the weekly preview with non-discounts or upcoming offers", () => {
  const rows = [
    "포인트 5% 적립",
    "100% 코튼",
    "0%",
    "120% 할인",
    "정액 1만원 쿠폰",
  ].map((terms) => ({ ...sale, terms }));
  assert.deepEqual(weekHighlights([...rows, future], today), []);
});
