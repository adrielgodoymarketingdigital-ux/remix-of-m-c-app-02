// deno test --no-check --allow-read --allow-env --config scripts/os-pagamento-duplo/deno.json scripts/os-pagamento-duplo/
// Caixa e faturamento da OS com pagamento em duas formas (Fase 1). Dados fictícios.
// 1) ANTES x DEPOIS: para milhares de OS de UMA forma (todas as de hoje), o código
//    novo dá exatamente o mesmo que o origin/main (cópias em ./referencia/):
//    getValorFaturavelOS, eventos do caixa, totais por forma (caixa aberto e
//    fechado) e o ajuste de caixa fechado.
// 2) DUAS formas: rateio por forma correto, soma = valor da OS, sem dupla contagem.
import { assert, assertAlmostEquals, assertEquals } from "jsr:@std/assert@1";
import { getValorFaturavelOS } from "../../src/lib/vendasFinanceiras.ts";
import {
  agregarServicosNoCaixa,
  derivarEventosRecebimentoOS,
  type OrdemParaCaixa,
} from "../../src/lib/caixa/servicosCaixa.ts";
import { ajustarCaixasFechadosOS } from "../../src/lib/caixa/ajustarCaixasFechadosOS.ts";
import { getValorFaturavelOS as faturavelMain } from "./referencia/vendasFinanceirasOrigemMain.ts";
import {
  agregarServicosNoCaixa as agregarMain,
  derivarEventosRecebimentoOS as derivarMain,
} from "./referencia/servicosCaixaOrigemMain.ts";
import { ajustarCaixasFechadosOS as ajustarMain } from "./referencia/ajustarCaixasFechadosOSOrigemMain.ts";
import { estadoMock, type CaixaMock } from "./mock/supabaseClient.ts";

// ── Gerador de OS de uma forma só ─────────────────────────────────────────────
const FORMAS = ["dinheiro", "pix", "debito", "credito", "credito_parcelado", "a_receber", "a_prazo", "outro", null, ""];
const ENTRADAS: Array<number | string | undefined> = [undefined, 0, 100, 300, 500, "150"];
const STATUS = ["entregue", "finalizado", "garantia", "cancelado"];
const CONTAS: Array<string | null | undefined> = [undefined, null, "pendente", "recebido", "pago"];
// Variações das colunas novas que equivalem a "sem 2ª forma".
const SEM_SEGUNDA: Array<Partial<OrdemParaCaixa>> = [
  {},
  { segunda_forma_pagamento: null, valor_segunda_forma: null },
  { segunda_forma_pagamento: "pix", valor_segunda_forma: 0 },
  { segunda_forma_pagamento: null, valor_segunda_forma: 50 },
];

function* osSimples(): Generator<{ ordem: OrdemParaCaixa; conta: string | null | undefined }> {
  let n = 0;
  for (const forma of FORMAS) {
    for (const entrada of ENTRADAS) {
      for (const cancelado of [undefined, true]) {
        for (const status of STATUS) {
          for (const conta of CONTAS) {
            for (const formaEntrada of [undefined, "pix"]) {
              for (const extra of SEM_SEGUNDA) {
                n++;
                const total = n % 7 === 0 ? 0 : n % 5 === 0 ? "300.5" : 300;
                const ordem = {
                  numero_os: String(n),
                  status,
                  total,
                  // metade com a forma só na coluna, metade no JSON
                  forma_pagamento: n % 2 ? forma : "dinheiro",
                  avarias: n % 11 === 0 ? null : {
                    dados_pagamento: {
                      ...(n % 2 ? {} : { forma }),
                      entrada,
                      ...(cancelado ? { saldo_cancelado: true } : {}),
                      ...(formaEntrada ? { forma_pagamento_entrada: formaEntrada } : {}),
                    },
                  },
                  created_at: n % 3 ? "2026-11-02T10:00:00" : "2026-11-05T10:00:00",
                  data_caixa: n % 13 === 0 ? null : n % 2 ? "2026-11-05" : "2026-11-06",
                  data_saida: "2026-11-05T18:00:00",
                  clientes: { nome: "Cliente" },
                  ...extra,
                } as OrdemParaCaixa;
                yield { ordem, conta };
              }
            }
          }
        }
      }
    }
  }
}

