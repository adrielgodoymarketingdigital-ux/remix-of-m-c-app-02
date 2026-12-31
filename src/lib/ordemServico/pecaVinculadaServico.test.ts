// node --test src/lib/ordemServico/pecaVinculadaServico.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProdutoUtilizado } from "../../types/ordem-servico.ts";
import {
  acompanharQuantidadeServico, camposVinculoParaGravar, colunasPecaDoCadastro, desvincularServico, itensDoServico, mudarQuantidadeItem,
  pecaDoCadastro, servicoQueRepassaPeca, servicosDoItem, vincularPeca, vinculosDoItem,
} from "./pecaVinculadaServico.ts";
import { prepararContasNovaOS } from "./contaFornecedorOS.core.ts";
import { linhaTemPecaEmbutida } from "./separarPecaOS.ts";
import { totaisPecasOS } from "./totaisPecasOS.ts";

const TELA = { id: "p1", nome: "Tela iPhone 11", tipo: "peca" as const, preco: 200, custo: 90.5, quantidade: 4 };
const solta = (extra: Partial<ProdutoUtilizado> = {}): ProdutoUtilizado => ({ id: "p1", nome: "Tela iPhone 11", tipo: "peca", quantidade: 1, preco_unitario: 180, custo_unitario: 80, preco_total: 180, ...extra });
const resumo = (l: ProdutoUtilizado[]) => l.map((p) => [p.id, p.quantidade, p.preco_total, vinculosDoItem(p).map((v) => `${v.linha_id}:${v.quantidade}`).join(",")]);

test("peça nova na OS: uma linha só, com o preço e o custo da hora", () => {
  const [p, ...resto] = vincularPeca([], TELA, { linhaId: "L1" });
  assert.equal(resto.length, 0);
  assert.deepEqual(p, { id: "p1", nome: "Tela iPhone 11", tipo: "peca", quantidade: 1, preco_unitario: 200, custo_unitario: 90.5, preco_total: 200, estoque_disponivel: 4, preco_cadastro: 200, preco_editado: false, vinculos_servico: [{ linha_id: "L1", quantidade: 1 }] });
  assert.deepEqual(totaisPecasOS({ produtos_utilizados: [p] }), { receita: 200, custo: 90.5 });
});

test("preço só desta OS fica marcado como editado; o do cadastro é guardado", () => {
  const [p] = vincularPeca([], TELA, { linhaId: "L1", preco: 249.9, quantidade: 3 });
  assert.deepEqual([p.preco_unitario, p.preco_total, p.preco_cadastro, p.preco_editado], [249.9, 749.7, 200, true]);
  assert.equal(vincularPeca([], TELA, { linhaId: "L1", preco: 0 })[0].preco_unitario, 0, "peça de cortesia");
  assert.equal(vincularPeca([], TELA, { linhaId: "L1", preco: Number.NaN })[0].preco_unitario, 200);
});

test("peça que já está na OS: não duplica custo, preço nem quantidade", () => {
  const depois = vincularPeca([solta()], TELA, { linhaId: "L1", preco: 999 });
  assert.deepEqual(resumo(depois), [["p1", 1, 180, "L1:1"]]);
  assert.deepEqual(totaisPecasOS({ produtos_utilizados: depois }), { receita: 180, custo: 80 });
  assert.deepEqual(resumo(vincularPeca(depois, TELA, { linhaId: "L2" })), [["p1", 1, 180, "L1:1,L2:0"]], "a mesma unidade em dois serviços");
});

test("mais uma unidade: soma na mesma linha, ao preço dela", () => {
  const depois = vincularPeca(vincularPeca([solta()], TELA, { linhaId: "L1" }), TELA, { linhaId: "L2", modo: "mais_unidades" });
  assert.deepEqual(resumo(depois), [["p1", 2, 360, "L1:1,L2:1"]]);
  assert.deepEqual(resumo(vincularPeca([solta({ quantidade: 2, preco_total: 360 })], TELA, { linhaId: "L1", modo: "mais_unidades" })), [["p1", 3, 540, "L1:1"]]);
});

test("remover o serviço: leva só as unidades dele, ou deixa a peça sem a etiqueta", () => {
  const os = vincularPeca(vincularPeca([solta({ id: "outra" })], TELA, { linhaId: "L1" }), TELA, { linhaId: "L2", modo: "mais_unidades" });
  assert.deepEqual(resumo(desvincularServico(os, "L1", true)), [["outra", 1, 180, ""], ["p1", 1, 200, "L2:1"]]);
  assert.deepEqual(resumo(desvincularServico(desvincularServico(os, "L1", true), "L2", true)), [["outra", 1, 180, ""]]);
  const mantida = desvincularServico(vincularPeca([], TELA, { linhaId: "L1" }), "L1", false);
  assert.deepEqual(resumo(mantida), [["p1", 1, 200, ""]]);
  assert.ok(!("vinculos_servico" in mantida[0]));
  assert.deepEqual(resumo(desvincularServico(vincularPeca(vincularPeca([], TELA, { linhaId: "L1" }), TELA, { linhaId: "L2" }), "L2", true)), [["p1", 1, 200, "L1:1"]], "quem só compartilhava não tira a peça do outro");
  assert.deepEqual(desvincularServico([solta()], "L9", true), [solta()]);
});

