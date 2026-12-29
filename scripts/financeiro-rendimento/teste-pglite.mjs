// Movimentos do dono no Extrato: teste da migration num Postgres 17 local (PGlite).
// Nao toca em producao; dados ficticios. (0.3.4 do PGlite quebra em RAISE, 0.3.16 nao.)
//   npm i --prefix <pasta> @electric-sql/pglite@0.3.16
//   PGLITE_DIR=<pasta> node scripts/financeiro-rendimento/teste-pglite.mjs
import assert from "node:assert/strict";
import { criarBanco, D, F, G, O, MATRIZ, FILIAL, ler, MIGRATION, FN_ANTES } from "./banco-local.mjs";

const { db, como } = await criarBanco();
let ok = 0, falhas = 0;
async function caso(nome, fn) {
  try { await fn(); ok++; console.log(`  ok    ${nome}`); }
  catch (e) { falhas++; console.log(`  FALHA ${nome}\n        ${String(e.message).split("\n").slice(0, 8).join("\n        ")}`); }
}
const linhas = async (sql, p) => (await db.query(sql, p)).rows;
const recusa = async (sql, padrao) => { try { await db.exec(sql); } catch (e) { assert.match(e.message, padrao); return; } throw new Error("deveria ter sido recusado"); };
const limpar = (sql) => sql.replace("TROQUE_PELO_EMAIL_DA_LOJA_DE_TESTE", "loja@exemplo.test");
const ANTES_SQL = limpar(ler("scripts/financeiro-rendimento/1-conferencia-ANTES.sql"));
const DEPOIS_SQL = limpar(ler("scripts/financeiro-rendimento/2-conferencia-DEPOIS.sql"));
const REVERSAO = ler("scripts/financeiro-rendimento/3-REVERSAO-NAO-RODE.sql");
const md5fn = async () => (await linhas("SELECT md5(prosrc) m FROM pg_proc WHERE proname = 'fn_extrato_eventos_raw'"))[0].m;

const CHAMADAS = [];
for (const u of [D, O]) for (const [e, f] of [[null, false], [MATRIZ, false], [FILIAL, true]])
  for (const [i, x] of [[null, null], ["2026-12-01", "2026-12-28"], ["2026-11-10", null], [null, "2026-10-31"]]) CHAMADAS.push([u, e, f, i, x]);
async function foto() {
  const out = [];
  for (const a of CHAMADAS) {
    out.push(await linhas("SELECT data::text, tipo, origem, valor::text, descricao, referencia_id::text, conta_no_saldo FROM fn_extrato_eventos_raw($1,$2,$3,$4,$5) ORDER BY 1,3,6,2,4", a));
    const r = [a[0], a[1], a[2], a[3] ?? "2026-01-01", a[4] ?? "2026-12-31"];
    out.push(await linhas("SELECT saldo_atual::text, entradas_periodo::text, saidas_periodo::text FROM fn_extrato_resumo($1,$2,$3,$4,$5)", r));
    out.push(await linhas("SELECT data::text, tipo, origem, valor::text, descricao, referencia_id::text, conta_no_saldo FROM fn_extrato_lista($1,$2,$3,$4,$5,50,25)", r));
  }
  return out;
}

console.log("A) dados de hoje: antes x depois");
const antes = await foto();
const origens = (await linhas("SELECT origem, conta_no_saldo c, count(*)::int n FROM fn_extrato_eventos_raw($1,NULL,false) GROUP BY 1,2 ORDER BY 1,2", [D]));
console.log("     " + origens.map((o) => `${o.origem}${o.c ? "" : " (fora do saldo)"}=${o.n}`).join(", "));
await caso("a massa cobre as 11 origens, com lancamento manual e balanco dentro e fora do saldo", () => {
  assert.equal(new Set(origens.map((o) => o.origem)).size, 11);
  for (const o of ["lancamento_manual", "balanco_caixa"]) assert.equal(origens.filter((x) => x.origem === o).length, 2);
});
const conf1 = await linhas(ANTES_SQL);
const dadosTabela = async () => (await linhas("SELECT md5(string_agg(concat_ws('|',id,user_id,empresa_id,tipo,valor,motivo,data,categoria,conta_no_saldo,criado_por,created_at),'#' ORDER BY id)) m FROM extrato_lancamentos_manuais"))[0].m;
const tabelaAntes = await dadosTabela();
await db.exec(MIGRATION);
const depois = await foto();
await caso(`${CHAMADAS.length} combinacoes (loja, matriz/filial, periodo) x 3 funcoes: identicas, ${antes.flat().length} linhas`, () => assert.deepEqual(depois, antes));
await caso("lancamentos gravados nao mudaram", async () => assert.equal(await dadosTabela(), tabelaAntes));
await db.exec(MIGRATION);
await caso("migration aplicada 2x: continua identico", async () => assert.deepEqual(await foto(), antes));

