// Teste da migration D3B (ativação da produção por loja) em PGlite.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/ativacao-d3b-pglite.mjs
// A concorrência é testada em Postgres real: ativacao-d3b-postgres.mjs.
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, C, criarRunner, FUNC, GER, lerMigration } from "./baseFiscalPglite.mjs";
import { CADASTRO, CFG, CFG_FILIAL_A, CNPJ, D3_BASE, D3_PAINEL, D3B_ATIVACAO, MIGRATIONS_ANTES, TABELAS_FISCAIS } from "./baseProducaoD3.mjs";

const db = await bancoCom(...MIGRATIONS_ANTES);
await db.exec(TABELAS_FISCAIS);
await db.exec(CADASTRO);
await db.exec(lerMigration(D3_BASE));
await db.exec(lerMigration(D3_PAINEL));
const { teste, como, recusa, fim } = criarRunner(db);
const adm = (sql, params = [], gravar = true) => como("authenticated", ADMIN, sql, params, gravar);
const srv = (sql, params = [], gravar = true) => como("service_role", null, sql, params, gravar);
const linhas = async (sql, params = []) => (await db.query(sql, params)).rows;
const V2 = "v2:producao:aXY=:Y2lmcmE=";
const iniciar = async (uid, cnpj = CNPJ[uid], cfg = CFG[uid]) => (await srv("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [uid, cfg, cnpj]))[0];
const bool = async (sql, p) => Object.values((await srv(sql, p))[0])[0];
const encerrar = (r) => bool("SELECT public.fiscal_producao_encerrar($1,$2)", [r.empresa_id, r.token]);
const decidir = (uid, d) => adm("SELECT public.fiscal_admin_definir_producao_loja($1,$2)", [uid, d]);
const estado = async (id) => (await linhas("SELECT estado FROM public.fiscal_empresas_producao WHERE id = $1", [id]))[0]?.estado;
const usadas = async () => (await srv("SELECT public.fiscal_vagas_usadas() AS n"))[0].n;
const vencerPrazo = () => db.query("UPDATE public.fiscal_empresas_producao SET tentativa_ate = now() - interval '1 second' WHERE tentativa_ate IS NOT NULL");
const daTitular = async () => ({
  config: await linhas("SELECT * FROM public.fiscal_config WHERE user_id = $1", [ADMIN]),
  segredo: await linhas("SELECT * FROM public.fiscal_segredos WHERE config_id = $1", [CFG[ADMIN]]),
  notas: await linhas("SELECT * FROM public.notas_fiscais WHERE user_id = $1 ORDER BY numero", [ADMIN]),
});
const RESTO = ["fiscal_config", "fiscal_segredos", "notas_fiscais", "fiscal_liberacao_eventos", "fiscal_liberacao_global"];
const retrato = async () => Object.fromEntries(await Promise.all(RESTO.map(async (t) => [t, await linhas(`SELECT * FROM public.${t} ORDER BY 1`)])));

await teste("regras do arquivo: BEGIN/COMMIT, sem DROP e sem DELETE", () => {
  const sql = lerMigration(D3B_ATIVACAO).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(sql, /^\s*BEGIN;/);
  assert.match(sql, /COMMIT;\s*$/);
  assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
});

await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
const titular = await daTitular();
const antes = await retrato();
await teste("aplica duas vezes; INERTE: nada muda e ninguém passa a poder ativar", async () => {
  await db.exec(lerMigration(D3B_ATIVACAO));
  await db.exec(lerMigration(D3B_ATIVACAO));
  assert.deepEqual(await retrato(), antes);
  assert.deepEqual(await linhas("SELECT liberada, producao_decisao, producao_cnpj FROM public.fiscal_lojas_liberadas"),
    [{ liberada: true, producao_decisao: "nao_decidida", producao_cnpj: null }]);
  for (const u of [A, B, C]) assert.equal((await iniciar(u)).resultado, "nao_liberada");
  assert.equal(await usadas(), 1);
  assert.equal((await linhas("SELECT count(*)::int AS n FROM public.fiscal_empresas_producao"))[0].n, 0);
});

await teste("permissões: funções do servidor fechadas para o navegador; v2 do painel só admin e sem segredo", async () => {
  const z = "00000000-0000-0000-0000-000000000099";
  for (const sql of [
    `SELECT public.fiscal_cnpj_da_matriz('${A}')`, `SELECT * FROM public.fiscal_producao_iniciar('${A}','${CFG[A]}','${CNPJ[A]}')`,
    `SELECT public.fiscal_producao_criacao_iniciada('${z}','${z}')`, `SELECT public.fiscal_producao_encerrar('${z}','${z}')`,
    `SELECT * FROM public.fiscal_reservar_vaga('${A}','${CFG[A]}','${CNPJ[A]}')`, `SELECT public.fiscal_ativar_empresa_producao('${z}','${z}')`,
  ]) {
    for (const [papel, uid] of [["anon", null], ["authenticated", A], ["authenticated", ADMIN]]) await recusa(como(papel, uid, sql), /permission denied/);
  }
  for (const sql of ["SELECT * FROM public.fiscal_admin_producao_lojas_v2()", `SELECT public.fiscal_admin_definir_producao_loja('${A}','liberada')`, `SELECT public.fiscal_admin_devolver_vaga('${z}','DEVOLVER')`]) {
    for (const uid of [A, FUNC, GER, null]) await recusa(como("authenticated", uid, sql), /Acesso negado/);
    await recusa(como("anon", null, sql), /permission denied/);
  }
  const [f] = await linhas("SELECT pg_get_function_result('public.fiscal_admin_producao_lojas_v2()'::regprocedure) AS r");
  assert.doesNotMatch(f.r, /chave|cifra|token|api_key|spedy|company/i);
  await recusa(srv("UPDATE public.fiscal_empresas_producao SET criacao_iniciada_em = NULL"), /permission denied/);
  await recusa(srv("UPDATE public.fiscal_empresas_producao SET tentativa_ate = NULL"), /permission denied/);
});

await teste("liberar CONGELA o CNPJ da matriz; sem CNPJ ou perfil em CPF, não libera", async () => {
  await decidir(A, "liberada");
  assert.deepEqual(await linhas("SELECT producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]), [{ producao_cnpj: CNPJ[A] }]);
  for (const ruim of ["cnpj = NULL", "cnpj = '123'", "cnpj = '77888999000181', tipo_documento = 'cpf'"]) {
    await db.exec(`UPDATE public.configuracoes_loja SET ${ruim} WHERE user_id = '${C}'`);
    await recusa(decidir(C, "liberada"), /CNPJ válido/);
  }
  assert.equal((await linhas("SELECT count(*)::int AS n FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [C]))[0].n, 0);
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '77888999000181', tipo_documento = 'cnpj' WHERE user_id = '${C}'`);
});

await teste("CNPJ trocado no cadastro ou no certificado: recusado, sem gastar vaga; liberar de novo congela o novo, com histórico", async () => {
  assert.equal((await iniciar(A, "12345678000195")).resultado, "cnpj_diferente");
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '22333444000181' WHERE user_id = '${A}' AND empresa_id IS NULL`);
  assert.equal((await iniciar(A)).resultado, "cnpj_diferente", "certificado antigo, cadastro novo");
  assert.equal((await iniciar(A, "22333444000181")).resultado, "cnpj_diferente", "cadastro novo, congelado antigo");
  assert.equal(await usadas(), 1);
  const [l] = await adm("SELECT cnpj_cadastro, cnpj_congelado FROM public.fiscal_admin_producao_lojas_v2()");
  assert.deepEqual(l, { cnpj_cadastro: "22333444000181", cnpj_congelado: CNPJ[A] });
  await decidir(A, "liberada");
  const h = await adm("SELECT assunto, detalhe FROM public.fiscal_admin_historico_v2()");
  assert.deepEqual(h.slice(0, 2), [{ assunto: "producao_loja", detalhe: "liberada" }, { assunto: "producao_loja", detalhe: "nao_decidida" }]);
  assert.equal((await linhas("SELECT producao_cnpj FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [A]))[0].producao_cnpj, "22333444000181");
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '11.222.333/0001-81' WHERE user_id = '${A}' AND empresa_id IS NULL`);
  await decidir(A, "liberada");
});

await teste("titular, config de outra loja e filial: recusadas", async () => {
  await recusa(srv("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [ADMIN, CFG[ADMIN], "99888777000181"]), /titular/);
  await recusa(srv("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [A, CFG[B], CNPJ[A]]), /não é da matriz/);
  await recusa(srv("SELECT * FROM public.fiscal_producao_iniciar($1,$2,$3)", [A, CFG_FILIAL_A, CNPJ[A]]), /não é da matriz/);
});

let r;
await teste("começar: uma por vez; queda ANTES de criar retoma a mesma vaga, com código novo (o antigo não vale mais)", async () => {
  r = await iniciar(A);
  assert.equal(r.resultado, "criar");
  assert.equal(await usadas(), 2);
  assert.equal((await iniciar(A)).resultado, "em_andamento");
  await vencerPrazo();
  const n = await iniciar(A);
  assert.equal(n.resultado, "criar");
  assert.equal(n.empresa_id, r.empresa_id);
  assert.notEqual(n.token, r.token);
  assert.equal(await usadas(), 2);
  assert.equal(await bool("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]), false, "código velho");
  assert.equal(await encerrar(r), false);
  r = n;
});

await teste("recusa certa devolve a vaga e a próxima começa do zero", async () => {
  assert.equal(await bool("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]), true);
  assert.equal(await bool("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]), false, "uma vez só");
  assert.equal(await bool("SELECT public.fiscal_devolver_vaga($1,$2,'validacao')", [r.empresa_id, r.token]), true);
  assert.equal(await usadas(), 1);
  const n = await iniciar(A);
  assert.equal(n.resultado, "criar");
  assert.notEqual(n.empresa_id, r.empresa_id);
  r = n;
});

await teste("queda DURANTE a criação vira incerta: o dono nunca repete; só o admin devolve, com histórico", async () => {
  await bool("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]);
  assert.equal((await iniciar(A)).resultado, "em_andamento");
  await recusa(adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER')", [r.empresa_id]), /em andamento/);
  await vencerPrazo();
  assert.equal((await iniciar(A)).resultado, "incerta");
  assert.equal((await iniciar(A)).resultado, "incerta");
  assert.equal(await estado(r.empresa_id), "incerta");
  assert.equal(await usadas(), 2, "a vaga fica presa");
  await recusa(adm("SELECT public.fiscal_admin_devolver_vaga($1,'devolver')", [r.empresa_id]), /DEVOLVER/);
  assert.equal((await adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER') AS r", [r.empresa_id]))[0].r, true);
  assert.equal(await usadas(), 1);
  const [e] = await adm("SELECT tipo, assunto, loja_id, detalhe, feito_por_email FROM public.fiscal_admin_historico_v2()");
  assert.deepEqual(e, { tipo: "loja", assunto: "producao_vagas", loja_id: A, detalhe: "vaga devolvida (estava incerta)", feito_por_email: "adriel@mecapp.test" });
  assert.equal((await adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER') AS r", [r.empresa_id]))[0].r, false, "não devolve duas vezes");
});

const certificado = (id) => srv("UPDATE public.fiscal_empresas_producao SET certificado_status='valido', certificado_validade='2090-01-01' WHERE id=$1", [id]);
const ativar = () => bool("SELECT public.fiscal_ativar_empresa_producao($1,$2)", [r.empresa_id, r.token]);
await teste("empresa salva: retoma em 'continuar'; ativar confere de novo liberação e CNPJ", async () => {
  r = await iniciar(A);
  await bool("SELECT public.fiscal_producao_criacao_iniciada($1,$2)", [r.empresa_id, r.token]);
  assert.equal(await bool("SELECT public.fiscal_gravar_empresa_producao($1,$2,'emp-a',$3)", [r.empresa_id, r.token, V2]), true);
  assert.equal(await encerrar(r), true);
  await decidir(A, "bloqueada");
  assert.equal((await iniciar(A)).resultado, "nao_liberada");
  await decidir(A, "liberada");
  r = await iniciar(A);
  assert.deepEqual([r.resultado, r.company_id], ["continuar", "emp-a"]);
  await recusa(ativar().then((v) => { if (!v) throw new Error("sem certificado"); }), /sem certificado/);
  await certificado(r.empresa_id);
  await decidir(A, "bloqueada");
  assert.equal(await ativar(), false, "bloqueada no meio");
  await decidir(A, "liberada");
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '22333444000181' WHERE user_id = '${A}' AND empresa_id IS NULL`);
  assert.equal(await ativar(), false, "CNPJ mudou no meio");
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '11222333000181' WHERE user_id = '${A}' AND empresa_id IS NULL`);
  assert.equal(await ativar(), true);
  assert.equal(await estado(r.empresa_id), "ativa");
  assert.equal((await linhas("SELECT ambiente FROM public.fiscal_config WHERE id = $1", [CFG[A]]))[0].ambiente, "producao");
  assert.equal((await adm("SELECT public.fiscal_admin_devolver_vaga($1,'DEVOLVER') AS r", [r.empresa_id]))[0].r, false, "ativa não volta");
});

await teste("renovar: loja ativa, mesmo bloqueada, só com o CNPJ congelado e sem gastar vaga", async () => {
  await encerrar(r);
  await decidir(A, "bloqueada");
  const n = usadas();
  assert.equal((await iniciar(A, "12345678000195")).resultado, "cnpj_diferente");
  const x = await iniciar(A);
  assert.deepEqual([x.resultado, x.company_id], ["renovar", "emp-a"]);
  assert.equal((await iniciar(A)).resultado, "em_andamento");
  await encerrar(x);
  assert.equal(await usadas(), await n);
});

await teste("mesmo CNPJ em outra loja e teto cheio: recusados; automática congela o CNPJ na reserva", async () => {
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '11222333000181' WHERE user_id = '${B}'`);
  await decidir(B, "liberada");
  assert.equal((await iniciar(B, CNPJ[A])).resultado, "cnpj_em_uso");
  await db.exec(`UPDATE public.configuracoes_loja SET cnpj = '44555666000181' WHERE user_id = '${B}'`);
  await decidir(B, "nao_decidida");
  await db.query("INSERT INTO public.notas_fiscais (user_id, tipo, ambiente, ambiente_emissor, status, emitida_em) VALUES ($1,'nfse','homologacao','development','autorizada',now())", [B]);
  assert.equal((await iniciar(B)).resultado, "nao_liberada", "automática desligada");
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')");
  await adm("SELECT public.fiscal_admin_definir_vagas(2, 1)");
  assert.equal((await iniciar(B)).resultado, "sem_vaga");
  await adm("SELECT public.fiscal_admin_definir_vagas(30, 1)");
  assert.equal((await iniciar(B)).resultado, "criar");
  const [l] = (await adm("SELECT user_id, cnpj_congelado, em_andamento, vaga_estado FROM public.fiscal_admin_producao_lojas_v2()")).filter((x) => x.user_id === B);
  assert.deepEqual(l, { user_id: B, cnpj_congelado: CNPJ[B], em_andamento: true, vaga_estado: "reservada" });
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(false)");
});

await teste("no fim de tudo: config, segredo e notas nº 1 e 2 da titular idênticos ao começo", async () => {
  assert.equal(titular.notas.length, 2);
  assert.deepEqual(await daTitular(), titular);
});

fim();