// Janelas de caixa: fechado (dia 5), fechado (2 a 6), aberto (desde 5, até "agora").
const JANELAS: Array<[string, string]> = [
  ["2026-11-05T08:00:00Z", "2026-11-05T22:00:00Z"],
  ["2026-11-02T08:00:00Z", "2026-11-06T22:00:00Z"],
  ["2026-11-05T08:00:00Z", "2026-12-08T12:00:00Z"],
];

Deno.test("antes x depois: getValorFaturavelOS idêntico em todas as OS de uma forma", () => {
  let n = 0;
  for (const { ordem, conta } of osSimples()) {
    assertEquals(getValorFaturavelOS(ordem, conta), faturavelMain(ordem, conta), `OS ${ordem.numero_os}`);
    n++;
  }
  assert(n > 15000, `poucas OS geradas: ${n}`);
});

Deno.test("antes x depois: eventos do caixa idênticos em todas as OS de uma forma", () => {
  for (const { ordem, conta } of osSimples()) {
    assertEquals(derivarEventosRecebimentoOS(ordem, conta), derivarMain(ordem, conta), `OS ${ordem.numero_os}`);
  }
});

Deno.test("antes x depois: totais do caixa (aberto e fechado) idênticos", () => {
  const todas = [...osSimples()];
  for (const [ini, fim] of JANELAS) {
    // lotes de 500 OS (cada lote = um caixa) e o conjunto inteiro
    for (let i = 0; i <= todas.length; i += 500) {
      const lote = i === todas.length ? todas : todas.slice(i, i + 500);
      const novo = agregarServicosNoCaixa(lote.flatMap((o) => derivarEventosRecebimentoOS(o.ordem, o.conta)), ini, fim);
      const main = agregarMain(lote.flatMap((o) => derivarMain(o.ordem, o.conta)), ini, fim);
      assertEquals(novo, main);
    }
  }
});

function caixa(id: string, ini: string, fim: string): CaixaMock {
  return {
    id, status: "fechado", empresa_id: null, data_abertura: ini, data_fechamento: fim,
    total_dinheiro: 1000, total_pix: 500, total_cartao: 300, total_a_receber: 0,
    total_servicos: 400, total_vendas: 1800, saldo_final: 1100,
  };
}

async function updatesDo(
  fn: typeof ajustarCaixasFechadosOS,
  antes: OrdemParaCaixa | null,
  depois: OrdemParaCaixa,
  contaAntes: string | null | undefined,
  contaDepois: string | null | undefined,
) {
  estadoMock.caixas = JANELAS.map(([i, f], k) => caixa(`cx${k}`, i, f));
  estadoMock.updates = [];
  await fn({ ordemAntes: antes, ordemDepois: depois, statusContaAntes: contaAntes, statusContaDepois: contaDepois, userIdCaixa: "u", empresaId: null });
  return estadoMock.updates;
}

Deno.test("antes x depois: ajuste de caixa fechado idêntico (entrega, edição, saída de entregue)", async () => {
  let k = 0;
  let comUpdate = 0;
  for (const { ordem, conta } of osSimples()) {
    if (k++ % 9 !== 0) continue; // amostra de ~2.100 OS (o ajuste é assíncrono)
    const naoEntregue = { ...ordem, status: "em_andamento" };
    const outraForma = { ...ordem, forma_pagamento: "pix", avarias: { dados_pagamento: { forma: "pix" } } } as OrdemParaCaixa;
    for (const [antes, depois] of [[naoEntregue, ordem], [ordem, naoEntregue], [ordem, outraForma], [null, ordem]] as const) {
      const novo = await updatesDo(ajustarCaixasFechadosOS, antes, depois, conta, conta);
      const main = await updatesDo(ajustarMain, antes, depois, conta, conta);
      assertEquals(novo, main);
      if (novo.length) comUpdate++;
    }
  }
  assert(comUpdate > 500, `poucos casos com ajuste: ${comUpdate}`);
});

