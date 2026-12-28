// Teste das migrations D3 (produção por loja, vagas, tentativas de senha) em PGlite.
// Rodar: PGLITE_DIR=/tmp/pg node scripts/testes-fiscal/producao-d3-pglite.mjs
// A concorrência das vagas é testada em Postgres real: vagas-d3-postgres.mjs.
import assert from "node:assert/strict";
import { A, ADMIN, B, bancoCom, C, criarRunner, FUNC, GER, lerMigration } from "./baseFiscalPglite.mjs";
import { CFG, CFG_FILIAL_A, CNPJ, D3_BASE, D3_PAINEL, MIGRATIONS_ANTES, TABELAS_FISCAIS } from "./baseProducaoD3.mjs";

const db = await bancoCom(...MIGRATIONS_ANTES);
await db.exec(TABELAS_FISCAIS);
const { teste, como, recusa, fim } = criarRunner(db);
const adm = (sql, params = [], gravar = false) => como("authenticated", ADMIN, sql, params, gravar);
const srv = (sql, params = [], gravar = true) => como("service_role", null, sql, params, gravar);
const linhas = async (sql, params = []) => (await db.query(sql, params)).rows;
const V2 = "v2:producao:aXY=:Y2lmcmE=";
const situacao = async (uid) => (await srv("SELECT public.fiscal_producao_situacao($1) AS s", [uid]))[0].s;
const reservar = async (uid) =>
  (await srv("SELECT * FROM public.fiscal_reservar_vaga($1, $2, $3)", [uid, CFG[uid], CNPJ[uid]]))[0];
const notaTeste = (uid, campos = {}) => {
  const n = { tipo: "nfse", ambiente: "homologacao", emissor: "development", status: "autorizada", em: "2026-12-10", ...campos };
  return db.query(
    "INSERT INTO public.notas_fiscais (user_id, tipo, ambiente, ambiente_emissor, status, emitida_em) VALUES ($1,$2,$3,$4,$5,$6)",
    [uid, n.tipo, n.ambiente, n.emissor, n.status, n.em],
  );
};
const retrato = async () => ({
  config: await linhas("SELECT * FROM public.fiscal_config ORDER BY id"),
  segredos: await linhas("SELECT * FROM public.fiscal_segredos ORDER BY id"),
  notas: await linhas("SELECT * FROM public.notas_fiscais ORDER BY numero, id"),
  eventos: await linhas("SELECT id, tipo, loja_id, ligada, limite, observacao, feito_por, feito_em FROM public.fiscal_liberacao_eventos ORDER BY id"),
  lojas: await linhas("SELECT user_id, liberada, observacao, limite_notas_mes FROM public.fiscal_lojas_liberadas ORDER BY user_id"),
  global: await linhas("SELECT ligada, limite_padrao_notas_mes, alterado_por, alterado_em FROM public.fiscal_liberacao_global"),
});

await teste("regras do arquivo: BEGIN/COMMIT, sem DROP e sem DELETE", () => {
  for (const m of [D3_BASE, D3_PAINEL]) {
    const sql = lerMigration(m).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    assert.match(sql, /^\s*BEGIN;/);
    assert.match(sql, /COMMIT;\s*$/);
    assert.doesNotMatch(sql, /\b(DROP|DELETE|TRUNCATE)\b/i);
  }
});

await adm(`SELECT public.fiscal_admin_liberar_loja('${A}', true, 'piloto')`, [], true);
const antes = await retrato();
const catalogoAntes = await linhas("SELECT * FROM public._zerar_catalogo() ORDER BY ordem");

