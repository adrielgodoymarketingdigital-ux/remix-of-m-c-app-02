// Limite de dispositivos: fantasma na exclusão permanente (trigger em `dispositivos`).
// Prova num Postgres 17 LOCAL (PGlite, WebAssembly). Não toca produção.
// Dados 100% fictícios.
//
//   npm i --prefix <pasta> @electric-sql/pglite@0.3.16
//   PGLITE_DIR=<pasta> node scripts/limite-dispositivos-apagados/teste-pglite.mjs
//
// Réplica: a MESMA do teste do "Começar do zero" (scripts/zerar-produtos-pecas/
// teste-pglite.mjs: tabelas, FKs e dados fictícios, lidos daquele arquivo) + as
// migrations REAIS do recurso (etapas 1, 2, 3a, catálogo e produtos/peças =
// a zerar_meus_dados_executar que está em produção) + o que a produção tem e a
// réplica não: dispositivos.user_id → auth.users ON DELETE CASCADE, colunas
// obrigatórias de dispositivos, deleted_at, dispositivo_imeis.vendido.
// Por cima, a migration nova (20261201120000) e os blocos 3/4/rollback.
//
// O que é provado:
//  A. Exclusão avulsa: 31 min → 1 fantasma (data original, sem execução);
//     29 min → 0; 30 min exatos → 1; sem data → 1; lixeira (UPDATE) → 0;
//     limite (vivos + fantasmas) não cai; feito como `authenticated` (o
//     trigger grava apesar de a tabela de fantasmas ser só leitura p/ ele).
//  B. FKs: venda (NO ACTION) barra a exclusão e não sobra fantasma; troca
//     (SET NULL) NÃO barra no banco (por isso o app confere antes); IMEI cai junto.
//  C. "Começar do zero" REAL: cada aparelho conta UMA vez (inclusive o de
//     dentro da carência, como hoje); resultado e fantasmas IDÊNTICOS ao banco
//     sem o trigger; a transação do zerar não contamina outra transação nem
//     outro lojista.
//  D. Apagar a conta (DELETE auth.users, CASCADE) funciona sem erro e sem
//     sobra; caminho do admin-delete-user (apaga aparelhos e depois o login).
//  E. O trigger nunca derruba a exclusão: INSERT do fantasma forçado a falhar
//     → aviso (WARNING) e o aparelho é apagado.
//  F. Segurança e idempotência: SECURITY DEFINER, search_path, sem EXECUTE
//     p/ anon/authenticated, migration roda 2× sem erro.
//  G. Bloco 3 (verificação) tudo ok; bloco 4 (teste com rollback) dá 7 de 7 e
//     não deixa nada gravado; recusa conta Microsolda; rollback de emergência
//     tira trigger e função.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

let falhas = 0;
let total = 0;
const ok = (cond, msg, extra) => {
  total++;
  if (cond) console.log("  ✓", msg);
  else { falhas++; console.log("  ✗", msg, extra === undefined ? "" : JSON.stringify(extra)); }
};

// ---------------------------------------------------------------------------
// Réplica do teste do "Começar do zero" (lida do arquivo, para não divergir)
// ---------------------------------------------------------------------------
const fonteZerar = ler("scripts/zerar-produtos-pecas/teste-pglite.mjs");
const ini = fonteZerar.indexOf("const BASE = `");
const fim = fonteZerar.indexOf("// Foto de estado");
if (ini < 0 || fim < 0) throw new Error("não achei a réplica em scripts/zerar-produtos-pecas/teste-pglite.mjs");
const { BASE, uid, seed, OUTROS } = new Function(`${fonteZerar.slice(ini, fim)}; return { BASE, uid, id, url, seed, OUTROS };`)();

