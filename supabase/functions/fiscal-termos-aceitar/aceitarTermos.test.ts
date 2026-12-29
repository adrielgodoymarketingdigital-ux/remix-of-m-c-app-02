// deno test --allow-env --allow-read supabase/functions/fiscal-termos-aceitar/
// Aceite dos termos fiscais (Parte D, D4) com banco falso que imita o UNIQUE
// (user_id, versao, hash_sha256) de fiscal_aceites.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { bancoFake } from "../_shared/testes/bancoFake.ts";
import { ADMIN, DONO_LIBERADO, LOJISTA, postJson, STATUS_DONO, TOKENS } from "../_shared/testes/fiscalFake.ts";
import { aceiteVale, hashTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "../_shared/fiscal/termosFiscais.ts";
import { criarHandler, type Dependencias, LIMITE_USER_AGENT, MSG_TERMOS } from "./aceitarTermos.ts";

type Linha = Record<string, unknown>;

/** bancoFake + UNIQUE de fiscal_aceites (23505) + aceito_em automático. */
function bancoAceites(tabelas: Record<string, Linha[]>) {
  const base = bancoFake(tabelas);
  let relogio = 0;
  return {
    from: (t: string) => {
      const b = base.from(t);
      if (t !== "fiscal_aceites") return b;
      const insert = b.insert;
      b.insert = (p: Linha) => {
        const repetido = (tabelas.fiscal_aceites ?? []).some((a) =>
          a.user_id === p.user_id && a.versao === p.versao && a.hash_sha256 === p.hash_sha256
        );
        if (repetido) {
          const erro = { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
          // deno-lint-ignore no-explicit-any
          const f: any = { select: () => f, maybeSingle: () => Promise.resolve(erro) };
          return f;
        }
        return insert({ ...p, aceito_em: `2026-12-28T12:00:0${relogio++}Z` });
      };
      return b;
    },
  };
}

function montar(extra: Partial<Dependencias> = {}) {
  const tabelas: Record<string, Linha[]> = { fiscal_aceites: [] };
  const logs: string[] = [];
  const deps: Dependencias = {
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => false,
    db: bancoAceites(tabelas),
    log: (p, d) => logs.push(`${p} ${JSON.stringify(d ?? {})}`),
    ...extra,
  };
  return { handler: criarHandler(deps), tabelas, logs };
}

const HASH = await hashTermos();
const corpoOk = () => ({ versao: VERSAO_TERMOS_FISCAIS, hash_sha256: HASH });

Deno.test("termos: versão 'v2-2027-01' e hash SHA-256 do texto (64 hex); mudar o texto muda o hash", async () => {
  assertEquals(VERSAO_TERMOS_FISCAIS, "v2-2027-01");
  assert(/^[0-9a-f]{64}$/.test(HASH));
  assert(TEXTO_TERMOS_FISCAIS.startsWith("TERMOS DE RESPONSABILIDADE FISCAL DO MECAPP\n\n1. "));
  // Título + 9 itens numerados, separados por uma linha em branco.
  const partes = TEXTO_TERMOS_FISCAIS.split("\n\n");
  assertEquals(partes.length, 10);
  // Fiscal 8: a nota de produtos está coberta.
  assert(/NFC-e e NF-e/.test(partes[9]) && /NCM, CFOP, CSOSN, origem, PIS\/COFINS/.test(partes[9]) && /CSC/.test(partes[9]) && /não é contabilidade/.test(partes[9]));
  partes.slice(1).forEach((p, i) => assert(p.startsWith(`${i + 1}. `), p));
  assert((await hashTermos(TEXTO_TERMOS_FISCAIS + " ")) !== HASH);
  // SHA-256 conhecido de "abc" (prova que é SHA-256 em UTF-8, igual ao navegador).
  assertEquals(await hashTermos("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

// SHA-256 do texto de "v1-rascunho" (publicado até 2026-12): quem aceitou aquele precisa aceitar o novo.
const HASH_RASCUNHO = "a5917f1d5fa8b3ec4b921645249e37f02842e7e0126579b9ead9e08c70f11b2d";

Deno.test("aceite do 'v1-rascunho' deixa de valer; o da versão atual vale; o hash mudou", async () => {
  const atual = { versao: VERSAO_TERMOS_FISCAIS, hash: HASH };
  assert(HASH !== HASH_RASCUNHO);
  assertEquals(aceiteVale({ versao: "v1-rascunho", hash_sha256: HASH_RASCUNHO }, atual), false);
  assertEquals(aceiteVale({ versao: "v1-rascunho", hash_sha256: HASH }, atual), false);
  assertEquals(aceiteVale({ versao: VERSAO_TERMOS_FISCAIS, hash_sha256: HASH_RASCUNHO }, atual), false);
  assertEquals(aceiteVale({ versao: VERSAO_TERMOS_FISCAIS, hash_sha256: HASH }, atual), true);

  // Na função: aceite antigo já gravado + tela antiga aberta = 409; aceitar o novo grava outra linha.
  const { handler, tabelas } = montar();
  tabelas.fiscal_aceites.push({ user_id: DONO_LIBERADO, versao: "v1-rascunho", hash_sha256: HASH_RASCUNHO });
  assertEquals((await handler(postJson("token-dono", { versao: "v1-rascunho", hash_sha256: HASH_RASCUNHO }))).status, 409);
  const r = await handler(postJson("token-dono", corpoOk()));
  assertEquals([r.status, (await r.json()).ja_aceito], [200, false]);
  assertEquals(tabelas.fiscal_aceites.map((a) => a.versao), ["v1-rascunho", VERSAO_TERMOS_FISCAIS]);
});

Deno.test("aceiteVale: só a mesma versão E o mesmo hash", () => {
  const atual = { versao: "v1", hash: "a".repeat(64) };
  assertEquals(aceiteVale({ versao: "v1", hash_sha256: "a".repeat(64) }, atual), true);
  assertEquals(aceiteVale({ versao: "v1", hash_sha256: "b".repeat(64) }, atual), false);
  assertEquals(aceiteVale({ versao: "v0", hash_sha256: "a".repeat(64) }, atual), false);
  assertEquals(aceiteVale(null, atual), false);
  assertEquals(aceiteVale(undefined, atual), false);
});

Deno.test("sem token 401; dono sem liberação 403; funcionário e gerente 403; nada gravado", async () => {
  const { handler, tabelas } = montar();
  assertEquals((await handler(postJson(undefined, corpoOk()))).status, 401);
  const nao = await handler(postJson("token-lojista", corpoOk()));
  assertEquals([nao.status, await nao.json()], [403, { error: "Acesso negado" }]);
  for (const t of ["token-funcionario", "token-gerente"]) {
    const r = await handler(postJson(t, corpoOk()));
    assertEquals(r.status, 403, t);
    assert(String((await r.json()).motivo).startsWith("so_dono_"), t);
  }
  assertEquals(tabelas.fiscal_aceites.length, 0);
});

Deno.test("secret de emergência: dono liberado recusado; admin aceita", async () => {
  const { handler, tabelas } = montar({ ativacaoDesligada: () => true });
  assertEquals((await handler(postJson("token-dono", corpoOk()))).status, 403);
  assertEquals((await handler(postJson("token-admin", corpoOk()))).status, 200);
  assertEquals(tabelas.fiscal_aceites.map((a) => a.user_id), [ADMIN]);
});

Deno.test("dono liberado aceita: grava user_id do TOKEN, versão e hash do servidor, user_agent truncado", async () => {
  const { handler, tabelas } = montar();
  const req = new Request("http://local/fiscal-termos-aceitar", {
    method: "POST",
    headers: { Authorization: "Bearer token-dono", "Content-Type": "application/json", "User-Agent": "x".repeat(900) },
    body: JSON.stringify({ ...corpoOk(), user_id: LOJISTA }),
  });
  const r = await handler(req);
  assertEquals(r.status, 200);
  const corpo = await r.json();
  assertEquals(corpo.ja_aceito, false);
  assertEquals(corpo.aceite.versao, VERSAO_TERMOS_FISCAIS);
  assertEquals(tabelas.fiscal_aceites.length, 1);
  const a = tabelas.fiscal_aceites[0];
  assertEquals([a.user_id, a.versao, a.hash_sha256], [DONO_LIBERADO, VERSAO_TERMOS_FISCAIS, HASH]);
  assertEquals(String(a.user_agent).length, LIMITE_USER_AGENT);
});

Deno.test("idempotente: aceitar de novo a mesma versão devolve o aceite original, sem segunda linha", async () => {
  const { handler, tabelas } = montar();
  const r1 = await (await handler(postJson("token-dono", corpoOk()))).json();
  const r2resp = await handler(postJson("token-dono", corpoOk()));
  assertEquals(r2resp.status, 200);
  const r2 = await r2resp.json();
  assertEquals(r2.ja_aceito, true);
  assertEquals(r2.aceite.aceito_em, r1.aceite.aceito_em);
  assertEquals(tabelas.fiscal_aceites.length, 1);
});

Deno.test("texto que a tela mostrou não é o atual (versão ou hash): 409 'leia de novo', nada gravado", async () => {
  const { handler, tabelas } = montar();
  for (const corpo of [{ versao: "v0", hash_sha256: HASH }, { versao: VERSAO_TERMOS_FISCAIS, hash_sha256: "0".repeat(64) }]) {
    const r = await handler(postJson("token-dono", corpo));
    const j = await r.json();
    assertEquals([r.status, j.error, j.motivo], [409, MSG_TERMOS.mudou, "termos_mudaram"]);
    assertEquals([j.versao, j.hash_sha256], [VERSAO_TERMOS_FISCAIS, HASH]);
  }
  for (const corpo of [{}, { versao: 1 }, null]) {
    assertEquals((await handler(postJson("token-dono", corpo))).status, 400);
  }
  assertEquals(tabelas.fiscal_aceites.length, 0);
});

Deno.test("texto novo (contador): quem aceitou a versão antiga precisa aceitar de novo (nova linha)", async () => {
  const { handler, tabelas } = montar();
  await handler(postJson("token-dono", corpoOk()));
  const novo = { versao: "v1", texto: "Texto final do contador." };
  const m2 = criarHandler({
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => false,
    db: bancoAceites(tabelas),
    termos: novo,
  });
  assertEquals((await m2(postJson("token-dono", corpoOk()))).status, 409);
  const r = await m2(postJson("token-dono", { versao: "v1", hash_sha256: await hashTermos(novo.texto) }));
  assertEquals([r.status, (await r.json()).ja_aceito], [200, false]);
  assertEquals(tabelas.fiscal_aceites.length, 2);
});

Deno.test("erro do banco ao gravar: 500 genérico", async () => {
  const tabelas: Record<string, Linha[]> = { fiscal_aceites: [] };
  const handler = criarHandler({
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => false,
    db: bancoFake(tabelas, (t, op) => (t === "fiscal_aceites" && op === "insert" ? "banco fora" : null)),
  });
  const r = await handler(postJson("token-dono", corpoOk()));
  assertEquals(r.status, 500);
  assert(!(await r.text()).includes("banco fora"));
});
