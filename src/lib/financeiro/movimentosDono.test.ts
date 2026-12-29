// node --test src/lib/financeiro/movimentosDono.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apresentarEvento, camposDoMovimento, dataSugerida, limitesDoMes, montarMovimento, montarResumoAplicacoes, periodoDoRendimento,
  podeVerMovimentosDono, resgateAcimaDoSaldo, tipoDaNatureza, tipoDoPeriodo, totalizarMovimentos, type LinhaResumoAplicacoes,
} from "./movimentosDono.ts";
import { LABEL_ORIGEM_EXTRATO, type OrigemEventoExtrato } from "./origensExtrato.ts";
import ptBR from "../../locales/pt-BR/financeiro.ts";
import es from "../../locales/es/financeiro.ts";

type Arvore = { [k: string]: string | Arvore };
const folhas = (o: Arvore, p = ""): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, v] as [string, string]] : folhas(v, `${p}${k}.`)));
const tradutor = (arv: Arvore) => {
  const m = new Map(folhas(arv));
  return (chave: string, v: Record<string, string> = {}) => {
    const s = m.get(chave);
    assert.ok(s !== undefined, `chave ausente: ${chave}`);
    return s.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k]);
  };
};
const t = tradutor(ptBR);
const linha = (mes: string, l: Partial<LinhaResumoAplicacoes>): LinhaResumoAplicacoes => ({
  mes, aplicado: 0, resgatado: 0, rendimento_aplicado: 0, rendimento_conta: 0, retirado: 0, ...l,
});

test("pt-BR e es: mesmas chaves e mesmas variáveis", () => {
  const a = folhas(ptBR), b = new Map(folhas(es));
  assert.deepEqual(a.map(([k]) => k), [...b.keys()]);
  const vars = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
  for (const [k, v] of a) assert.deepEqual(vars(b.get(k) as string), vars(v), k);
});

test("exemplo do pedido: aplica 3.000, rende 25 na aplicação = saldo aplicado 3.025", () => {
  const r = montarResumoAplicacoes([linha("2026-12-01", { aplicado: 3000, rendimento_aplicado: 25 })]);
  assert.equal(r.saldoAplicado, 3025);
  assert.equal(r.rendimentoAcumulado, 25);
  assert.deepEqual(r.meses, [{ mes: "2026-12-01", aplicado: 3000, resgatado: 0, rendimento: 25, saldoFim: 3025 }]);
});

test("histórico acumula mês a mês, em centavos, e volta do mais recente", () => {
  const r = montarResumoAplicacoes([
    linha("2027-01-01", { resgatado: 0.3, rendimento_conta: 10 }),
    linha("2026-11-01", { aplicado: 0.1, retirado: 500 }),
    linha("2026-12-01", { aplicado: 0.2 }),
    linha("2027-02-01", { retirado: 900 }),
  ]);
  assert.deepEqual(r.meses.map((m) => [m.mes, m.saldoFim]), [["2027-01-01", 0], ["2026-12-01", 0.3], ["2026-11-01", 0.1]]);
  assert.equal(r.rendimentoAcumulado, 10); // na conta da loja: rende, mas não aumenta o saldo aplicado
  assert.equal(r.saldoAplicado, 0);
});

test("relatório: sem movimento = null; com movimento soma os dois destinos", () => {
  assert.equal(totalizarMovimentos([]), null);
  assert.deepEqual(
    totalizarMovimentos([linha("2026-11-01", { rendimento_aplicado: 0.1, retirado: 5 }), linha("2026-12-01", { rendimento_conta: 0.2, aplicado: 7, resgatado: 3 })]),
    { rendimento: 0.3, aplicado: 7, resgatado: 3, retirado: 5 },
  );
});

test("resgate maior que o saldo só avisa; na edição o valor antigo volta", () => {
  assert.equal(resgateAcimaDoSaldo(3025, 3025), false);
  assert.equal(resgateAcimaDoSaldo(3025.01, 3025), true);
  assert.equal(resgateAcimaDoSaldo(1000, 0, 1000), false);
  assert.equal(resgateAcimaDoSaldo(1000.01, 0, 1000), true);
});

test("permissão: só dono e admin", () => {
  const e = { carregando: false, isDonoLoja: false, isGerenteFilial: false, isAdmin: false };
  assert.equal(podeVerMovimentosDono({ ...e, isDonoLoja: true }), true);
  assert.equal(podeVerMovimentosDono({ ...e, isAdmin: true }), true);
  assert.equal(podeVerMovimentosDono(e), false); // funcionário
  assert.equal(podeVerMovimentosDono({ ...e, isDonoLoja: true, isGerenteFilial: true }), false);
  assert.equal(podeVerMovimentosDono({ ...e, isDonoLoja: true, carregando: true }), false);
});

const evento = (origem: OrigemEventoExtrato, descricao: string, conta_no_saldo = true) => ({ origem, descricao, conta_no_saldo, valor: 10, referencia_id: "x" });