// ── Duas formas ────────────────────────────────────────────────────────────────
const os2 = (p: Partial<OrdemParaCaixa> & { dp?: Record<string, unknown> }): OrdemParaCaixa => ({
  numero_os: "77",
  status: "entregue",
  total: 300,
  forma_pagamento: "dinheiro",
  created_at: "2026-11-02T10:00:00",
  data_caixa: "2026-11-05",
  clientes: { nome: "Cliente" },
  ...p,
  avarias: { dados_pagamento: { forma: p.forma_pagamento ?? "dinheiro", ...(p.dp ?? {}) } },
});

/** Totais por coluna do caixa de uma OS numa janela que pega tudo. */
function porForma(o: OrdemParaCaixa, conta?: string | null, janela: [string, string] = ["2026-11-01", "2026-11-30"]) {
  const a = agregarServicosNoCaixa(derivarEventosRecebimentoOS(o, conta), janela[0], janela[1]);
  const soma = a.total_dinheiro + a.total_pix + a.total_cartao + a.total_a_receber;
  assertAlmostEquals(soma, a.total_servicos, 1e-9, "soma das formas ≠ total de serviços");
  return { dinheiro: a.total_dinheiro, pix: a.total_pix, cartao: a.total_cartao, a_receber: a.total_a_receber, total: a.total_servicos, linhas: a.linhas.length };
}

Deno.test("2 formas: dinheiro + pix → cada forma com a sua fatia, soma = total", () => {
  const o = os2({ forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 100 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 200, pix: 100, cartao: 0, a_receber: 0, total: 300, linhas: 2 });
  assertEquals(porForma(o, undefined), { dinheiro: 200, pix: 100, cartao: 0, a_receber: 0, total: 300, linhas: 2 });
});

Deno.test("2 formas: crédito + dinheiro", () => {
  const o = os2({ total: 500, forma_pagamento: "credito", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 150 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 150, pix: 0, cartao: 350, a_receber: 0, total: 500, linhas: 2 });
});

Deno.test("2 formas: fatia a prazo pendente fica fora; quitada entra em a receber", () => {
  const o = os2({ total: 400, forma_pagamento: "pix", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 150 });
  assertEquals(porForma(o, "pendente"), { dinheiro: 0, pix: 250, cartao: 0, a_receber: 0, total: 250, linhas: 1 });
  assertEquals(porForma(o, null), { dinheiro: 0, pix: 250, cartao: 0, a_receber: 0, total: 250, linhas: 1 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 0, pix: 250, cartao: 0, a_receber: 150, total: 400, linhas: 2 });
  // 1ª forma a prazo, 2ª paga
  const p = os2({ total: 400, forma_pagamento: "a_prazo", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 100 });
  assertEquals(porForma(p, "pendente"), { dinheiro: 100, pix: 0, cartao: 0, a_receber: 0, total: 100, linhas: 1 });
  assertEquals(porForma(p, "recebido"), { dinheiro: 100, pix: 0, cartao: 0, a_receber: 300, total: 400, linhas: 2 });
});

Deno.test("2 formas: entrada paga + saldo em duas formas", () => {
  const o = os2({
    total: 400, forma_pagamento: "dinheiro", segunda_forma_pagamento: "debito", valor_segunda_forma: 120,
    dp: { entrada: 100, forma_pagamento_entrada: "pix" },
  });
  const ev = derivarEventosRecebimentoOS(o, "recebido");
  assertEquals(ev.map((e) => [e.parte, e.forma, e.valor, e.data]), [
    ["entrada", "pix", 100, "2026-11-02"],
    ["saldo", "dinheiro", 180, "2026-11-05"],
    ["saldo", "debito", 120, "2026-11-05"],
  ]);
  assertEquals(porForma(o, "recebido"), { dinheiro: 180, pix: 100, cartao: 120, a_receber: 0, total: 400, linhas: 3 });
  // Caixa FECHADO só do dia da entrega: a entrada (dia 2) fica de fora
  assertEquals(porForma(o, "recebido", ["2026-11-05T08:00:00Z", "2026-11-05T22:00:00Z"]), { dinheiro: 180, pix: 0, cartao: 120, a_receber: 0, total: 300, linhas: 2 });
  // Caixa ABERTO desde o dia 2 (fim = agora): pega tudo
  assertEquals(porForma(o, "recebido", ["2026-11-02T08:00:00Z", "2026-12-08T12:00:00Z"]).total, 400);
  // Conta ainda pendente (regra de sempre): só a entrada
  assertEquals(porForma(o, "pendente"), { dinheiro: 0, pix: 100, cartao: 0, a_receber: 0, total: 100, linhas: 1 });
});

