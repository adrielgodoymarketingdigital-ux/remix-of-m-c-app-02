// Fiscal só no Ultra (20270113120000), sobre a cadeia completa em PGlite. Só dados fictícios.
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node scripts/testes-fiscal/so-ultra-pglite.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { A, ADMIN, B, C, FUNC, GER, lerMigration, raiz } from "./baseFiscalPglite.mjs";
import { bancoSimples, ferramentas, NOVAS } from "./fiscal-simples-base.mjs";

const sql = (n) => readFileSync(join(raiz, "scripts/fiscal-so-ultra", n), "utf8");
const NOVA = lerMigration("20270113120000_fiscal_so_ultra.sql");
const db = await bancoSimples(NOVAS.plano, NOVAS.fila, NOVAS.capacidade);
const { teste, recusa, fim, linhas, adm, srv, dono, assinar, nota, funcoes } = ferramentas(db);
const um = async (q, p) => Object.values((await srv(q, p))[0]);
const acesso = async (u) => (await um("SELECT public.fiscal_acesso_dono($1)", [u]))[0];
const plano = (u) => um("SELECT plano, motivo FROM public.fiscal_plano_da_loja($1)", [u]);
const uso = (u) => um("SELECT usadas, limite, sem_limite FROM public.fiscal_uso_e_limite_v2($1)", [u]);
const origem = async (u) => (await um("SELECT public.fiscal_limite_origem($1)", [u]))[0];
const painel = async (u) => (await dono(u, "SELECT * FROM public.fiscal_meu_painel()"))[0];
const chave = (v) => adm("SELECT public.fiscal_admin_definir_acesso_por_plano($1)", [v]);
const TODOS = [ADMIN, A, B, C, FUNC, GER];
const foto = async () => JSON.stringify([await Promise.all(TODOS.map(acesso)), await Promise.all(TODOS.map(uso)),
  await linhas("SELECT * FROM public.fiscal_liberacao_global"), await linhas("SELECT * FROM public.fiscal_limites_plano ORDER BY plano"),
  await linhas("SELECT * FROM public.fiscal_lojas_liberadas ORDER BY user_id")]);
const f0 = await funcoes();

await teste("banco sem as colunas de pagamento: a migration aborta e nada muda", async () => {
  await recusa(db.exec(NOVA), /Falta no banco: assinaturas\.concedido_admin_em, data_inicio/);
  await db.exec("ROLLBACK");
  assert.deepEqual(await funcoes(), f0);
});

await db.exec(`
ALTER TABLE public.assinaturas ADD data_inicio timestamptz, ADD payment_provider text, ADD payment_method text,
  ADD trial_canceled boolean DEFAULT false, ADD liberacao_temp_id uuid, ADD concedido_admin_em timestamptz;
CREATE TABLE public.historico_bloqueios (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, acao text NOT NULL,
  motivo text, created_at timestamptz NOT NULL DEFAULT now());`);
await adm("SELECT public.fiscal_admin_liberar_loja($1, true, 'piloto')", [A]);
await assinar(A, "profissional_mensal"); await assinar(B, "profissional_anual"); await assinar(C, "profissional_ultra_mensal");
await assinar(FUNC, "profissional_ultra_mensal"); await assinar(GER, "profissional_ultra_mensal");

await teste("chave desligada: aplicar 2 vezes não muda acesso, limites, chaves nem liberações; só 3 funções; permissões iguais", async () => {
  const antes = await foto();
  await db.exec(NOVA); const r = await db.exec(NOVA);
  assert.equal(await foto(), antes);
  assert.equal(r.at(-1).rows.length, 3);
  for (const l of r.at(-1).rows) assert.deepEqual([l.versao_nova, l.definer_e_search_path, l.permissoes], [true, true, true], l.funcao);
  const f1 = await funcoes();
  assert.deepEqual(Object.keys(f1).sort(), Object.keys(f0).sort());
  assert.deepEqual(Object.keys(f0).filter((k) => f1[k].def !== f0[k].def).map((k) => f0[k].nome).sort(), ["fiscal_admin_planos", "fiscal_plano_da_loja", "fiscal_plano_valendo"]);
  for (const k of Object.keys(f0)) assert.equal(f1[k].acl, f0[k].acl, k);
});

