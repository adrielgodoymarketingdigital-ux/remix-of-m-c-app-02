// Aba "Garantias" da OS — lógica pura (src/lib/ordemServico/garantiaOS.ts).
//   bash scripts/testes-os-garantias/run.sh
import { assertEquals, assert } from "jsr:@std/assert@1";
import {
  calcularGarantiaOS,
  contarPorFiltro,
  diaEntregaDaOS,
  diaParaTela,
  diferencaDias,
  escopoLeituraOS,
  faixaDaGarantia,
  filtroOrEncerradas,
  filtroOrVigentes,
  hojeBrasilia,
  orComEscopoLoja,
  ordenarGarantias,
  passaNoFiltro,
  prazoGarantiaValido,
  somarDias,
  textoContador,
  ultimaEntregaPorOS,
  type ContextoEscopoOS,
  type FiltroGarantia,
  type ItemGarantia,
  type OSParaGarantia,
} from "../../src/lib/ordemServico/garantiaOS.ts";

const HOJE = "2026-12-01";
const os = (extra: Partial<OSParaGarantia>): OSParaGarantia => ({ id: "x", numero_os: "1", ...extra });

Deno.test("hoje de Brasília: entre 21h e 24h o UTC já é o dia seguinte", () => {
  // 01/12 22:30 em Brasília = 02/12 01:30 UTC.
  assertEquals(hojeBrasilia(new Date("2026-12-02T01:30:00Z")), "2026-12-01");
  assertEquals(hojeBrasilia(new Date("2026-12-02T02:59:59Z")), "2026-12-01");
  assertEquals(hojeBrasilia(new Date("2026-12-02T03:00:00Z")), "2026-12-02");
  assertEquals(hojeBrasilia(new Date("2026-12-01T00:30:00Z")), "2026-11-30");
});

Deno.test("datas: somarDias e diferencaDias atravessam mês, ano e bissexto", () => {
  assertEquals(somarDias("2026-12-01", 90), "2027-03-01");
  assertEquals(somarDias("2028-02-28", 1), "2028-02-29");
  assertEquals(somarDias("2026-01-01", -1), "2025-12-31");
  assertEquals(diferencaDias("2026-12-01", "2027-03-01"), 90);
  assertEquals(diferencaDias("2026-12-01", "2026-11-30"), -1);
});

Deno.test("prazo: 0, nulo, negativo, NaN e texto = sem garantia", () => {
  for (const v of [0, null, undefined, -5, Number.NaN, Infinity, "90"]) assertEquals(prazoGarantiaValido(v), null, String(v));
  assertEquals(prazoGarantiaValido(90), 90);
  assertEquals(prazoGarantiaValido(30.7), 30);
  assertEquals(calcularGarantiaOS(os({ tempo_garantia: 0, data_saida: "2026-12-01T15:00:00Z" }), HOJE), null);
  assertEquals(calcularGarantiaOS(os({ tempo_garantia: null, data_saida: "2026-12-01T15:00:00Z" }), HOJE), null);
  assertEquals(calcularGarantiaOS(os({ tempo_garantia: -30, data_saida: "2026-12-01T15:00:00Z" }), HOJE), null);
});

Deno.test("dia da entrega: ISO real (wizard) entre 21h e 24h de Brasília fica no dia de Brasília", () => {
  // Entregue 30/11 22:00 Brasília pelo wizard → 01/12 01:00Z.
  assertEquals(diaEntregaDaOS({ data_saida: "2026-12-01T01:00:00+00:00", data_caixa: null }), { dia: "2026-11-30", fonte: "data_saida", estimada: false });
  // Mesmo caso com data_caixa de Brasília (30/11) — não bate com o dia UTC → Brasília.
  assertEquals(diaEntregaDaOS({ data_saida: "2026-12-01T01:00:00+00:00", data_caixa: "2026-11-30" })?.dia, "2026-11-30");
});

Deno.test("dia da entrega: formato sem fuso (assinatura de saída) com data_caixa igual usa a data_caixa", () => {
  // Entregue 01/12 01:30 Brasília pelo diálogo → gravado "2026-12-01T01:30:00" (lido como UTC).
  assertEquals(diaEntregaDaOS({ data_saida: "2026-12-01T01:30:00+00:00", data_caixa: "2026-12-01" }), { dia: "2026-12-01", fonte: "data_saida", estimada: false });
  // Horário comercial: as duas leituras concordam.
  assertEquals(diaEntregaDaOS({ data_saida: "2026-12-01T15:00:00+00:00", data_caixa: "2026-12-01" })?.dia, "2026-12-01");
});

