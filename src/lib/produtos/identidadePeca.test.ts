// node --test src/lib/produtos/identidadePeca.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { bloqueiaCadastro, compararPecas, exigeDecisao, identidadeMudou, identidadePeca, indexarIdentidades, padraoNomeParaBanco, procurarDuplicadas, type ItemIdentificavel } from "./identidadePeca.ts";

const nivel = (a: ItemIdentificavel | string, b: ItemIdentificavel | string) => {
  const item = (x: ItemIdentificavel | string) => identidadePeca(typeof x === "string" ? { nome: x } : x);
  const ida = compararPecas(item(a), item(b));
  assert.equal(ida, compararPecas(item(b), item(a)), "vale nos dois sentidos");
  return ida;
};

test("maiúscula, acento, pontuação e espaço duplo não fazem outra peça", () => {
  for (const nome of ["TELA IPHONE 11", "tela  iphone   11", "Téla iPhone-11", " Tela, iPhone 11. ", "Tela iPhone11"]) assert.equal(nivel("Tela iPhone 11", nome), "mesma", nome);
});

test("qualidade separa as peças, esteja no nome ou no campo", () => {
  assert.equal(nivel("Tela iPhone 11 Premium", "Tela iPhone 11 Original"), null);
  assert.equal(nivel({ nome: "Tela iPhone 11", qualidade: "Premium" }, { nome: "Tela iPhone 11", qualidade: "original" }), null);
  assert.equal(nivel("Tela iPhone 11 Premium", { nome: "tela iphone 11", qualidade: "PREMIUM" }), "mesma");
  assert.equal(nivel("Tela Premium iPhone 11", "Tela iPhone 11 premium"), "mesma");
  assert.equal(nivel("Tela iPhone 11 1ª linha", { nome: "Tela iPhone 11", qualidade: "Primeira linha" }), "mesma");
  assert.equal(nivel("Tela iPhone 11 In-Cell", "Tela iPhone 11 incell"), "mesma");
  assert.equal(nivel("Tela iPhone 11 Original", "Tela iPhone 11 Original retirada"), null);
  assert.equal(nivel({ nome: "Bateria J7", qualidade: "Foxconn" }, { nome: "Bateria J7", qualidade: "foxconn" }), "mesma", "marca digitada livre");
  assert.equal(nivel({ nome: "Bateria J7", qualidade: "Foxconn" }, { nome: "Bateria J7", qualidade: "Gold Edition" }), null);
});

test("uma sem qualidade: aviso leve, nunca bloqueio", () => {
  assert.equal(nivel("Tela iPhone 11", "Tela iPhone 11 Original"), "parecida");
  assert.equal(exigeDecisao({ nivel: "parecida" }), false);
});

test("código: só bloqueia com nome, qualidade e código iguais", () => {
  const a = { nome: "Tela iPhone 11", codigo_barras: "7891234567895" };
  assert.equal(nivel(a, { ...a, nome: "tela iphone 11" }), "identica");
  assert.equal(nivel(a, { ...a, codigo_barras: "0007891234567895".slice(2) }), "identica", "zeros à esquerda do GTIN");
  assert.equal(nivel({ nome: "Tela iPhone 11", sku: "tl-11" }, { nome: "Tela iPhone 11", codigo_barras: "TL-11" }), "identica", "produto (SKU) x peça");
  assert.equal(nivel(a, { nome: "Tela iPhone 11" }), "mesma");
  assert.equal(nivel(a, { nome: "Tela iPhone 11", codigo_barras: "7890000000017" }), "mesma");
  assert.equal(nivel(a, { nome: "Display Apple", codigo_barras: "7891234567895" }), "mesmo_codigo");
  assert.equal(nivel({ ...a, qualidade: "Premium" }, { ...a, qualidade: "Original" }), "mesmo_codigo");
  assert.equal(nivel({ nome: "Capa", sku: "1" }, { nome: "Cabo", sku: "1" }), null, "código curto demais não identifica");
  assert.deepEqual((["identica", "mesma", "mesmo_codigo", "parecida"] as const).map((n) => bloqueiaCadastro({ nivel: n })), [true, false, false, false]);
});