/** Ultra cancelado: `paga` diz como foi pago; `fim`/`inicio` relativos a agora. */
const cancelada = async (x = {}) => {
  await assinar(C, x.tipo ?? "profissional_ultra_mensal", x.status ?? "canceled", { ...x, fim: "fim" in x ? x.fim : "10 days" });
  await db.query("DELETE FROM public.historico_bloqueios");
  await db.query(`UPDATE public.assinaturas SET payment_provider = $2, payment_method = $3, trial_canceled = $4, liberacao_temp_id = $5,
      data_inicio = CASE WHEN $6::text = 'cartao_sem_confirmar' THEN data_fim - $7::interval ELSE data_fim - $7::interval - interval '3 seconds' END,
      concedido_admin_em = NULL WHERE user_id = $1`,
    [C, x.provedor === undefined ? "pagarme" : x.provedor, x.metodo === undefined ? "pix" : x.metodo, x.teste ?? false, x.temp ? "00000000-0000-0000-0000-000000000099" : null,
      x.semConfirmar ? "cartao_sem_confirmar" : "ok", (x.tipo ?? "").endsWith("anual") ? "365 days" : "30 days"]);
  if (x.cortesia) await db.query("UPDATE public.assinaturas SET concedido_admin_em = data_inicio WHERE user_id = $1", [C]);
  if (x.cortesiaAntiga) await db.query("INSERT INTO public.historico_bloqueios (user_id, acao, motivo, created_at) SELECT user_id, 'desbloqueio', 'Acesso concedido: 30 dias', data_inicio FROM public.assinaturas WHERE user_id = $1", [C]);
};
const DENTRO = ["ultra", "ok"], FORA = [null, "vencido"];
const CASOS = [
  // nome, montar, com acesso na chave ligada
  ["Ultra mensal em dia", () => assinar(C, "profissional_ultra_mensal"), true],
  ["Ultra anual em dia", () => assinar(C, "profissional_ultra_anual"), true],
  ["Ultra vencido há 2 dias", () => assinar(C, "profissional_ultra_mensal", "active", { fim: "-2 days" }), true],
  ["Ultra vencido há 4 dias", () => assinar(C, "profissional_ultra_mensal", "active", { fim: "-4 days" }), false],
  ["Ultra, cobrança recusada, vencido há 2 dias", () => assinar(C, "profissional_ultra_anual", "past_due", { fim: "-2 days", mudou: "-2 days" }), true],
  ["Ultra, cobrança recusada, vencido há 4 dias", () => assinar(C, "profissional_ultra_anual", "past_due", { fim: "-4 days", mudou: "-4 days" }), false],
  ["Profissional mensal em dia", () => assinar(C, "profissional_mensal"), false],
  ["Profissional anual em dia", () => assinar(C, "profissional_anual"), false],
  ["Teste de 14 dias", () => assinar(C, "trial", "trialing"), false],
  ["Ultra em teste", () => assinar(C, "profissional_ultra_mensal", "trialing"), false],
  ["Free", () => assinar(C, "free"), false],
  ["Básico", () => assinar(C, "basico_mensal"), false], ["Básico anual", () => assinar(C, "basico_anual"), false],
  ["Intermediário", () => assinar(C, "intermediario_mensal"), false], ["Intermediário anual", () => assinar(C, "intermediario_anual"), false],
  ["Ultra bloqueado pelo admin", () => assinar(C, "profissional_ultra_mensal", "active", { bloqueado: true, tipo: "indeterminado" }), false],
  ["Ultra cancelado, PIX, com dias pagos", () => cancelada(), true],
  ["Ultra cancelado, cartão confirmado", () => cancelada({ metodo: "credit_card" }), true],
  ["Ultra anual cancelado, cartão confirmado", () => cancelada({ metodo: "credit_card", tipo: "profissional_ultra_anual", fim: "200 days" }), true],
  ["Ultra cancelado, Ticto", () => cancelada({ provedor: "ticto", metodo: "cartao" }), true],
  ["Ultra cancelado, Hotmart", () => cancelada({ provedor: "hotmart", metodo: null }), true],
  ["Ultra cancelado, última hora paga", () => cancelada({ fim: "1 hour" }), true],
  ["Ultra cancelado, no dia seguinte ao fim (sem carência)", () => cancelada({ fim: "-1 day" }), false],
  ["Ultra cancelado, 1 minuto depois do fim", () => cancelada({ fim: "-1 minute" }), false],
  ["Ultra cancelado, cartão nunca confirmado", () => cancelada({ metodo: "credit_card", semConfirmar: true }), false],
  ["Ultra anual cancelado, cartão nunca confirmado", () => cancelada({ metodo: "credit_card", semConfirmar: true, tipo: "profissional_ultra_anual", fim: "300 days" }), false],
  ["Ultra cancelado, sem provedor", () => cancelada({ provedor: null, metodo: null }), false],
  ["Ultra cancelado, cortesia do admin", () => cancelada({ cortesia: true }), false],
  ["Ultra cancelado, cortesia antiga (sem marca)", () => cancelada({ cortesiaAntiga: true }), false],
  ["Ultra cancelado, liberação temporária", () => cancelada({ temp: true }), false],
  ["Ultra cancelado durante o teste", () => cancelada({ teste: true }), false],
  ["Ultra cancelado, sem data de fim", () => cancelada({ fim: null }), false],
  ["Ultra cancelado e bloqueado", () => cancelada({ bloqueado: true, tipo: undefined }), false],
  ["Reembolso Ticto/Hotmart (demonstracao cancelada)", () => cancelada({ tipo: "demonstracao" }), false],
  ["Profissional cancelado com dias pagos", () => cancelada({ tipo: "profissional_mensal" }), false],
  ["Teste cancelado", () => cancelada({ tipo: "trial", teste: true }), false],
];
for (const ligada of [false, true]) {
  await teste(`chave ${ligada ? "LIGADA" : "desligada"}: ${CASOS.length} situações de plano`, async () => {
    await chave(ligada);
    for (const [nome, montar, tem] of CASOS) {
      await montar();
      assert.equal(await acesso(C), ligada && tem ? "liberado" : "nao_liberado", nome);
      const p = await painel(C);
      assert.deepEqual([p.acesso, p.por_plano], [ligada && tem ? "liberado" : "nao_liberado", ligada], nome);
      assert.deepEqual(await uso(C), ligada && tem ? [0, null, true] : [0, 50, false], `${nome}: limite`);
      assert.equal(await origem(C), ligada && tem ? "ultra" : "padrao", nome);
    }
    // Quem não depende do plano: liberada à mão, admin/titular, funcionário e gerente.
    assert.deepEqual([await acesso(A), await uso(A)], ["liberado", [0, 50, false]], "Profissional liberado à mão");
    assert.equal((await dono(ADMIN, "SELECT public.fiscal_meu_acesso() AS r"))[0].r, true, "admin/titular");
    assert.deepEqual([await acesso(FUNC), await acesso(GER)], ["funcionario", "gerente"]);
    assert.equal(await acesso(B), "nao_liberado", "Profissional sem liberação");
    assert.equal((await painel(GER)).acesso, "gerente");
  });
}

