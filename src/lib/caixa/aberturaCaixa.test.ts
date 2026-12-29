// node --test src/lib/caixa/aberturaCaixa.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CAMPOS_ABERTURA_VAZIOS,
  calcularAbertura,
  ehErroColunaDetalheAusente,
  estadoInicialAbertura,
  guardarModoAbertura,
  lerDetalheSaldoInicial,
  lerModoAbertura,
  pixDaAbertura,
  reduzirAbertura,
  saldoInicialNaGaveta,
  valorDaAbertura,
  type EstadoAbertura,
} from "./aberturaCaixa.ts";

test("soma os três campos", () => {
  assert.deepEqual(calcularAbertura({ pix: "100", notas: "150.5", moedas: "12.35" }), {
    total: 262.85,
    detalhe: { pix: 100, notas: 150.5, moedas: 12.35 },
  });
});

test("arredonda em centavos: 0,10 + 0,20 = 0,30", () => {
  assert.equal(calcularAbertura({ pix: "0.1", notas: "0.2", moedas: "" }).total, 0.3);
  assert.equal(calcularAbertura({ pix: "1.005", notas: "", moedas: "" }).total, 1.01);
});

test("a soma do detalhe sempre bate com o total (10 mil combinações)", () => {
  for (let i = 0; i < 10_000; i++) {
    const v = (k: number) => (((i * k) % 1_000_003) / 100).toFixed(2);
    const { total, detalhe } = calcularAbertura({ pix: v(7919), notas: v(104_729), moedas: v(1_299_709) });
    if (!detalhe) { assert.equal(total, 0); continue; }
    assert.ok(Math.abs(detalhe.pix + detalhe.notas + detalhe.moedas - total) < 0.001);
    assert.equal(total, Number(total.toFixed(2)));
  }
});

test("vazio vale 0", () => {
  assert.deepEqual(calcularAbertura({ pix: "", notas: "80", moedas: "" }).detalhe, { pix: 0, notas: 80, moedas: 0 });
});

test("tudo vazio ou zero: total 0 e sem detalhe", () => {
  assert.deepEqual(calcularAbertura(CAMPOS_ABERTURA_VAZIOS), { total: 0, detalhe: null });
  assert.deepEqual(calcularAbertura({ pix: "0", notas: "0.00", moedas: "" }), { total: 0, detalhe: null });
});

test("inválido e negativo valem 0", () => {
  assert.deepEqual(calcularAbertura({ pix: "abc", notas: "-5", moedas: "1" }), { total: 1, detalhe: { pix: 0, notas: 0, moedas: 1 } });
});

test("leitura do banco: só o formato completo vale", () => {
  assert.deepEqual(lerDetalheSaldoInicial({ pix: 1, notas: 2, moedas: 3 }), { pix: 1, notas: 2, moedas: 3 });
  for (const v of [null, undefined, "x", 5, [], {}, { pix: 1, notas: 2 }, { pix: "1", notas: 2, moedas: 3 }]) {
    assert.equal(lerDetalheSaldoInicial(v), null);
  }
});

test("coluna ausente: só o erro desta coluna", () => {
  assert.equal(ehErroColunaDetalheAusente({ code: "PGRST204", message: "Could not find the 'saldo_inicial_detalhe' column of 'caixas' in the schema cache" }), true);
  assert.equal(ehErroColunaDetalheAusente({ code: "42703", message: 'column "saldo_inicial_detalhe" does not exist' }), true);
  assert.equal(ehErroColunaDetalheAusente({ code: "PGRST204", message: "Could not find the 'outra' column" }), false);
  assert.equal(ehErroColunaDetalheAusente({ code: "23514", message: "caixas_saldo_inicial_detalhe_soma" }), false);
  assert.equal(ehErroColunaDetalheAusente(null), false);
});

