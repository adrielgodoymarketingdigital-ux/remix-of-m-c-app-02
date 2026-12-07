// deno test --no-check --allow-read --config scripts/testes-os-simplificada-produto/deno.json scripts/testes-os-simplificada-produto/
// OS Simplificada com peça/produto: calcularTotaisOSSimplificada (total, entrada,
// saldo, custo, lucro) e produtosUtilizadosParaGravar (mesmo formato da OS
// completa). Dados fictícios; sem rede.
import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import {
  calcularTotaisOSSimplificada,
  produtosUtilizadosParaGravar,
  type EntradaTotaisOSSimplificada,
  type LinhaProdutoSimplificada,
} from "../../src/lib/ordemServico/totaisOSSimplificada.ts";
import { totaisPecasOS, valorLinhaServico } from "../../src/lib/ordemServico/totaisPecasOS.ts";

const base: EntradaTotaisOSSimplificada = { servicos: [], produtos: [], desconto: 0, mostrarEntrada: false, valorEntrada: 0 };
const calc = (p: Partial<EntradaTotaisOSSimplificada>) => calcularTotaisOSSimplificada({ ...base, ...p });

const prod = (p: Partial<LinhaProdutoSimplificada> & { preco_unitario: number; quantidade: number }): LinhaProdutoSimplificada => ({
  id: "p1", nome: "Película", tipo: "produto", custo_unitario: 0,
  preco_total: p.preco_unitario * p.quantidade, preco_cadastro: p.preco_unitario, preco_editado: false, ...p,
});

/** Conta da Simplificada ANTES da mudança (só serviços). */
function totalAntigo(e: EntradaTotaisOSSimplificada) {
  const totalServicos = e.servicos.reduce((sum, s) => sum + valorLinhaServico(s), 0);
  const total = Math.max(0, totalServicos - e.desconto);
  return {
    subtotal: totalServicos,
    total,
    entrada: e.mostrarEntrada ? e.valorEntrada : 0,
    saldo: e.mostrarEntrada ? Math.max(0, total - e.valorEntrada) : total,
  };
}

Deno.test("só serviço: igual à conta de antes", () => {
  const casos: EntradaTotaisOSSimplificada[] = [
    { ...base },
    { ...base, servicos: [{ preco: 150, custo: 40 }] },
    { ...base, servicos: [{ preco: 150 }, { preco: 80, custo: 30 }], desconto: 20 },
    { ...base, servicos: [{ preco: 100, custo: 60, peca_valor: 60, peca_repassada: true }], desconto: 10 },
    { ...base, servicos: [{ preco: 100 }], desconto: 500 },
    { ...base, servicos: [{ preco: 200 }], mostrarEntrada: true, valorEntrada: 50 },
    { ...base, servicos: [{ preco: 200 }], mostrarEntrada: true, valorEntrada: 900 },
    { ...base, servicos: [{ preco: 200 }], mostrarEntrada: false, valorEntrada: 50 },
    { ...base, servicos: [{ preco: "99.9" as unknown as number }] },
  ];
  for (const c of casos) {
    const r = calcularTotaisOSSimplificada(c);
    const a = totalAntigo(c);
    assertEquals({ subtotal: r.subtotal, total: r.total, entrada: r.entrada, saldo: r.saldo }, a, JSON.stringify(c));
    assertEquals(r.totalProdutos, 0);
  }
});