const ARQ = {
  etapa1: "supabase/migrations/20261027120000_zerar_meus_dados_etapa1.sql",
  etapa2: "supabase/migrations/20261028120000_zerar_dados_storage_etapa2.sql",
  etapa3a: "supabase/migrations/20261029120000_zerar_cota_registros_apagados_etapa3a.sql",
  catalogo: "supabase/migrations/20261102120000_configuracao_estoque_baixo.sql",
  produtosPecas: "supabase/migrations/20261124120000_zerar_produtos_pecas.sql",
  mig: "supabase/migrations/20261201120000_limite_dispositivos_fantasma_exclusao.sql",
  verificar: "scripts/limite-dispositivos-apagados/bloco-3-verificar.sql",
  teste: "scripts/limite-dispositivos-apagados/bloco-4-teste-rollback.sql",
  rollback: "scripts/limite-dispositivos-apagados/rollback-emergencia.sql",
};
function catalogoDaProducao() {
  const f = ler(ARQ.catalogo);
  const a = f.indexOf("CREATE OR REPLACE FUNCTION public._zerar_catalogo()");
  const b = f.indexOf("$$;", a) + 3;
  return f.slice(a, b) + "\nREVOKE ALL ON FUNCTION public._zerar_catalogo() FROM PUBLIC, anon, authenticated;\n";
}

// O que a produção tem e a réplica do zerar não precisava (conferido no catálogo vivo em 2026-12-01).
const COMO_PRODUCAO = `
ALTER TABLE public.dispositivos
  ADD COLUMN tipo text NOT NULL DEFAULT 'Celular', ADD COLUMN marca text NOT NULL DEFAULT 'Marca',
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT dispositivos_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users (id) ON DELETE CASCADE;
ALTER TABLE public.dispositivos ALTER COLUMN tipo DROP DEFAULT, ALTER COLUMN marca DROP DEFAULT,
  ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.dispositivo_imeis ADD COLUMN vendido boolean NOT NULL DEFAULT false;
CREATE TABLE public.configuracoes_loja (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, nome_loja text);
ALTER TABLE public.empresas ADD COLUMN nome text;
`;

async function banco({ comTrigger = true } = {}) {
  const db = new PGlite();
  await db.exec(BASE);
  await db.exec(ler(ARQ.etapa1));
  await db.exec(ler(ARQ.etapa2));
  await db.exec(ler(ARQ.etapa3a));
  await db.exec(catalogoDaProducao());
  await db.exec(ler(ARQ.produtosPecas));
  await db.exec(seed(1) + seed(2) + OUTROS);
  await db.exec(COMO_PRODUCAO);
  if (comTrigger) await db.exec(ler(ARQ.mig));
  return db;
}

async function como(db, u, fn, papel = "authenticated") {
  const claims = JSON.stringify({ sub: uid(u), role: papel, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 60 }] });
  await db.query("SELECT set_config('request.jwt.claims', $1, false)", [claims]);
  await db.exec(`SET ROLE ${papel}`);
  try { return await fn(); } finally { await db.exec("RESET ROLE"); await db.query("SELECT set_config('request.jwt.claims', '', false)"); }
}
const um = async (db, sql, p = []) => (await db.query(sql, p)).rows[0];
const n = async (db, sql, p = []) => Number(Object.values(await um(db, sql, p))[0]);
const fantasmas = (db, u) => n(db, "SELECT count(*) FROM public.cota_registros_apagados WHERE user_id = $1 AND tipo = 'dispositivo'", [uid(u)]);
const limite = async (db, u) => (await n(db, "SELECT count(*) FROM public.dispositivos WHERE user_id = $1", [uid(u)])) + (await fantasmas(db, u));
let seq = 0;
const novoId = (u) => `0000000${u}-0000-4000-8000-${String(900000 + ++seq).padStart(12, "0")}`;
async function aparelho(db, u, idade /* SQL interval ou null */) {
  const id = novoId(u);
  await db.query(
    `INSERT INTO public.dispositivos (id, user_id, tipo, marca, modelo, created_at)
     VALUES ($1, $2, 'Celular', 'Teste', 'Fictício', ${idade === null ? "NULL" : `now() - interval '${idade}'`})`,
    [id, uid(u)],
  );
  return id;
}
async function erroDe(fn) {
  try { await fn(); return null; } catch (e) { return e.code ?? String(e.message); }
}

