// node --test src/lib/fiscal/notaProdutosVenda.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { documentoClienteInvalido, type LinhaVendaNota, ratearDesconto, vendaParaNota } from "./notaProdutosVenda.ts";

const linha = (extra: Partial<LinhaVendaNota> = {}): LinhaVendaNota => ({ tipo: "produto", produto_id: "p", quantidade: 1, total: 10, forma_pagamento: "pix", observacoes: "Capa", ...extra });
const cent = (v: number) => Math.round(v * 100);

test("rateio: soma exata, sobra no último item, nunca negativo nem maior que o item", () => {
  assert.deepEqual(ratearDesconto([1000, 1000, 1000], 100), [33, 33, 34]);
  assert.deepEqual(ratearDesconto([1000, 1000, 1], 2000), [999, 1000, 1]);
  assert.deepEqual(ratearDesconto([500, 0], 10), [10, 0]);
  assert.deepEqual(ratearDesconto([500], 900), [500]);
  assert.deepEqual(ratearDesconto([500, 300], 0), [0, 0]);
  assert.deepEqual(ratearDesconto([], 10), []);
  // 5 mil vendas variadas, sempre as mesmas (gerador fixo).
  let s = 7;
  const rnd = (n: number) => (s = (s * 48271) % 2147483647) % n;
  for (let i = 0; i < 5000; i++) {
    const brutos = Array.from({ length: 1 + rnd(8) }, () => rnd(200000));
    const soma = brutos.reduce((a, b) => a + b, 0);
    const d = rnd(soma + 1);
    const partes = ratearDesconto(brutos, d);
    assert.equal(partes.reduce((a, b) => a + b, 0), d);
    assert.ok(partes.every((p, k) => p >= 0 && p <= brutos[k]));
  }
});

test("venda: itens líquidos + desconto = bruto, e pagamentos = total, com o desconto gravado em partes iguais sem arredondar", () => {
  const brutos = [19.99, 5, 100.01];
  for (const desconto of [0.01, 1.4, 10, 33.33, 124.99]) {
    const v = vendaParaNota(brutos.map((total) => linha({ total, valor_desconto_manual: desconto / 3, forma_pagamento: "dinheiro" })));
    const liquido = v.itens.reduce((t, i) => t + cent(i.valor), 0);
    assert.equal(liquido, 12500 - cent(desconto));
    assert.deepEqual(v.itens.map((i, k) => cent(i.valor) + cent(i.desconto ?? 0) - cent(brutos[k])), [0, 0, 0]);
    assert.equal(v.pagamentos!.reduce((t, p) => t + cent(p.valor), 0), liquido);
  }
});

test("percentual com fração de centavo e cupom: arredonda só o total", () => {
  const v = vendaParaNota([linha({ total: 19.99, valor_desconto_manual: 1.3993, valor_desconto_cupom: 1 })]);
  assert.deepEqual([v.itens[0].valor, v.itens[0].desconto], [17.59, 2.4]);
});

test("nome do item sem o sufixo da forma; peça e produto com o id certo; aparelho fora dos itens", () => {
  const v = vendaParaNota([linha({ observacoes: "Capa X [forma:Vale]" }), linha({ produto_id: null, peca_id: "q" }), linha({ tipo: "dispositivo", produto_id: null, dispositivo_id: "d", observacoes: "iPhone" })]);
  assert.deepEqual(v.itens.map((i) => [i.id, i.tipo, i.nome]), [["p", "produto", "Capa X"], ["q", "peca", "Capa"]]);
  assert.deepEqual(v.proprias, [{ codigo: "aparelho", itens: ["iPhone"] }]);
});

test("documento do cliente: vazio passa, errado não; CNPJ no campo do CPF vale", () => {
  assert.deepEqual([null, {}, { cpf: "529.982.247-25" }, { cpf: "11.222.333/0001-81" }, { cpf: "123" }, { cnpj: "11.222.333/0001-80" }].map(documentoClienteInvalido), [false, false, false, false, true, true]);
});