await teste("motivos do Ultra cancelado", async () => {
  await cancelada(); assert.deepEqual(await plano(C), DENTRO);
  await cancelada({ fim: "-1 day" }); assert.deepEqual(await plano(C), FORA);
  await cancelada({ tipo: "profissional_mensal" }); assert.deepEqual(await plano(C), FORA);
  await cancelada({ bloqueado: true }); assert.deepEqual(await plano(C), [null, "bloqueado"]);
});

await teste("loja com o fiscal bloqueado: nem o Ultra entra", async () => {
  await assinar(C, "profissional_ultra_mensal");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [C]);
  assert.equal(await acesso(C), "nao_liberado");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [C]);
  assert.equal(await acesso(C), "liberado");
});

await teste("troca de plano vale na hora: Ultra → Profissional → Ultra", async () => {
  for (const [p, a] of [["profissional_ultra_mensal", "liberado"], ["profissional_mensal", "nao_liberado"], ["profissional_ultra_anual", "liberado"]]) {
    await assinar(C, p); assert.equal(await acesso(C), a, p);
  }
});

await teste("com nota real e sem acesso (Profissional, Ultra cancelado e vencido): modo só consulta, sem emitir", async () => {
  await nota(B);
  for (const ligada of [true, false]) {
    await chave(ligada);
    const p = await painel(B);
    assert.deepEqual([p.acesso, p.tem_nota_real, p.plano], ["nao_liberado", true, "profissional"]);
  }
  await chave(true);
  await nota(C); await cancelada({ fim: "-1 day" });
  const p = await painel(C);
  assert.deepEqual([p.acesso, p.tem_nota_real, p.plano_motivo], ["nao_liberado", true, "vencido"]);
  assert.deepEqual(Object.values((await srv("SELECT resultado, pedido_id FROM public.fiscal_producao_pedir($1, ARRAY['nfse'])", [B]))[0]), ["sem_acesso", null]);
});

