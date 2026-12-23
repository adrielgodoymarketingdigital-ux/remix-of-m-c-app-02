// node --test src/lib/fiscal/documentoTomador.test.ts
// Campo "CPF ou CNPJ do cliente" da caixa da NFS-e: máscara, quando mostrar
// "inválido" e qual coluna do cliente é gravada (só a do documento digitado).
import { test } from "node:test";
import assert from "node:assert/strict";
import { colunaDocumentoTomador, documentoTomadorComErro, mascaraDocumentoTomador } from "./documentoTomador.ts";

test("máscara: CPF até 11 dígitos, CNPJ acima, corta em 14, ignora letras", () => {
  assert.equal(mascaraDocumentoTomador("12345678909"), "123.456.789-09");
  assert.equal(mascaraDocumentoTomador("1234"), "123.4");
  assert.equal(mascaraDocumentoTomador("11222333000181"), "11.222.333/0001-81");
  assert.equal(mascaraDocumentoTomador("112223330001819999"), "11.222.333/0001-81");
  assert.equal(mascaraDocumentoTomador("abc123.456.789-09x"), "123.456.789-09");
});

test("erro só depois de tocar o campo, com algo digitado e documento inválido", () => {
  assert.equal(documentoTomadorComErro("123.456.789-00", false), false);
  assert.equal(documentoTomadorComErro("123.456.789-00", true), true);
  assert.equal(documentoTomadorComErro("123.4", true), true);
  assert.equal(documentoTomadorComErro("", true), false);
  assert.equal(documentoTomadorComErro("123.456.789-09", true), false);
  assert.equal(documentoTomadorComErro("11.222.333/0001-81", true), false);
});

test("coluna gravada: só cpf OU cnpj, com máscara; inválido não grava", () => {
  assert.deepEqual(colunaDocumentoTomador("12345678909"), { cpf: "123.456.789-09" });
  assert.deepEqual(colunaDocumentoTomador("11222333000181", { cpf: "999" }), { cnpj: "11.222.333/0001-81" });
  assert.deepEqual(colunaDocumentoTomador("123.456.789-09", { cnpj: "11.222.333/0001-81" }), { cpf: "123.456.789-09" });
  for (const v of ["123.456.789-00", "111.111.111-11", "11.222.333/0001-80", "", "123"]) assert.equal(colunaDocumentoTomador(v), null, v);
});
