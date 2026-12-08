// deno test --no-check --allow-read --allow-env --config scripts/os-pagamento-duplo/deno.json scripts/os-pagamento-duplo/
// Lógica pura do pagamento da OS em duas formas (src/lib/ordemServico/pagamentoOS.ts),
// o rateio compartilhado com o PDV e a leitura das colunas antes/depois da migration.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  FORMAS_A_PRAZO_OS,
  fatiasQuitacaoEntregaOS,
  contaTaxaJaLancada,
  distribuirRecebidoNasFatias,
  fatiasDoSaldoOS,
  formaDoSaldoOS,
  lerSegundaFormaOS,
  montarContasTaxaCartaoOS,
  planejarRecebimentoEntregaOS,
  ratearSaldoOS,
  rotuloFormasOS,
  saldoNominalOS,
  taxasCartaoPorFatiaOS,
  validarPagamentoDuploOS,
} from "../../src/lib/ordemServico/pagamentoOS.ts";
import {
  consultarComSegundaFormaOS,
  COLUNAS_SEGUNDA_FORMA_OS,
  ehErroColunaSegundaFormaAusente,
  reiniciarDeteccaoColunasSegundaFormaOS,
} from "../../src/lib/ordemServico/colunasPagamentoDuploOS.ts";
import { agruparVendasPorFormaPagamento, ratearDuasFormas, type VendaFormaPagamento } from "../../src/lib/formaPagamento.ts";
import { agruparVendasPorFormaPagamento as agruparMain } from "./referencia/formaPagamentoOrigemMain.ts";
import type { TaxaBandeira } from "../../src/lib/ordemServico/taxaCartaoSaida.ts";
import { fatiasDaQuitacaoOS, FORMAS_A_PRAZO_QUITACAO } from "../../src/lib/ordemServico/quitarContaReceberDaOS.core.ts";

// ── rateio do PDV (extraído para ratearDuasFormas) ────────────────────────────
Deno.test("PDV: agruparVendasPorFormaPagamento idêntico ao origin/main depois da extração do rateio", () => {
  const formas = ["dinheiro", "pix", "debito", "credito", "a_receber", "outro", null];
  const vendas: VendaFormaPagamento[] = [];
  let n = 0;
  for (const f of formas) for (const f2 of [null, "pix", "dinheiro", "a_receber"]) for (const v2 of [null, 0, 30, 150, 500]) {
    for (const desc of [null, 10]) for (const troca of [null, 20]) {
      n++;
      vendas.push({
        forma_pagamento: f, total: 200 + n, segunda_forma_pagamento: f2, valor_segunda_forma: v2,
        valor_desconto_manual: desc, valor_troca: troca,
        observacoes: n % 17 === 0 ? "pagamento_duplo_secundario" : n % 13 === 0 ? "x [forma:Vale]" : null,
      });
    }
  }
  assertEquals(agruparVendasPorFormaPagamento(vendas), agruparMain(vendas));
  for (let i = 0; i < vendas.length; i += 7) {
    assertEquals(agruparVendasPorFormaPagamento([vendas[i]]), agruparMain([vendas[i]]));
  }
});

Deno.test("ratearDuasFormas: mesmo rateio do PDV (sem limitar a 2ª)", () => {
  assertEquals(ratearDuasFormas(300, 100), { primeira: 200, segunda: 100 });
  assertEquals(ratearDuasFormas(300, 400), { primeira: 0, segunda: 400 });
});

// ── leitura da OS ─────────────────────────────────────────────────────────────
Deno.test("lerSegundaFormaOS: só vale com forma e valor > 0", () => {
  assertEquals(lerSegundaFormaOS({}), null);
  assertEquals(lerSegundaFormaOS(null), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: null, valor_segunda_forma: null }), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: "pix", valor_segunda_forma: 0 }), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: "pix", valor_segunda_forma: -1 }), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: "pix", valor_segunda_forma: "abc" }), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: "", valor_segunda_forma: 10 }), null);
  assertEquals(lerSegundaFormaOS({ segunda_forma_pagamento: "pix", valor_segunda_forma: "45.5" }), { forma: "pix", valor: 45.5 });
});

Deno.test("formaDoSaldoOS e saldoNominalOS: a regra de sempre", () => {
  assertEquals(formaDoSaldoOS({ forma_pagamento: "pix", avarias: { dados_pagamento: { forma: "credito" } } }), "credito");
  assertEquals(formaDoSaldoOS({ forma_pagamento: "pix", avarias: { dados_pagamento: { forma: "" } } }), "pix");
  assertEquals(formaDoSaldoOS({}), "");
  assertEquals(saldoNominalOS({ total: 400, avarias: { dados_pagamento: { entrada: 100 } } }), 300);
  assertEquals(saldoNominalOS({ total: 400, avarias: { dados_pagamento: { entrada: 900 } } }), 0);
  assertEquals(saldoNominalOS({ total: "400", avarias: null }), 400);
  assertEquals(saldoNominalOS({ total: -5 }), 0);
});