await teste("Ultra: 150 notas reais no mês e continua sem limite; limite próprio da loja ainda vale", async () => {
  await assinar(C, "profissional_ultra_mensal");
  for (let i = 0; i < 149; i++) await nota(C);
  assert.deepEqual(await uso(C), [150, null, true]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [C]);
  assert.deepEqual([(await uso(C)).slice(1), await origem(C)], [[7, false], "loja"]);
  await adm("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C]);
});

await teste("painel do admin: Ultra com acesso; Profissional sem liberação à parte; bloqueada fora", async () => {
  const conta = async () => { const [p] = await adm("SELECT * FROM public.fiscal_admin_planos()"); return [p.lojas_profissional, p.lojas_ultra]; };
  assert.deepEqual(await conta(), [1, 3], "A é liberada à mão; C, FUNC e GER têm Ultra");
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [C]); await adm("SELECT public.fiscal_admin_bloquear_loja($1, true)", [A]);
  assert.deepEqual(await conta(), [2, 2]);
  await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [C]); await adm("SELECT public.fiscal_admin_bloquear_loja($1, false)", [A]);
  await cancelada(); assert.deepEqual(await conta(), [1, 3], "Ultra cancelado com dias pagos conta");
  await recusa(dono(A, "SELECT * FROM public.fiscal_admin_planos()"), /Acesso negado/);
  for (const f of ["fiscal_plano_da_loja", "fiscal_plano_valendo"]) await recusa(dono(A, `SELECT public.${f}('${A}')`), /permission denied/);
});

/** Roda como somente leitura: qualquer escrita daria erro. */
const consulta = async (n) => {
  await db.exec("BEGIN TRANSACTION READ ONLY");
  try { return (await db.exec(sql(n))).at(-1).rows; } finally { await db.exec("ROLLBACK"); }
};
await teste("consulta ANTES: somente leitura e com todos os itens", async () => {
  await adm("SELECT public.fiscal_admin_definir_limite($1, 7)", [C]);
  const r = await consulta("antes.sql"), por = (i) => r.filter((x) => x.item === i);
  assert.equal(por("chave acesso_por_plano")[0].detalhe, "LIGADA"); assert.equal(por("chave geral do fiscal")[0].detalhe, "desligada");
  assert.equal(por("limite do plano Ultra")[0].detalhe, "sem limite");
  assert.deepEqual(por("loja liberada à mão").map((x) => x.loja), [A]);
  assert.deepEqual(por("Profissional com nota real").map((x) => [x.loja, x.detalhe]), [[B, "active / sem liberação: só consulta"]]);
  assert.deepEqual(por("Ultra cancelado com dias pela frente").map((x) => x.loja), [C]);
  assert.match(por("Ultra com limite próprio")[0].detalhe, /^7 notas/);
  await adm("SELECT public.fiscal_admin_definir_limite($1, NULL)", [C]);
});
await teste("consulta DEPOIS: tudo OK na versão nova", async () => {
  const r = await consulta("depois.sql");
  assert.equal(r.length, 9);
  for (const l of r.filter((x) => x.item.startsWith("confere"))) assert.equal(l.resultado, "OK", l.item);
});

await teste("rollback (2 vezes): funções iguais às de antes, nenhum dado muda; reaplicar volta ao novo", async () => {
  const dados = async () => JSON.stringify([await linhas("SELECT * FROM public.fiscal_liberacao_global"), await linhas("SELECT * FROM public.fiscal_limites_plano ORDER BY 1"), await linhas("SELECT * FROM public.fiscal_lojas_liberadas ORDER BY 1")]);
  const d = await dados();
  await db.exec(sql("rollback.sql")); const r = await db.exec(sql("rollback.sql"));
  assert.deepEqual(r.at(-1).rows.map((x) => x.ok), [true, true, true]);
  assert.deepEqual(await funcoes(), f0); assert.equal(await dados(), d);
  assert.equal(await acesso(B), "liberado", "Profissional volta a ter fiscal");
  assert.ok((await consulta("depois.sql")).some((x) => x.resultado === "ERRO"), "a consulta DEPOIS acusa a versão antiga");
  await db.exec(NOVA); assert.equal(await acesso(B), "nao_liberado");
});

fim();