// ---------------------------------------------------------------------------
console.log("A. exclusão avulsa");
{
  const db = await banco();
  const antes = await limite(db, 1);
  const f0 = await fantasmas(db, 1);

  const a31 = await aparelho(db, 1, "31 minutes");
  const criado31 = (await um(db, "SELECT created_at FROM public.dispositivos WHERE id = $1", [a31])).created_at;
  await como(db, 1, () => db.query("DELETE FROM public.dispositivos WHERE id = $1", [a31]));
  const g = await um(db, "SELECT user_id, tipo, criado_em, execucao_id FROM public.cota_registros_apagados WHERE user_id = $1 ORDER BY apagado_em DESC LIMIT 1", [uid(1)]);
  ok((await fantasmas(db, 1)) === f0 + 1, "31 min: 1 fantasma (apagado como authenticated)");
  ok(g && g.criado_em.getTime() === criado31.getTime() && g.execucao_id === null && g.tipo === "dispositivo", "fantasma com a data ORIGINAL, sem execução, tipo dispositivo", g);

  const a29 = await aparelho(db, 1, "29 minutes");
  await como(db, 1, () => db.query("DELETE FROM public.dispositivos WHERE id = $1", [a29]));
  ok((await fantasmas(db, 1)) === f0 + 1, "29 min: nenhum fantasma (carência)");

  // 30 min exatos: o trigger compara created_at > now() - 30 min no mesmo now() da transação.
  await db.exec("BEGIN");
  const a30 = novoId(1);
  await db.query("INSERT INTO public.dispositivos (id, user_id, tipo, marca, modelo, created_at) VALUES ($1, $2, 'Celular', 'T', 'F', now() - interval '30 minutes')", [a30, uid(1)]);
  await db.query("DELETE FROM public.dispositivos WHERE id = $1", [a30]);
  await db.exec("COMMIT");
  ok((await fantasmas(db, 1)) === f0 + 2, "30 min exatos: conta (fim da carência)");

  const semData = await aparelho(db, 1, null);
  await db.query("DELETE FROM public.dispositivos WHERE id = $1", [semData]);
  ok((await fantasmas(db, 1)) === f0 + 3, "sem created_at: conta (como o aparelho vivo sem data)");

  const lix = await aparelho(db, 1, "2 hours");
  await como(db, 1, () => db.query("UPDATE public.dispositivos SET deleted_at = now() WHERE id = $1", [lix]));
  ok((await fantasmas(db, 1)) === f0 + 3, "mover para a lixeira (UPDATE): nenhum fantasma");
  await como(db, 1, () => db.query("DELETE FROM public.dispositivos WHERE id = $1", [lix]));
  ok((await fantasmas(db, 1)) === f0 + 4, "excluir da lixeira: 1 fantasma");

  // 5 cadastrados e 5 apagados, 4 fora da carência: o limite subiu 4, nunca caiu.
  ok((await limite(db, 1)) === antes + 4, "limite (vivos + fantasmas) = antes + 4", { antes, depois: await limite(db, 1) });
  ok((await fantasmas(db, 2)) === 0, "outro lojista intocado");
  await db.close();
}

