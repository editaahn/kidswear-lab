import test from "node:test";
import assert from "node:assert/strict";
import { approved, day, monday, weekly } from "../lib/domain.ts";
const row = {
  id: crypto.randomUUID(),
  brand: "가상",
  title: "봄",
  terms: "상의 10%",
  url: "https://shop.example.org/a",
  state: "승인",
  memo: "비공개",
  start: "2026-12-31",
  end: "2027-01-03",
  verified: "2026-12-31",
};
const publish = (rows) =>
  approved(rows, [{brand: row.brand, url: "https://shop.example.org"}], "2026-12-31");
test("KST midnight and week across years", () => {
  assert.equal(day(Date.parse("2027-01-03T15:00:00Z")), "2027-01-04");
  assert.equal(monday(row.end), "2026-12-28");
  assert.equal(weekly([row], "2026-12-28", row.end).length, 1);
  assert.equal(weekly([row], "2027-01-04", "2027-01-04").length, 0);
});
test("public projection", () => {
  assert.equal(publish([row])[0].memo, undefined);
  assert.equal(publish([row])[0].state, undefined);
  assert.deepEqual(publish([]), []);
});
test("reject invalid states, dates, duplicates and merchants", () => {
  for (const change of [
    { state: "보류" },
    { state: "검수 대기" },
    { end: "2026-02-30" },
    { start: "" },
    { terms: 123 },
    { terms: "x".repeat(1501) },
    { url: "https://shop.example.org.evil.org/" },
  ])
    assert.throws(() => publish([{ ...row, ...change }]));
  assert.throws(() => publish([row, { ...row, id: crypto.randomUUID() }]));
});

test("optional terms do not expose private notes", () => {
  for (const terms of ["", "  ", undefined]) {
    const [deal] = publish([{ ...row, terms }]);
    assert.equal(deal.terms, "");
    assert.equal(deal.memo, undefined);
  }
});

test("brand-specific shops and legacy Korean URLs", () => {
  const brands = [
    {brand: row.brand, url: "https://old.example.org", officialUrl: "https://main.example.org", sellers: "https://mall.example.org/\nhttps://shop.example.org/"},
    {brand: "다른", url: "https://other.example.org"},
  ];
  const check = (...events) => approved(events, brands, row.start);
  const event = {...row, url: "https://shop.example.org/이벤트/?종류=봄"};
  assert.equal(check(event)[0].url, event.url);
  const encoded = {...event, id: crypto.randomUUID(), url: new URL(event.url).href};
  assert.equal(check(encoded)[0].url, encoded.url);
  assert.throws(() => check(event, encoded), /가상.*중복/);
  for (const host of ["main", "mall", "shop"])
    assert.equal(check({...row, url: "https://" + host + ".example.org"}).length, 1);
  for (const host of ["old", "other", "fake.shop"])
    assert.throws(() => check({...row, url: "https://" + host + ".example.org"}), /가상.*미등록/);
  assert.throws(() => check({...row, url: "https://user@shop.example.org"}), /가상.*HTTPS/);
  assert.throws(() => check({...row, url: "invalid"}), /가상.*형식/);
});

test("undated sales sort behind upcoming deals and preserve optional starts", () => {
  const open = {...row, kind:"종료일 미정", start:"", end:"", id:crypto.randomUUID()};
  const sale = {...open, kind:"상설 할인", id:crypto.randomUUID(), url:row.url+"/sale"};
  const future = {...row, start:"2027-01-02"};
  const deals = publish([sale, open, future]);
  assert.equal(weekly(deals, "2026-12-28", row.start)[0].id, future.id);
  assert.equal(weekly(deals, "2027-01-04", "2027-01-04").length, 2);
  assert.throws(() => publish([{...open, kind:"기간 한정"}]));
  assert.throws(() => publish([{...sale, end:row.end}]));
});