await teste("aplica duas vezes; INERTE: titular, notas nº 1 e 2, config, segredos e histórico idênticos", async () => {
  for (let i = 0; i < 2; i++) {
    await db.exec(lerMigration(D3_BASE));
    await db.exec(lerMigration(D3_PAINEL));
  }
  assert.deepEqual(await retrato(), antes);
  assert.deepEqual(
    await linhas("SELECT producao_automatica, teto_vagas_producao, vagas_externas_producao FROM public.fiscal_liberacao_global"),
    [{ producao_automatica: false, teto_vagas_producao: 30, vagas_externas_producao: 1 }],
  );
  assert.deepEqual(await linhas("SELECT DISTINCT producao_decisao FROM public.fiscal_lojas_liberadas"), [{ producao_decisao: "nao_decidida" }]);
  for (const t of ["fiscal_empresas_producao", "fiscal_certificado_tentativas"]) {
    assert.equal((await linhas(`SELECT count(*)::int AS n FROM public.${t}`))[0].n, 0);
  }
  for (const u of [A, B, ADMIN]) assert.equal(await situacao(u), "nao_liberada");
});

await teste("'Começar do zero': +2 linhas MANTER (1073, 1074), o resto igual", async () => {
  const depois = await linhas("SELECT * FROM public._zerar_catalogo() ORDER BY ordem");
  const novas = depois.filter((l) => [1073, 1074].includes(l.ordem));
  assert.deepEqual(novas.map((l) => [l.ordem, l.lista, l.tabela, l.filtro]), [
    [1073, "MANTER", "public.fiscal_empresas_producao", "user_id = $1"],
    [1074, "MANTER", "public.fiscal_certificado_tentativas", "user_id = $1"],
  ]);
  assert.deepEqual(depois.filter((l) => ![1073, 1074].includes(l.ordem)), catalogoAntes);
  await recusa(como("authenticated", A, "SELECT * FROM public._zerar_catalogo()"), /permission denied/);
});

await teste("'Começar do zero': âncora ausente ou repetida ABORTA a migration inteira", async () => {
  for (const caso of ["ausente", "repetida"]) {
    const b2 = await bancoCom(...MIGRATIONS_ANTES);
    await b2.exec(TABELAS_FISCAIS);
    const def = (await b2.query("SELECT pg_get_functiondef('public._zerar_catalogo()'::regprocedure) AS d")).rows[0].d;
    const linha = def.split("\n").find((l) => l.includes("(1072,"));
    assert.ok(linha);
    await b2.exec(def.replace(linha, caso === "ausente" ? linha.replace("user_id = $1", "user_id  = $1") : `${linha}\n${linha}`));
    await recusa(b2.exec(lerMigration(D3_BASE)), /encontrada [02] vezes/);
    await b2.exec("ROLLBACK");
    const r = await b2.query("SELECT to_regclass('public.fiscal_empresas_producao') AS t");
    assert.equal(r.rows[0].t, null, "a migration tem que desfazer tudo");
    await b2.close();
  }
});

await teste("tabelas novas: navegador não lê nem grava; service_role só lê e atualiza o certificado", async () => {
  for (const t of ["fiscal_empresas_producao", "fiscal_certificado_tentativas"]) {
    for (const [papel, uid] of [["anon", null], ["authenticated", A], ["authenticated", ADMIN]]) {
      await recusa(como(papel, uid, `SELECT * FROM public.${t}`), /permission denied/);
      await recusa(como(papel, uid, `DELETE FROM public.${t}`), /permission denied/);
    }
    await srv(`SELECT * FROM public.${t}`);
    await recusa(srv(`DELETE FROM public.${t}`), /permission denied/);
    assert.equal((await linhas("SELECT relrowsecurity AS r FROM pg_class WHERE oid = $1::regclass", [`public.${t}`]))[0].r, true);
    assert.equal((await linhas("SELECT count(*)::int AS n FROM pg_policies WHERE tablename = $1", [t]))[0].n, 0);
  }
  await recusa(srv("UPDATE public.fiscal_empresas_producao SET estado = 'ativa'"), /permission denied/);
  await recusa(srv("UPDATE public.fiscal_empresas_producao SET api_key_cifrada = 'x'"), /permission denied/);
  await recusa(srv(`INSERT INTO public.fiscal_empresas_producao (config_id, user_id, cnpj) VALUES ('${CFG[A]}', '${A}', '${CNPJ[A]}')`), /permission denied/);
  await srv("UPDATE public.fiscal_empresas_producao SET certificado_status = 'valido', certificado_validade = '2030-01-01'");
});

