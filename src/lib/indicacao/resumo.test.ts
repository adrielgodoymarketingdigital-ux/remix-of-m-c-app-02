// node --test src/lib/indicacao/resumo.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  faixaPorAtivos,
  faltamParaProximaFaixa,
  interpretarResumo,
  linkIndicacao,
  linkWhatsAppConvite,
} from "./resumo.ts";

test("link no domínio www com ?ref=", () => {
  assert.equal(linkIndicacao("ABC234"), "https://www.appmec.in/?ref=ABC234");
});

test("faixas 0/10/15/20 com teto", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 10].map(faixaPorAtivos), [0, 10, 15, 20, 20, 20]);
});

test("quantos faltam para a próxima faixa", () => {
  assert.deepEqual([0, 1, 2, 3, 7].map(faltamParaProximaFaixa), [1, 1, 1, 0, 0]);
});

test("interpreta a linha da RPC e ignora campos extras", () => {
  const r = interpretarResumo({
    codigo: "ABC234",
    total: 3,
    ativos: 1,
    faixa_percentual: 10,
    indicados: [
      { ordem: 2, ativo: false, email: "nao@deve.passar" },
      { ordem: 1, ativo: true },
      { ordem: 3, ativo: "sim" },
    ],
  });
  assert.deepEqual(r, {
    codigo: "ABC234",
    total: 3,
    ativos: 1,
    faixaPercentual: 10,
    indicados: [{ ordem: 1, ativo: true }, { ordem: 2, ativo: false }, { ordem: 3, ativo: false }],
  });
});

test("linha vazia (funcionário) ou ausente", () => {
  assert.deepEqual(interpretarResumo({ codigo: null, total: 0, ativos: 0, faixa_percentual: 0, indicados: [] }),
    { codigo: null, total: 0, ativos: 0, faixaPercentual: 0, indicados: [] });
  assert.deepEqual(interpretarResumo(undefined), { codigo: null, total: 0, ativos: 0, faixaPercentual: 0, indicados: [] });
});

test("WhatsApp leva o link codificado", () => {
  const url = linkWhatsAppConvite("ABC234");
  assert.ok(url.startsWith("https://wa.me/?text="));
  assert.ok(decodeURIComponent(url).includes("https://www.appmec.in/?ref=ABC234"));
});
