// Teste da migration D7 (RPCs do painel de liberação no admin) em PGlite.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/admin-d7-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, C, criarRunner, FUNC, GER, lerMigration } from "./baseFiscalPglite.mjs";

const D4 = "20261229120000_fiscal_termos_d4.sql";
const D6 = "20261229130000_fiscal_uso_d6.sql";
const D7 = "20261229140000_fiscal_admin_d7.sql";
const db = await bancoCom(D4, D6);
const { teste, como, recusa, fim } = criarRunner(db);
const adm = (sql, params = [], gravar = false) => como("authenticated", ADMIN, sql, params, gravar);

const estadoInicial = async () => ({
  global: (await db.query("SELECT ligada, limite_padrao_notas_mes FROM public.fiscal_liberacao_global")).rows,
  lojas: (await db.query("SELECT count(*)::int AS n FROM public.fiscal_lojas_liberadas")).rows[0].n,
});

await teste("migration aplica e é idempotente; NÃO liga a chave, NÃO libera loja, NÃO muda o padrão (50)", async () => {
  await db.exec(lerMigration(D7));
  await db.exec(lerMigration(D7));
  assert.deepEqual(await estadoInicial(), { global: [{ ligada: false, limite_padrao_notas_mes: 50 }], lojas: 0 });
  // Só um CHECK de tipo sobrou, com os 4 tipos.
  const cks = (await db.query(
    "SELECT conname FROM pg_constraint WHERE conrelid = 'public.fiscal_liberacao_eventos'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%tipo%'",
  )).rows;
  assert.deepEqual(cks, [{ conname: "fiscal_liberacao_eventos_tipo_d7" }]);
});

await teste("só admin: lojista, funcionário, gerente e anon recusados em TODAS as RPCs novas", async () => {
  const chamadas = [
    "SELECT * FROM public.fiscal_admin_estado()",
    "SELECT * FROM public.fiscal_admin_lojas()",
    "SELECT * FROM public.fiscal_admin_buscar_loja('maria')",
    "SELECT * FROM public.fiscal_admin_historico()",
    "SELECT * FROM public.fiscal_admin_uso_mes(NULL)",
    `SELECT public.fiscal_admin_definir_limite('${B}', 10)`,
    "SELECT public.fiscal_admin_definir_limite_padrao(10)",
  ];
  for (const sql of chamadas) {
    for (const uid of [A, FUNC, GER]) await recusa(como("authenticated", uid, sql), /Acesso negado|permission denied/);
    await recusa(como("anon", null, sql), /permission denied/);
    await recusa(como("authenticated", null, sql), /Acesso negado/); // SQL Editor/sem login
  }
  // As auxiliares não são chamáveis do navegador.
  await recusa(como("authenticated", ADMIN, "SELECT public.fiscal_exigir_admin()"), /permission denied/);
  await recusa(como("authenticated", ADMIN, `SELECT public.fiscal_nome_loja('${A}')`), /permission denied/);
  assert.deepEqual(await estadoInicial(), { global: [{ ligada: false, limite_padrao_notas_mes: 50 }], lojas: 0 });
});

await teste("estado: chave desligada, padrão 50; depois de ligar pela RPC mostra quem e quando", async () => {
  assert.deepEqual((await adm("SELECT ligada, limite_padrao FROM public.fiscal_admin_estado()")), [{ ligada: false, limite_padrao: 50 }]);
  const r = await adm(
    "SELECT public.fiscal_admin_definir_global(true); SELECT ligada, alterado_por_email, alterado_em IS NOT NULL AS tem FROM public.fiscal_admin_estado()",
  ).catch(() => null);
  // query() não aceita dois comandos: faz em dois passos, dentro de uma transação desfeita.
  assert.equal(r, null);
  await db.exec("BEGIN");
  await db.exec("SET LOCAL ROLE authenticated");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
  await db.query("SELECT public.fiscal_admin_definir_global(true)");
  const e = (await db.query("SELECT ligada, alterado_por_email FROM public.fiscal_admin_estado()")).rows;
  await db.exec("ROLLBACK");
  assert.deepEqual(e, [{ ligada: true, alterado_por_email: "adriel@mecapp.test" }]);
  assert.deepEqual(await estadoInicial(), { global: [{ ligada: false, limite_padrao_notas_mes: 50 }], lojas: 0 });
});

await teste("busca: mínimo 3 letras; por e-mail ou nome; devolve só user_id e nome_loja", async () => {
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('ma')"), []);
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja(NULL)"), []);
  const porNome = await adm("SELECT * FROM public.fiscal_admin_buscar_loja('  assistên ')");
  assert.deepEqual(porNome, [{ user_id: B, nome_loja: "Maria Assistência" }]);
  const porEmail = await adm("SELECT * FROM public.fiscal_admin_buscar_loja('LOJA.C@')");
  assert.deepEqual(porEmail, [{ user_id: C, nome_loja: null }]);
  // Nome da matriz, não da filial.
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('filial')"), [{ user_id: A, nome_loja: "João Celulares" }]);
  const cols = (await db.query("SELECT pg_get_function_result('public.fiscal_admin_buscar_loja(text)'::regprocedure) AS r")).rows[0].r;
  assert.equal(cols, "TABLE(user_id uuid, nome_loja text)");
});