Deno.test("dia da entrega: data_saida nula → data_caixa → histórico → null (estimada)", () => {
  assertEquals(diaEntregaDaOS({ data_saida: null, data_caixa: "2026-11-20" }), { dia: "2026-11-20", fonte: "data_caixa", estimada: true });
  assertEquals(diaEntregaDaOS({ data_saida: null, data_caixa: null }, "2026-11-21T01:00:00Z"), { dia: "2026-11-20", fonte: "historico", estimada: true });
  assertEquals(diaEntregaDaOS({ data_saida: null, data_caixa: null }, null), null);
  assertEquals(diaEntregaDaOS({ data_saida: "lixo", data_caixa: "2026-02-31" }, "também lixo"), null);
  const g = calcularGarantiaOS(os({ tempo_garantia: 90, data_saida: null }), HOJE);
  assertEquals(g?.situacao, "sem_data");
  assertEquals(g?.diasRestantes, null);
  assertEquals(textoContador(g!), { chave: "semData" });
});

Deno.test("entregue hoje com 90 dias: faltam 90, vence em 01/03/2027", () => {
  const g = calcularGarantiaOS(os({ tempo_garantia: 90, data_saida: "2026-12-01T18:00:00Z" }), HOJE)!;
  assertEquals(g.vencimento, "2027-03-01");
  assertEquals(g.diasRestantes, 90);
  assertEquals(g.situacao, "ativa");
  assertEquals(g.faixa, "verde");
  assertEquals(textoContador(g), { chave: "faltam", count: 90 });
});

Deno.test("garantia de 1 dia: entregue hoje falta 1 dia; ontem vence hoje; anteontem venceu há 1 dia", () => {
  const hoje = calcularGarantiaOS(os({ tempo_garantia: 1, data_saida: "2026-12-01T18:00:00Z" }), HOJE)!;
  assertEquals(textoContador(hoje), { chave: "faltam", count: 1 });
  const ontem = calcularGarantiaOS(os({ tempo_garantia: 1, data_saida: "2026-11-30T18:00:00Z" }), HOJE)!;
  assertEquals(textoContador(ontem), { chave: "venceHoje" });
  assertEquals(ontem.faixa, "vermelho");
  const anteontem = calcularGarantiaOS(os({ tempo_garantia: 1, data_saida: "2026-11-29T18:00:00Z" }), HOJE)!;
  assertEquals(textoContador(anteontem), { chave: "venceu", count: 1 });
});

Deno.test("vence hoje / venceu ontem / encerrada há muito", () => {
  const venceHoje = calcularGarantiaOS(os({ tempo_garantia: 30, data_saida: "2026-11-01T15:00:00Z" }), HOJE)!;
  assertEquals(venceHoje.vencimento, HOJE);
  assertEquals(venceHoje.situacao, "vence_hoje");
  assert(passaNoFiltro(venceHoje, "ativas") && passaNoFiltro(venceHoje, "ate7") && !passaNoFiltro(venceHoje, "encerradas"));
  const ontem = calcularGarantiaOS(os({ tempo_garantia: 30, data_saida: "2026-10-31T15:00:00Z" }), HOJE)!;
  assertEquals(ontem.diasRestantes, -1);
  assertEquals(ontem.situacao, "vencida");
  assertEquals(ontem.faixa, "vermelho");
  assert(passaNoFiltro(ontem, "encerradas") && !passaNoFiltro(ontem, "ativas"));
  const velha = calcularGarantiaOS(os({ tempo_garantia: 30, data_saida: "2026-06-01T15:00:00Z" }), HOJE)!;
  assertEquals(velha.faixa, "cinza");
  assertEquals(textoContador(velha), { chave: "encerrada", data: "2026-07-01" });
});

Deno.test("virada do dia: às 22h de Brasília a garantia ainda é 'vence hoje' (não conta por horas)", () => {
  const o = os({ tempo_garantia: 30, data_saida: "2026-11-01T15:00:00Z" });
  const as22h = hojeBrasilia(new Date("2026-12-02T01:00:00Z")); // 01/12 22:00 Brasília
  assertEquals(calcularGarantiaOS(o, as22h)!.situacao, "vence_hoje");
  const meiaNoite = hojeBrasilia(new Date("2026-12-02T03:00:00Z")); // 02/12 00:00 Brasília
  assertEquals(calcularGarantiaOS(o, meiaNoite)!.diasRestantes, -1);
});