Deno.test("ratearSaldoOS: 2ª limitada ao saldo; soma sempre = saldo", () => {
  assertEquals(ratearSaldoOS(300, 100), { primeira: 200, segunda: 100 });
  assertEquals(ratearSaldoOS(300, 300), { primeira: 0, segunda: 300 });
  assertEquals(ratearSaldoOS(300, 999), { primeira: 0, segunda: 300 });
  assertEquals(ratearSaldoOS(300, -5), { primeira: 300, segunda: 0 });
  assertEquals(ratearSaldoOS(0, 50), { primeira: 0, segunda: 0 });
  for (const s of [0, 1, 99.99, 300]) for (const v of [0, 0.01, 50, 300, 1000]) {
    const r = ratearSaldoOS(s, v);
    assertEquals(Math.round((r.primeira + r.segunda) * 100), Math.round(s * 100));
  }
});

Deno.test("fatiasDoSaldoOS e distribuirRecebidoNasFatias", () => {
  assertEquals(fatiasDoSaldoOS("pix", 300, null), [{ forma: "pix", valor: 300, posicao: 1 }]);
  const f = fatiasDoSaldoOS("pix", 300, { forma: "a_prazo", valor: 100 });
  assertEquals(f, [{ forma: "pix", valor: 200, posicao: 1 }, { forma: "a_prazo", valor: 100, posicao: 2 }]);
  // recebido parcial: a fatia paga primeiro, a prazo por último
  assertEquals(distribuirRecebidoNasFatias(200, f).map((x) => x.valor), [200, 0]);
  assertEquals(distribuirRecebidoNasFatias(300, f).map((x) => x.valor), [200, 100]);
  assertEquals(distribuirRecebidoNasFatias(0, f).map((x) => x.valor), [0, 0]);
  const g = fatiasDoSaldoOS("a_prazo", 300, { forma: "dinheiro", valor: 100 });
  assertEquals(distribuirRecebidoNasFatias(100, g).map((x) => x.valor), [0, 100]);
  // nunca soma mais que o recebido; sobra (incoerente) vai para a 1ª
  assertEquals(distribuirRecebidoNasFatias(350, f).map((x) => x.valor), [250, 100]);
});

// ── validação ────────────────────────────────────────────────────────────────
Deno.test("validarPagamentoDuploOS: mensagens em português", () => {
  const ok = { formaPrimeira: "dinheiro", formaSegunda: "pix", valorSegunda: 100, saldo: 300 };
  assertEquals(validarPagamentoDuploOS(ok), []);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaSegunda: null, valorSegunda: null }), []);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaSegunda: "", valorSegunda: "" }), []);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaSegunda: null }), ["Escolha a segunda forma de pagamento."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: null }), ["Informe o valor da segunda forma de pagamento."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: 0 }), ["O valor da segunda forma não pode ser zero."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: -10 }), ["O valor da segunda forma não pode ser negativo."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: 300 }), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 300,00)."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: 1500.5, saldo: 1200 }), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 1.200,00)."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaSegunda: "dinheiro" }), ["A segunda forma de pagamento precisa ser diferente da primeira."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaPrimeira: "a_prazo", formaSegunda: "a_receber" }), ["Só uma das duas formas pode ficar a prazo."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, formaPrimeira: "" }), ["Escolha a primeira forma de pagamento."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, valorSegunda: "abc" }), ["Informe o valor da segunda forma de pagamento."]);
  assertEquals(validarPagamentoDuploOS({ ...ok, saldo: 0, valorSegunda: 10 }), ["O valor da segunda forma precisa ser menor que o valor a receber (R$ 0,00)."]);
});

Deno.test("rotuloFormasOS: como o recibo do PDV", () => {
  assertEquals(rotuloFormasOS("dinheiro", "pix"), "Dinheiro + PIX");
  assertEquals(rotuloFormasOS("credito", "dinheiro"), "Crédito + Dinheiro");
  assertEquals(rotuloFormasOS("pix"), "PIX");
  assertEquals(rotuloFormasOS("pix", null), "PIX");
  assertEquals(rotuloFormasOS(null), "Não informada");
});