await teste("busca: funcionário e gerente de filial não aparecem (nem pelo e-mail)", async () => {
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('funcionario@')"), []);
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('gerente@')"), []);
});

await teste("busca: % e _ são texto, não curinga", async () => {
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('%%%')"), []);
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('___')"), []);
  assert.deepEqual(await adm("SELECT * FROM public.fiscal_admin_buscar_loja('\\\\\\')"), []);
});

await teste("busca: no máximo 10 resultados (15 lojas com o mesmo nome)", async () => {
  await db.exec("BEGIN");
  for (let i = 0; i < 15; i++) {
    const id = `00000000-0000-0000-0000-0000000010${String(i).padStart(2, "0")}`;
    await db.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [id, `extra${i}@exemplo.test`]);
    await db.query("INSERT INTO public.configuracoes_loja (user_id, nome_loja) VALUES ($1, $2)", [id, `Loja Repetida ${i}`]);
  }
  await db.exec("SET LOCAL ROLE authenticated");
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [ADMIN]);
  const r = (await db.query("SELECT * FROM public.fiscal_admin_buscar_loja('repetida')")).rows;
  const porEmail = (await db.query("SELECT * FROM public.fiscal_admin_buscar_loja('@exemplo.test')")).rows;
  await db.exec("ROLLBACK");
  assert.equal(r.length, 10);
  assert.equal(porEmail.length, 10);
});

