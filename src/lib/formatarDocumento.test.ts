// node --test src/lib/formatarDocumento.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatarDocumento } from "./formatarDocumento.ts";

test("CNPJ com 14 dígitos puros", () => {
  assert.equal(formatarDocumento("12345678000195"), "12.345.678/0001-95");
});

test("CNPJ já formatado fica igual (idempotente)", () => {
  assert.equal(formatarDocumento("12.345.678/0001-95"), "12.345.678/0001-95");
  assert.equal(formatarDocumento(formatarDocumento("12345678000195")), "12.345.678/0001-95");
});

test("CNPJ com espaços e separadores misturados", () => {
  assert.equal(formatarDocumento(" 12 345 678 0001 95 "), "12.345.678/0001-95");
  assert.equal(formatarDocumento("12.345678/000195"), "12.345.678/0001-95");
});

test("CPF com 11 dígitos", () => {
  assert.equal(formatarDocumento("12345678909"), "123.456.789-09");
  assert.equal(formatarDocumento("123.456.789-09"), "123.456.789-09");
  assert.equal(formatarDocumento(formatarDocumento("12345678909")), "123.456.789-09");
});

test("vazio, null e undefined", () => {
  assert.equal(formatarDocumento(""), "");
  assert.equal(formatarDocumento("   "), "   ");
  assert.equal(formatarDocumento(null), "");
  assert.equal(formatarDocumento(undefined), "");
});

test("tamanho estranho volta o texto original (sem inventar nem completar zeros)", () => {
  assert.equal(formatarDocumento("1234567800019"), "1234567800019"); // 13
  assert.equal(formatarDocumento("123456780001955"), "123456780001955"); // 15
  assert.equal(formatarDocumento("1234567890"), "1234567890"); // 10
  assert.equal(formatarDocumento("12.345.678/0001-9"), "12.345.678/0001-9");
});

test("texto com letras volta o original", () => {
  assert.equal(formatarDocumento("ISENTO"), "ISENTO");
  assert.equal(formatarDocumento("CNPJ 12345678000195"), "CNPJ 12345678000195");
  assert.equal(formatarDocumento("12345678000195a"), "12345678000195a");
});
