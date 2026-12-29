import assert from "node:assert/strict";
import { test } from "node:test";
import { vendaParaNota } from "./notaProdutosVenda.ts";
import { linhasDoPedido } from "./pedidoPDV.ts";

const itens = [
  { id: "a", tipo: "produto", nome: "Película", preco: 40, quantidade: 2 },
  { id: "x", tipo: "peca", nome: "Tela", preco: 33.33, quantidade: 1, peca_id: "b" },
  { id: "c", tipo: "produto", nome: "Cabo", preco: 10, quantidade: 1 },
];
const pix = { forma: "pix", segundaForma: null, valorSegunda: null, parcelasReceber: 1 };

test("pedido do carrinho: desconto somado exato, ids certos e pagamento igual ao total", () => {
  const { itens: nota, pagamentos, proprias } = vendaParaNota(linhasDoPedido(itens, 10, 0, pix));
  assert.deepEqual(nota.map((i) => [i.tipo, i.id]), [["produto", "a"], ["peca", "b"], ["produto", "c"]]);
  const cent = (n: number) => Math.round(n * 100);
  assert.equal(nota.reduce((t, i) => t + cent(i.valor), 0), 11333);
  assert.equal(nota.reduce((t, i) => t + cent(i.desconto ?? 0), 0), 1000);
  assert.deepEqual(pagamentos, [{ metodo: pagamentos![0].metodo, valor: 113.33 }]);
  assert.deepEqual(proprias, []);
});

test("duas formas, a receber parcelado, troca e aparelho", () => {
  const duas = vendaParaNota(linhasDoPedido(itens, 0, 0, { ...pix, segundaForma: "dinheiro", valorSegunda: 23.33 }));
  assert.deepEqual(duas.pagamentos?.map((p) => p.valor), [100, 23.33]);
  const codigos = (l: Parameters<typeof vendaParaNota>[0]) => vendaParaNota(l).proprias.map((p) => p.codigo);
  assert.deepEqual(codigos(linhasDoPedido(itens, 0, 0, { ...pix, forma: "a_receber", parcelasReceber: 3 })), ["venda_a_receber"]);
  assert.deepEqual(codigos(linhasDoPedido(itens, 0, 50, pix)), ["venda_com_troca"]);
  assert.deepEqual(codigos(linhasDoPedido([{ id: "d", tipo: "dispositivo", nome: "iPhone", preco: 900, quantidade: 1 }], 0, 0, pix)), ["aparelho"]);
});