Deno.test("faixas de cor: >15 verde, ≤15 amarelo, ≤7 laranja, hoje/vencida recente vermelho, antiga cinza", () => {
  assertEquals(faixaDaGarantia(16), "verde");
  assertEquals(faixaDaGarantia(15), "amarelo");
  assertEquals(faixaDaGarantia(8), "amarelo");
  assertEquals(faixaDaGarantia(7), "laranja");
  assertEquals(faixaDaGarantia(1), "laranja");
  assertEquals(faixaDaGarantia(0), "vermelho");
  assertEquals(faixaDaGarantia(-7), "vermelho");
  assertEquals(faixaDaGarantia(-8), "cinza");
  assertEquals(faixaDaGarantia(null), "neutra");
});

function itens(): ItemGarantia[] {
  const casos: Array<[string, number, string | null, string | null]> = [
    ["10", 90, "2026-11-30T15:00:00Z", null], // faltam 89
    ["11", 30, "2026-11-01T15:00:00Z", null], // vence hoje
    ["12", 7, "2026-11-28T15:00:00Z", null], // faltam 4
    ["13", 30, "2026-11-21T15:00:00Z", null], // faltam 20
    ["14", 30, "2026-10-01T15:00:00Z", null], // venceu há 31
    ["15", 90, null, null], // sem data
    ["16", 30, "2026-10-30T15:00:00Z", null], // venceu há 2
    ["17", 365, "2026-12-01T13:00:00Z", null], // faltam 365
  ];
  return casos.map(([n, g, s, c]) => {
    const o = os({ id: `os-${n}`, numero_os: n, tempo_garantia: g, data_saida: s, data_caixa: c });
    return { os: o, garantia: calcularGarantiaOS(o, HOJE)! };
  });
}

Deno.test("filtros e contadores", () => {
  const lista = itens();
  const nums = (f: FiltroGarantia) => lista.filter((i) => passaNoFiltro(i.garantia, f)).map((i) => i.os.numero_os).sort();
  assertEquals(nums("ativas"), ["10", "11", "12", "13", "15", "17"]);
  assertEquals(nums("ate7"), ["11", "12"]);
  assertEquals(nums("ate30"), ["11", "12", "13"]);
  assertEquals(nums("encerradas"), ["14", "16"]);
  assertEquals(contarPorFiltro(lista), { ativas: 6, ate7: 2, ate30: 3, encerradas: 2 });
});

Deno.test("ordenação: vence primeiro (sem data no fim) e entregue mais recente", () => {
  const ativas = itens().filter((i) => passaNoFiltro(i.garantia, "ativas"));
  assertEquals(ordenarGarantias(ativas, "vencimento").map((i) => i.os.numero_os), ["11", "12", "13", "10", "17", "15"]);
  assertEquals(ordenarGarantias(ativas, "entregue_recente").map((i) => i.os.numero_os), ["17", "10", "12", "13", "11", "15"]);
  const encerradas = itens().filter((i) => passaNoFiltro(i.garantia, "encerradas"));
  // Nas encerradas, "vencimento" = a que acabou de vencer primeiro.
  assertEquals(ordenarGarantias(encerradas, "vencimento").map((i) => i.os.numero_os), ["16", "14"]);
});

Deno.test("ordenação: empate desempata pelo nº da OS maior primeiro e não altera a lista original", () => {
  const a = os({ id: "a", numero_os: "OS-0009", tempo_garantia: 30, data_saida: "2026-11-21T15:00:00Z" });
  const b = os({ id: "b", numero_os: "OS-0010", tempo_garantia: 30, data_saida: "2026-11-21T16:00:00Z" });
  const lista = [a, b].map((o) => ({ os: o, garantia: calcularGarantiaOS(o, HOJE)! }));
  assertEquals(ordenarGarantias(lista, "vencimento").map((i) => i.os.id), ["b", "a"]);
  assertEquals(lista.map((i) => i.os.id), ["a", "b"]);
});

Deno.test("filtros da consulta: vigentes e encerradas são complementares por prazo", () => {
  const v = filtroOrVigentes(HOJE);
  const e = filtroOrEncerradas(HOJE);
  assert(v.startsWith("data_saida.is.null,"));
  assert(v.includes(`and(tempo_garantia.eq.90,data_saida.gte."2026-09-02T00:00:00Z")`));
  assert(e.includes(`and(tempo_garantia.eq.90,data_saida.lt."2026-09-02T00:00:00Z")`));
  assert(v.includes(`and(tempo_garantia.eq.7,data_saida.gte."2026-11-24T00:00:00Z")`));
  assert(v.includes("tempo_garantia.not.in.(7,15,30,60,90,180,365)"));
  assert(!e.includes("is.null"));
  assertEquals(v.split("and(").length, e.split("and(").length);
});

