// deno test supabase/functions/fiscal-config-salvar/
// Fluxo HTTP de fiscal-config-salvar com token, has_role e banco simulados
// (bancoFake): 401 sem token, 403 sem admin, 400 com campo extra, config nova
// nasce em homologação e desativada (user_id do token) e config existente nunca
// tem ambiente/ativo/spedy_company_id alterados.
import { assertEquals } from "jsr:@std/assert@1";
import { bancoFake } from "../_shared/testes/bancoFake.ts";
import { ADMIN, DONO_LIBERADO, LOJISTA, STATUS_DONO, TOKENS } from "../_shared/testes/fiscalFake.ts";
import { criarHandler, type Dependencias } from "./salvarConfig.ts";

const OUTRO = "33333333-3333-3333-3333-333333333333";

type Linha = Record<string, unknown>;

function montar(tabelas: Record<string, Linha[]> = { fiscal_config: [] }, extra: Partial<Dependencias> = {}) {
  let n = 0;
  const handler = criarHandler({
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => false,
    db: bancoFake(tabelas),
    novoId: () => `cfg-${++n}`,
    ...extra,
  });
  return { handler, tabelas };
}

const post = (corpo: unknown, token?: string, bruto?: string) =>
  new Request("http://local/fiscal-config-salvar", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: bruto ?? JSON.stringify(corpo),
  });

const CORPO = { regime_tributario: "mei", cnae: "9511-8/00", codigo_ibge_municipio: "3550308", serie_nfse: "1", serie_nfe: "1", serie_nfce: "1" };

Deno.test("sem token: 401 e nada gravado", async () => {
  const { handler, tabelas } = montar();
  assertEquals((await handler(post(CORPO))).status, 401);
  assertEquals((await handler(post(CORPO, "token-que-nao-vale"))).status, 401);
  assertEquals(tabelas.fiscal_config.length, 0);
});

Deno.test("usuário que não é admin: 403 e nada gravado", async () => {
  const { handler, tabelas } = montar();
  const r = await handler(post(CORPO, "token-lojista"));
  assertEquals(r.status, 403);
  assertEquals(await r.json(), { error: "Acesso negado" });
  assertEquals(tabelas.fiscal_config.length, 0);
});

Deno.test("corpo com campo extra: 400 e nada gravado (inclusive ambiente/ativo/user_id)", async () => {
  const { handler, tabelas } = montar();
  for (const extra of [{ ambiente: "producao" }, { ativo: true }, { user_id: OUTRO }, { empresa_id: "filial-1" }, { qualquer: 1 }]) {
    const r = await handler(post({ ...CORPO, ...extra }, "token-admin"));
    assertEquals(r.status, 400, JSON.stringify(extra));
  }
  assertEquals((await handler(post(null, "token-admin", "{nao e json"))).status, 400);
  assertEquals(tabelas.fiscal_config.length, 0);
});

Deno.test("admin, primeira vez: insere a matriz com user_id do token, homologação e ativo=false", async () => {
  const { handler, tabelas } = montar();
  const r = await handler(post(CORPO, "token-admin"));
  assertEquals(r.status, 200);
  const { config } = await r.json();
  assertEquals(tabelas.fiscal_config.length, 1);
  assertEquals(config, tabelas.fiscal_config[0]);
  assertEquals({ user_id: config.user_id, empresa_id: config.empresa_id, ambiente: config.ambiente, ativo: config.ativo, cnae: config.cnae },
    { user_id: ADMIN, empresa_id: null, ambiente: "homologacao", ativo: false, cnae: "9511800" });
});

Deno.test("linha existente em produção/ativa: salvar NÃO mexe em ambiente, ativo nem spedy_company_id, sem duplicar", async () => {
  const { handler, tabelas } = montar({
    fiscal_config: [
      { id: "cfg-matriz", user_id: ADMIN, empresa_id: null, ambiente: "producao", ativo: true, spedy_company_id: "titular-prod-1", cnae: "1111111", serie_nfe: "9" },
      { id: "cfg-filial", user_id: ADMIN, empresa_id: "filial-1", ambiente: "producao", ativo: true },
      { id: "cfg-outro", user_id: OUTRO, empresa_id: null, ambiente: "producao", ativo: true },
    ],
  });
  const r = await handler(post({ cnae: "9511800" }, "token-admin"));
  assertEquals(r.status, 200);
  const { config } = await r.json();
  assertEquals(config.id, "cfg-matriz");
  assertEquals(
    [config.ambiente, config.ativo, config.spedy_company_id, config.cnae, config.serie_nfe],
    ["producao", true, "titular-prod-1", "9511800", "9"],
  );
  // Corpo completo também não toca nos três.
  assertEquals((await handler(post(CORPO, "token-admin"))).status, 200);
  const matriz = tabelas.fiscal_config.find((l) => l.id === "cfg-matriz")!;
  assertEquals([matriz.ambiente, matriz.ativo, matriz.spedy_company_id], ["producao", true, "titular-prod-1"]);
  // Filial e outro usuário intactos.
  assertEquals(tabelas.fiscal_config.find((l) => l.id === "cfg-filial")!.ambiente, "producao");
  assertEquals(tabelas.fiscal_config.find((l) => l.id === "cfg-outro")!.ativo, true);
  assertEquals(tabelas.fiscal_config.length, 3);
});

