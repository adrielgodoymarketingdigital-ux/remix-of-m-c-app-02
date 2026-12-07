// Fluxo completo da branch: hook real (empacotado) + renovação de sessão do Selecionador.
//   node empacotar.mjs <tmp>/hook-branch.mjs
//   HOOK=<tmp>/hook-branch.mjs node --test hook.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { preparar } from "./cenarios.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, "../..");
const esbuild = createRequire(path.join(raiz, "node_modules", "x.js"))("esbuild");
const libSaida = path.join(os.tmpdir(), `carregamentoItens-${process.pid}.mjs`);
await esbuild.build({ entryPoints: [path.join(raiz, "src/lib/produtos/carregamentoItens.ts")], bundle: true, format: "esm", outfile: libSaida, logLevel: "error" });
const { carregarComRenovacaoDeSessao } = await import(libSaida);
const { useProdutos } = await import(process.env.HOOK);
const R = await import(path.join(aqui, "fakes/react.mjs"));
const S = await import(path.join(aqui, "fakes/supabase.mjs"));
const T = await import(path.join(aqui, "fakes/sonner.mjs"));
console.log = console.error = console.warn = () => {};

const montar = () => R.render(useProdutos);
const renovar = async () => { const { data, error } = await S.supabase.auth.refreshSession(); return !!data.session && !error; };
const fluxoSelecionador = () => carregarComRenovacaoDeSessao(() => montar().carregarTodos(), renovar);
const lojaOriginal = () => S.cenario.tabela;

test("JWT vencido → renova sessão → lista chega (sem toast)", async () => {
  preparar();
  const loja = lojaOriginal(); let falhou = false;
  S.cenario.tabela = async (n, f) => { if (!falhou && n === "produtos") { falhou = true; return { data: null, error: { message: "JWT expired", code: "PGRST301" } }; } return loja(n, f); };
  S.cenario.refreshSessao = { user: { id: "dono" } };
  const r = await fluxoSelecionador();
  assert.equal(r.status, "ok"); assert.equal(montar().items.length, 3);
  assert.equal(montar().erroCarregamento, null); assert.equal(S.cenario.chamadasRefresh, 1); assert.equal(T.toasts.length, 0);
});

test("JWT vencido e renovação falha → erroCarregamento fica (mensagem na lista)", async () => {
  preparar();
  S.cenario.tabela = async () => ({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
  const r = await fluxoSelecionador();
  assert.equal(r.status, "erro"); assert.ok(montar().erroCarregamento); assert.equal(S.cenario.chamadasRefresh, 1);
  assert.equal(T.toasts.length, 0, "erro de sessão continua sem toast");
});

test("sem sessão ao montar → renova → carrega", async () => {
  preparar();
  S.cenario.sessao = null; S.cenario.refreshSessao = { user: { id: "dono" } };
  const r = await fluxoSelecionador();
  assert.equal(r.status, "ok"); assert.equal(montar().items.length, 3);
});

test("rede falha 1 vez → withRetry repete e carrega, sem toast", async () => {
  preparar();
  const loja = lojaOriginal(); let n1 = 0;
  S.cenario.tabela = async (n, f) => { if (n === "produtos" && n1++ === 0) return { data: null, error: { message: "TypeError: Failed to fetch" } }; return loja(n, f); };
  const r = await montar().carregarTodos();
  assert.equal(r.status, "ok"); assert.equal(montar().items.length, 3); assert.equal(T.toasts.length, 0);
});

test("rede sempre falha → 3 tentativas, o MESMO toast de antes uma vez, erroCarregamento", async () => {
  preparar();
  S.cenario.tabela = async () => ({ data: null, error: { message: "TypeError: Failed to fetch" } });
  const r = await montar().carregarTodos();
  assert.equal(r.status, "erro");
  assert.equal(S.cenario.consultas.filter((c) => c.tabela === "produtos").length, 3);
  assert.deepEqual(T.toasts, [{ tipo: "error", titulo: "Erro ao carregar itens", descricao: "TypeError: Failed to fetch" }]);
  assert.equal(montar().loading, false);
});

test("resposta antiga chegando depois não sobrescreve; loading só cai com a última", async () => {
  preparar();
  const loja = lojaOriginal(); let liberarVelha; let velhaEmVoo;
  const portao = new Promise((r) => { liberarVelha = r; });
  const emVoo = new Promise((r) => { velhaEmVoo = r; });
  let primeira = true;
  S.cenario.tabela = async (n, f) => { if (n === "produtos" && primeira) { primeira = false; velhaEmVoo(); await portao; return { data: [], error: null }; } return loja(n, f); };
  const velha = montar().carregarTodos();
  await emVoo; // a velha já está consultando quando a nova começa
  const nova = await montar().carregarTodos();
  assert.equal(nova.status, "ok"); assert.equal(montar().items.length, 3);
  liberarVelha();
  assert.equal((await velha).status, "ignorado");
  assert.equal(montar().items.length, 3); assert.equal(montar().loading, false);
});

test("chamada substituída antes de consultar não consulta nem repete", async () => {
  preparar();
  const velha = montar().carregarTodos();
  const nova = montar().carregarTodos();
  assert.equal((await velha).status, "ignorado");
  assert.equal((await nova).status, "ok");
  assert.equal(S.cenario.consultas.filter((c) => c.tabela === "produtos").length, 1);
});

test("identidade carregando → ignorado, nada muda", async () => {
  preparar();
  const I = await import(path.join(aqui, "fakes/identidade.mjs"));
  I.identidade.carregando = true;
  assert.equal((await montar().carregarTodos()).status, "ignorado");
  assert.equal(S.cenario.consultas.length, 0);
});