test("origens de sempre passam intactas (mesmo objeto), para dono e funcionário", () => {
  const novas = ["retirada_dono", "aplicacao", "resgate", "rendimento"];
  for (const o of Object.keys(LABEL_ORIGEM_EXTRATO) as OrigemEventoExtrato[]) {
    if (novas.includes(o)) continue;
    const e = evento(o, "Rendimento: digitado à mão", false);
    assert.equal(apresentarEvento(e, true, t), e);
    assert.equal(apresentarEvento(e, false, t), e);
  }
});

test("funcionário: os 4 tipos ficam iguais, sem tipo, período nem observação", () => {
  const casos = [
    evento("retirada_dono", "Retirada do dono: aluguel de casa"),
    evento("aplicacao", "Aplicação: Banco X"),
    evento("resgate", "Resgate"),
    evento("rendimento", "Rendimento de 01/12/2026 a 31/12/2026: Banco X"),
  ];
  for (const e of casos) {
    const r = apresentarEvento(e, false, t);
    assert.equal(r.descricao, "Movimento financeiro do dono");
    assert.equal(r.rotuloOrigem, "Movimento financeiro");
    assert.equal(r.movimentoEditavel, undefined);
    assert.equal(r.seloForaDoSaldo, undefined);
  }
});

test("dono: descrição e selos nos dois idiomas", () => {
  const d = (e: ReturnType<typeof evento>, tr = t) => { const r = apresentarEvento(e, true, tr); return [r.descricao, r.seloForaDoSaldo]; };
  assert.deepEqual(d(evento("retirada_dono", "Retirada do dono: casa: água")), ["Retirada do dono: casa: água", "Já saiu do saldo"]);
  assert.deepEqual(d(evento("aplicacao", "Aplicação")), ["Aplicação", "Já saiu do saldo"]);
  assert.deepEqual(d(evento("resgate", "Resgate: a\nb")), ["Resgate: a\nb", "Já entrou no saldo"]);
  assert.deepEqual(d(evento("rendimento", "Rendimento de 01/12/2026 a 31/12/2026: CDB")), ["Rendimento de 01/12/2026 a 31/12/2026: CDB", "Ficou na aplicação"]);
  assert.deepEqual(d(evento("rendimento", "Rendimento de 05/12/2026"), tradutor(es)), ["Rendimiento del 05/12/2026", "Quedó en la inversión"]);
});

test("períodos: dia, mês e intervalo", () => {
  assert.deepEqual(limitesDoMes("2028-02"), { inicio: "2028-02-01", fim: "2028-02-29" });
  assert.equal(limitesDoMes("2026-13"), null);
  const base = { dia: "2026-12-05", mes: "2026-12", inicio: "2026-12-10", fim: "2026-12-09" };
  assert.deepEqual(periodoDoRendimento({ ...base, tipo: "dia" }), { inicio: "2026-12-05", fim: "2026-12-05" });
  assert.deepEqual(periodoDoRendimento({ ...base, tipo: "mes" }), { inicio: "2026-12-01", fim: "2026-12-31" });
  assert.equal(periodoDoRendimento({ ...base, tipo: "periodo" }), null);
  assert.equal(tipoDoPeriodo("2026-12-01", "2026-12-31"), "mes");
  assert.equal(tipoDoPeriodo("2026-12-05", "2026-12-05"), "dia");
  assert.equal(tipoDoPeriodo("2026-12-01", "2026-12-30"), "periodo");
  assert.equal(dataSugerida("2026-12-31", "2026-12-29"), "2026-12-29");
  assert.equal(dataSugerida("2026-11-30", "2026-12-29"), "2026-11-30");
});

test("formulário → gravação", () => {
  const f = { valor: 25, data: "2026-12-29", motivo: " CDB ", jaNoSaldo: false, destino: null, periodo: null };
  assert.equal(montarMovimento({ ...f, natureza: "aplicacao", valor: 0 }), null);
  assert.equal(montarMovimento({ ...f, natureza: "rendimento", periodo: { inicio: "2026-12-01", fim: "2026-12-31" } }), null); // falta o destino
  assert.equal(montarMovimento({ ...f, natureza: "rendimento", destino: "conta" }), null); // falta o período
  const r = montarMovimento({ ...f, natureza: "rendimento", destino: "aplicacao", periodo: { inicio: "2026-12-01", fim: "2026-12-31" } })!;
  assert.equal(r.contaNoSaldo, false);
  assert.deepEqual(camposDoMovimento(r), { natureza: "rendimento", periodo_inicio: "2026-12-01", periodo_fim: "2026-12-31" });
  const a = montarMovimento({ ...f, natureza: "aplicacao", jaNoSaldo: true, periodo: { inicio: "2026-12-01", fim: "2026-12-31" } })!;
  assert.deepEqual([a.contaNoSaldo, a.motivo, a.periodo], [false, "CDB", null]);
  assert.deepEqual((["retirada", "aplicacao", "resgate", "rendimento"] as const).map(tipoDaNatureza), ["saida", "saida", "entrada", "entrada"]);
});
