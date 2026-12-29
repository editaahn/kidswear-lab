import test from "node:test";
import assert from "node:assert/strict";
import { validContact, categories } from "../lib/feedback.ts";

test("feedback supports optional email or phone replies", () => {
  assert.deepEqual(categories, ["제휴 문의", "버그 리포트", "기능 개선", "기타"]);
  for (const contact of ["", "test@example.org", "010-1234-5678", "+82 10 1234 5678"])
    assert.ok(validContact(contact));
  for (const contact of ["test@", "010", "12345678abc", "1234567890123456", "a@b.c d"])
    assert.equal(validContact(contact), false);
});