Deno.test("filtros da consulta: o corte nunca deixa de fora uma OS vigente (fronteira de 3h)", () => {
  // Simula as OS do dia do corte (hoje−90 = 02/09) e do dia anterior, em horários críticos.
  const corteMs = Date.parse("2026-09-02T00:00:00Z");
  for (let h = -30; h <= 30; h++) {
    const inst = new Date(corteMs + h * 3_600_000).toISOString();
    for (const caixa of [null, inst.slice(0, 10)]) {
      const g = calcularGarantiaOS(os({ tempo_garantia: 90, data_saida: inst, data_caixa: caixa }), HOJE)!;
      const naVigentes = new Date(inst).getTime() >= corteMs;
      // Vigente na tela ⇒ veio na consulta das vigentes.
      if (g.diasRestantes! >= 0) assert(naVigentes, `${inst} ${caixa}`);
    }
  }
});

Deno.test("histórico: última passagem para 'entregue' por OS", () => {
  const r = ultimaEntregaPorOS([
    { os_id: "a", acao: "UPDATE", created_at: "2026-10-01T12:00:00Z", status_antes: "finalizado" },
    { os_id: "a", acao: "UPDATE", created_at: "2026-10-05T12:00:00Z", status_antes: "entregue" }, // edição já entregue
    { os_id: "a", acao: "UPDATE", created_at: "2026-11-02T12:00:00Z", status_antes: "garantia" }, // voltou a entregue
    { os_id: "b", acao: "CREATE", created_at: "2026-09-09T12:00:00Z", status_antes: null },
    { os_id: "c", acao: "UPDATE", created_at: "2026-09-09T12:00:00Z", status_antes: "entregue" },
    { os_id: "d", acao: "UPDATE", created_at: "lixo", status_antes: "finalizado" },
  ]);
  assertEquals(r, { a: "2026-11-02T12:00:00Z", b: "2026-09-09T12:00:00Z" });
});

const base: ContextoEscopoOS = { isFuncionario: false, empresaFiltro: null, isFilial: false, isProprietario: false, mostrarOsFiliais: false, verTodasOS: false, funcionarioId: null };

Deno.test("escopo: mesmas regras de useOrdensServico.carregarOrdens", () => {
  assertEquals(escopoLeituraOS(base), { loja: { tipo: "nenhum" }, funcionarioId: null });
  assertEquals(escopoLeituraOS({ ...base, isProprietario: true }).loja, { tipo: "so_sem_empresa" });
  assertEquals(escopoLeituraOS({ ...base, isProprietario: true, mostrarOsFiliais: true }).loja, { tipo: "nenhum" });
  assertEquals(escopoLeituraOS({ ...base, empresaFiltro: "f1", isFilial: true }).loja, { tipo: "so_empresa", empresaId: "f1" });
  assertEquals(escopoLeituraOS({ ...base, empresaFiltro: "m1" }).loja, { tipo: "empresa_ou_sem", empresaId: "m1" });
  // Funcionário: loja dele; sem "ver todas" vê só as dele.
  const func = { ...base, isFuncionario: true, funcionarioId: "fu1" };
  assertEquals(escopoLeituraOS(func), { loja: { tipo: "nenhum" }, funcionarioId: "fu1" });
  assertEquals(escopoLeituraOS({ ...func, verTodasOS: true }).funcionarioId, null);
  assertEquals(escopoLeituraOS({ ...func, empresaFiltro: "f1", isFilial: true }).loja, { tipo: "so_empresa", empresaId: "f1" });
  // Funcionário nunca cai no "só sem empresa" do proprietário.
  assertEquals(escopoLeituraOS({ ...func, isProprietario: true }).loja, { tipo: "nenhum" });
});

Deno.test("escopo: 'esta loja ou sem loja' entra na MESMA expressão .or()", () => {
  assertEquals(orComEscopoLoja("a.eq.1,b.eq.2", { tipo: "nenhum" }), "a.eq.1,b.eq.2");
  assertEquals(orComEscopoLoja("a.eq.1,b.eq.2", { tipo: "so_empresa", empresaId: "f1" }), "a.eq.1,b.eq.2");
  assertEquals(
    orComEscopoLoja("a.eq.1,b.eq.2", { tipo: "empresa_ou_sem", empresaId: "m1" }),
    "and(or(empresa_id.eq.m1,empresa_id.is.null),or(a.eq.1,b.eq.2))",
  );
});

Deno.test("diaParaTela: dd/mm/aaaa sem fuso; vazio/lixo vira travessão", () => {
  assertEquals(diaParaTela("2027-03-01"), "01/03/2027");
  assertEquals(diaParaTela(null), "—");
  assertEquals(diaParaTela("01/03/2027"), "—");
});
