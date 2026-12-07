// deno test -A --no-check src/lib/produtos/carregamentoItens.test.ts
// Busca de produto/peça da OS: renovar sessão e tentar de novo, recarregar ao abrir.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  carregarComRenovacaoDeSessao,
  criarControleRequisicao,
  deveRecarregarAoAbrir,
  ehErroDeSessao,
  precisaRenovarSessao,
  type ResultadoCarregarTodos,
} from "./carregamentoItens.ts";

const ok: ResultadoCarregarTodos = { status: "ok", total: 3 };
const rede: ResultadoCarregarTodos = { status: "erro", erroSessao: false, mensagem: "Failed to fetch" };
const jwt: ResultadoCarregarTodos = { status: "erro", erroSessao: true, mensagem: "JWT expired" };
const semSessao: ResultadoCarregarTodos = { status: "sem_sessao" };

function sequencia(...rs: ResultadoCarregarTodos[]) {
  let i = 0;
  const f = async () => rs[Math.min(i++, rs.length - 1)];
  return { f, chamadas: () => i };
}

test("ehErroDeSessao usa o mesmo critério do toast do hook", () => {
  assert.equal(ehErroDeSessao("JWT expired"), true);
  assert.equal(ehErroDeSessao("Invalid Refresh Token (refresh_token)"), true);
  assert.equal(ehErroDeSessao("AuthSessionMissingError"), true);
  assert.equal(ehErroDeSessao("TypeError: Failed to fetch"), false);
  assert.equal(ehErroDeSessao(undefined), false);
});

test("precisaRenovarSessao só para sessão", () => {
  assert.equal(precisaRenovarSessao(jwt), true);
  assert.equal(precisaRenovarSessao(semSessao), true);
  assert.equal(precisaRenovarSessao(rede), false);
  assert.equal(precisaRenovarSessao(ok), false);
  assert.equal(precisaRenovarSessao({ status: "ignorado" }), false);
});

test("sucesso direto: não renova nem repete", async () => {
  const s = sequencia(ok); let renov = 0;
  const r = await carregarComRenovacaoDeSessao(s.f, async () => { renov++; return true; });
  assert.deepEqual(r, ok); assert.equal(s.chamadas(), 1); assert.equal(renov, 0);
});

test("erro de rede: não renova (o withRetry do hook já repetiu)", async () => {
  const s = sequencia(rede); let renov = 0;
  const r = await carregarComRenovacaoDeSessao(s.f, async () => { renov++; return true; });
  assert.deepEqual(r, rede); assert.equal(s.chamadas(), 1); assert.equal(renov, 0);
});

test("JWT vencido: renova e repete UMA vez", async () => {
  const s = sequencia(jwt, ok); let renov = 0;
  const r = await carregarComRenovacaoDeSessao(s.f, async () => { renov++; return true; });
  assert.deepEqual(r, ok); assert.equal(s.chamadas(), 2); assert.equal(renov, 1);
});

test("JWT vencido duas vezes: para na 2ª e devolve o erro", async () => {
  const s = sequencia(jwt, jwt, ok); let renov = 0;
  const r = await carregarComRenovacaoDeSessao(s.f, async () => { renov++; return true; });
  assert.deepEqual(r, jwt); assert.equal(s.chamadas(), 2); assert.equal(renov, 1);
});

test("sem sessão e renovação falha (ou lança): não repete", async () => {
  const s1 = sequencia(semSessao, ok);
  assert.deepEqual(await carregarComRenovacaoDeSessao(s1.f, async () => false), semSessao);
  assert.equal(s1.chamadas(), 1);
  const s2 = sequencia(semSessao, ok);
  assert.deepEqual(await carregarComRenovacaoDeSessao(s2.f, async () => { throw new Error("offline"); }), semSessao);
  assert.equal(s2.chamadas(), 1);
});

test("deveRecarregarAoAbrir", () => {
  assert.equal(deveRecarregarAoAbrir({ totalItens: 10, comErro: false, carregando: false }), false);
  assert.equal(deveRecarregarAoAbrir({ totalItens: 10, comErro: true, carregando: false }), true);
  assert.equal(deveRecarregarAoAbrir({ totalItens: 0, comErro: false, carregando: false }), true);
  assert.equal(deveRecarregarAoAbrir({ totalItens: 0, comErro: true, carregando: true }), false);
});

test("controle de requisição: só a última vale", () => {
  const c = criarControleRequisicao();
  const a = c.iniciar(); const b = c.iniciar();
  assert.equal(a(), false); assert.equal(b(), true);
});