// ── conta a receber na entrega ────────────────────────────────────────────────
Deno.test("planejarRecebimentoEntregaOS: uma forma = regra de hoje", () => {
  const pix = planejarRecebimentoEntregaOS({ total: 300, forma_pagamento: "pix" });
  assertEquals([pix.modo, pix.valorAPrazo, pix.recebidoNaEntrega, pix.recebidoAteAgora], ["quitar", 0, 300, 300]);
  const prazo = planejarRecebimentoEntregaOS({ total: 300, avarias: { dados_pagamento: { forma: "a_prazo", entrada: 100 } } });
  assertEquals([prazo.modo, prazo.valorAPrazo, prazo.formaAPrazo, prazo.recebidoNaEntrega, prazo.recebidoAteAgora], ["manter_pendente", 200, "a_prazo", 0, 100]);
});

Deno.test("planejarRecebimentoEntregaOS: só a fatia a prazo vira conta a receber", () => {
  const p = planejarRecebimentoEntregaOS({
    total: 400, forma_pagamento: "dinheiro", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 200,
    avarias: { dados_pagamento: { forma: "dinheiro", entrada: 100 } },
  });
  assertEquals([p.modo, p.valorAPrazo, p.formaAPrazo, p.recebidoNaEntrega, p.recebidoAteAgora], ["manter_pendente", 200, "a_prazo", 100, 200]);
  const q = planejarRecebimentoEntregaOS({ total: 400, forma_pagamento: "a_receber", segunda_forma_pagamento: "pix", valor_segunda_forma: 150 });
  assertEquals([q.modo, q.valorAPrazo, q.formaAPrazo, q.recebidoNaEntrega], ["manter_pendente", 250, "a_receber", 150]);
  const r = planejarRecebimentoEntregaOS({ total: 400, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 150 });
  assertEquals([r.modo, r.valorAPrazo, r.recebidoNaEntrega, r.recebidoAteAgora], ["quitar", 0, 400, 400]);
});

// ── taxa de cartão por fatia ─────────────────────────────────────────────────
const VISA: TaxaBandeira = { id: "visa", bandeira: "Visa", taxa_debito: 2, taxa_credito: 4, taxas_parcelado: { "3": 9 } };
// Mesma conta do useTaxasCartao: % da forma × base.
const calcular = (t: TaxaBandeira, forma: string, parcelas?: number, base = 0) => {
  const pct = forma === "debito" ? t.taxa_debito : forma === "credito_parcelado" ? t.taxas_parcelado[String(parcelas)] ?? 0 : t.taxa_credito;
  return { percentual: pct, valor: Math.round(base * pct) / 100 };
};

Deno.test("taxa por fatia: só a fatia em cartão paga, com a taxa da sua forma", () => {
  const taxas = taxasCartaoPorFatiaOS({
    fatias: [
      { forma: "credito", valor: 350, posicao: 1, bandeiraId: "visa", parcelas: 1 },
      { forma: "dinheiro", valor: 150, posicao: 2, bandeiraId: "visa", parcelas: 1 },
    ],
    taxasAtivas: [VISA],
    calcularTaxa: calcular,
  });
  assertEquals(taxas.map((t) => [t.fatia.forma, t.percentual, t.valor]), [["credito", 4, 14], ["dinheiro", 0, 0]]);

  const duas = taxasCartaoPorFatiaOS({
    fatias: [
      { forma: "debito", valor: 100, posicao: 1, bandeiraId: "visa", parcelas: 1 },
      { forma: "credito_parcelado", valor: 300, posicao: 2, bandeiraId: "visa", parcelas: 3 },
    ],
    taxasAtivas: [VISA],
    calcularTaxa: calcular,
  });
  assertEquals(duas.map((t) => [t.fatia.forma, t.percentual, t.valor]), [["debito", 2, 2], ["credito_parcelado", 9, 27]]);

  const semTaxa = taxasCartaoPorFatiaOS({
    fatias: [
      { forma: "pix", valor: 100, posicao: 1, bandeiraId: "visa", parcelas: 1 },
      { forma: "a_prazo", valor: 100, posicao: 2, bandeiraId: "visa", parcelas: 1 },
      { forma: "credito", valor: 100, posicao: 1, bandeiraId: "nenhuma", parcelas: 1 },
    ],
    taxasAtivas: [VISA],
    calcularTaxa: calcular,
  });
  assertEquals(semTaxa.map((t) => t.valor), [0, 0, 0]);

  const contas = montarContasTaxaCartaoOS(duas, {
    numeroOS: "55", dataCaixa: "2026-12-01", userId: "u", empresaId: null, formatar: (v) => `R$ ${v.toFixed(2)}`,
  });
  assertEquals(contas.map((c) => [c.valor, c.descricao]), [
    [2, "Taxa 2% da bandeira Visa sobre OS 55 (R$ 100.00)"],
    [27, "Taxa 9% da bandeira Visa sobre OS 55 (R$ 300.00)"],
  ]);
  assert(contaTaxaJaLancada([{ categoria: "Taxa de Cartão", os_numero: "55", descricao: contas[0].descricao }], contas[0]));
  assert(!contaTaxaJaLancada([{ categoria: "Taxa de Cartão", os_numero: "55", descricao: contas[0].descricao }], contas[1]));
  assertEquals(montarContasTaxaCartaoOS(semTaxa, { numeroOS: "1", dataCaixa: "x", userId: "u", empresaId: null, formatar: String }), []);
});

