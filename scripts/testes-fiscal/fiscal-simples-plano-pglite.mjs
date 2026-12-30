// Fiscal simples (20270110120000): acesso e limite pelo plano, sobre a cadeia completa em PGlite.
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-fiscal/fiscal-simples-plano-pglite.mjs
import assert from "node:assert/strict";
import { A, ADMIN, B, C, FUNC, GER, lerMigration } from "./baseFiscalPglite.mjs";
import { bancoSimples, ferramentas, NOVAS } from "./fiscal-simples-base.mjs";

const db = await bancoSimples();
const { teste, como, recusa, fim, linhas, adm, srv, dono, assinar, nota, funcoes } = ferramentas(db);
const acesso = async (u) => (await srv("SELECT public.fiscal_acesso_dono($1) AS r", [u]))[0].r;
const plano = async (u) => Object.values((await srv("SELECT plano, motivo FROM public.fiscal_plano_da_loja($1)", [u]))[0]);
const uso = async (u) => Object.values((await srv("SELECT usadas, limite, sem_limite FROM public.fiscal_uso_e_limite_v2($1)", [u]))[0]);
const origem = async (u) => (await srv("SELECT public.fiscal_limite_origem($1) AS r", [u]))[0].r;
const chave = (v) => adm("SELECT public.fiscal_admin_definir_acesso_por_plano($1)", [v]);

await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [B]);
await assinar(C, "profissional_mensal");
const TODOS = [ADMIN, A, B, C, FUNC, GER];
const estado = async () => JSON.stringify([await Promise.all(TODOS.map(acesso)), await Promise.all(TODOS.map(uso))]);
const antes = await estado();
const f0 = await funcoes();

await teste("aplica 2 vezes e não muda nada: chave desligada, mesmos acessos e limites", async () => {
  const sql = lerMigration(NOVAS.plano);
  await db.exec(sql);
  await adm("SELECT public.fiscal_admin_definir_limite_plano('profissional', 120)");
  await db.exec(sql);
  assert.equal(await estado(), antes);
  assert.deepEqual(await linhas("SELECT plano, limite_notas_mes FROM public.fiscal_limites_plano ORDER BY 1"),
    [{ plano: "profissional", limite_notas_mes: 120 }, { plano: "ultra", limite_notas_mes: null }], "rodar de novo não desfaz a edição");
  await adm("SELECT public.fiscal_admin_definir_limite_plano('profissional', 100)");
  assert.deepEqual((await linhas("SELECT acesso_por_plano FROM public.fiscal_liberacao_global")), [{ acesso_por_plano: false }]);
});

await teste("só as 4 funções previstas mudaram; permissões antigas iguais", async () => {
  const f1 = await funcoes();
  assert.deepEqual(Object.keys(f0).filter((k) => f1[k].def !== f0[k].def).map((k) => f0[k].nome).sort(),
    ["fiscal_acesso_dono", "fiscal_liberacao_registrar_evento", "fiscal_limite_da_loja", "fiscal_loja_sem_limite"]);
  for (const k of Object.keys(f0)) assert.equal(f1[k].acl, f0[k].acl, k);
});

