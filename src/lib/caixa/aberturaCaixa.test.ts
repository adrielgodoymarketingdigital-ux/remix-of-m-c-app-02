// node --test src/lib/caixa/aberturaCaixa.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CAMPOS_ABERTURA_VAZIOS,
  calcularAbertura,
  ehErroColunaDetalheAusente,
  guardarModoAbertura,
  lerDetalheSaldoInicial,
  lerModoAbertura,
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
