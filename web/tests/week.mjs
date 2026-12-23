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
  approved(rows, new Set(["shop.example.org"]), "2026-12-31");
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