console.log("B) consultas de conferencia");
const conf2 = await linhas(DEPOIS_SQL);
await caso("ANTES e DEPOIS identicas nas ordens 1 a 11", () => {
  assert.equal(conf1[0].valor, "1");
  assert.deepEqual(conf2.filter((l) => l.ordem < 100), conf1);
});
await caso("verificacoes da DEPOIS: 11 linhas, todas true", () => {
  const v = conf2.filter((l) => l.ordem > 100);
  assert.equal(v.length, 11);
  assert.deepEqual(v.filter((l) => l.valor !== "true"), []);
});
await caso("sem acento, sem espaco duplo ou no inicio da linha, LIMIT no fim, so leitura", () => {
  for (const s of [ANTES_SQL, DEPOIS_SQL]) {
    assert.ok(/^[\x00-\x7F]*$/.test(s)); assert.ok(!/ {2}|^ |\t/m.test(s)); assert.match(s, /LIMIT \d+;\s*$/);
    assert.ok(!/\b(insert|update|delete|drop|alter|create)\b/i.test(s.replace(/^--.*$/gm, "")));
  }
});
await caso("a DEPOIS acusa false se a funcao nao for a nova", async () => {
  await db.exec("BEGIN"); await db.exec(FN_ANTES);
  const r = await linhas(DEPOIS_SQL); await db.exec("ROLLBACK");
  assert.deepEqual(r.filter((l) => l.valor === "false").map((l) => l.item), ["ok: funcao do extrato e a nova"]);
});

console.log("C) movimentos do dono");
const saldo = async (u = D) => Number((await linhas("SELECT saldo_atual s FROM fn_extrato_resumo($1,NULL,false,'2026-12-01','2026-12-31')", [u]))[0].s);
const novo = (u, natureza, valor, conta = true, extra = {}) => db.query(
  "INSERT INTO extrato_lancamentos_manuais (user_id,tipo,valor,motivo,data,categoria,conta_no_saldo,natureza,periodo_inicio,periodo_fim) VALUES ($1,$2,$3,$4,$5,'manual',$6,$7,$8,$9) RETURNING id",
  [u, ["retirada", "aplicacao"].includes(natureza) ? "saida" : "entrada", valor, extra.motivo ?? null, extra.data ?? "2026-12-20", conta, natureza, extra.ini ?? null, extra.fim ?? null]);
const aplicado = async (u) => (await linhas("SELECT mes::text, aplicado::float8 a, resgatado::float8 r, rendimento_aplicado::float8 ra, rendimento_conta::float8 rc, retirado::float8 re FROM fn_aplicacoes_resumo($1,NULL,false)", [u]));
const L = "55555555-5555-4555-8555-555555555555";
await db.exec(`INSERT INTO auth.users VALUES ('${L}','exemplo@exemplo.test')`);
await db.query("INSERT INTO extrato_lancamentos_manuais (user_id,tipo,valor,data) VALUES ($1,'entrada',10000,'2026-12-01')", [L]);
await caso("exemplo: 10.000, aplica 3.000, rende 25 na aplicacao = Extrato 7.000, aplicado 3.025", async () => {
  await novo(L, "aplicacao", 3000); await novo(L, "rendimento", 25, false, { ini: "2026-12-01", fim: "2026-12-31" });
  const [m] = await aplicado(L);
  console.log(`          Extrato ${await saldo(L)}, saldo aplicado ${m.a - m.r + m.ra}`);
  assert.equal(await saldo(L), 7000); assert.equal(m.a - m.r + m.ra, 3025);
});
await caso("resgate, rendimento na conta, retirada e aplicacao antiga (ja saiu do saldo)", async () => {
  await novo(L, "resgate", 500); assert.equal(await saldo(L), 7500);
  await novo(L, "rendimento", 10, true, { ini: "2026-12-05", fim: "2026-12-05" }); assert.equal(await saldo(L), 7510);
  await novo(L, "retirada", 1000); assert.equal(await saldo(L), 6510);
  await novo(L, "aplicacao", 200, false, { data: "2026-11-02" }); assert.equal(await saldo(L), 6510);
  assert.deepEqual(await aplicado(L), [
    { mes: "2026-11-01", a: 200, r: 0, ra: 0, rc: 0, re: 0 },
    { mes: "2026-12-01", a: 3000, r: 500, ra: 25, rc: 10, re: 1000 }]);
});
await caso("com movimentos: so origem e descricao mudam em relacao a funcao antiga", async () => {
  await novo(D, "aplicacao", 77, true, { motivo: "Banco X" }); await novo(D, "retirada", 5, false); await novo(D, "resgate", 9);
  await novo(D, "rendimento", 3, false, { ini: "2026-12-01", fim: "2026-12-31", motivo: "CDB" });
  const nova = await foto();
  await db.exec("BEGIN"); await db.exec(FN_ANTES); const velha = await foto(); await db.exec("ROLLBACK");
  const M = ["retirada_dono", "aplicacao", "resgate", "rendimento"];
  // foto[3n+2] e paginada por origem: compara as listas completas e os resumos.
  for (let i = 0; i < nova.length; i++) {
    if (i % 3 === 2) continue;
    if (i % 3 === 1) { assert.deepEqual(nova[i], velha[i]); continue; }
    const v = new Map(velha[i].map((l) => [l.referencia_id, l]));
    assert.equal(nova[i].length, velha[i].length);
    for (const l of nova[i]) {
      const a = v.get(l.referencia_id);
      if (!M.includes(l.origem)) assert.deepEqual(l, a);
      else assert.deepEqual({ ...l, origem: 0, descricao: 0 }, { ...a, origem: 0, descricao: 0 });
    }
  }
  const d = await linhas("SELECT descricao FROM fn_extrato_eventos_raw($1,NULL,false) WHERE origem = ANY($2) ORDER BY 1", [D, M]);
  assert.deepEqual(d.map((x) => x.descricao), ["Aplicação: Banco X", "Rendimento de 01/12/2026 a 31/12/2026: CDB", "Resgate", "Retirada do dono"]);
});
await caso("checks recusam combinacoes erradas", async () => {
  const ins = (tipo, cat, nat, i, f) => `INSERT INTO extrato_lancamentos_manuais (user_id,tipo,valor,categoria,natureza,periodo_inicio,periodo_fim) VALUES ('${D}','${tipo}',1,'${cat}',${nat ? `'${nat}'` : "NULL"},${i ? `'${i}'` : "NULL"},${f ? `'${f}'` : "NULL"})`;
  await recusa(ins("entrada", "manual", "aplicacao"), /natureza_chk/); await recusa(ins("saida", "manual", "rendimento"), /natureza_chk/);
  await recusa(ins("saida", "balanco", "aplicacao"), /natureza_chk/); await recusa(ins("saida", "manual", "outra"), /natureza_chk/);
  await recusa(ins("entrada", "manual", null, "2026-12-01", "2026-12-02"), /periodo_chk/); await recusa(ins("entrada", "manual", "rendimento", "2026-12-02", "2026-12-01"), /periodo_chk/);
  await recusa(ins("entrada", "manual", "rendimento", "2026-12-02", null), /periodo_chk/);
});

