// deno test supabase/functions/fiscal-csc-salvar/
// Cadastro do CSC com token, banco e chave mestra simulados. O token é FALSO e
// serve de marcador: não pode aparecer em log, console, resposta nem no banco
// em texto aberto.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { decifrar, importarChaveMestra } from "../_shared/fiscal/cifra.ts";
import { MSG } from "../_shared/fiscal/acesso.ts";
import {
  ADMIN,
  CHAVE_MESTRA_TESTE,
  CONFIG_ID,
  configMatriz,
  type Linha,
  montarDeps,
  postJson,
  provedorFake,
  segredoCifrado,
} from "../_shared/testes/fiscalFake.ts";
import { CSC_FALSO, spedyFalsa } from "../_shared/testes/produtosFake.ts";
import { AGORA, lojaProdutosReal, spedyReal } from "../_shared/testes/produtosProducaoFake.ts";
import { criarSpedyProdutos } from "../_shared/fiscal/spedyProdutos.ts";
import { criarHandler, type Dependencias, MSG_CSC, validarCsc } from "./salvarCsc.ts";

const TOKEN_CSC = "TOKEN-CSC-FALSO-0123456789-abcdef";
const OUTRO_TOKEN = "OUTRO-CSC-FALSO-9876543210-zyxw";

/** Só a emissão usa; aqui não podem ser chamadas. */
const nunca = () => Promise.reject(new Error("não usado"));
const DE_EMISSAO = { usoNotasMes: nunca, lojaSemLimite: nunca, armazenamento: { gravar: nunca } };

function montar(tabelas: Record<string, Linha[]>, extra: Partial<Dependencias> = {}, spedy = spedyFalsa()) {
  const p = provedorFake();
  const { deps, logs } = montarDeps(tabelas, p.provedor);
  const completo: Dependencias = { ...deps, ...DE_EMISSAO, produtos: criarSpedyProdutos({ fetch: spedy.fetch }), agora: () => "2026-12-27T12:00:00Z", ...extra };
  return { handler: criarHandler(completo), chamadas: p.chamadas, logs, spedy };
}

function espiarConsole() {
  const linhas: string[] = [];
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig) as (keyof typeof orig)[]) {
    console[k] = (...a: unknown[]) => linhas.push(a.map(String).join(" "));
  }
  return { linhas, restaurar: () => Object.assign(console, orig) };
}

function semVazamento(textos: string[], tabelas: Record<string, Linha[]>, tokens = [TOKEN_CSC]) {
  const tudo = [...textos, JSON.stringify(tabelas)].join("\n");
  for (const t of tokens) assert(!tudo.includes(t), `vazou: ${t.slice(0, 8)}...`);
}

const abrir = async (cifrado: unknown) => await decifrar(String(cifrado), await importarChaveMestra(CHAVE_MESTRA_TESTE), CONFIG_ID);

Deno.test("validarCsc: mínimo e tolerante (id 1-6 dígitos; token 16-64 sem espaço, pontas aparadas)", () => {
  assertEquals(validarCsc({ csc_id: "1", csc_token: "a".repeat(16) }), { ok: true, cscId: "1", token: "a".repeat(16) });
  assertEquals(validarCsc({ csc_id: " 000001 ", csc_token: `  ${"B".repeat(36)}\n` }), { ok: true, cscId: "000001", token: "B".repeat(36) });
  assertEquals(validarCsc({ csc_id: 2, csc_token: "x".repeat(64) }), { ok: true, cscId: "2", token: "x".repeat(64) });
  // Formatos de outros estados: hífen, ponto, sublinhado, minúsculas.
  assert(validarCsc({ csc_id: "123456", csc_token: "abc-DEF_123.456-789" }).ok);
  assertEquals(validarCsc({ csc_id: "1234567", csc_token: "a".repeat(16) }), { ok: false, erro: MSG_CSC.idInvalido });
  assertEquals(validarCsc({ csc_id: "1a", csc_token: "a".repeat(16) }), { ok: false, erro: MSG_CSC.idInvalido });
  assertEquals(validarCsc({ csc_id: "", csc_token: "a".repeat(16) }), { ok: false, erro: MSG_CSC.idInvalido });
  assertEquals(validarCsc({ csc_id: "1", csc_token: "a".repeat(15) }), { ok: false, erro: MSG_CSC.tokenInvalido });
  assertEquals(validarCsc({ csc_id: "1", csc_token: "a".repeat(65) }), { ok: false, erro: MSG_CSC.tokenInvalido });
  assertEquals(validarCsc({ csc_id: "1", csc_token: "aaaaaaaa bbbbbbbb" }), { ok: false, erro: MSG_CSC.tokenInvalido });
  assertEquals(validarCsc({ csc_id: "1" }), { ok: false, erro: MSG_CSC.formato });
  assertEquals(validarCsc(null), { ok: false, erro: MSG_CSC.formato });
  assertEquals(validarCsc([1, 2]), { ok: false, erro: MSG_CSC.formato });
  // A mensagem de erro nunca contém o token.
  const r = validarCsc({ csc_id: "1", csc_token: `${TOKEN_CSC} x` });
  assert(!r.ok && !r.erro.includes(TOKEN_CSC));
});