console.log("B. FKs para dispositivos");
{
  const db = await banco();
  const d = await aparelho(db, 1, "2 hours");
  await db.query("INSERT INTO public.vendas (id, user_id, tipo, dispositivo_id, total) VALUES ($1, $2, 'dispositivo', $3, 100)", [novoId(1), uid(1), d]);
  const f0 = await fantasmas(db, 1);
  const e = await erroDe(() => como(db, 1, () => db.query("DELETE FROM public.dispositivos WHERE id = $1", [d])));
  ok(e === "23503", "venda ligada: o banco barra (23503, o app traduz na mensagem)", e);
  ok((await fantasmas(db, 1)) === f0, "exclusão barrada não deixa fantasma");

  const t = await aparelho(db, 1, "2 hours");
  const troca = novoId(1);
  await db.query("INSERT INTO public.vendas_trocas (id, user_id, dispositivo_entrada_id) VALUES ($1, $2, $3)", [troca, uid(1), t]);
  const e2 = await erroDe(() => db.query("DELETE FROM public.dispositivos WHERE id = $1", [t]));
  const ligacao = await um(db, "SELECT dispositivo_entrada_id FROM public.vendas_trocas WHERE id = $1", [troca]);
  ok(e2 === null && ligacao.dispositivo_entrada_id === null, "troca: o banco NÃO barra e apaga a ligação (SET NULL) — por isso o app confere antes");

  const i = await aparelho(db, 1, "2 hours");
  await db.query("INSERT INTO public.dispositivo_imeis (id, imei, dispositivo_id, vendido) VALUES ($1, '359999999999999', $2, true)", [novoId(1), i]);
  await db.query("DELETE FROM public.dispositivos WHERE id = $1", [i]);
  ok((await n(db, "SELECT count(*) FROM public.dispositivo_imeis WHERE dispositivo_id = $1", [i])) === 0, "IMEI vendido: o banco apaga junto (CASCADE) — por isso o app confere antes");
  await db.close();
}