test("modo: separado por padrão, lembra 'só o total', e aguenta armazenamento bloqueado", () => {
  const g = globalThis as { localStorage?: unknown };
  const original = Object.getOwnPropertyDescriptor(g, "localStorage");
  const usar = (value: unknown) => Object.defineProperty(g, "localStorage", { value, configurable: true });
  const guardado = new Map<string, string>();
  usar({ getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v) });
  assert.equal(lerModoAbertura(), "separado");
  guardarModoAbertura("total");
  assert.equal(lerModoAbertura(), "total");
  usar({ getItem: () => { throw new Error("bloqueado"); }, setItem: () => { throw new Error("bloqueado"); } });
  guardarModoAbertura("total");
  assert.equal(lerModoAbertura(), "separado");
  if (original) Object.defineProperty(g, "localStorage", original);
});

test("gaveta: o Pix da abertura sai; sem separação o saldo inicial volta intocado", () => {
  assert.equal(saldoInicialNaGaveta({ saldo_inicial: 262.85, saldo_inicial_detalhe: { pix: 100, notas: 150.5, moedas: 12.35 } }), 162.85);
  assert.equal(saldoInicialNaGaveta({ saldo_inicial: 100, saldo_inicial_detalhe: { pix: 100, notas: 0, moedas: 0 } }), 0);
  assert.equal(saldoInicialNaGaveta({ saldo_inicial: 0.3, saldo_inicial_detalhe: { pix: 0.1, notas: 0.2, moedas: 0 } }), 0.2);
  for (const detalhe of [undefined, null, {}, { pix: 0, notas: 262.85, moedas: 0 }]) {
    assert.ok(Object.is(saldoInicialNaGaveta({ saldo_inicial: 262.85, saldo_inicial_detalhe: detalhe }), 262.85));
    assert.equal(pixDaAbertura({ saldo_inicial_detalhe: detalhe }), 0);
  }
});

const digitar = (e: EstadoAbertura, pix: string, notas: string, moedas: string) =>
  (Object.entries({ pix, notas, moedas }) as [keyof EstadoAbertura["campos"], string][])
    .reduce((x, [parte, valor]) => reduzirAbertura(x, { tipo: "campo", parte, valor }), e);

test("troca: 3 campos -> total leva a soma; sem mexer, os campos voltam como estavam", () => {
  const sep = digitar(estadoInicialAbertura("separado"), "", "80", "5");
  const tot = reduzirAbertura(sep, { tipo: "modo", modo: "total" });
  assert.deepEqual(valorDaAbertura(tot), { total: 85, detalhe: null });
  assert.deepEqual(reduzirAbertura(tot, { tipo: "modo", modo: "separado" }).campos, sep.campos);
});

test("troca: total alterado -> 3 campos põe tudo em Notas; zerado volta vazio", () => {
  const tot = reduzirAbertura(digitar(estadoInicialAbertura("separado"), "10", "80", "5"), { tipo: "modo", modo: "total" });
  const mudou = reduzirAbertura(reduzirAbertura(tot, { tipo: "total", valor: "200.5" }), { tipo: "modo", modo: "separado" });
  assert.deepEqual(mudou.campos, { pix: "", notas: "200.5", moedas: "" });
  const zerou = reduzirAbertura(reduzirAbertura(tot, { tipo: "total", valor: "" }), { tipo: "modo", modo: "separado" });
  assert.deepEqual(zerou.campos, CAMPOS_ABERTURA_VAZIOS);
});

test("troca nunca muda o total: 100 mil ações sorteadas (semente fixa)", () => {
  let semente = 42;
  const sorteio = (n: number) => { semente = (semente * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((semente / 2_147_483_648) * n); };
  let e = estadoInicialAbertura("separado");
  let trocas = 0;
  for (let i = 0; i < 100_000; i++) {
    const valor = ["", "0", (sorteio(1_000_000) / 100).toFixed(2), `${sorteio(500)}.`][sorteio(4)];
    if (sorteio(3) === 0) {
      const antes = valorDaAbertura(e).total;
      e = reduzirAbertura(e, { tipo: "modo", modo: e.modo === "total" ? "separado" : "total" });
      assert.equal(valorDaAbertura(e).total, antes);
      trocas++;
    } else if (e.modo === "total") e = reduzirAbertura(e, { tipo: "total", valor });
    else e = reduzirAbertura(e, { tipo: "campo", parte: (["pix", "notas", "moedas"] as const)[sorteio(3)], valor });
  }
  assert.ok(trocas > 30_000);
});