Deno.test("sem token, token inválido e não admin: 401/403, nada gravado", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [configMatriz()], fiscal_segredos: [] };
  const { handler } = montar(tabelas);
  const corpo = { csc_id: "1", csc_token: TOKEN_CSC };
  assertEquals((await handler(postJson(undefined, corpo))).status, 401);
  assertEquals((await handler(postJson("token-que-nao-vale", corpo))).status, 401);
  const r = await handler(postJson("token-lojista", corpo));
  assertEquals(r.status, 403);
  assert(!(await r.text()).includes(TOKEN_CSC));
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("homologação, sem linha em fiscal_segredos: insere csc_id + token cifrado; resposta sem o token; loja não conectada: nada vai ao emissor", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [configMatriz()], fiscal_segredos: [] };
  const { handler, chamadas, logs, spedy } = montar(tabelas);
  const espia = espiarConsole();
  let texto: string;
  try {
    const r = await handler(postJson("token-admin", { csc_id: "000001", csc_token: `  ${TOKEN_CSC} ` }));
    assertEquals(r.status, 200);
    texto = await r.text();
  } finally {
    espia.restaurar();
  }
  assertEquals(JSON.parse(texto), { csc_configurado: true, emissor: "depois" });
  assertEquals(spedy.pedidos.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 1);
  const s = tabelas.fiscal_segredos[0];
  assertEquals([s.config_id, s.csc_id, s.updated_at], [CONFIG_ID, "000001", "2026-12-27T12:00:00Z"]);
  assert(String(s.csc_token_cifrado).startsWith("v1:"));
  assertEquals(await abrir(s.csc_token_cifrado), TOKEN_CSC);
  assertEquals(chamadas.length, 0, "não chama o emissor");
  semVazamento([texto, ...logs, ...espia.linhas], tabelas);
});

Deno.test("linha existente: troca só o CSC; api_key_cifrada intacta (substituir)", async () => {
  const apiKey = await segredoCifrado();
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configMatriz({ spedy_company_id: "emp-1" })],
    fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: apiKey, csc_id: "1", csc_token_cifrado: "v1:antigo:antigo" }],
  };
  const { handler, logs } = montar(tabelas);
  const r1 = await handler(postJson("token-admin", { csc_id: "2", csc_token: TOKEN_CSC }));
  assertEquals(r1.status, 200);
  const r2 = await handler(postJson("token-admin", { csc_id: "3", csc_token: OUTRO_TOKEN }));
  const texto = await r2.text();
  assertEquals(JSON.parse(texto), { csc_configurado: true, emissor: "enviado" });
  assertEquals(tabelas.fiscal_segredos.length, 1);
  const s = tabelas.fiscal_segredos[0];
  assertEquals([s.id, s.api_key_cifrada, s.csc_id], ["seg-1", apiKey, "3"]);
  assertEquals(await abrir(s.csc_token_cifrado), OUTRO_TOKEN);
  semVazamento([texto, ...logs], tabelas, [TOKEN_CSC, OUTRO_TOKEN]);
});

Deno.test("produção sem as camadas liberadas (dono e admin): recusa, nada gravado nem enviado", async () => {
  const casos: [Parameters<typeof lojaProdutosReal>[0], string][] = [
    [{ decisaoProdutos: "nao_decidida" }, "produtos_producao_nao_liberada"],
    [{ decisaoProdutos: "bloqueada" }, "produtos_producao_nao_liberada"],
    [{ situacao: "nao_liberada" }, "producao_nao_liberada"],
    [{ freio: true }, "producao_desligada"],
  ];
  for (const [op, motivo] of casos) {
    const l = await lojaProdutosReal(op);
    const antes = JSON.stringify(l.tabelas.fiscal_segredos);
    const r = await criarHandler(l.deps)(postJson("token-dono", { csc_id: "1", csc_token: TOKEN_CSC }));
    const texto = await r.text();
    assertEquals([JSON.parse(texto).motivo, JSON.stringify(l.tabelas.fiscal_segredos) === antes, l.real.pedidos.length], [motivo, true, 0]);
    semVazamento([texto, ...l.logs], l.tabelas);
  }
});