console.log("C. Começar do zero REAL (zerar_meus_dados_executar em vigor)");
{
  const rodar = async (comTrigger) => {
    const db = await banco({ comTrigger });
    // + 1 aparelho antigo, 1 dentro da carência (o zerar conta os dois, como hoje) e 1 na lixeira
    await aparelho(db, 1, "40 days");
    await aparelho(db, 1, "5 minutes");
    const lix = await aparelho(db, 1, "3 days");
    await db.query("UPDATE public.dispositivos SET deleted_at = now() WHERE id = $1", [lix]);
    const vivos = await n(db, "SELECT count(*) FROM public.dispositivos WHERE user_id = $1", [uid(1)]);
    const p = await como(db, 1, async () => (await db.query("SELECT public.zerar_meus_dados_previa($1::text[]) AS j", [["estoque"]])).rows[0].j);
    const r = await como(db, 1, async () => (await db.query("SELECT public.zerar_meus_dados_executar($1::text[], 'APAGAR', $2) AS j", [["estoque"], p.impressao])).rows[0].j);
    // Data relativa ao agora vira idade arredondada (os dois bancos rodam em momentos diferentes).
    const linhas = (await db.query(`SELECT tipo, CASE WHEN criado_em > now() - interval '60 days' THEN 'há ' || round(extract(epoch FROM now() - criado_em) / 3600) || ' h' ELSE criado_em::text END AS criado,
        (execucao_id IS NOT NULL) AS com_exec FROM public.cota_registros_apagados WHERE user_id = $1 ORDER BY 1, 2`, [uid(1)])).rows;
    return { db, vivos, r, linhas };
  };
  const sem = await rodar(false);
  const com = await rodar(true);
  const { execucao_id: _a, ...rSem } = sem.r;
  const { execucao_id: _b, ...rCom } = com.r;
  ok(com.vivos === 4 && com.r.fantasmas_cota.dispositivo === 4, "o zerar gravou 1 fantasma por aparelho (4, inclusive o de 5 min e o da lixeira)", com.r.fantasmas_cota);
  ok((await fantasmas(com.db, 1)) === 4, "com o trigger: 4 fantasmas de aparelho, nenhum em dobro");
  ok(com.linhas.filter((l) => l.tipo === "dispositivo").every((l) => l.com_exec), "todos os fantasmas de aparelho são da execução (nenhum do trigger)");
  ok(JSON.stringify(rSem) === JSON.stringify(rCom), "resultado do zerar IDÊNTICO com e sem o trigger", { rSem, rCom });
  ok(JSON.stringify(sem.linhas) === JSON.stringify(com.linhas), "fantasmas IDÊNTICOS com e sem o trigger (tipo + data)", { sem: sem.linhas, com: com.linhas });
  ok((await n(com.db, "SELECT count(*) FROM public.dispositivos WHERE user_id = $1", [uid(1)])) === 0, "aparelhos apagados");

  // Depois do zerar, outra transação volta a gravar normalmente.
  const depois = await aparelho(com.db, 1, "2 hours");
  await com.db.query("DELETE FROM public.dispositivos WHERE id = $1", [depois]);
  ok((await fantasmas(com.db, 1)) === 5, "transação seguinte: exclusão avulsa volta a gerar fantasma");

  // Execução de U1 na transação não afeta U2.
  const d2 = await aparelho(com.db, 2, "2 hours");
  await com.db.exec("BEGIN");
  await com.db.query("INSERT INTO public.zerar_dados_execucoes (user_id, categorias_pedidas, categorias_efetivas) VALUES ($1, '{estoque}', '{estoque}')", [uid(1)]);
  await com.db.query("DELETE FROM public.dispositivos WHERE id = $1", [d2]);
  await com.db.exec("ROLLBACK");
  await com.db.exec("BEGIN");
  await com.db.query("INSERT INTO public.zerar_dados_execucoes (user_id, categorias_pedidas, categorias_efetivas) VALUES ($1, '{estoque}', '{estoque}')", [uid(1)]);
  await com.db.query("DELETE FROM public.dispositivos WHERE id = $1", [d2]);
  const fU2 = await n(com.db, "SELECT count(*) FROM public.cota_registros_apagados WHERE user_id = $1 AND apagado_em = now()", [uid(2)]);
  await com.db.exec("ROLLBACK");
  ok(fU2 === 1, "execução do zerar de U1 na transação não impede o fantasma de U2");

  const md5 = await um(com.db, "SELECT md5(pg_get_functiondef('public.zerar_meus_dados_executar(text[],text,text)'::regprocedure)) h");
  console.log(`  ℹ md5 da zerar_meus_dados_executar na réplica: ${md5.h} (produção em 2026-12-01: b3af64b131e9bf4d81db46069bdb0200)`);
  await sem.db.close();
  await com.db.close();
}

console.log("D. apagar a conta");
{
  const db = await banco();
  const U5 = "00000005-0000-0000-0000-000000000000";
  await db.query("INSERT INTO auth.users VALUES ($1, 'conta5@teste.local')", [U5]);
  for (const idade of ["90 days", "2 hours", "1 minute"]) {
    await db.query(`INSERT INTO public.dispositivos (id, user_id, tipo, marca, modelo, created_at) VALUES ($1, $2, 'Celular', 'T', 'F', now() - interval '${idade}')`, [novoId(5), U5]);
  }
  await db.query("INSERT INTO public.cota_registros_apagados (user_id, tipo, criado_em) VALUES ($1, 'dispositivo', now() - interval '1 year')", [U5]);
  const e = await erroDe(() => db.query("DELETE FROM auth.users WHERE id = $1", [U5]));
  ok(e === null, "DELETE auth.users com aparelhos (CASCADE) não dá erro", e);
  ok((await n(db, "SELECT count(*) FROM public.cota_registros_apagados WHERE user_id = $1", [U5])) === 0, "nenhum fantasma sobra da conta apagada");
  ok((await n(db, "SELECT count(*) FROM public.dispositivos WHERE user_id = $1", [U5])) === 0, "aparelhos da conta apagados");

  // admin-delete-user: apaga os aparelhos (service_role) com o login ainda vivo, depois o login.
  const U6 = "00000006-0000-0000-0000-000000000000";
  await db.query("INSERT INTO auth.users VALUES ($1, 'conta6@teste.local')", [U6]);
  await db.query("INSERT INTO public.dispositivos (id, user_id, tipo, marca, modelo, created_at) VALUES ($1, $2, 'Celular', 'T', 'F', now() - interval '3 days')", [novoId(6), U6]);
  await db.exec("SET ROLE service_role");
  const e1 = await erroDe(() => db.query("DELETE FROM public.dispositivos WHERE user_id = $1", [U6]));
  await db.exec("RESET ROLE");
  const fantasmaAdmin = await n(db, "SELECT count(*) FROM public.cota_registros_apagados WHERE user_id = $1", [U6]);
  const e2 = await erroDe(() => db.query("DELETE FROM auth.users WHERE id = $1", [U6]));
  ok(e1 === null && fantasmaAdmin === 1 && e2 === null, "admin-delete-user: apaga aparelhos (1 fantasma) e depois o login, sem erro", { e1, fantasmaAdmin, e2 });
  ok((await n(db, "SELECT count(*) FROM public.cota_registros_apagados WHERE user_id = $1", [U6])) === 0, "o fantasma sai junto com o login (CASCADE)");
  await db.close();
}

