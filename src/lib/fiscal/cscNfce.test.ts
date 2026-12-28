// node --test src/lib/fiscal/cscNfce.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { conferirCsc } from "./cscNfce.ts";

test("CSC: id 1-6 dígitos; token 16-64 sem espaço, pontas aparadas; aceita formatos de outros estados", () => {
  assert.deepEqual(conferirCsc(" 000001 ", "  ABCDEF0123456789 "), { ok: true, corpo: { csc_id: "000001", csc_token: "ABCDEF0123456789" } });
  assert.ok(conferirCsc("1", "abc-DEF_123.456-789").ok);
  assert.ok(conferirCsc("123456", "x".repeat(64)).ok);
  assert.deepEqual(conferirCsc("1234567", "x".repeat(16)), { ok: false, erros: ["id"] });
  assert.deepEqual(conferirCsc("", "x".repeat(16)), { ok: false, erros: ["id"] });
  assert.deepEqual(conferirCsc("1", "x".repeat(15)), { ok: false, erros: ["token"] });
  assert.deepEqual(conferirCsc("1", "x".repeat(65)), { ok: false, erros: ["token"] });
  assert.deepEqual(conferirCsc("a", "aaaaaaaa bbbbbbbb"), { ok: false, erros: ["id", "token"] });
});