// ── colunas antes/depois da migration ─────────────────────────────────────────
Deno.test("consultarComSegundaFormaOS: com a migration, uma consulta com as colunas", async () => {
  reiniciarDeteccaoColunasSegundaFormaOS();
  const chamadas: string[] = [];
  const r = await consultarComSegundaFormaOS<{ id: number }>(async (extra) => {
    chamadas.push(extra);
    return { data: [{ id: 1 }], error: null };
  });
  assertEquals(chamadas, [COLUNAS_SEGUNDA_FORMA_OS]);
  assertEquals(r.data, [{ id: 1 }]);
});

Deno.test("consultarComSegundaFormaOS: sem a migration, refaz sem as colunas e lembra", async () => {
  reiniciarDeteccaoColunasSegundaFormaOS();
  const chamadas: string[] = [];
  const executar = async (extra: string) => {
    chamadas.push(extra);
    return extra
      ? { data: null, error: { code: "42703", message: "column ordens_servico.segunda_forma_pagamento does not exist" } }
      : { data: [{ id: 2 }], error: null };
  };
  const r = await consultarComSegundaFormaOS<{ id: number }>(executar);
  assertEquals(r, { data: [{ id: 2 }], error: null });
  await consultarComSegundaFormaOS<{ id: number }>(executar);
  assertEquals(chamadas, [COLUNAS_SEGUNDA_FORMA_OS, "", ""]);
});

Deno.test("consultarComSegundaFormaOS: outro erro volta como veio (sem refazer)", async () => {
  reiniciarDeteccaoColunasSegundaFormaOS();
  const chamadas: string[] = [];
  const erro = { code: "42501", message: "permission denied" };
  const r = await consultarComSegundaFormaOS(async (extra) => {
    chamadas.push(extra);
    return { data: null, error: erro };
  });
  assertEquals(r.error, erro);
  assertEquals(chamadas.length, 1);
  assert(!ehErroColunaSegundaFormaAusente({ code: "42703", message: "column clientes.tipo does not exist" }));
  assert(ehErroColunaSegundaFormaAusente({ code: "PGRST204", message: "Could not find the 'valor_segunda_forma' column" }));
});

// ── Quitação da conta na entrega em duas formas ──────────────────────────────
Deno.test("fatiasQuitacaoEntregaOS: só duas formas sem parte a prazo; uma forma → undefined", () => {
  // 1 forma: o caminho de sempre não recebe fatias
  assertEquals(fatiasQuitacaoEntregaOS(planejarRecebimentoEntregaOS({ total: 120, forma_pagamento: "dinheiro" })), undefined);
  assertEquals(fatiasQuitacaoEntregaOS(null), undefined);
  // 2 formas pagas, sem entrada
  const semEntrada = fatiasQuitacaoEntregaOS(planejarRecebimentoEntregaOS({
    total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 50,
  }));
  assertEquals(semEntrada?.map((f) => [f.forma, f.valor]), [["dinheiro", 70], ["pix", 50]]);
  // 2 formas com entrada: as fatias são do restante (total − entrada)
  const comEntrada = fatiasQuitacaoEntregaOS(planejarRecebimentoEntregaOS({
    total: 300, forma_pagamento: "dinheiro", segunda_forma_pagamento: "cartao_debito", valor_segunda_forma: 50,
    avarias: { dados_pagamento: { entrada: 100 } },
  }));
  assertEquals(comEntrada?.map((f) => [f.forma, f.valor]), [["dinheiro", 150], ["cartao_debito", 50]]);
  assertEquals(fatiasDaQuitacaoOS(comEntrada, 200).linhas?.length, 2);
  // 2ª forma a prazo (ou 1ª): vai por registrarParteAPrazoContaOS, não por aqui
  assertEquals(fatiasQuitacaoEntregaOS(planejarRecebimentoEntregaOS({
    total: 120, forma_pagamento: "dinheiro", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 50,
  })), undefined);
  assertEquals(fatiasQuitacaoEntregaOS(planejarRecebimentoEntregaOS({
    total: 120, forma_pagamento: "a_receber", segunda_forma_pagamento: "pix", valor_segunda_forma: 50,
  })), undefined);
});

Deno.test("quitação: lista de formas a prazo do .core espelha FORMAS_A_PRAZO_OS", () => {
  assertEquals([...FORMAS_A_PRAZO_QUITACAO], [...FORMAS_A_PRAZO_OS]);
});