console.log("E. o trigger nunca derruba a exclusão");
{
  const db = await banco();
  const avisos = [];
  const d = await aparelho(db, 1, "2 hours");
  await db.exec("BEGIN");
  // Força o INSERT do fantasma a falhar: CHECK que não aceita 'dispositivo'.
  await db.exec("ALTER TABLE public.cota_registros_apagados DROP CONSTRAINT cota_registros_apagados_tipo_check");
  await db.exec("ALTER TABLE public.cota_registros_apagados ADD CONSTRAINT cota_registros_apagados_tipo_check CHECK (tipo IN ('os'))");
  const e = await erroDe(() => db.query("DELETE FROM public.dispositivos WHERE id = $1", [d], { onNotice: (m) => avisos.push(m) }));
  const sobrou = await n(db, "SELECT count(*) FROM public.dispositivos WHERE id = $1", [d]);
  await db.exec("ROLLBACK");
  ok(e === null && sobrou === 0, "INSERT do fantasma falhou e o aparelho foi apagado mesmo assim", { e, sobrou });
  ok(avisos.some((a) => a.severity === "WARNING" && /fantasma não gravado/.test(a.message)), "deixou um WARNING explicando", avisos.map((a) => a.message));
  await db.close();
}

console.log("F. segurança e idempotência");
{
  const db = await banco();
  const f = await um(db, "SELECT prosecdef, proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') a, has_function_privilege('authenticated', p.oid, 'EXECUTE') b FROM pg_proc p WHERE oid = 'public.dispositivos_fantasma_cota()'::regprocedure");
  ok(f.prosecdef === true, "SECURITY DEFINER");
  ok(JSON.stringify(f.proconfig) === JSON.stringify(["search_path=public, pg_temp"]), "search_path fixo", f.proconfig);
  ok(f.a === false && f.b === false, "anon e authenticated sem EXECUTE");
  const e = await erroDe(() => db.exec(ler(ARQ.mig)));
  ok(e === null, "migration roda de novo sem erro (idempotente)", e);
  ok((await n(db, "SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.dispositivos'::regclass AND NOT tgisinternal")) === 1, "continua 1 trigger só");
  const e2 = await erroDe(() => como(db, 1, () => db.query("SELECT public.dispositivos_fantasma_cota()")));
  ok(e2 !== null, "lojista não chama a função direto", e2);
  const e3 = await erroDe(() => como(db, 1, () => db.query("INSERT INTO public.cota_registros_apagados (user_id, tipo) VALUES ($1, 'dispositivo')", [uid(1)])));
  ok(e3 === "42501", "lojista continua sem gravar fantasma por fora", e3);
  await db.close();
}