await teste("definir_limite: loja nova entra NÃO liberada; NULL volta ao padrão; faixa conferida; usuário inexistente recusado", async () => {
  assert.equal((await adm(`SELECT public.fiscal_admin_definir_limite('${B}', 10) AS n`, [], true))[0].n, 10);
  let l = (await db.query("SELECT liberada, limite_notas_mes FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [B])).rows;
  assert.deepEqual(l, [{ liberada: false, limite_notas_mes: 10 }]);
  const acesso = (await como("service_role", null, `SELECT public.fiscal_acesso_dono('${B}') AS a`))[0].a;
  assert.equal(acesso, "nao_liberado");
  assert.equal((await como("service_role", null, `SELECT public.fiscal_limite_da_loja('${B}') AS n`))[0].n, 10);
  await adm(`SELECT public.fiscal_admin_definir_limite('${B}', NULL)`, [], true);
  assert.equal((await como("service_role", null, `SELECT public.fiscal_limite_da_loja('${B}') AS n`))[0].n, 50);
  await recusa(adm(`SELECT public.fiscal_admin_definir_limite('${B}', -1)`), /intervalo/);
  await recusa(adm(`SELECT public.fiscal_admin_definir_limite('${B}', 100001)`), /intervalo/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite('00000000-0000-0000-0000-000000009999', 5)"), /não encontrado/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite(NULL, 5)"), /Informe/);
  // Liberar depois mantém o limite e a observação.
  await adm(`SELECT public.fiscal_admin_definir_limite('${B}', 7)`, [], true);
  await adm(`SELECT public.fiscal_admin_liberar_loja('${B}', true, 'piloto')`, [], true);
  l = (await db.query("SELECT liberada, limite_notas_mes, observacao FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [B])).rows;
  assert.deepEqual(l, [{ liberada: true, limite_notas_mes: 7, observacao: "piloto" }]);
});

await teste("definir_limite_padrao: muda o padrão sem mexer em quem ligou a chave; faixa conferida", async () => {
  const antes = (await db.query("SELECT ligada, alterado_por, alterado_em FROM public.fiscal_liberacao_global")).rows[0];
  await adm("SELECT public.fiscal_admin_definir_limite_padrao(30)", [], true);
  const depois = (await db.query("SELECT ligada, alterado_por, alterado_em, limite_padrao_notas_mes FROM public.fiscal_liberacao_global")).rows[0];
  assert.deepEqual({ ...depois, limite_padrao_notas_mes: undefined }, { ...antes, limite_padrao_notas_mes: undefined });
  assert.equal(depois.limite_padrao_notas_mes, 30);
  assert.equal((await como("service_role", null, `SELECT public.fiscal_limite_da_loja('${A}') AS n`))[0].n, 30);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite_padrao(NULL)"), /intervalo/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite_padrao(-5)"), /intervalo/);
  await adm("SELECT public.fiscal_admin_definir_limite_padrao(50)", [], true);
});

await teste("histórico: registra limites (padrão e loja) com quem fez; últimos 20, do mais novo ao mais velho", async () => {
  const h = await adm("SELECT tipo, loja_id, nome_loja, ligada, limite, observacao, feito_por_email FROM public.fiscal_admin_historico()");
  assert.deepEqual(h.slice(0, 7), [
    { tipo: "limite_padrao", loja_id: null, nome_loja: null, ligada: false, limite: 50, observacao: null, feito_por_email: "adriel@mecapp.test" },
    { tipo: "limite_padrao", loja_id: null, nome_loja: null, ligada: false, limite: 30, observacao: null, feito_por_email: "adriel@mecapp.test" },
    { tipo: "loja", loja_id: B, nome_loja: "Maria Assistência", ligada: true, limite: null, observacao: "piloto", feito_por_email: "adriel@mecapp.test" },
    { tipo: "limite_loja", loja_id: B, nome_loja: "Maria Assistência", ligada: false, limite: 7, observacao: null, feito_por_email: "adriel@mecapp.test" },
    { tipo: "limite_loja", loja_id: B, nome_loja: "Maria Assistência", ligada: false, limite: null, observacao: null, feito_por_email: "adriel@mecapp.test" },
    { tipo: "limite_loja", loja_id: B, nome_loja: "Maria Assistência", ligada: false, limite: 10, observacao: null, feito_por_email: "adriel@mecapp.test" },
    { tipo: "loja", loja_id: B, nome_loja: "Maria Assistência", ligada: false, limite: null, observacao: null, feito_por_email: "adriel@mecapp.test" },
  ]);
  for (let i = 0; i < 25; i++) await adm(`SELECT public.fiscal_admin_liberar_loja('${C}', ${i % 2 === 0}, NULL)`, [], true);
  const h2 = await adm("SELECT id FROM public.fiscal_admin_historico()");
  assert.equal(h2.length, 20);
  const ids = h2.map((x) => Number(x.id));
  assert.deepEqual(ids, [...ids].sort((a, b) => b - a));
  await adm(`SELECT public.fiscal_admin_liberar_loja('${C}', false, NULL)`, [], true);
});

await teste("caminho de emergência (SQL direto, sem auth.uid) continua indo para o histórico, inclusive limite", async () => {
  const n0 = (await db.query("SELECT count(*)::int AS n FROM public.fiscal_liberacao_eventos")).rows[0].n;
  await db.exec(`UPDATE public.fiscal_lojas_liberadas SET limite_notas_mes = 3, alterado_por = '${ADMIN}' WHERE user_id = '${B}'`);
  await db.exec(`UPDATE public.fiscal_lojas_liberadas SET liberada = false WHERE user_id = '${B}'`);
  const ev = (await db.query("SELECT tipo, limite, ligada, feito_por FROM public.fiscal_liberacao_eventos ORDER BY id DESC LIMIT 2")).rows;
  assert.deepEqual(ev, [
    { tipo: "loja", limite: null, ligada: false, feito_por: ADMIN },
    { tipo: "limite_loja", limite: 3, ligada: true, feito_por: ADMIN },
  ]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM public.fiscal_liberacao_eventos")).rows[0].n, n0 + 2);
});

await teste("lojas + uso do mês: lista da tabela com limite efetivo e notas de produção do mês (regra do D6)", async () => {
  const agora = new Date().toISOString();
  const ins = (uid, amb) => db.query("INSERT INTO public.notas_fiscais (user_id, tipo, ambiente, created_at) VALUES ($1, 'nfse', $2, $3)", [uid, amb, agora]);
  await ins(B, "producao"); await ins(B, "producao"); await ins(B, "homologacao");
  await ins(ADMIN, "producao");
  await db.query("INSERT INTO public.notas_fiscais (user_id, tipo, ambiente, created_at) VALUES ($1, 'nfse', 'producao', now() - interval '45 days')", [A]);
  const lojas = await adm("SELECT user_id, nome_loja, liberada, limite_notas_mes, limite_efetivo, usadas_mes FROM public.fiscal_admin_lojas() ORDER BY user_id");
  assert.deepEqual(lojas, [
    { user_id: B, nome_loja: "Maria Assistência", liberada: false, limite_notas_mes: 3, limite_efetivo: 3, usadas_mes: 2 },
    { user_id: C, nome_loja: null, liberada: false, limite_notas_mes: null, limite_efetivo: 50, usadas_mes: 0 },
  ]);
  const uso = await adm("SELECT user_id, nome_loja, usadas, limite FROM public.fiscal_admin_uso_mes(NULL)");
  const porId = { [ADMIN]: 0, [B]: 1, [C]: 2 };
  uso.sort((x, y) => porId[x.user_id] - porId[y.user_id]);
  assert.deepEqual(uso, [
    { user_id: ADMIN, nome_loja: "MecApp Matriz", usadas: 1, limite: 50 },
    { user_id: B, nome_loja: "Maria Assistência", usadas: 2, limite: 3 },
    { user_id: C, nome_loja: null, usadas: 0, limite: 50 },
  ]);
  const passado = await adm("SELECT user_id, usadas FROM public.fiscal_admin_uso_mes((date_trunc('month', now()) - interval '1 month')::date) WHERE usadas > 0");
  assert.deepEqual(passado.map((x) => x.user_id).includes(A), true);
});

await teste("nada do D7 deu SELECT direto ao lojista nas tabelas (RLS do D1 mantida)", async () => {
  assert.deepEqual(await como("authenticated", B, "SELECT * FROM public.fiscal_lojas_liberadas"), []);
  assert.deepEqual(await como("authenticated", B, "SELECT * FROM public.fiscal_liberacao_eventos"), []);
});

fim();