await teste("plano da loja: todos os planos, status e carência", async () => {
  const casos = [
    ["profissional_mensal", "active", {}, ["profissional", "ok"]], ["profissional_anual", "active", {}, ["profissional", "ok"]],
    ["profissional_ultra_mensal", "active", {}, ["ultra", "ok"]], ["profissional_ultra_anual", "active", {}, ["ultra", "ok"]],
    ["profissional_mensal", "active", { fim: null }, ["profissional", "ok"]],
    ["profissional_mensal", "active", { fim: "-2 days -23 hours" }, ["profissional", "ok"]],
    ["profissional_mensal", "active", { fim: "-3 days -1 hour" }, [null, "vencido"]],
    ["profissional_ultra_mensal", "past_due", { fim: "-1 day" }, ["ultra", "ok"]],
    ["profissional_ultra_mensal", "unpaid", { fim: "-4 days", mudou: "-4 days" }, [null, "vencido"]],
    // 1ª cobrança recusada: data_fim longe, mas a falha foi há 6 dias.
    ["profissional_mensal", "past_due", { fim: "25 days", mudou: "-6 days" }, [null, "vencido"]],
    ["profissional_mensal", "past_due", { fim: null }, [null, "vencido"]],
    ["profissional_mensal", "canceled", { fim: "20 days" }, [null, "vencido"]],
    ["profissional_mensal", "incomplete", {}, [null, "vencido"]],
    ["profissional_mensal", "trialing", {}, [null, "teste"]],
    ["trial", "active", {}, [null, "teste"]], ["demonstracao", "trialing", {}, [null, "teste"]], ["free", "active", {}, [null, "gratuito"]],
    ["basico_mensal", "active", {}, [null, "plano_menor"]], ["intermediario_anual", "active", {}, [null, "plano_menor"]],
    ["profissional_mensal", "active", { bloqueado: true, tipo: "indeterminado" }, [null, "bloqueado"]],
    ["profissional_mensal", "active", { bloqueado: true }, [null, "bloqueado"]],
    ["profissional_mensal", "active", { bloqueado: true, tipo: "ate_assinar" }, ["profissional", "ok"]],
    ["free", "active", { bloqueado: true, tipo: "ate_assinar" }, [null, "bloqueado"]],
  ];
  for (const [tipo, status, extra, esperado] of casos) {
    await assinar(C, tipo, status, extra);
    assert.deepEqual(await plano(C), esperado, `${tipo} ${status} ${JSON.stringify(extra)}`);
  }
  assert.deepEqual(await plano(B), [null, "sem_assinatura"]);
});

await teste("chave ligada: Profissional e Ultra entram; teste, gratuito e vencido não; funcionário e gerente nunca", async () => {
  await chave(true);
  for (const p of ["profissional_mensal", "profissional_ultra_anual"]) { await assinar(C, p); assert.equal(await acesso(C), "liberado"); }
  for (const [p, s] of [["free", "active"], ["trial", "active"], ["basico_anual", "active"], ["profissional_mensal", "canceled"]]) {
    await assinar(C, p, s); assert.equal(await acesso(C), "nao_liberado", p);
  }
  await assinar(FUNC, "profissional_mensal"); await assinar(GER, "profissional_ultra_mensal");
  assert.deepEqual([await acesso(FUNC), await acesso(GER)], ["funcionario", "gerente"]);
  assert.equal(await acesso(A), "liberado", "liberação manual sem plano continua");
  assert.equal((await dono(C, "SELECT public.fiscal_meu_acesso() AS r"))[0].r, false);
  await assinar(C, "profissional_mensal");
  assert.equal((await dono(C, "SELECT public.fiscal_meu_acesso() AS r"))[0].r, true);
  await chave(false);
  assert.equal(await acesso(C), "nao_liberado", "desligar volta na hora");
  await chave(true);
});

await teste("loja de fora do Brasil: não entra pelo plano, nem com o plano em dia; liberação manual continua", async () => {
  await db.query("INSERT INTO public.profiles (user_id, mercado) VALUES ($1, 'ES_LATAM'), ($2, 'IT'), ($3, 'BR')", [C, A, B]);
  assert.deepEqual([await plano(C), await acesso(C)], [[null, "fora_do_brasil"], "nao_liberado"]);
  assert.deepEqual(await plano(B), [null, "sem_assinatura"]);
  assert.equal(await acesso(A), "liberado");
  await db.query("DELETE FROM public.profiles");
  assert.equal(await acesso(C), "liberado", "sem perfil = Brasil, como o padrão da coluna");
});

await teste("bloqueio do admin vence plano, liberação manual e chave geral; desbloquear devolve", async () => {
  await adm("SELECT public.fiscal_admin_definir_global(true)");
  for (const u of [A, C]) {
    const linhaAntes = (await linhas("SELECT liberada, limite_notas_mes FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [u]))[0] ?? { liberada: false, limite_notas_mes: null };
    await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [u]);
    assert.equal(await acesso(u), "nao_liberado");
    await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [u]);
    assert.equal(await acesso(u), "liberado");
    assert.deepEqual((await linhas("SELECT liberada, limite_notas_mes FROM public.fiscal_lojas_liberadas WHERE user_id = $1", [u]))[0], linhaAntes);
  }
  await adm("SELECT public.fiscal_admin_definir_global(false)");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [ADMIN]);
  assert.equal((await dono(ADMIN, "SELECT public.fiscal_meu_acesso() AS r"))[0].r, true, "o admin nunca perde");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [ADMIN]);
});