Deno.test("2 formas: entrada + saldo dinheiro/a prazo pendente → entrada + fatia paga", () => {
  const o = os2({
    total: 400, forma_pagamento: "dinheiro", segunda_forma_pagamento: "a_prazo", valor_segunda_forma: 200,
    dp: { entrada: 100, forma_pagamento_entrada: "pix" },
  });
  assertEquals(porForma(o, "pendente"), { dinheiro: 100, pix: 100, cartao: 0, a_receber: 0, total: 200, linhas: 2 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 100, pix: 100, cartao: 0, a_receber: 200, total: 400, linhas: 3 });
});

Deno.test("2 formas: OS cancelada, finalizada ou saldo cancelado", () => {
  const base = { total: 400, forma_pagamento: "pix", segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 100 };
  assertEquals(derivarEventosRecebimentoOS(os2({ ...base, status: "cancelado" }), "recebido"), []);
  assertEquals(derivarEventosRecebimentoOS(os2({ ...base, status: "finalizado" }), "recebido"), []);
  const cancelado = os2({ ...base, dp: { entrada: 100, saldo_cancelado: true } });
  assertEquals(porForma(cancelado, "pendente"), { dinheiro: 0, pix: 100, cartao: 0, a_receber: 0, total: 100, linhas: 1 });
});

Deno.test("2 formas: valor da 2ª incoerente (≥ saldo) nunca soma mais que a OS", () => {
  const o = os2({ total: 300, forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 999 });
  assertEquals(porForma(o, "recebido"), { dinheiro: 0, pix: 300, cartao: 0, a_receber: 0, total: 300, linhas: 1 });
});

Deno.test("2 formas: a soma por forma é sempre o faturável (varredura)", () => {
  const formas = ["dinheiro", "pix", "debito", "credito", "a_prazo", "a_receber"];
  for (const f1 of formas) for (const f2 of formas) {
    if (f1 === f2) continue;
    for (const entrada of [0, 50, 299]) for (const v of [1, 100, 249.99]) for (const conta of [undefined, null, "pendente", "recebido"]) {
      const o = os2({ total: 300, forma_pagamento: f1, segunda_forma_pagamento: f2, valor_segunda_forma: v, dp: { entrada } });
      const a = porForma(o, conta);
      assertAlmostEquals(a.total, getValorFaturavelOS(o, conta), 1e-9, `${f1}+${f2} entrada ${entrada} v ${v} ${conta}`);
      assert(a.total <= 300 + 1e-9);
    }
  }
});

Deno.test("2 formas: ajuste de caixa fechado na entrega move cada forma (e só o dinheiro no saldo)", async () => {
  const depois = os2({ forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 100 });
  const antes = { ...depois, status: "em_andamento" };
  const ups = await updatesDo(ajustarCaixasFechadosOS, antes, depois, null, "recebido");
  // os 3 caixas da varredura contêm o dia 5
  assertEquals(ups.length, 3);
  for (const u of ups) {
    assertEquals(u.valores.total_dinheiro, 1000 + 200);
    assertEquals(u.valores.total_pix, 500 + 100);
    assertEquals(u.valores.total_cartao, 300);
    assertEquals(u.valores.total_servicos, 400 + 300);
    assertEquals(u.valores.total_vendas, 1800 + 300);
    assertEquals(u.valores.saldo_final, 1100 + 200);
  }
  // reverter a entrega devolve exatamente o mesmo valor
  const volta = await updatesDo(ajustarCaixasFechadosOS, depois, antes, "recebido", null);
  for (const u of volta) {
    assertEquals(u.valores.total_dinheiro, 1000 - 200);
    assertEquals(u.valores.total_pix, 500 - 100);
    assertEquals(u.valores.saldo_final, 1100 - 200);
  }
});