const FUNCOES_SERVIDOR = [
  `SELECT public.fiscal_producao_situacao('${A}')`,
  `SELECT public.fiscal_tem_nota_teste_autorizada('${A}')`,
  "SELECT public.fiscal_vagas_usadas()",
  `SELECT * FROM public.fiscal_reservar_vaga('${A}', '${CFG[A]}', '${CNPJ[A]}')`,
  "SELECT public.fiscal_gravar_empresa_producao(gen_random_uuid(), gen_random_uuid(), 'x', 'y')",
  "SELECT public.fiscal_marcar_vaga_incerta(gen_random_uuid(), gen_random_uuid())",
  "SELECT public.fiscal_devolver_vaga(gen_random_uuid(), gen_random_uuid(), 'x')",
  "SELECT public.fiscal_ativar_empresa_producao(gen_random_uuid(), gen_random_uuid())",
  `SELECT * FROM public.fiscal_certificado_tentar('${A}', 'producao')`,
  "SELECT public.fiscal_certificado_concluir(1, 'ok')",
];
const RPCS_ADMIN = [
  "SELECT * FROM public.fiscal_admin_producao_estado()",
  "SELECT * FROM public.fiscal_admin_producao_lojas()",
  `SELECT public.fiscal_admin_definir_producao_loja('${A}', 'liberada', NULL)`,
  "SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')",
  "SELECT public.fiscal_admin_definir_vagas(100, 1)",
  "SELECT public.fiscal_admin_devolver_vaga(gen_random_uuid(), 'DEVOLVER')",
  "SELECT * FROM public.fiscal_admin_historico_v2()",
];

await teste("funções do servidor: navegador (até admin) recusado em TODAS", async () => {
  for (const sql of FUNCOES_SERVIDOR) {
    for (const [papel, uid] of [["anon", null], ["authenticated", A], ["authenticated", ADMIN]]) {
      await recusa(como(papel, uid, sql), /permission denied/);
    }
  }
});

