// deno test --no-check --allow-read --config scripts/testes-caixa-relogio/deno.json scripts/testes-relatorio-do-dia/
// Regras do Relatório do dia contra o fechamento REAL (useCaixa) e o "Total vendido" REAL de Vendas. Dados fictícios.
import assert from "node:assert/strict";
import { useCaixa } from "../../src/hooks/useCaixa.ts";
import { limitesDiaBrasilia } from "../../src/lib/dataBrasilia.ts";
import { mapaStatusContaPorOS } from "../../src/lib/ordemServico/quitarContaReceberDaOS.ts";
import { separarVendasRealizadas } from "../../src/lib/vendas/vendasRealizadas.core.ts";
import * as R from "../../src/lib/relatorioDoDia/regras.ts";
import { ABRE, FECHA, H, avulsa, caixaAberto, fechar, instalarRelogio, iso, lojaCompleta, preparar, venda } from "../testes-caixa-relogio/cenario.ts";

const DIA = "2026-11-17";
const NOMES = { dinheiro: "Dinheiro", pix: "Pix", debito: "Débito", credito: "Crédito", credito_parcelado: "Crédito parcelado", a_receber: "A receber", a_prazo: "A prazo", transferencia: "Transferência", outro: "Outro" };
const c = (n: number) => Math.round(n * 100) / 100;
type Linhas = Record<string, any[]>;

/** O que a consulta do relatório traria desta loja, no dia. */
function relatorio(t: Linhas) {
  const { inicioISO, fimISO } = limitesDiaBrasilia(DIA);
  const noDia = (v: string) => Date.parse(v) >= Date.parse(inicioISO) && Date.parse(v) <= Date.parse(fimISO);
  const linhas = t.vendas.map((v, i) => ({ id: `v${i}`, ...v })).filter((v) => v.user_id === "dono" && noDia(v.data));
  const vendas = R.montarVendas(linhas.filter((v) => v.cancelada !== true), NOMES);
  const avulsas = R.montarAvulsas(t.vendas_avulsas.map((v, i) => ({ id: `a${i}`, descricao: "Avulsa", funcionario_id: null, ...v })).filter((v) => !v.deleted_at && noDia(v.created_at)), NOMES);
  const os = R.recebimentosDeOS(t.ordens_servico.filter((o) => o.data_caixa === DIA), mapaStatusContaPorOS(t.contas), DIA);
  return { linhas, vendas, avulsas, os, porForma: R.resumirPorForma([...vendas, ...avulsas], os, NOMES), totais: R.totalizar(vendas, avulsas, os) };
}
// Venda antes da abertura do caixa: é do dia, mas não é deste caixa. Sai para comparar os dois totais.
const semForaDoCaixa = () => { const t: Linhas = lojaCompleta(); t.vendas = t.vendas.filter((v) => Date.parse(v.data) >= ABRE); return t; };

Deno.test("cada forma do quadro = o que o fechamento de caixa grava", async () => {
  const t = semForaDoCaixa(), r = relatorio(t);
  const { patch } = await fechar(useCaixa, { tabelas: t });
  const de = (g: string) => r.porForma.find((l) => l.grupo === g)!.total;
  assert.deepEqual(
    [de("dinheiro"), de("pix"), c(de("debito") + de("credito")), de("a_receber")],
    [patch.total_dinheiro, patch.total_pix, patch.total_cartao, patch.total_a_receber].map(c),
  );
  // O fechamento não soma o aparelho da troca nem formas próprias (Link, transferência); o relatório mostra os dois à parte.
  const outrasFormas = r.porForma.filter((l) => l.grupo === null).reduce((s, l) => s + l.total, 0);
  assert.equal(outrasFormas, 43);
  assert.equal(c(r.totais.total - r.totais.trocas - outrasFormas), c(patch.total_vendas));
  assert.equal(r.totais.recebidoOS, patch.total_servicos);
});

Deno.test("dinheiro da gaveta = saldo esperado do fechamento; aberto e fechado dão o mesmo", async () => {
  const t = semForaDoCaixa();
  const movs = t.caixa_movimentacoes.map((m, i) => ({ id: `m${i}`, user_id: "dono", motivo: null, created_at: iso(ABRE + H), ...m }));
  const { linha, patch } = await fechar(useCaixa, { tabelas: t });
  preparar({ tabelas: t });
  const volta = instalarRelogio(() => 0);
  let totais;
  try { totais = await (useCaixa() as any).calcularTotaisDoCaixa("cx"); } finally { volta(); }
  const aberto = R.montarCaixa(caixaAberto() as any, movs, DIA, totais);
  const fechado = R.montarCaixa(linha, movs, DIA, null);
  assert.equal(aberto.esperado, Math.round(patch.saldo_final * 100) / 100, "sem contagem, o fechamento grava o esperado");
  assert.equal(fechado.esperado, aberto.esperado);
  assert.deepEqual([aberto.contado, aberto.diferenca, fechado.diferenca], [null, null, 0]);
  assert.deepEqual([aberto.sangrias, aberto.suprimentos, aberto.devolucoes], [25, 10, 15]);
  assert.equal(R.montarCaixa({ ...linha, saldo_final: patch.saldo_final - 7.5 }, movs, DIA, null).diferenca, -7.5);
});

Deno.test("vendas do PDV = 'Total vendido' da tela de Vendas", () => {
  const r = relatorio(lojaCompleta());
  const soma = separarVendasRealizadas(r.linhas).vendas.reduce((s, v) => s + v.valor, 0);
  assert.equal(r.totais.vendasPdv, Math.round(soma * 100) / 100);
});