console.log("G. blocos 3, 4 e rollback de emergência");
{
  const db = await banco();
  const v = (await db.query(ler(ARQ.verificar))).rows;
  ok(v.length === 12 && v.every((r) => r.ok === true), "bloco 3: 12 itens ok", v.filter((r) => r.ok !== true));

  const antes = await um(db, "SELECT (SELECT count(*) FROM public.dispositivos) d, (SELECT count(*) FROM public.cota_registros_apagados) c, (SELECT count(*) FROM public.zerar_dados_execucoes) z");
  const teste = ler(ARQ.teste).replace("COLOQUE_AQUI_O_EMAIL_DA_CONTA_MINHA_EMPRESA", "lojista1@teste.local");
  let msg = "";
  try { await db.exec(teste); } catch (e) { msg = e.message; }
  await db.exec("ROLLBACK").catch(() => {});
  console.log(`  ℹ ${msg}`);
  ok(/^RESULTADO: 7 de 7 OK/.test(msg), "bloco 4: 7 de 7 OK", msg);
  const depois = await um(db, "SELECT (SELECT count(*) FROM public.dispositivos) d, (SELECT count(*) FROM public.cota_registros_apagados) c, (SELECT count(*) FROM public.zerar_dados_execucoes) z");
  ok(JSON.stringify(antes) === JSON.stringify(depois), "bloco 4 não deixou nada gravado", { antes, depois });

  let msg2 = "";
  try { await db.exec(ler(ARQ.teste)); } catch (e) { msg2 = e.message; }
  await db.exec("ROLLBACK").catch(() => {});
  ok(/Conta não encontrada/.test(msg2), "bloco 4 sem trocar o e-mail: para e avisa", msg2);

  await db.query("INSERT INTO public.configuracoes_loja (user_id, nome_loja) VALUES ($1, 'Microsolda Brasil')", [uid(2)]);
  let msg3 = "";
  try { await db.exec(ler(ARQ.teste).replace("COLOQUE_AQUI_O_EMAIL_DA_CONTA_MINHA_EMPRESA", "lojista2@teste.local")); } catch (e) { msg3 = e.message; }
  await db.exec("ROLLBACK").catch(() => {});
  ok(/Recusado: conta da Microsolda/.test(msg3), "bloco 4 recusa a conta da Microsolda", msg3);

  // Teste com o trigger desligado falha (o bloco 4 pega o problema).
  await db.exec("ALTER TABLE public.dispositivos DISABLE TRIGGER trg_dispositivos_fantasma_cota");
  let msg4 = "";
  try { await db.exec(ler(ARQ.teste).replace("COLOQUE_AQUI_O_EMAIL_DA_CONTA_MINHA_EMPRESA", "lojista1@teste.local")); } catch (e) { msg4 = e.message; }
  await db.exec("ROLLBACK").catch(() => {});
  ok(/não está instalado\/ligado/.test(msg4), "bloco 4 percebe o trigger desligado", msg4);
  await db.exec("ALTER TABLE public.dispositivos ENABLE TRIGGER trg_dispositivos_fantasma_cota");

  await db.exec(ler(ARQ.rollback));
  ok((await n(db, "SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_dispositivos_fantasma_cota'")) === 0
    && (await n(db, "SELECT count(*) FROM pg_proc WHERE proname = 'dispositivos_fantasma_cota'")) === 0, "rollback: trigger e função saem");
  const d = await aparelho(db, 1, "2 hours");
  const f0 = await fantasmas(db, 1);
  await db.query("DELETE FROM public.dispositivos WHERE id = $1", [d]);
  ok((await fantasmas(db, 1)) === f0, "depois do rollback a exclusão volta ao comportamento antigo");
  await db.close();
}

console.log(`\n${total - falhas} de ${total} ok${falhas ? ` — ${falhas} FALHA(S)` : ""}`);
process.exit(falhas ? 1 : 0);
