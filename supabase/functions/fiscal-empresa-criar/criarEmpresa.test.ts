// deno test supabase/functions/fiscal-empresa-criar/
// Fluxo de fiscal-empresa-criar com token, has_role, banco e emissor simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bancoFake } from "../_shared/testes/bancoFake.ts";
import {
  CHAVE_EMPRESA_FALSA,
  CHAVE_MESTRA_TESTE,
  CONFIG_ID,
  configMatriz,
  type Linha,
  lojaMatriz,
  montarDeps,
  postJson,
  provedorFake,
  segredoCifrado,
} from "../_shared/testes/fiscalFake.ts";
import { decifrar, ErroCifra, importarChaveMestra } from "../_shared/fiscal/cifra.ts";
import { erroProvedor } from "../_shared/fiscal/spedy.ts";
import { criarHandler, MSG_CRIAR } from "./criarEmpresa.ts";
import { montarDadosEmpresa } from "./montarDados.ts";

const tabelasBase = (cfg: Linha = {}, loja: Linha = {}): Record<string, Linha[]> => ({
  fiscal_config: [configMatriz(cfg)],
  configuracoes_loja: [lojaMatriz(loja)],
  fiscal_segredos: [],
});

function montar(tabelas = tabelasBase(), roteiro: Parameters<typeof provedorFake>[0] = {}, extra = {}) {
  const p = provedorFake(roteiro);
  const { deps, logs } = montarDeps(tabelas, p.provedor, extra);
  return { handler: criarHandler(deps), tabelas, chamadas: p.chamadas, logs };
}

const semChaveNosLogs = (logs: string[]) => assert(!logs.join("\n").includes(CHAVE_EMPRESA_FALSA), "chave apareceu no log");

Deno.test("sem token, token inválido e não admin: 401/403, nada gravado e emissor não chamado", async () => {
  const { handler, tabelas, chamadas } = montar();
  assertEquals((await handler(postJson())).status, 401);
  assertEquals((await handler(postJson("token-que-nao-vale"))).status, 401);
  assertEquals((await handler(postJson("token-lojista"))).status, 403);
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
});

Deno.test("ambiente diferente de homologação: recusado sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(tabelasBase({ ambiente: "producao" }));
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 403);
  assert((await r.json()).error.includes("homologação"));
  assertEquals(chamadas.length, 0);
});

Deno.test("sem configuração fiscal salva: 400", async () => {
  const { handler, chamadas } = montar({ fiscal_config: [], configuracoes_loja: [lojaMatriz()], fiscal_segredos: [] });
  assertEquals((await handler(postJson("token-admin"))).status, 400);
  assertEquals(chamadas.length, 0);
});

Deno.test("caminho feliz: chave cifrada ANTES do vínculo; id gravado; chave nunca volta nem vai ao log", async () => {
  const ordem: string[] = [];
  const tabelas = tabelasBase();
  const base = bancoFake(tabelas);
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      const up = b.update;
      b.update = (p: Linha) => (ordem.push(`${t}:${Object.keys(p).join(",")}`), up(p));
      return b;
    },
  };
  const { handler, chamadas, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 200);
  const texto = await r.text();
  assert(!texto.includes(CHAVE_EMPRESA_FALSA), "chave voltou ao navegador");
  assertEquals(JSON.parse(texto).config.spedy_company_id, "emp-falsa-1");

  assertEquals(ordem, ["fiscal_segredos:api_key_cifrada", "fiscal_config:spedy_company_id,certificado_status"]);
  const cifrada = String(tabelas.fiscal_segredos[0].api_key_cifrada);
  assert(cifrada.startsWith("v1:") && !cifrada.includes(CHAVE_EMPRESA_FALSA));
  assertEquals(await decifrar(cifrada, await importarChaveMestra(CHAVE_MESTRA_TESTE), CONFIG_ID), CHAVE_EMPRESA_FALSA);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, "emp-falsa-1");

  // Dados enviados vêm do banco (CNPJ só dígitos), não do corpo.
  const enviado = chamadas[0].args[0] as { cnpj: string; regime: string; endereco: { codigoIbge: string } };
  assertEquals([enviado.cnpj, enviado.regime, enviado.endereco.codigoIbge], ["12345678000190", "simples_nacional", "3550308"]);
  semChaveNosLogs(logs);
});

Deno.test("idempotente: já conectada -> devolve o estado e NÃO chama o emissor", async () => {
  const { handler, chamadas, tabelas } = montar(tabelasBase({ spedy_company_id: "emp-existente" }));
  for (let i = 0; i < 2; i++) {
    const r = await handler(postJson("token-admin"));
    assertEquals(r.status, 200);
    const corpo = await r.json();
    assertEquals([corpo.jaConectada, corpo.config.spedy_company_id], [true, "emp-existente"]);
  }
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("segunda chamada depois de conectar não cria outra empresa", async () => {
  const { handler, chamadas } = montar();
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals(chamadas.filter((c) => c.metodo === "criarEmpresa").length, 1);
});

Deno.test("dados faltando: 400 com a lista, sem chamar o emissor", async () => {
  const { handler, chamadas } = montar(tabelasBase({ regime_tributario: null, codigo_ibge_municipio: null }, { cnpj: "123", razao_social: "" }));
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 400);
  const corpo = await r.json();
  assertEquals(corpo.faltando.length, 4);
  assert(corpo.faltando.some((f: string) => f.startsWith("CNPJ")));
  assertEquals(chamadas.length, 0);
  // Sem cadastro da loja.
  const sem = montar({ fiscal_config: [configMatriz()], configuracoes_loja: [], fiscal_segredos: [] });
  assertEquals((await sem.handler(postJson("token-admin"))).status, 400);
});

Deno.test("montarDadosEmpresa: CNPJ repetido inválido; nome fantasia cai na razão social; UF/CEP normalizados", () => {
  const r = montarDadosEmpresa(configMatriz(), lojaMatriz({ nome_loja: "", cep: "01000-000", estado: "sp" }));
  assert(r.ok);
  if (r.ok) assertEquals([r.dados.nomeFantasia, r.dados.endereco.cep, r.dados.endereco.uf], ["Loja Teste Ltda", "01000000", "SP"]);
  assertEquals(montarDadosEmpresa(configMatriz(), lojaMatriz({ cnpj: "11111111111111" })).ok, false);
});

Deno.test("emissor recusou com certeza (400): erro amigável, reserva desfeita, pode tentar de novo", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasBase(), { criar: erroProvedor("validacao", false, 400) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 400);
  assertEquals(tabelas.fiscal_segredos[0].api_key_cifrada, null);
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
  // Nova tentativa chama de novo.
  await handler(postJson("token-admin"));
  assertEquals(chamadas.length, 2);
});

