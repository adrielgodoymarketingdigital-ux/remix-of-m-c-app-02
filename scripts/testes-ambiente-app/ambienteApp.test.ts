// deno test --no-check --no-lock --allow-read scripts/testes-ambiente-app/
// Detecção do app Android da Google Play (TWA) em src/lib/ambienteApp.ts,
// com window, document e localStorage simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";

const armazenado = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
const localStorageSimulado = {
  getItem: (k: string) => armazenado.get(k) ?? null,
  setItem: (k: string, v: string) => void armazenado.set(k, v),
  removeItem: (k: string) => void armazenado.delete(k),
};

function ambiente(search: string, referrer: string) {
  armazenado.clear();
  g.window = { location: { search }, localStorage: localStorageSimulado };
  g.document = { referrer };
}

const { estaNoAppAndroid, CHAVE_ORIGEM_APP } = await import("../../src/lib/ambienteApp.ts");

Deno.test("sem marca, sem parâmetro e sem referrer: não é o app", () => {
  ambiente("", "");
  assertEquals(estaNoAppAndroid(), false);
  assert(!armazenado.has(CHAVE_ORIGEM_APP), "não grava nada");
});

Deno.test("?origem=twa: é o app e grava a marca no localStorage", () => {
  ambiente("?origem=twa&utm_source=x", "");
  assertEquals(estaNoAppAndroid(), true);
  assertEquals(armazenado.get(CHAVE_ORIGEM_APP), "twa");
});

Deno.test("a marca sobrevive à navegação (URL seguinte sem parâmetro)", () => {
  ambiente("?origem=twa", "");
  estaNoAppAndroid();
  g.window = { location: { search: "?aba=os" }, localStorage: localStorageSimulado };
  assertEquals(estaNoAppAndroid(), true);
});

Deno.test("marca já gravada: é o app", () => {
  ambiente("", "https://www.appmec.in/auth");
  armazenado.set(CHAVE_ORIGEM_APP, "twa");
  assertEquals(estaNoAppAndroid(), true);
});

Deno.test("referrer android-app://: é o app (sem gravar marca)", () => {
  ambiente("", "android-app://in.appmec.twa/");
  assertEquals(estaNoAppAndroid(), true);
  assert(!armazenado.has(CHAVE_ORIGEM_APP));
});

Deno.test("referrer comum não é o app", () => {
  ambiente("", "https://www.google.com/");
  assertEquals(estaNoAppAndroid(), false);
});

Deno.test("outro valor de ?origem= ou de marca não conta", () => {
  ambiente("?origem=site", "");
  assertEquals(estaNoAppAndroid(), false);
  ambiente("", "");
  armazenado.set(CHAVE_ORIGEM_APP, "outra");
  assertEquals(estaNoAppAndroid(), false);
});

Deno.test("localStorage bloqueado não quebra: ?origem=twa ainda vale na página", () => {
  const erro = () => { throw new Error("bloqueado"); };
  g.window = { location: { search: "?origem=twa" }, localStorage: { getItem: erro, setItem: erro, removeItem: erro } };
  g.document = { referrer: "" };
  assertEquals(estaNoAppAndroid(), true);
  g.window = { location: { search: "" }, localStorage: { getItem: erro, setItem: erro, removeItem: erro } };
  assertEquals(estaNoAppAndroid(), false);
});
