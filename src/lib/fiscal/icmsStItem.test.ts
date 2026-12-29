// node --test src/lib/fiscal/icmsStItem.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formDoIcmsSt, type FormIcmsSt, validarIcmsSt } from "./icmsStItem.ts";

const ok: FormIcmsSt = { modalidade: "4", base: "150", aliquota: "18", valor: "27" };
const erros = (f: Partial<FormIcmsSt>) => {
  const r = validarIcmsSt({ ...ok, ...f });
  return "erros" in r ? r.erros : [];
};

test("nada vem preenchido e tudo é obrigatório", () => {
  assert.deepEqual(formDoIcmsSt(null), { modalidade: "", base: "", aliquota: "", valor: "" });
  const r = validarIcmsSt(formDoIcmsSt(null));
  assert.deepEqual("erros" in r && r.erros, ["modalidade", "base", "aliquota", "valor"]);
});

test("valor menor ou igual a base × alíquota passa; maior que isso + 5 centavos bloqueia", () => {
  assert.deepEqual(validarIcmsSt(ok), { ok: true, dados: { modalidade: 4, base: 150, aliquota: 18, valor: 27 } });
  assert.deepEqual(["0.01", "12.5", "26.94", "27", "27.05"].map((valor) => erros({ valor })), [[], [], [], [], []]);
  assert.deepEqual([erros({ valor: "27.06" }), erros({ valor: "150" })], [["divergente"], ["divergente"]]);
  assert.deepEqual([erros({ valor: "0" }), erros({ valor: "-1" }), erros({ valor: "12.345" }), erros({ base: "150.001" })], [["valor"], ["valor"], ["valor"], ["base"]]);
  assert.deepEqual(erros({ base: "0", aliquota: "101", valor: "-1", modalidade: "7" }), ["modalidade", "base", "aliquota", "valor"]);
});