Deno.test("total = soma do quadro + aparelho na troca = soma das listas", () => {
  const { totais, porForma, vendas, avulsas, os } = relatorio(lojaCompleta());
  assert.equal(totais.total, c(porForma.reduce((s, l) => s + l.total, 0) + totais.trocas));
  assert.equal(totais.total, c([...vendas, ...avulsas, ...os].reduce((s, v) => s + v.valor, 0)));
  assert.equal(totais.trocas, 120);
});

Deno.test("carrinho vira uma venda; 2ª forma, OS e parcela não duplicam", () => {
  const base = (id: string, p = {}) => ({ id, quantidade: 1, grupo_venda: "g", ...venda(ABRE, p) }) as any;
  const [v, ...resto] = R.montarVendas([
    base("1", { total: 100, valor_desconto_manual: 10, produtos: { nome: "Capa" } }),
    base("2", { total: 50, segunda_forma_pagamento: "pix", valor_segunda_forma: 20, pecas: { nome: "Tela" }, quantidade: 2, funcionario_id: "f1" }),
    base("3", { total: 20, forma_pagamento: "pix", observacoes: "pagamento_duplo_secundario" }),
    base("4", { total: 70, observacoes: "utilizado na OS 9", grupo_venda: null }),
  ], NOMES);
  assert.equal(resto.length, 0);
  assert.deepEqual([v.valor, v.itens, v.funcionarioId], [140, [{ nome: "Capa", quantidade: 1 }, { nome: "Tela", quantidade: 2 }], "f1"]);
  assert.deepEqual(v.formas.map((f) => [f.chave, f.valor]).sort(), [["dinheiro", 120], ["pix", 20]]);
  const parcelas = R.montarVendas([1, 2, 3].map((n) => base(`p${n}`, { total: 40, forma_pagamento: "a_receber", parcela_numero: n, total_parcelas: 3, produtos: { nome: "Fone" } })), NOMES);
  assert.deepEqual(parcelas.map((p) => [p.valor, p.itens.length]), [[120, 1]]);
});

Deno.test("limites do dia em Brasília e escolha do dia", () => {
  const { inicioISO, fimISO } = limitesDiaBrasilia(DIA);
  assert.equal(new Date(inicioISO).toISOString(), "2026-11-17T03:00:00.000Z");
  assert.ok(new Date(fimISO).toISOString().startsWith("2026-11-18T02:59:59"));
  assert.deepEqual([R.deslocarDia("2027-01-01", -1), R.deslocarDia("2028-03-01", -1)], ["2026-12-31", "2028-02-29"]);
  for (const [d, ok] of [[DIA, true], ["2026-11-18", false], ["2026-02-30", false], ["ontem", false], [null, false]] as const) assert.equal(R.diaValido(d, DIA), ok, String(d));
});

Deno.test("Conferir: cada critério sai do dado gravado; dia limpo não acusa nada", () => {
  const cx = { ...caixaAberto(), status: "fechado", data_fechamento: iso(FECHA), saldo_final: 90, total_dinheiro: 0 } as any;
  const caixa = R.montarCaixa(cx, [], DIA, null);
  const limpo: R.EntradaConferir = { dia: DIA, hoje: DIA, vendas: [], avulsas: [], canceladas: [], recebimentosOS: [], entregues: [], statusConta: new Map(), entreguesSemDataCaixa: [], abertasNoDia: [], caixas: [], caixasLidos: [], movimentacoes: [], caixasDasMovimentacoes: [], outrosRecebimentos: [], servicosAvulsos: [], temEquipe: false };
  const codigos = (e: Partial<R.EntradaConferir>) => R.itensConferir({ ...limpo, ...e }).map((i) => `${i.codigo}:${i.quantidade}:${i.valor}:${i.os.join("+")}`);
  assert.deepEqual(codigos({}), []);
  const os = (numero_os: string, p = {}) => ({ id: numero_os, numero_os, status: "entregue", total: 100, forma_pagamento: "dinheiro", avarias: {}, created_at: iso(ABRE), data_caixa: DIA, ...p }) as any;
  assert.deepEqual(codigos({ entregues: [os("1"), os("2", { avarias: { dados_pagamento: { forma: "a_prazo" } } }), os("3", { forma_pagamento: null }), os("4", { total: 0 })], statusConta: new Map([["2", "pendente"]]) }),
    ["osSemPagamento:1:100:2", "osSemForma:1:null:3", "osValorZero:1:null:4"]);
  const vendas = R.montarVendas([{ id: "a", ...venda(ABRE - H, { total: 30 }) }, { id: "b", ...venda(ABRE + H, { total: 40, forma_pagamento: null }) }] as any, NOMES);
  const saida = codigos({ vendas, caixas: [caixa], caixasLidos: [cx], temEquipe: true, movimentacoes: [{ id: "m", caixa_id: "cx", user_id: "u", tipo: "sangria", valor: 5, motivo: null, created_at: iso(FECHA + H) }], caixasDasMovimentacoes: [cx] });
  assert.ok(saida.includes("diferencaCaixa:1:-10:") && saida.includes("vendaForaDoCaixa:1:30:") && saida.includes("movimentacaoAposFechamento:1:5:") && saida.includes("semVendedor:2:70:"), saida.join(" | "));
  assert.ok(saida.includes("formaNaoIdentificada:1:40:"));
  assert.deepEqual(codigos({ vendas }).filter((c) => c.startsWith("semCaixa")), ["semCaixa:2:null:"]);
  assert.deepEqual(codigos({ abertasNoDia: [{ numero_os: "7", status: "aguardando", data_caixa: null, entrada: 50 }, { numero_os: "8", status: "cancelada", data_caixa: null, entrada: 50 }] }), ["sinalForaDoCaixa:1:50:7"]);
});