Deno.test("produção liberada: CSC em colunas próprias, ID como digitado, o de teste intacto; já numerada envia sem mexer no número", async () => {
  const l = await lojaProdutosReal({ segredo: { csc_id: "7", csc_token_cifrado: "cifrado-de-teste", csc_enviado_em: "2027-01-01" } });
  const r = await criarHandler(l.deps)(postJson("token-dono", { csc_id: "0002", csc_token: TOKEN_CSC }));
  const texto = await r.text();
  assertEquals([r.status, JSON.parse(texto)], [200, { csc_configurado: true, emissor: "enviado" }]);
  const s = l.tabelas.fiscal_segredos[0];
  assertEquals([s.csc_id, s.csc_token_cifrado, s.csc_enviado_em, s.csc_producao_id, s.csc_producao_enviado_em], ["7", "cifrado-de-teste", "2027-01-01", "0002", AGORA]);
  assertEquals(l.real.settings.consumerInvoice, { environmentType: "production", series: "1", nextNumber: 100, tokenId: "0002", csc: TOKEN_CSC });
  assertEquals([l.sandbox.pedidos.length, l.numeracao().nfce.tentativa_ate], [0, null]);
  semVazamento([texto, ...l.logs], l.tabelas);
});

Deno.test("produção: sem numeração fica para depois; falha do emissor fica pendente e a NFC-e real não sai", async () => {
  const sem = await lojaProdutosReal({ numeracao: {} });
  const r1 = await (await criarHandler(sem.deps)(postJson("token-dono", { csc_id: "1", csc_token: TOKEN_CSC }))).json();
  assertEquals([r1.emissor, sem.real.pedidos.length], ["depois", 0]);
  const l = await lojaProdutosReal({ real: spedyReal({ falhar: (p) => (p.metodo === "PUT" ? new Response(TOKEN_CSC, { status: 400 }) : null) }) });
  const texto = await (await criarHandler(l.deps)(postJson("token-dono", { csc_id: "1", csc_token: TOKEN_CSC }))).text();
  assertEquals([JSON.parse(texto).emissor, l.tabelas.fiscal_segredos[0].csc_producao_enviado_em], ["pendente", null]);
  semVazamento([texto, ...l.logs], l.tabelas);
});

Deno.test("sem config, ambiente desconhecido, corpo inválido/grande: recusa sem gravar nem vazar", async () => {
  const semConfig = montar({ fiscal_config: [], fiscal_segredos: [] });
  const r0 = await semConfig.handler(postJson("token-admin", { csc_id: "1", csc_token: TOKEN_CSC }));
  assertEquals([r0.status, (await r0.json()).error], [400, MSG.semConfig]);

  const outro = montar({ fiscal_config: [configMatriz({ ambiente: "teste" })], fiscal_segredos: [] });
  assertEquals((await outro.handler(postJson("token-admin", { csc_id: "1", csc_token: TOKEN_CSC }))).status, 403);

  const tabelas: Record<string, Linha[]> = { fiscal_config: [configMatriz()], fiscal_segredos: [] };
  const { handler, logs } = montar(tabelas);
  const textos: string[] = [];
  const casos: [Request, number][] = [
    [new Request("http://local", { method: "POST", headers: { Authorization: "Bearer token-admin" }, body: `{"csc_token":"${TOKEN_CSC}"` }), 400],
    [postJson("token-admin", { csc_id: "1", csc_token: `${TOKEN_CSC} com espaço` }), 400],
    [postJson("token-admin", { csc_id: "abc", csc_token: TOKEN_CSC }), 400],
    [postJson("token-admin", { csc_id: "1", csc_token: TOKEN_CSC, lixo: "x".repeat(3000) }), 413],
  ];
  for (const [req, status] of casos) {
    const r = await handler(req);
    assertEquals(r.status, status);
    textos.push(await r.text());
  }
  assertEquals(tabelas.fiscal_segredos.length, 0);
  semVazamento([...textos, ...logs], tabelas);
});

Deno.test("chave mestra ausente: 500 genérico, nada gravado, token fora da resposta", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [configMatriz()], fiscal_segredos: [] };
  const { handler, logs } = montar(tabelas, { chaveMestra: () => importarChaveMestra(undefined) });
  const r = await handler(postJson("token-admin", { csc_id: "1", csc_token: TOKEN_CSC }));
  const texto = await r.text();
  assertEquals([r.status, JSON.parse(texto).error], [500, MSG.cifraServidor]);
  assertEquals(tabelas.fiscal_segredos.length, 0);
  semVazamento([texto, ...logs], tabelas);
});