test("números e termos de modelo diferentes: peças diferentes, sem aviso", () => {
  for (const [a, b] of [
    ["Tela iPhone 11", "Tela iPhone 12"], ["Tela iPhone 11 Pro", "Tela iPhone 11 Pro Max"], ["Tela iPhone 11", "Tela iPhone 11 Pro"],
    ["Tela Samsung S21", "Tela Samsung S21+"], ["Tela Samsung S21", "Tela Samsung S21 Ultra"], ["Tela Moto G22", "Tela Moto G32"], ["Bateria Samsung A10", "Bateria Samsung A10s"],
    ["Tela Redmi Note 11 4G", "Tela Redmi Note 11 5G"], ["Tampa traseira iPhone 11 preta", "Tampa traseira iPhone 11 branca"], ["Tela Moto G22 com aro", "Tela Moto G22 sem aro"], ["Conector iPhone X", "Conector iPhone XR"],
  ]) assert.equal(nivel(a, b), null, `${a} x ${b}`);
  assert.equal(nivel("Tela iPhone 11 ProMax", "Tela iPhone 11 Pro Max"), "mesma");
  assert.equal(nivel("Tela S21+", "Tela S21 Plus"), "mesma");
});

test("erro de digitação e palavra trocada de lugar: aviso leve", () => {
  assert.equal(nivel("Conector de carga Moto G22", "Conector de cargaa Moto G22"), "parecida");
  assert.equal(nivel("Tela Samsung A12", "Bateria Samsung A12"), null);
});

test("nome vazio não acusa ninguém; nome que é só a qualidade continua sendo nome", () => {
  assert.equal(nivel("", "Tela"), null);
  assert.equal(nivel("---", "Tela"), null);
  assert.equal(nivel("Premium", "Tela Premium"), null);
  assert.equal(nivel("Premium", "premium"), "mesma");
});

test("procurar: do mais forte ao mais fraco, ignora o próprio item e respeita o limite", () => {
  const itens = [
    { id: "1", nome: "Tela iPhone 11 Original" }, { id: "2", nome: "Tela iPhone 11" }, { id: "3", nome: "Tela  IPHONE 11", codigo_barras: "ABC-1" },
    { id: "4", nome: "Outra coisa", codigo_barras: "abc-1" }, { id: "5", nome: "Tela iPhone 12" },
  ];
  const indice = indexarIdentidades(itens);
  const achar = (alvo: ItemIdentificavel, limite?: number) => procurarDuplicadas(alvo, indice, { limite }).map((d) => `${d.item.id}:${d.nivel}`);
  assert.deepEqual(achar({ nome: "tela iphone 11", codigo_barras: "abc-1" }, 9), ["3:identica", "2:mesma", "4:mesmo_codigo", "1:parecida"]);
  assert.deepEqual(achar({ id: "3", nome: "tela iphone 11", codigo_barras: "abc-1" }, 9), ["2:mesma", "4:mesmo_codigo", "1:parecida"]);
  assert.equal(achar({ nome: "tela iphone 11", codigo_barras: "abc-1" }).length, 3);
  assert.deepEqual(achar({ nome: "Fone bluetooth" }), []);
});

test("edição: só o que identifica a peça conta como mudança", () => {
  const item = { nome: "Tela iPhone 11", qualidade: null, codigo_barras: "7891234567895" };
  assert.equal(identidadeMudou(item, { ...item, nome: "TELA iPhone  11" }), false);
  assert.equal(identidadeMudou(item, { ...item, codigo_barras: "" }), false, "apagar o código não cria duplicada nova");
  assert.equal(identidadeMudou(item, { ...item, codigo_barras: "7890000000017" }), true);
  assert.equal(identidadeMudou(item, { ...item, qualidade: "Premium" }), true);
  assert.equal(identidadeMudou(item, { ...item, nome: "Tela iPhone 12" }), true);
});

test("padrão da consulta acha a mesma peça com acento, maiúscula ou qualidade no nome", () => {
  const casa = (padrao: string, nome: string) => new RegExp(`^${padrao.replaceAll("%", ".*").replaceAll("_", ".")}$`, "i").test(nome);
  const padrao = padraoNomeParaBanco("Conéctor de Cârga iPhone11 Premium")!;
  assert.match(padrao, /^[%_a-z0-9]+$/, "só caracteres seguros no filtro");
  for (const nome of ["conector de carga iphone 11", "CONÉCTOR DE CARGA - iPhone 11 (Original)", "Conector de carga iPhone11"]) assert.ok(casa(padrao, nome), nome);
  assert.ok(!casa(padrao, "Conector de carga iPhone 12"));
  assert.ok(casa(padraoNomeParaBanco("Tela S21+")!, "Tela S21 Plus"));
  assert.equal(padraoNomeParaBanco("--"), null);
  assert.equal(padraoNomeParaBanco("a"), null);
});

test("20 mil itens: a busca é rápida o bastante para rodar enquanto se digita", () => {
  const indice = indexarIdentidades(Array.from({ length: 20_000 }, (_, i) => ({ id: String(i), nome: `Tela Samsung modelo ${i} Premium` })));
  const inicio = performance.now();
  assert.equal(procurarDuplicadas({ nome: "tela samsung modelo 777", qualidade: "premium" }, indice)[0].item.id, "777");
  assert.ok(performance.now() - inicio < 500);
});