await teste("limite: loja > plano > padrão; só nota real conta", async () => {
  assert.deepEqual([await uso(C), await origem(C)], [[0, 100, false], "profissional"]);
  await assinar(C, "profissional_ultra_mensal");
  assert.deepEqual([await uso(C), await origem(C)], [[0, null, true], "ultra"]);
  await assinar(B, "profissional_ultra_mensal");
  assert.deepEqual([await uso(B), await origem(B)], [[0, 7, false], "loja"], "número da loja vence o Ultra");
  await adm("SELECT public.fiscal_admin_definir_limite($1, 0)", [C]);
  assert.deepEqual(await uso(C), [0, 0, false]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C]);
  assert.deepEqual([await uso(A), await origem(A)], [[0, 50, false], "padrao"], "liberada sem plano fica no padrão");
  await assinar(C, "profissional_mensal");
  await adm("SELECT public.fiscal_admin_definir_sem_limite_padrao()");
  assert.deepEqual([await uso(C), await uso(A)], [[0, 100, false], [0, null, true]], "plano vence o padrão sem limite");
  await adm("SELECT public.fiscal_admin_definir_limite_padrao(50)");
  await adm("SELECT public.fiscal_admin_definir_sem_limite($1)", [C]);
  assert.deepEqual(await uso(C), [0, null, true], "loja sem limite vence o Profissional");
  await adm("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C]);
  await nota(C); await nota(C, "nfce"); await nota(C, "nfse", "homologacao", "autorizada", "development");
  assert.equal((await uso(C))[0], 2);
  await chave(false);
  assert.deepEqual(await uso(C), [2, 50, false], "chave desligada: limite de antes");
  await chave(true);
});

await teste("permissões: só admin grava; dono e anon não leem nem executam; valores inválidos recusados", async () => {
  for (const sql of ["fiscal_admin_definir_acesso_por_plano(true)", `fiscal_admin_bloquear_loja('${A}', true)`, "fiscal_admin_definir_limite_plano('ultra', 1)"]) {
    await recusa(dono(A, `SELECT public.${sql}`), /Acesso negado/);
    await recusa(como("anon", null, `SELECT public.${sql}`), /permission denied/);
  }
  await recusa(dono(A, "SELECT * FROM public.fiscal_admin_planos()"), /Acesso negado/);
  for (const f of ["fiscal_plano_da_loja", "fiscal_plano_valendo", "fiscal_limite_origem", "fiscal_acesso_dono"]) await recusa(dono(A, `SELECT public.${f}('${A}')`), /permission denied/);
  assert.equal((await dono(A, "SELECT * FROM public.fiscal_limites_plano")).length, 0);
  assert.equal((await dono(ADMIN, "SELECT * FROM public.fiscal_limites_plano")).length, 2);
  await recusa(dono(ADMIN, "UPDATE public.fiscal_limites_plano SET limite_notas_mes = 1"), /permission denied/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite_plano('basico', 1)"), /profissional ou ultra/);
  await recusa(adm("SELECT public.fiscal_admin_definir_limite_plano('ultra', -1)"), /intervalo/);
});

await teste("painel e histórico: contagens, bloqueadas e quem mudou o quê", async () => {
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [B]);
  const [p] = await adm("SELECT * FROM public.fiscal_admin_planos()");
  assert.deepEqual([p.acesso_por_plano, p.limite_profissional, p.limite_ultra, p.bloqueadas], [true, 100, null, [B]]);
  assert.deepEqual([p.lojas_profissional, p.lojas_ultra], [2, 2]);
  const [e] = await adm("SELECT tipo, ligada, detalhe, nome_loja FROM public.fiscal_admin_historico_v2() LIMIT 1");
  assert.deepEqual(e, { tipo: "loja", ligada: false, detalhe: "fiscal bloqueado", nome_loja: "Maria Assistência" });
  const n = (await linhas("SELECT count(*)::int n FROM public.fiscal_liberacao_eventos"))[0].n;
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [B]);
  await adm("SELECT public.fiscal_admin_definir_limite_plano('profissional', 100)");
  assert.equal((await linhas("SELECT count(*)::int n FROM public.fiscal_liberacao_eventos"))[0].n, n, "sem mudança, sem evento");
});

fim();