Deno.test("só serviço: 300 casos aleatórios iguais à conta de antes", () => {
  let semente = 42;
  const rnd = () => ((semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 300; i++) {
    const servicos = Array.from({ length: Math.floor(rnd() * 4) }, () => ({
      preco: Math.round(rnd() * 50000) / 100,
      custo: Math.round(rnd() * 20000) / 100,
      peca_repassada: rnd() < 0.3,
    }));
    const c = { ...base, servicos, desconto: Math.round(rnd() * 30000) / 100, mostrarEntrada: rnd() < 0.5, valorEntrada: Math.round(rnd() * 40000) / 100 };
    const r = calcularTotaisOSSimplificada(c);
    const a = totalAntigo(c);
    assertEquals({ subtotal: r.subtotal, total: r.total, entrada: r.entrada, saldo: r.saldo }, a);
  }
});

Deno.test("só produto", () => {
  const r = calc({ produtos: [prod({ preco_unitario: 35, quantidade: 1, custo_unitario: 10 })] });
  assertEquals(r.totalServicos, 0);
  assertEquals(r.totalProdutos, 35);
  assertEquals(r.subtotal, 35);
  assertEquals(r.total, 35);
  assertEquals(r.saldo, 35);
  assertEquals(r.custo, 10);
  assertEquals(r.lucro, 25);
});

Deno.test("serviço + produto", () => {
  const r = calc({
    servicos: [{ preco: 200, custo: 80 }],
    produtos: [prod({ preco_unitario: 35, quantidade: 1, custo_unitario: 10 })],
  });
  assertEquals(r.totalServicos, 200);
  assertEquals(r.totalProdutos, 35);
  assertEquals(r.subtotal, 235);
  assertEquals(r.total, 235);
  assertEquals(r.custo, 90);
  assertEquals(r.lucro, 145);
});

Deno.test("serviço com peça repassada + produto", () => {
  const r = calc({
    servicos: [{ preco: 100, custo: 60, peca_valor: 60, peca_repassada: true }],
    produtos: [prod({ preco_unitario: 20, quantidade: 2, custo_unitario: 5 })],
  });
  assertEquals(r.totalServicos, 160);
  assertEquals(r.total, 200);
  assertEquals(r.custo, 70);
  assertEquals(r.lucro, 130);
});

Deno.test("com desconto: sai do subtotal (serviços + produtos) e do lucro", () => {
  const r = calc({
    servicos: [{ preco: 200, custo: 80 }],
    produtos: [prod({ preco_unitario: 50, quantidade: 1, custo_unitario: 20 })],
    desconto: 30,
  });
  assertEquals(r.subtotal, 250);
  assertEquals(r.total, 220);
  assertEquals(r.lucro, 120);
});

Deno.test("desconto maior que tudo: total 0, nunca negativo", () => {
  const r = calc({ produtos: [prod({ preco_unitario: 50, quantidade: 1 })], desconto: 80 });
  assertEquals(r.total, 0);
  assertEquals(r.saldo, 0);
});

Deno.test("com entrada: saldo = total − entrada", () => {
  const r = calc({
    servicos: [{ preco: 100 }],
    produtos: [prod({ preco_unitario: 50, quantidade: 1 })],
    desconto: 10,
    mostrarEntrada: true,
    valorEntrada: 40,
  });
  assertEquals(r.total, 140);
  assertEquals(r.entrada, 40);
  assertEquals(r.saldo, 100);
});

Deno.test("entrada desligada não conta, mesmo com valor digitado", () => {
  const r = calc({ produtos: [prod({ preco_unitario: 50, quantidade: 1 })], mostrarEntrada: false, valorEntrada: 30 });
  assertEquals(r.entrada, 0);
  assertEquals(r.saldo, 50);
});

Deno.test("entrada maior que o total: saldo 0", () => {
  const r = calc({ produtos: [prod({ preco_unitario: 50, quantidade: 1 })], mostrarEntrada: true, valorEntrada: 70 });
  assertEquals(r.saldo, 0);
});

Deno.test("quantidade > 1: total pelo preco_total e custo × quantidade", () => {
  const r = calc({ produtos: [prod({ preco_unitario: 12.5, quantidade: 3, custo_unitario: 4 })] });
  assertEquals(r.totalProdutos, 37.5);
  assertEquals(r.custo, 12);
  assertEquals(r.lucro, 25.5);
});

Deno.test("preço editado na OS manda (preco_total), não o de cadastro", () => {
  const p = prod({ preco_unitario: 40, quantidade: 2, preco_cadastro: 50, preco_editado: true, custo_unitario: 10 });
  const r = calc({ produtos: [p] });
  assertEquals(r.totalProdutos, 80);
  assertEquals(r.lucro, 60);
});

Deno.test("vários produtos e peças somam", () => {
  const r = calc({
    produtos: [
      prod({ id: "a", preco_unitario: 10, quantidade: 2, custo_unitario: 3 }),
      prod({ id: "b", tipo: "peca", preco_unitario: 100.1, quantidade: 1, custo_unitario: 60 }),
    ],
  });
  assertAlmostEquals(r.totalProdutos, 120.1, 1e-9);
  assertAlmostEquals(r.custo, 66, 1e-9);
});

Deno.test("valores sujos (string/NaN) não viram NaN", () => {
  const r = calc({
    produtos: [{ quantidade: "2", preco_total: "30", custo_unitario: "5" }, { quantidade: 0, preco_total: Number.NaN, custo_unitario: null }],
    desconto: Number.NaN,
  });
  for (const v of Object.values(r)) assert(Number.isFinite(v), JSON.stringify(r));
  assertEquals(r.total, 30);
  assertEquals(r.custo, 10);
});

Deno.test("quantidade 0/ausente conta custo de 1 unidade (igual totaisPecasOS)", () => {
  const produtos = [{ quantidade: 0, preco_total: 20, custo_unitario: 5 }, { quantidade: "", preco_total: 10, custo_unitario: 3 }];
  const r = calc({ produtos });
  assertEquals(r.custo, 8);
  assertEquals(totaisPecasOS({ produtos_utilizados: produtos }).custo, r.custo);
});

Deno.test("custo dos produtos bate com o que relatórios leem depois (totaisPecasOS)", () => {
  const produtos = [
    prod({ id: "a", preco_unitario: 10, quantidade: 3, custo_unitario: 4 }),
    prod({ id: "b", tipo: "peca", preco_unitario: 90, quantidade: 1, custo_unitario: 55 }),
  ];
  const gravado = { produtos_utilizados: produtosUtilizadosParaGravar(produtos) };
  const lido = totaisPecasOS(gravado);
  const r = calc({ produtos });
  assertEquals(lido.receita, r.totalProdutos);
  assertEquals(lido.custo, r.custo);
});

Deno.test("produtosUtilizadosParaGravar: campos da OS completa, sem estoque_disponivel", () => {
  const tela = { ...prod({ preco_unitario: 10, quantidade: 2, custo_unitario: 4 }), estoque_disponivel: 7 };
  const [g] = produtosUtilizadosParaGravar([tela]);
  assertEquals(g, {
    id: "p1", nome: "Película", tipo: "produto", quantidade: 2, preco_unitario: 10,
    custo_unitario: 4, preco_total: 20, preco_cadastro: 10, preco_editado: false,
  });
  assert(!("estoque_disponivel" in g));
});

Deno.test("produtosUtilizadosParaGravar: mesmas chaves que handleSubmitOrdemServico grava", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/ordens/ordem-servico-wizard/handleSubmitOrdemServico.ts", import.meta.url));
  const bloco = fonte.match(/produtos_utilizados: formData\.produtos\.map\(p => \(\{([\s\S]*?)\}\)\)/);
  assert(bloco, "não achei o map de produtos_utilizados na OS completa");
  const chavesCompleta = [...bloco[1].matchAll(/(\w+): p\.\w+/g)].map((m) => m[1]).sort();
  const [g] = produtosUtilizadosParaGravar([prod({ preco_unitario: 1, quantidade: 1 })]);
  assertEquals(Object.keys(g).sort(), chavesCompleta);
});