test("quantidade do serviço: a peça dele acompanha; se foi mudada à mão, não", () => {
  const os = vincularPeca([solta({ quantidade: 2, preco_total: 360 })], TELA, { linhaId: "L1", modo: "mais_unidades" });
  assert.deepEqual(resumo(acompanharQuantidadeServico(os, "L1", 1, 3)), [["p1", 5, 900, "L1:3"]]);
  assert.deepEqual(resumo(acompanharQuantidadeServico(acompanharQuantidadeServico(os, "L1", 1, 3), "L1", 3, 1)), resumo(os));
  assert.deepEqual(acompanharQuantidadeServico(os, "L1", 2, 3), os);
  assert.deepEqual(acompanharQuantidadeServico(os, "L9", 1, 3), os);
});

test("quantidade da peça na lista: o vínculo nunca passa do que existe", () => {
  const [p] = vincularPeca(vincularPeca([], TELA, { linhaId: "L1", quantidade: 2 }), TELA, { linhaId: "L2", modo: "mais_unidades" });
  assert.deepEqual(resumo([mudarQuantidadeItem(p, 2)]), [["p1", 2, 400, "L1:2,L2:0"]]);
  assert.deepEqual(resumo([mudarQuantidadeItem(p, 5)]), [["p1", 5, 1000, "L1:2,L2:1"]]);
  assert.ok(!("vinculos_servico" in mudarQuantidadeItem(solta(), 3)), "item sem vínculo sai sem a chave");
});

test("gravação: sem vínculo nenhuma chave nova; dado estranho é ignorado", () => {
  assert.deepEqual(camposVinculoParaGravar(solta()), {});
  assert.deepEqual(camposVinculoParaGravar({ vinculos_servico: [] }), {});
  assert.deepEqual(camposVinculoParaGravar({ vinculos_servico: [null, { linha_id: "" }, { linha_id: "L1", quantidade: "2" }, { linha_id: "L2", quantidade: -1 }] }), { vinculos_servico: [{ linha_id: "L1", quantidade: 2 }, { linha_id: "L2", quantidade: 0 }] });
  assert.deepEqual(vinculosDoItem({ vinculos_servico: "x" }), []);
});

test("etiqueta: nomes dos serviços, no formulário e na OS salva", () => {
  const [p] = vincularPeca(vincularPeca([], TELA, { linhaId: "L1" }), TELA, { linhaId: "L2" });
  assert.deepEqual(servicosDoItem(p, [{ nome: "Troca de tela", linha_os: { linha_id: "L1" } }, { nome: "Limpeza", linha_id: "L2" }]), ["Troca de tela", "Limpeza"]);
  assert.deepEqual(servicosDoItem(p, [{ nome: "Limpeza", linha_id: "L2" }]), ["Limpeza"]);
  assert.deepEqual(itensDoServico([p], "L1").map((x) => x.quantidade), [1]);
});

test("serviço antigo que repassa a peça é reconhecido; OS antiga sem a marca, não", () => {
  assert.equal(servicoQueRepassaPeca([{ nome: "Troca", peca_id: "p1", peca_repassada: true }], "p1"), "Troca");
  assert.equal(servicoQueRepassaPeca([{ nome: "Troca", peca_id: "p1" }], "p1"), null);
  assert.equal(servicoQueRepassaPeca([{ nome: "Troca", peca_id: "p2", peca_repassada: true }], "p1"), null);
});

test("cadastro do serviço: no máximo uma coluna; peca_id antigo não é vínculo com o estoque", () => {
  assert.deepEqual(colunasPecaDoCadastro({ id: "x", tipo: "peca" }), { peca_estoque_id: "x", produto_estoque_id: null });
  assert.deepEqual(colunasPecaDoCadastro({ id: "x", tipo: "produto" }), { peca_estoque_id: null, produto_estoque_id: "x" });
  assert.deepEqual(colunasPecaDoCadastro(null), { peca_estoque_id: null, produto_estoque_id: null });
  assert.deepEqual(pecaDoCadastro({ produto_estoque_id: "x" }), { id: "x", tipo: "produto" });
  assert.equal(pecaDoCadastro({ peca_id: "antigo" }), null);
});

test("conta do fornecedor: só a linha com custo digitado \"A Pagar\"; nenhuma das duas trava a NFS-e", () => {
  const digitado = { nome: "Reparo de placa", preco: 300, custo: 150, linha_id: "L1", peca_status_pagamento: "a_pagar", peca_fornecedor_id: "f1" };
  const comPeca = { nome: "Troca de tela", preco: 120, custo: 0, custo_confirmado: true, linha_id: "L2" };
  assert.deepEqual(prepararContasNovaOS([digitado, comPeca], () => "c1"), ["c1", undefined]);
  assert.deepEqual([digitado, comPeca].map((l) => linhaTemPecaEmbutida(l)), [false, false]);
});