console.log("D) RLS e permissoes (iguais as de hoje)");
const conta = (u) => como(u, "SELECT count(*)::int n FROM extrato_lancamentos_manuais WHERE natureza IS NOT NULL AND user_id = $1", [D]);
await caso("dono e funcionario ativo leem; gerente, outro dono e anon nao", async () => {
  assert.equal((await conta(D))[0].n, 4); assert.equal((await conta(F))[0].n, 4);
  assert.equal((await conta(G))[0].n, 0); assert.equal((await conta(O))[0].n, 0);
});
await caso("fn_aplicacoes_resumo respeita a RLS e recusa anon", async () => {
  const q = "SELECT * FROM fn_aplicacoes_resumo($1,NULL,false)";
  assert.equal((await como(D, q, [D])).length, 1);
  for (const u of [G, O]) assert.equal((await como(u, q, [D])).length, 0);
  await assert.rejects(como(null, q, [D]), /permission denied/);
});
await caso("excluir: so o dono; extrato negado a outro dono", async () => {
  const del = "DELETE FROM extrato_lancamentos_manuais WHERE natureza = 'resgate' AND user_id = $1 RETURNING id";
  assert.equal((await como(F, del, [D])).length, 0); assert.equal((await como(D, del, [D])).length, 1);
  await assert.rejects(como(O, "SELECT * FROM fn_extrato_eventos_raw($1,NULL,false)", [D]), /Acesso negado/);
});

console.log("E) trava e reversao");
await caso("reversao devolve o corpo exato anterior e o mesmo Saldo", async () => {
  const s = await saldo(); await db.exec(REVERSAO);
  assert.equal(await md5fn(), "d19a676635055d22d59a3abf25fe9181"); assert.equal(await saldo(), s);
  await db.exec(MIGRATION); assert.equal(await saldo(), s);
});
await caso("funcao desconhecida em producao: a migration para e nada muda", async () => {
  await db.exec(FN_ANTES.replace("'Venda avulsa'", "'Outra'")); const m = await md5fn();
  await recusa(MIGRATION, /diferente da esperada/); await db.exec("ROLLBACK"); assert.equal(await md5fn(), m);
});
await caso("migration sem DROP, DELETE ou UPDATE; BEGIN, COMMIT e lock_timeout 5s", () => {
  const s = MIGRATION.replace(/--.*$/gm, "");
  assert.ok(!/\b(drop|delete|update|truncate)\b/i.test(s)); assert.match(s, /BEGIN;\s*SET LOCAL lock_timeout = '5s';/); assert.match(s, /COMMIT;/);
});
console.log(`\n${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