Deno.test("erro do banco ao gravar: 500 genérico, sem o token na resposta nem no log", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [configMatriz()], fiscal_segredos: [] };
  const p = provedorFake();
  const { deps, logs } = montarDeps(tabelas, p.provedor);
  const { bancoFake } = await import("../_shared/testes/bancoFake.ts");
  deps.db = bancoFake(tabelas, (t, op) => (t === "fiscal_segredos" && op === "insert" ? "falha simulada" : null));
  const handler = criarHandler({ ...deps, ...DE_EMISSAO, produtos: criarSpedyProdutos({ fetch: spedyFalsa().fetch }) });
  const espia = espiarConsole();
  let texto: string;
  try {
    const r = await handler(postJson("token-admin", { csc_id: "1", csc_token: TOKEN_CSC }));
    assertEquals(r.status, 500);
    texto = await r.text();
  } finally {
    espia.restaurar();
  }
  assertEquals(JSON.parse(texto).error, MSG.interno);
  semVazamento([texto, ...logs, ...espia.linhas], tabelas);
});

// ---------------------------------------------------------------------------
// 5C: envio do CSC às configurações da empresa no sandbox
// ---------------------------------------------------------------------------

const conectada = async (): Promise<Record<string, Linha[]>> => ({
  fiscal_config: [configMatriz({ spedy_company_id: "emp-1", serie_nfce: "3" })],
  fiscal_segredos: [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() }],
});
const corpoCsc = { csc_id: "000001", csc_token: CSC_FALSO };

Deno.test("5C envia só o bloco consumerInvoice, em homologação, mantendo o resto do bloco; marca csc_enviado_em", async () => {
  const tabelas = await conectada();
  const spedy = spedyFalsa({ settings: { consumerInvoice: { environmentType: "simulation", nextNumber: 7, allowOfflineContingency: true } } });
  const { handler, logs } = montar(tabelas, {}, spedy);
  const texto = await (await handler(postJson("token-admin", corpoCsc))).text();
  assertEquals(JSON.parse(texto), { csc_configurado: true, emissor: "enviado" });
  assertEquals(spedy.pedidos.map((p) => `${p.metodo} ${p.caminho}`), ["GET /companies/emp-1/settings", "PUT /companies/emp-1/settings"]);
  assertEquals(spedy.pedidos[1].corpo, {
    consumerInvoice: { environmentType: "development", series: "3", nextNumber: 7, allowOfflineContingency: true, tokenId: "000001", csc: CSC_FALSO },
  });
  assertEquals(tabelas.fiscal_segredos[0].csc_enviado_em, "2026-12-27T12:00:00Z");
  semVazamento([texto, ...logs], tabelas, [CSC_FALSO]);
});

Deno.test("5C falha do emissor (inclusive repetindo o CSC no erro): CSC salvo, 'pendente', nada vaza", async () => {
  const eco = () => new Response(JSON.stringify({ errors: [{ message: `csc inválido: ${CSC_FALSO}` }] }), { status: 400 });
  const falhas: ((m: string) => Response | null)[] = [
    (m) => (m === "PUT" ? eco() : null),
    () => eco(),
    () => new Response(CSC_FALSO, { status: 500 }),
    () => { throw new TypeError(`rede ${CSC_FALSO}`); },
  ];
  for (const f of falhas) {
    const tabelas = await conectada();
    const { handler, logs } = montar(tabelas, {}, spedyFalsa({ falhar: (p) => f(p.metodo) }));
    const espia = espiarConsole();
    let texto: string;
    try {
      const r = await handler(postJson("token-admin", corpoCsc));
      assertEquals(r.status, 200);
      texto = await r.text();
    } finally {
      espia.restaurar();
    }
    assertEquals(JSON.parse(texto), { csc_configurado: true, emissor: "pendente" });
    assertEquals(tabelas.fiscal_segredos[0].csc_enviado_em, null);
    assertEquals(await abrir(tabelas.fiscal_segredos[0].csc_token_cifrado), CSC_FALSO);
    semVazamento([texto, ...logs, ...espia.linhas], tabelas, [CSC_FALSO]);
  }
});

Deno.test("5C empresa em PRODUÇÃO no emissor: não altera nada lá; 'pendente'", async () => {
  const tabelas = await conectada();
  const spedy = spedyFalsa({ settings: { consumerInvoice: { environmentType: "production", series: "1", nextNumber: 50 } } });
  const { handler } = montar(tabelas, {}, spedy);
  assertEquals(await (await handler(postJson("token-admin", corpoCsc))).json(), { csc_configurado: true, emissor: "pendente" });
  assertEquals(spedy.pedidos.map((p) => p.metodo), ["GET"]);
  assertEquals(tabelas.fiscal_segredos[0].csc_enviado_em, null);
});