Deno.test("resultado incerto (tempo esgotado): reserva mantida e nova tentativa recusada sem chamar o emissor", async () => {
  const { handler, tabelas, chamadas, logs } = montar(tabelasBase(), { criar: erroProvedor("tempo_esgotado", true) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 502);
  assert((await r.json()).error.includes("Não tente de novo"));
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("reserva:"));
  assert(logs.some((l) => l.includes("INTERVENCAO")));
  const r2 = await handler(postJson("token-admin"));
  assertEquals([r2.status, (await r2.json()).error], [409, MSG_CRIAR.emAndamento]);
  assertEquals(chamadas.length, 1);
});

Deno.test("falha ao gravar a chave: erro de intervenção explícito, vínculo NÃO gravado, log sem a chave", async () => {
  const tabelas = tabelasBase();
  const db = bancoFake(tabelas, (t, op, p) => (t === "fiscal_segredos" && op === "update" && String(p.api_key_cifrada).startsWith("v1:") ? "disco cheio" : null));
  const { handler, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 500);
  const corpo = await r.json();
  assertEquals(corpo.error, MSG_CRIAR.chaveNaoSalva);
  assertEquals(corpo.spedy_company_id, "emp-falsa-1");
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, null);
  assert(logs.some((l) => l.includes("INTERVENCAO") && l.includes("emp-falsa-1")));
  semChaveNosLogs(logs);
});

Deno.test("falha ao gravar o vínculo depois da chave: intervenção; próxima chamada não cria outra", async () => {
  const tabelas = tabelasBase();
  const db = bancoFake(tabelas, (t, op) => (t === "fiscal_config" && op === "update" ? "falha simulada" : null));
  const { handler, chamadas, logs } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [500, MSG_CRIAR.vinculoNaoSalvo]);
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("v1:"));
  const r2 = await handler(postJson("token-admin"));
  assertEquals([r2.status, (await r2.json()).error], [409, MSG_CRIAR.chaveSemVinculo]);
  assertEquals(chamadas.length, 1);
  semChaveNosLogs(logs);
});

Deno.test("chave mestra ausente/inválida: falha fechada ANTES de chamar o emissor, nada gravado", async () => {
  const { handler, tabelas, chamadas } = montar(tabelasBase(), {}, { chaveMestra: () => Promise.reject(new ErroCifra("FISCAL_CIPHER_KEY não configurada")) });
  const r = await handler(postJson("token-admin"));
  assertEquals(r.status, 500);
  assertEquals(chamadas.length, 0);
  assertEquals(tabelas.fiscal_segredos.length, 0);
});

Deno.test("duas abas: a reserva barra a segunda (23505 no insert) sem chamar o emissor", async () => {
  const tabelas = tabelasBase();
  const base = bancoFake(tabelas);
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      if (t === "fiscal_segredos") {
        b.insert = () => ({ then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "23505", message: "duplicate" } }).then(ok) });
      }
      return b;
    },
  };
  const { handler, chamadas } = montar(tabelas, {}, { db });
  const r = await handler(postJson("token-admin"));
  assertEquals([r.status, (await r.json()).error], [409, MSG_CRIAR.emAndamento]);
  assertEquals(chamadas.length, 0);
});

Deno.test("linha de segredo já existente sem chave: reserva por update condicional e grava normalmente", async () => {
  const tabelas = tabelasBase();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: null, csc_id: "1" });
  const { handler } = montar(tabelas);
  assertEquals((await handler(postJson("token-admin"))).status, 200);
  assertEquals(tabelas.fiscal_segredos.length, 1);
  assert(String(tabelas.fiscal_segredos[0].api_key_cifrada).startsWith("v1:"));
  assertEquals(tabelas.fiscal_segredos[0].csc_id, "1");
});

Deno.test("já existe chave cifrada sem vínculo: 409 de intervenção, emissor não chamado", async () => {
  const tabelas = tabelasBase();
  tabelas.fiscal_segredos.push({ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() });
  const { handler, chamadas } = montar(tabelas);
  assertEquals((await handler(postJson("token-admin"))).status, 409);
  assertEquals(chamadas.length, 0);
});

Deno.test("OPTIONS responde CORS; GET é 405", async () => {
  const { handler } = montar();
  assertEquals((await handler(new Request("http://local/x", { method: "OPTIONS" }))).status, 200);
  assertEquals((await handler(new Request("http://local/x", { method: "GET" }))).status, 405);
});