await teste("RPCs do admin: lojista, funcionário, gerente, sem login e anon recusados em TODAS", async () => {
  for (const sql of RPCS_ADMIN) {
    for (const uid of [A, FUNC, GER, null]) await recusa(como("authenticated", uid, sql), /Acesso negado/);
    await recusa(como("anon", null, sql), /permission denied/);
  }
  // Nenhuma função nova ficou sem estar nas duas listas deste teste.
  const novas = (await linhas(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND (p.proname ~ 'producao|vaga|certificado_|nota_teste' OR p.proname = 'fiscal_admin_historico_v2') ORDER BY 1`)).map((x) => x.proname);
  const texto = [...FUNCOES_SERVIDOR, ...RPCS_ADMIN, "public.fiscal_minha_producao("].join("\n");
  for (const f of novas) assert.ok(texto.includes(`public.${f}(`), `falta testar permissão de ${f}`);
});

await teste("nenhuma RPC do navegador devolve chave, cifra, código de reserva ou id do emissor", async () => {
  const r = await linhas(`SELECT p.proname, pg_get_function_result(p.oid) AS res FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND p.proname LIKE 'fiscal_%'`);
  assert.ok(r.length > 5);
  for (const f of r) assert.doesNotMatch(f.res, /chave|cifra|token|api_key|spedy|company/i, f.proname);
});

await teste("três estados da loja: nao_decidida, liberada, bloqueada; decidir produção não libera o fiscal", async () => {
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${B}', 'liberada', 'ok do contador')`, [], true);
  assert.equal(await situacao(B), "liberada_admin");
  assert.deepEqual(await linhas(`SELECT liberada, producao_decisao FROM public.fiscal_lojas_liberadas WHERE user_id = '${B}'`),
    [{ liberada: false, producao_decisao: "liberada" }]);
  assert.equal((await srv(`SELECT public.fiscal_acesso_dono('${B}') AS a`))[0].a, "nao_liberado");
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${B}', 'bloqueada')`, [], true);
  assert.equal(await situacao(B), "bloqueada");
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${B}', 'nao_decidida')`, [], true);
  assert.equal(await situacao(B), "nao_liberada");
  assert.equal((await linhas(`SELECT observacao FROM public.fiscal_lojas_liberadas WHERE user_id = '${B}'`))[0].observacao, "ok do contador");
  for (const ruim of ["'sim'", "NULL", "''"]) {
    await recusa(adm(`SELECT public.fiscal_admin_definir_producao_loja('${B}', ${ruim})`), /Informe a loja/);
  }
  await recusa(db.exec(`UPDATE public.fiscal_lojas_liberadas SET producao_decisao = 'talvez'`), /check/i);
  assert.equal(await situacao(null), "nao_liberada");
});

await teste("automática: LIGAR conferido no banco; qualquer outro texto é recusado e nada muda", async () => {
  for (const p of ["NULL", "''", "'ligar'", "'Ligar'", "'LIGA'", "'LIGAR!'", "'SIM'"]) {
    await recusa(adm(`SELECT public.fiscal_admin_definir_producao_automatica(true, ${p})`, [], true), /digite LIGAR/);
  }
  await recusa(adm("SELECT public.fiscal_admin_definir_producao_automatica(true)", [], true), /digite LIGAR/);
  await recusa(adm("SELECT public.fiscal_admin_definir_producao_automatica(NULL, 'LIGAR')", [], true), /true ou false/);
  assert.equal((await linhas("SELECT producao_automatica AS a FROM public.fiscal_liberacao_global"))[0].a, false);
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')", [], true);
  assert.equal((await linhas("SELECT producao_automatica AS a FROM public.fiscal_liberacao_global"))[0].a, true);
});

await teste("automática ligada: só com 1 nota de TESTE de verdade autorizada (simulação, erro, produção e NFC-e não valem)", async () => {
  assert.equal(await situacao(C), "aguardando_teste");
  await notaTeste(C, { emissor: "simulation" });
  await notaTeste(C, { emissor: null });
  await notaTeste(C, { status: "rejeitada" });
  await notaTeste(C, { status: "erro" });
  await notaTeste(C, { status: "processando" });
  await notaTeste(C, { em: null });
  await notaTeste(C, { tipo: "nfce" });
  await notaTeste(C, { ambiente: "producao", emissor: "production" });
  await notaTeste(B);
  assert.equal(await situacao(C), "aguardando_teste", "nota de outra loja ou inválida não conta");
  await notaTeste(C, { status: "cancelada" });
  assert.equal(await situacao(C), "liberada_automatica");
});

await teste("bloqueio vence a automática; desligar a automática para na hora quem entrou por ela", async () => {
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${B}', 'bloqueada')`, [], true);
  assert.equal(await situacao(B), "bloqueada");
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${A}', 'liberada')`, [], true);
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(false)", [], true); // desligar não pede palavra
  assert.equal(await situacao(C), "nao_liberada");
  assert.equal(await situacao(A), "liberada_admin");
});

await teste("histórico: a produção aparece no v2 com quem fez; o painel atual continua só com o que já mostrava", async () => {
  const v2 = await adm("SELECT tipo, assunto, loja_id, ligada, detalhe, feito_por_email FROM public.fiscal_admin_historico_v2()");
  const email = "adriel@mecapp.test";
  assert.deepEqual(v2.slice(0, 4), [
    { tipo: "global", assunto: "producao_automatica", loja_id: null, ligada: false, detalhe: null, feito_por_email: email },
    { tipo: "loja", assunto: "producao_loja", loja_id: A, ligada: true, detalhe: "liberada", feito_por_email: email },
    { tipo: "loja", assunto: "producao_loja", loja_id: B, ligada: false, detalhe: "bloqueada", feito_por_email: email },
    { tipo: "global", assunto: "producao_automatica", loja_id: null, ligada: true, detalhe: null, feito_por_email: email },
  ]);
  const v1 = await adm("SELECT tipo, loja_id, ligada FROM public.fiscal_admin_historico()");
  // Só: loja B entrou na tabela (não liberada, com observação) e o piloto A do começo + chave geral criada no D1.
  assert.deepEqual(v1.filter((e) => e.tipo === "loja"), [
    { tipo: "loja", loja_id: B, ligada: false },
    { tipo: "loja", loja_id: A, ligada: true },
  ]);
});

await teste("vaga: exige a matriz da própria loja; mesma loja e mesmo CNPJ não ocupam duas", async () => {
  await recusa(srv("SELECT * FROM public.fiscal_reservar_vaga($1,$2,$3)", [A, CFG[B], CNPJ[A]]), /não é da matriz/);
  await recusa(srv("SELECT * FROM public.fiscal_reservar_vaga($1,$2,$3)", [A, CFG_FILIAL_A, CNPJ[A]]), /não é da matriz/);
  await recusa(srv("SELECT * FROM public.fiscal_reservar_vaga($1,$2,$3)", [A, CFG[A], "123"]), /check/i);
  const r = await reservar(A);
  assert.equal(r.resultado, "reservada");
  assert.ok(r.empresa_id && r.token);
  assert.deepEqual(await reservar(A), { resultado: "ja_existe", empresa_id: r.empresa_id, token: null });
  assert.equal((await srv("SELECT resultado FROM public.fiscal_reservar_vaga($1,$2,$3)", [B, CFG[B], CNPJ[A]]))[0].resultado, "cnpj_em_uso");
  assert.equal((await srv("SELECT public.fiscal_vagas_usadas() AS n"))[0].n, 2); // titular + A
});

await teste("vaga: recusa certa devolve (sem apagar a linha); incerta segura; código errado não mexe", async () => {
  const [e] = await linhas(`SELECT id, reserva_token AS tok FROM public.fiscal_empresas_producao WHERE user_id = '${A}'`);
  const bool = async (sql, p) => Object.values((await srv(sql, p))[0])[0];
  const outro = "00000000-0000-0000-0000-000000000099";
  assert.equal(await bool("SELECT public.fiscal_devolver_vaga($1,$2,'x')", [e.id, outro]), false);
  assert.equal(await bool("SELECT public.fiscal_marcar_vaga_incerta($1,$2)", [e.id, e.tok]), true);
  assert.equal(await bool("SELECT public.fiscal_devolver_vaga($1,$2,'recusa')", [e.id, e.tok]), false, "incerta não volta sozinha");
  assert.equal((await srv("SELECT public.fiscal_vagas_usadas() AS n"))[0].n, 2);
  await recusa(adm(`SELECT public.fiscal_admin_devolver_vaga('${e.id}', 'sim')`), /DEVOLVER/);
  assert.equal((await adm(`SELECT public.fiscal_admin_devolver_vaga('${e.id}', 'DEVOLVER') AS r`, [], true))[0].r, true);
  assert.equal((await srv("SELECT public.fiscal_vagas_usadas() AS n"))[0].n, 1);
  const n = await reservar(A);
  assert.equal(n.resultado, "reservada");
  assert.equal(await bool("SELECT public.fiscal_devolver_vaga($1,$2,'recusa')", [n.empresa_id, n.token]), true);
  assert.equal((await linhas(`SELECT count(*)::int AS n FROM public.fiscal_empresas_producao WHERE user_id = '${A}'`))[0].n, 2);
});

await teste("vaga: teto configurável; sem vaga recusa e nada é gravado", async () => {
  await adm("SELECT public.fiscal_admin_definir_vagas(1, 1)", [], true);
  assert.deepEqual(await reservar(A), { resultado: "sem_vaga", empresa_id: null, token: null });
  await adm("SELECT public.fiscal_admin_definir_vagas(2, 1)", [], true);
  assert.equal((await reservar(A)).resultado, "reservada");
  assert.equal((await reservar(B)).resultado, "sem_vaga");
  await adm("SELECT public.fiscal_admin_definir_vagas(30, 1)", [], true);
  await recusa(adm("SELECT public.fiscal_admin_definir_vagas(-1, 1)"), /intervalo/);
  await recusa(adm("SELECT public.fiscal_admin_definir_vagas(NULL, 1)"), /intervalo/);
});

await teste("ativação: chave só v2:producao, uma vez só; exige certificado válido; nunca atinge a titular", async () => {
  const [e] = await linhas(`SELECT id, reserva_token AS tok FROM public.fiscal_empresas_producao WHERE user_id = '${A}' AND estado = 'reservada'`);
  const bool = async (sql, p) => Object.values((await srv(sql, p))[0])[0];
  const gravar = (chave) => bool("SELECT public.fiscal_gravar_empresa_producao($1,$2,'emp-a',$3)", [e.id, e.tok, chave]);
  await recusa(gravar("v1:iv:dados"), /check/i);
  await recusa(gravar("titular:v1"), /check/i);
  assert.equal(await gravar(null), false);
  assert.equal(await gravar(V2), true);
  assert.equal(await gravar(V2), false, "não sobrescreve");
  const ativar = () => bool("SELECT public.fiscal_ativar_empresa_producao($1,$2)", [e.id, e.tok]);
  assert.equal(await ativar(), false, "sem certificado");
  const cert = (status, validade) => srv("UPDATE public.fiscal_empresas_producao SET certificado_status = $2, certificado_validade = $3 WHERE id = $1", [e.id, status, validade]);
  await cert("valido", "2020-01-01");
  assert.equal(await ativar(), false, "vencido");
  await cert("vencido", "2090-01-01");
  assert.equal(await ativar(), false, "status diferente de válido");
  await cert("valido", "2090-01-01");
  assert.equal(await ativar(), true);
  assert.deepEqual(await linhas(`SELECT ambiente, spedy_company_id FROM public.fiscal_config WHERE id = '${CFG[A]}'`),
    [{ ambiente: "producao", spedy_company_id: "teste-a" }]);
  assert.equal((await adm(`SELECT public.fiscal_admin_devolver_vaga('${e.id}', 'DEVOLVER') AS r`))[0].r, false, "ativa não volta");
  // Titular: mesmo que alguém reservasse, a ativação aborta e nada muda.
  const t = (await srv("SELECT * FROM public.fiscal_reservar_vaga($1,$2,$3)", [ADMIN, CFG[ADMIN], "99888777000181"]))[0];
  await bool("SELECT public.fiscal_gravar_empresa_producao($1,$2,'emp-t',$3)", [t.empresa_id, t.token, V2]);
  await srv("UPDATE public.fiscal_empresas_producao SET certificado_status='valido', certificado_validade='2090-01-01' WHERE id=$1", [t.empresa_id]);
  await recusa(srv("SELECT public.fiscal_ativar_empresa_producao($1,$2)", [t.empresa_id, t.token]), /não pode ir para produção/);
  assert.equal((await linhas("SELECT estado FROM public.fiscal_empresas_producao WHERE id=$1", [t.empresa_id]))[0].estado, "reservada");
});

await teste("fiscal_minha_producao: cada um vê só a própria; painel do admin mostra vagas e lojas afetadas", async () => {
  const a = await como("authenticated", A, "SELECT situacao, estado, certificado_status FROM public.fiscal_minha_producao()");
  assert.deepEqual(a, [{ situacao: "liberada_admin", estado: "ativa", certificado_status: "valido" }]);
  assert.deepEqual(await como("authenticated", FUNC, "SELECT situacao, estado FROM public.fiscal_minha_producao()"), [{ situacao: "nao_liberada", estado: null }]);
  assert.deepEqual(await como("authenticated", null, "SELECT * FROM public.fiscal_minha_producao()"), []);
  await recusa(como("anon", null, "SELECT * FROM public.fiscal_minha_producao()"), /permission denied/);

  await adm("SELECT public.fiscal_admin_definir_producao_automatica(true, 'LIGAR')", [], true);
  await adm(`SELECT public.fiscal_admin_definir_producao_loja('${A}', 'nao_decidida')`, [], true);
  await notaTeste(A);
  const [e] = await adm("SELECT automatica, teto, externas, usadas, livres, incertas, lojas_pela_automatica FROM public.fiscal_admin_producao_estado()");
  assert.deepEqual(e, { automatica: true, teto: 30, externas: 1, usadas: 3, livres: 27, incertas: 0, lojas_pela_automatica: 1 });
  const lojas = await adm("SELECT user_id, decisao, situacao, vaga_estado, empresa_criada FROM public.fiscal_admin_producao_lojas()");
  assert.deepEqual(lojas.find((l) => l.user_id === A),
    { user_id: A, decisao: "nao_decidida", situacao: "liberada_automatica", vaga_estado: "ativa", empresa_criada: true });
  await adm("SELECT public.fiscal_admin_definir_producao_automatica(false)", [], true);
});

await teste("senha: 5 por hora; a 6ª é recusada com o horário; outra loja não é afetada; acerto não conta", async () => {
  const tentar = async (uid) => (await srv("SELECT permitido, tentativa_id, tentar_em FROM public.fiscal_certificado_tentar($1,'homologacao')", [uid]))[0];
  const concluir = (id, r) => srv("SELECT public.fiscal_certificado_concluir($1,$2) AS r", [id, r]);
  const ok = await tentar(B);
  await concluir(ok.tentativa_id, "ok");
  for (let i = 0; i < 4; i++) await concluir((await tentar(B)).tentativa_id, "senha_errada");
  assert.equal((await tentar(B)).permitido, true); // 5ª, fica 'pendente' e conta
  const sexta = await tentar(B);
  assert.equal(sexta.permitido, false);
  assert.equal(sexta.tentativa_id, null);
  const min = (new Date(sexta.tentar_em).getTime() - Date.now()) / 60000;
  assert.ok(min > 58 && min <= 60.1, `libera em ${min} min`);
  assert.equal((await tentar(C)).permitido, true);
  await recusa(concluir(ok.tentativa_id, "outra coisa"), /inválido/);
  assert.equal((await concluir(ok.tentativa_id, "senha_errada"))[0].r, false, "resultado gravado não muda");
});

await teste("senha: 10 em 24 horas, mesmo espalhadas; depois da janela libera", async () => {
  const id = "00000000-0000-0000-0000-0000000000d1";
  const tentar = async () => (await srv("SELECT permitido, tentar_em FROM public.fiscal_certificado_tentar($1,'producao')", [id]))[0];
  await db.query("INSERT INTO public.fiscal_certificado_tentativas (user_id, ambiente, resultado, criada_em) SELECT $1, 'producao', 'senha_errada', now() - (n * interval '2 hours') FROM generate_series(1, 10) n", [id]);
  const r = await tentar();
  assert.equal(r.permitido, false);
  const h = (new Date(r.tentar_em).getTime() - Date.now()) / 3600000;
  assert.ok(h > 3.9 && h < 4.1, `libera em ${h} h`);
  await db.query("UPDATE public.fiscal_certificado_tentativas SET criada_em = criada_em - interval '5 hours' WHERE user_id = $1", [id]);
  assert.equal((await tentar()).permitido, true);
});

await teste("excluir a conta: a empresa de produção CONTINUA na tabela (ainda ocupa vaga na Spedy)", async () => {
  await db.exec(`DELETE FROM auth.users WHERE id = '${A}'`);
  assert.equal((await linhas(`SELECT count(*)::int AS n FROM public.fiscal_empresas_producao WHERE user_id = '${A}' AND estado = 'ativa'`))[0].n, 1);
});

await teste("no fim de tudo: config, segredo e notas nº 1 e 2 da titular idênticos ao começo", async () => {
  const d = await retrato();
  const doAdmin = (r) => ({
    config: r.config.filter((x) => x.user_id === ADMIN),
    segredos: r.segredos.filter((x) => x.config_id === CFG[ADMIN]),
    notas: r.notas.filter((x) => x.user_id === ADMIN),
  });
  assert.equal(doAdmin(d).notas.length, 2);
  assert.deepEqual(doAdmin(d), doAdmin(antes));
});

fim();