Deno.test("UPDATE leva só os campos validados (nada de ambiente/ativo/spedy_company_id no SET)", async () => {
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [{ id: "cfg-matriz", user_id: ADMIN, empresa_id: null, ambiente: "homologacao", ativo: false, spedy_company_id: "emp-1" }],
  };
  const base = bancoFake(tabelas);
  const updates: Linha[] = [];
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      const original = b.update;
      b.update = (p: Linha) => (updates.push(p), original(p));
      return b;
    },
  };
  const { handler } = montar(tabelas, { db });
  assertEquals((await handler(post(CORPO, "token-admin"))).status, 200);
  assertEquals(updates.length, 1);
  for (const proibido of ["ambiente", "ativo", "spedy_company_id", "user_id", "empresa_id", "id"]) {
    assertEquals(proibido in updates[0], false, proibido);
  }
  assertEquals(tabelas.fiscal_config[0].spedy_company_id, "emp-1");
});

Deno.test("linha existente em homologação continua homologação/ativo=false", async () => {
  const { handler, tabelas } = montar({
    fiscal_config: [{ id: "cfg-matriz", user_id: ADMIN, empresa_id: null, ambiente: "homologacao", ativo: false, spedy_company_id: null }],
  });
  assertEquals((await handler(post(CORPO, "token-admin"))).status, 200);
  assertEquals([tabelas.fiscal_config[0].ambiente, tabelas.fiscal_config[0].ativo, tabelas.fiscal_config[0].spedy_company_id], ["homologacao", false, null]);
});

Deno.test("campo vazio vira null na gravação", async () => {
  const { handler, tabelas } = montar({ fiscal_config: [{ id: "cfg-matriz", user_id: ADMIN, empresa_id: null, cnae: "9511800", ambiente: "homologacao", ativo: false }] });
  assertEquals((await handler(post({ cnae: "  " }, "token-admin"))).status, 200);
  assertEquals(tabelas.fiscal_config[0].cnae, null);
});

Deno.test("corrida (duas abas): insert barrado pelo índice único vira update da linha que entrou", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [] };
  const base = bancoFake(tabelas);
  const db = {
    from: (t: string) => {
      const b = base.from(t);
      const insertOriginal = b.insert;
      b.insert = (p: Linha) => {
        // A outra aba gravou entre a leitura e o insert.
        tabelas.fiscal_config.push({ id: "cfg-outra-aba", user_id: ADMIN, empresa_id: null, ambiente: "homologacao", ativo: false });
        insertOriginal(p);
        return { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "23505", message: "duplicate key" } }).then(ok) };
      };
      return b;
    },
  };
  const { handler } = montar(tabelas, { db });
  const r = await handler(post({ cnae: "9511800" }, "token-admin"));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).config.id, "cfg-outra-aba");
  assertEquals(tabelas.fiscal_config.filter((l) => l.user_id === ADMIN && l.empresa_id === null).length, 1);
});

Deno.test("erro do banco: 500 com mensagem genérica (sem detalhe interno)", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_config: [] };
  const { handler } = montar(tabelas, { db: bancoFake(tabelas, (_t, op) => (op === "insert" ? "falha simulada" : null)) });
  const r = await handler(post(CORPO, "token-admin"));
  assertEquals(r.status, 500);
  assertEquals(await r.json(), { error: "Não foi possível salvar a configuração fiscal." });
});

Deno.test("OPTIONS responde CORS; GET é 405", async () => {
  const { handler } = montar();
  const opt = await handler(new Request("http://local/x", { method: "OPTIONS" }));
  assertEquals([opt.status, opt.headers.get("Access-Control-Allow-Origin")], [200, "*"]);
  assertEquals((await handler(new Request("http://local/x", { method: "GET" }))).status, 405);
});

Deno.test("dono em PRODUÇÃO: só alíquota e atividade do Simples; um campo a mais recusa tudo; os outros dados ficam intactos", async () => {
  const linha = () => ({
    id: "cfg-dono", user_id: DONO_LIBERADO, empresa_id: null, ambiente: "producao", ativo: true, spedy_company_id: "emp-1", regime_tributario: "simples_nacional",
    cnae: "9511800", codigo_ibge_municipio: "3503307", nfse_codigo_tributacao_nacional: "140201", nfse_aliquota_simples: 6, nfse_revisado_contador: true, nfse_atividade_simples: null,
  });
  const tabelas: Record<string, Linha[]> = { fiscal_config: [linha()] };
  const { handler } = montar(tabelas);
  for (const corpo of [{}, { cnae: "1111111" }, { nfse_aliquota_simples: "7", cnae: "1111111" }, { nfse_revisado_contador: false }, { nfse_codigo_tributacao_nacional: "010701" }, { serie_nfse: "2" }, CORPO]) {
    const r = await handler(post(corpo, "token-dono"));
    assertEquals([r.status, (await r.json()).motivo], [403, "producao_manual"], JSON.stringify(corpo));
    assertEquals(tabelas.fiscal_config, [linha()]);
  }
  const r = await handler(post({ nfse_aliquota_simples: "7,5", nfse_atividade_simples: null }, "token-dono"));
  assertEquals(r.status, 200);
  assertEquals(tabelas.fiscal_config, [{ ...linha(), nfse_aliquota_simples: "7.5" }] as Linha[]);
  // Fiscal 9: a escolha do PDV é da loja, também em produção.
  assertEquals((await handler(post({ pdv_ao_fechar: "emitir" }, "token-dono"))).status, 200);
  assertEquals(tabelas.fiscal_config, [{ ...linha(), nfse_aliquota_simples: "7.5", pdv_ao_fechar: "emitir" }] as Linha[]);
});
