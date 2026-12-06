// CRM — REATIVAÇÃO DE EX-ASSINANTES — prova num Postgres 17 LOCAL (PGlite,
// WebAssembly). Não toca produção. Dados 100% fictícios.
//
//   mkdir -p /tmp/pg && npm i --prefix /tmp/pg @electric-sql/pglite@0.3.16
//   PGLITE_DIR=/tmp/pg node scripts/crm-leads/teste-pglite-reativacao.mjs              # suíte
//   PGLITE_DIR=/tmp/pg node scripts/crm-leads/teste-pglite-reativacao.mjs --mutantes   # + mutantes
//   PGLITE_DIR=/tmp/pg node scripts/crm-leads/teste-pglite-reativacao.mjs --hashes     # md5 do reativacao-2
//
// Carrega as migrations REAIS da fase 1 (SQL 1, 2 e 3), 1C, 1D e da pesquisa
// de feedback (crm_contato_campanha / crm_contato_registrar), roda o
// diagnóstico, aplica a migration duas vezes e cobre: ex-assinante elegível
// (plano pago cancelado, past_due, active vencido, free regredido, Ultra);
// quem renovou/voltou (data_fim futura, data_proxima_cobranca futura, PIX
// pago depois do vencimento, outra conta do mesmo telefone ativa); plano
// ativo; liberação temporária; janela de dias (bordas 3 e 120); opt-out;
// admin/teste/funcionário/gerente; cortesia; bloqueio; celular inválido;
// telefone repetido; já enviado nesta campanha; pausa (dentro/fora, 'falhou'
// não conta); conversa recente; ordem e mesmo lote; limite; user_ids;
// segundo contato (recebeu a anterior há 5+ dias e não respondeu; pausa
// ignora a anterior só nesse modo); privilégios; scripts; rollback.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, "../..");
const ler = (p) => readFileSync(join(raiz, p), "utf8");
const require = createRequire(join(resolve(process.env.PGLITE_DIR ?? "."), "noop.js"));
const { PGlite } = require("@electric-sql/pglite");

const MIGRATION = "supabase/migrations/20261206120000_crm_reativacao_ex_assinantes.sql";
const ANTERIORES = [
  ler("supabase/migrations/20261121120000_crm_leads_1_estrutura.sql"),
  ler("supabase/migrations/20261121120010_crm_leads_2_gravacao.sql"),
  ler("supabase/migrations/20261121120020_crm_leads_3_funil_admin.sql"),
  ler("supabase/migrations/20261121130000_crm_leads_1c_direcao_primeiro_contato.sql"),
  ler("supabase/migrations/20261121140000_crm_leads_1d_teste.sql"),
  ler("supabase/migrations/20261122130000_crm_feedback_pagantes.sql"),
];
const ORIG = {
  mig: ler(MIGRATION),
  rollback: ler("scripts/crm-leads/rollback-reativacao.sql"),
};
const APLICAR = ler("scripts/crm-leads/reativacao-1-aplicar.sql");
const META_ADS = ler("supabase/migrations/20261024130000_meta_ads_cache.sql");
const DIAGNOSTICO = ler("scripts/crm-leads/reativacao-0-diagnostico.sql");
const VERIFICACAO = ler("scripts/crm-leads/reativacao-2-verificacao.sql");

const t1 = ler("scripts/crm-leads/teste-pglite.mjs");
const BASE = t1.slice(t1.indexOf("const BASE = `") + 14, t1.indexOf("`;", t1.indexOf("const BASE = `")));
const COLUNAS_TESTE = `
  ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS trial_canceled boolean DEFAULT false;
  ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS free_trial_ends_at timestamptz DEFAULT NULL;
  ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS data_fim timestamptz DEFAULT NULL;
  ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS data_proxima_cobranca timestamptz DEFAULT NULL;
  ALTER TABLE public.assinaturas ADD COLUMN IF NOT EXISTS liberacao_temp_id uuid DEFAULT NULL;
  ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS nome text;`;
const PADRAO_SUPABASE = `
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`;

const U = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const CEL = (n) => `1199${String(n).padStart(7, "0")}`;          // celular fictício cru
const E164 = (n) => `+55${CEL(n)}`;
const DEPENDENCIAS = ["_crm_pagantes", "_crm_profile_elegivel", "crm_normalizar_telefone", "crm_contato_registrar", "crm_pagantes_contato"];
const NOVA = "crm_reativacao_contato";
const ASSINATURA = "text, integer, integer, integer, integer, boolean, text, integer, integer, uuid[]";
const ADMIN = U(15);
const dias = (n) => `now() - interval '${n} days'`;
const daqui = (n) => `now() + interval '${n} days'`;

async function suite(s, { silencioso = false, comVerificacao = true } = {}) {
  const db = new PGlite();
  const falhas = [];
  const ok = (cond, msg) => {
    if (!cond) falhas.push(msg);
    if (!silencioso) console.log(`${cond ? "OK   " : "FALHA"} ${msg}`);
  };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const como = async (papel, uid) => {
    await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: uid ?? "", role: papel })}', false);`);
    if (papel !== "postgres") await db.exec(`SET ROLE ${papel}`);
  };
  const erro = async (sql, p) => { try { await db.query(sql, p); return ""; } catch (e) { return e.message; } };
  const defs = async (nomes) => JSON.stringify(await q(`
    SELECT p.proname, p.prosrc, pg_get_function_arguments(p.oid) a, pg_get_function_result(p.oid) r, p.prosecdef, p.proconfig, p.proacl::text acl
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY($1) ORDER BY p.proname`, [nomes]));
  // o = {limite, pausa, min, max, segundo, anterior, apos, conversa, ids}
  const lista = async (campanha, o = {}) => {
    const [{ r }] = await q(`SELECT public.crm_reativacao_contato($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid[]) AS r`, [
      campanha, o.limite ?? 50, o.pausa ?? 120, o.min ?? 3, o.max ?? 120, o.segundo ?? false,
      o.anterior ?? null, o.apos ?? 5, o.conversa ?? null, o.ids ?? null]);
    return {
      ids: r.itens.map((i) => i.user_id), n: r.itens.map((i) => +i.user_id.slice(-4)), itens: r.itens,
      total: Number(r.total_elegiveis), pausa: Number(r.excluidos_por_pausa),
    };
  };
  const contato = (campanha, n, resultado, quando) => `('${campanha}', '${U(n)}', '${resultado}', ${resultado === "enviado" ? quando : "NULL"}, ${quando})`;
  const ns = (r) => r.n.join(",");

  try {
    await db.exec(BASE);
    await db.exec(COLUNAS_TESTE);
    await db.exec(PADRAO_SUPABASE);
    await db.exec(META_ADS);
    for (const sql of ANTERIORES) await db.exec(sql);

    // ---------------- cadastros fictícios ----------------
    // ex(n): assinatura paga cancelada que venceu há `venc` dias + PIX pago 30 dias antes do vencimento
    const perfis = [];
    const ass = [];
    const pix = [];
    const ex = (n, o = {}) => {
      perfis.push([n, o.cel === undefined ? CEL(n) : o.cel, o.nome ?? `Pessoa${n} Ficticia`]);
      ass.push({
        n, plano: o.plano ?? "intermediario_mensal", status: o.status ?? "canceled",
        fim: o.fim !== undefined ? o.fim : dias(o.venc ?? 10), prox: o.prox ?? null, lib: o.lib ?? false, bloq: o.bloq ?? false,
        pm: o.cartao ? "credit_card" : "pix",
      });
      if (o.pix !== false && !o.cartao) pix.push([n, dias((o.venc ?? 10) + 30)]); // pagou antes de vencer
    };
    ex(1, { venc: 10, nome: "MARIA silva" });                         // elegível
    ex(2, { venc: 30, cartao: true, nome: "", cel: "(11) 99000-0002" }); // cartão Pagar.me; sem nome
    ex(3, { status: "active", fim: daqui(20) });                      // renovou: data_fim futura
    ex(4, { status: "active", fim: null });                           // plano ativo sem data
    ex(5, { status: "active", venc: 10, prox: daqui(20) });           // renovou no cartão (data_proxima_cobranca futura)
    ex(6, { venc: 10 }); pix.push([6, dias(2)]);                      // PIX pago depois do vencimento
    ex(7, { venc: 15 });                                              // 7 e 8: mesmo telefone...
    ex(8, { cel: CEL(7), status: "active", fim: daqui(20) });         // ...e o 8 voltou a assinar
    ex(9, { venc: 2 });                                               // venceu há 2 dias (< 3)
    ex(10, { venc: 121 });                                            // venceu há 121 dias (> 120)
    ex(11, { venc: 120 });                                            // borda: 120 entra
    ex(12, { venc: 3 });                                              // borda: 3 entra
    ex(13);                                                           // opt-out pelo telefone
    ex(14);                                                           // opt-out pelo vínculo
    ex(15);                                                           // admin
    ex(16);                                                           // conta de teste (linha demonstracao)
    ex(17);                                                           // funcionário
    ex(18);                                                           // gerente de filial
    ex(19, { pix: false });                                           // cortesia: nunca pagou
    ex(20, { bloq: true });                                           // bloqueada pelo admin
    ex(21, { cel: null });                                            // sem celular
    ex(22, { cel: "1133334444" });                                    // fixo
    ex(23, { cel: "+351912345678" });                                 // estrangeiro
    ex(24, { venc: 40 });                                             // 24 e 25: mesmo telefone, sai o 24
    ex(25, { venc: 5, cel: CEL(24), nome: "Zeca" });
    ex(26);                                                           // já recebeu NESTA campanha
    ex(27);                                                           // recebeu OUTRA há 10 dias: pausa
    ex(28, { venc: 45 });                                             // recebeu OUTRA há 200 dias: entra
    ex(29, { venc: 50 });                                             // só falhou em OUTRA: entra
    ex(30, { venc: 10 });                                             // falhou NESTA: entra por último
    ex(31, { plano: "free", status: "active", venc: 20 });            // regrediu para free: entra
    ex(32, { plano: "trial", venc: 10 });                             // plano trial: fora
    ex(33, { plano: "free", status: "active", venc: 10, lib: true }); // liberação temporária: fora
    ex(34, { fim: null });                                            // sem vencimento: fora
    ex(35, { fim: daqui(5) });                                        // cancelou mantendo acesso: fora
    ex(36, { status: "past_due", venc: 8 });                          // cobrança falhou: entra
    ex(37, { status: "active", venc: 5 });                            // active vencido (cron não rodou): entra
    ex(38, { plano: "profissional_ultra_anual", venc: 60 });          // Ultra anual: entra
    ex(39, { venc: 10 });                                             // empate de dias com o 1: depois dele

    await db.exec(`
      INSERT INTO profiles (user_id, celular, nome) VALUES
        ${perfis.map(([n, c, nm]) => `('${U(n)}', ${c === null ? "NULL" : `'${c}'`}, '${nm}')`).join(",\n        ")};
      INSERT INTO assinaturas (user_id, plano_tipo, status, data_fim, data_proxima_cobranca, liberacao_temp_id, bloqueado_admin,
                               payment_method, payment_provider, data_inicio) VALUES
        ${ass.map((a) => `('${U(a.n)}', '${a.plano}', '${a.status}', ${a.fim ?? "NULL"}, ${a.prox ?? "NULL"},
          ${a.lib ? "gen_random_uuid()" : "NULL"}, ${a.bloq}, '${a.pm}', 'pagarme', ${dias(70)})`).join(",\n        ")};
      INSERT INTO assinaturas (user_id, plano_tipo, status) VALUES ('${U(16)}', 'demonstracao', 'active');
      INSERT INTO pagamentos_pix (user_id, status, paid_at, valor_centavos) VALUES
        ${pix.map(([n, quando]) => `('${U(n)}', 'paid', ${quando}, 3990)`).join(",\n        ")};
      INSERT INTO user_roles VALUES ('${ADMIN}', 'admin');
      INSERT INTO loja_funcionarios VALUES ('${U(17)}');
      INSERT INTO empresa_usuarios VALUES ('${U(18)}');
      INSERT INTO crm_leads (telefone_e164, primeiro_contato_em, ultimo_contato_em, opt_out, opt_out_em, opt_out_origem)
        VALUES ('${E164(13)}', now(), now(), true, now(), 'admin');
      INSERT INTO crm_leads (telefone_e164, primeiro_contato_em, ultimo_contato_em, opt_out, opt_out_em, opt_out_origem, cadastro_user_id, vinculo_metodo)
        VALUES ('+5521988887777', now(), now(), true, now(), 'n8n', '${U(14)}', 'manual');`);

    const depsAntes = await defs(DEPENDENCIAS);

    // ---------------- diagnóstico (antes de aplicar) ----------------
    const [dg] = await q(DIAGNOSTICO);
    ok(dg.ok_dependencias === true && dg.ok_feedback_aplicado === true && dg.ok_colunas === true && dg.ok_funcao_ainda_nao_existe === true,
      `diagnóstico: ok_* = true antes de aplicar (${JSON.stringify([dg.ok_dependencias, dg.ok_feedback_aplicado, dg.ok_colunas, dg.ok_funcao_ainda_nao_existe])})`);
    ok(!JSON.stringify(dg).includes("0000-0000") && !JSON.stringify(dg).includes("+55") && !JSON.stringify(dg).includes("Ficticia"),
      "diagnóstico: nenhum id, telefone ou nome");
    ok(Number(dg.ja_renovaram) === 6 && Number(dg.pix_pago_apos_vencimento) === 1 && Number(dg.excl_outra_conta_ativa) === 1
       && Number(dg.excl_opt_out) === 2 && Number(dg.bloqueados_admin_na_janela) === 1 && Number(dg.excl_admin_teste_funcionario) === 4,
      `diagnóstico: com acesso hoje 6 (3,4,5,8, 33 liberação, 35 cancelou mantendo acesso), pix depois 1, outra conta ativa 1, opt-out 2, bloqueado 1, admin/teste/func/gerente 4 (${JSON.stringify(dg)})`);
    ok(/canceled \/ intermediario_mensal \/ fim passada: \d+/.test(dg.status_plano_pagaram) && /free \/ fim passada|active \/ free \/ fim passada/.test(dg.status_plano_pagaram),
      `diagnóstico: distribuição de status/plano (${dg.status_plano_pagaram})`);

    // ---------------- aplicação 2x, verificação ----------------
    ok(APLICAR === ORIG.mig, "reativacao-1-aplicar.sql = migration (mesmo conteúdo)");
    await db.exec(s.mig);
    await db.exec(s.mig);
    if (comVerificacao) {
      const [v] = await q(VERIFICACAO);
      const oks = Object.entries(v).filter(([k]) => k.startsWith("ok_"));
      ok(oks.length === 8 && oks.every(([, x]) => x === true), `reativacao-2-verificacao: ${oks.length} ok_* = true (${oks.filter(([, x]) => x !== true).map(([k]) => k).join(", ") || "todas"})`);
      ok(Number(v.info_total_elegiveis) === Number(dg.elegiveis_telefones), `verificação: total = elegiveis_telefones do diagnóstico sem envios (${v.info_total_elegiveis}/${dg.elegiveis_telefones})`);
    }
    ok(await defs(DEPENDENCIAS) === depsAntes, "dependências (_crm_pagantes, _crm_profile_elegivel, telefone, registrar, pagantes) intactas");
    const [d2] = await q(DIAGNOSTICO);
    ok(d2.ok_funcao_ainda_nao_existe === false, "diagnóstico depois de aplicar acusa que a função já existe");

    // Envios antigos (direto na tabela, como postgres)
    await db.exec(`INSERT INTO crm_contato_campanha (campanha, destinatario_user_id, resultado, enviado_em, atualizado_em) VALUES
      ${contato("reat_dez", 26, "enviado", dias(50))},
      ${contato("reat_dez", 30, "falhou", dias(1))},
      ${contato("outra", 27, "enviado", dias(10))},
      ${contato("outra", 28, "enviado", dias(200))},
      ${contato("outra", 29, "falhou", dias(2))};`);

    // ---------------- elegibilidade ----------------
    let r = await lista("reat_dez");
    const ESPERADO = [12, 37, 36, 1, 39, 31, 2, 24, 28, 29, 38, 11, 30];
    ok(ns(r) === ESPERADO.join(","), `reat_dez: ordem por dias vencido (menos primeiro), user_id no empate, quem falhou por último (${ns(r)})`);
    ok(r.total === 13, `total_elegiveis = 13 (${r.total})`);
    ok(r.pausa === 1, `excluidos_por_pausa = 1: o 27 (${r.pausa})`);
    const fora = { 3: "renovou (data_fim futura)", 4: "plano ativo", 5: "renovou (próxima cobrança futura)", 6: "PIX pago depois do vencimento",
      7: "outra conta do telefone voltou a assinar", 8: "assinante ativo", 9: "venceu há 2 dias", 10: "venceu há 121 dias", 13: "opt-out telefone",
      14: "opt-out vínculo", 15: "admin", 16: "conta de teste", 17: "funcionário", 18: "gerente de filial", 19: "cortesia sem pagamento",
      20: "bloqueada", 21: "sem celular", 22: "fixo", 23: "estrangeiro", 25: "telefone repetido", 26: "já enviado nesta campanha",
      27: "pausa", 32: "plano trial", 33: "liberação temporária", 34: "sem vencimento", 35: "cancelou mantendo acesso" };
    for (const [n, motivo] of Object.entries(fora)) ok(!r.ids.includes(U(+n)), `fora: ${n} (${motivo})`);
    const it1 = r.itens.find((i) => i.user_id === U(1));
    ok(JSON.stringify(Object.keys(it1).sort()) === '["dias_vencido","primeira_palavra","telefone","user_id"]', "item só com user_id, primeira_palavra, telefone e dias_vencido");
    ok(it1.telefone === E164(1) && it1.primeira_palavra === "MARIA" && it1.dias_vencido === 10, `item do 1: telefone, 1ª palavra crua, 10 dias (${JSON.stringify({ ...it1, telefone: "…" })})`);
    ok(r.itens.find((i) => i.user_id === U(2))?.primeira_palavra === "" && r.itens.find((i) => i.user_id === U(2))?.telefone === E164(2),
      "nome vazio = '' e celular formatado normalizado");
    ok(r.itens.find((i) => i.user_id === U(24))?.dias_vencido === 40, "telefone repetido: sai o de menor user_id (24, 40 dias), não o 25");
    ok(r.itens.find((i) => i.user_id === U(11))?.dias_vencido === 120 && r.itens.find((i) => i.user_id === U(12))?.dias_vencido === 3, "bordas: 120 e 3 dias entram");
    ok(new Set(r.itens.map((i) => i.telefone)).size === r.itens.length, "um telefone por pessoa");
    ok(JSON.stringify(await lista("reat_dez")) === JSON.stringify(r), "mesmo lote ao repetir (2 chamadas = mesmo resultado)");

    r = await lista("reat_dez", { limite: 3 });
    ok(ns(r) === "12,37,36" && r.total === 13, `limite 3: os 3 mais quentes; total continua 13 (${ns(r)}/${r.total})`);
    r = await lista("reat_dez", { limite: 12 });
    ok(!r.ids.includes(U(30)) && r.ids.length === 12, "limite 12: quem falhou (30) fica para o próximo lote");

    r = await lista("reat_dez", { min: 0, max: 365 });
    ok(r.ids.includes(U(9)) && r.ids.includes(U(10)) && r.total === 15, `janela 0–365: 9 (2 dias) e 10 (121 dias) entram (${r.total})`);
    r = await lista("reat_dez", { min: 10, max: 30 });
    ok(ns(r) === "1,39,31,2,30", `janela 10–30 (${ns(r)})`);

    r = await lista("reat_jan");
    ok(!r.ids.includes(U(26)) && ns(r) === "12,37,36,1,30,39,31,2,24,28,29,38,11" && r.total === 13 && r.pausa === 2,
      `outra campanha: 26 (recebeu reat_dez há 50 dias) vai para a pausa; 30 deixa de ser 'falhou' e entra na ordem (${ns(r)}/${r.total}/${r.pausa})`);
    r = await lista("reat_dez", { pausa: 365 });
    ok(!r.ids.includes(U(28)) && r.pausa === 2 && r.total === 12, `pausa 365: o 28 (200 dias) sai; pausa 2 (${r.total}/${r.pausa})`);
    r = await lista("reat_dez", { pausa: 30 });
    ok(!r.ids.includes(U(27)) && r.ids.includes(U(28)), "pausa 30: 27 (10 dias) fora, 28 dentro");
    ok(r.ids.includes(U(29)), "'falhou' em outra campanha não bloqueia (29)");

    r = await lista("reat_dez", { ids: [U(1), U(3), U(27), U(13)] });
    ok(ns(r) === "1" && r.total === 1 && r.pausa === 1, `user_ids: só as contas pedidas, regras valendo (${ns(r)}/${r.total}/${r.pausa})`);
    r = await lista("reat_dez", { ids: [U(99)] });
    ok(r.ids.length === 0 && r.total === 0 && r.pausa === 0, "user_ids sem ninguém elegível: lista vazia");

    // ---------------- conversa recente (exclui_respondeu_apos_dias) ----------------
    await db.exec(`
      INSERT INTO crm_leads (telefone_e164, primeiro_contato_em, ultimo_contato_em, ultima_msg_lead_em)
        VALUES ('${E164(39)}', ${dias(3)}, ${dias(3)}, NULL),
               ('${E164(1)}', ${dias(1)}, ${dias(1)}, NULL),
               ('${E164(12)}', ${dias(4)}, ${dias(4)}, ${dias(4)});
      INSERT INTO crm_lead_mensagens (lead_id, wa_message_id, direcao, autor, texto, enviada_em)
        SELECT id, 'M-39', 'entrada', 'lead', 'oi', ${dias(3)} FROM crm_leads WHERE telefone_e164 = '${E164(39)}';
      INSERT INTO crm_lead_mensagens (lead_id, wa_message_id, direcao, autor, texto, enviada_em)
        SELECT id, 'M-1', 'saida', 'humano', 'oi', ${dias(1)} FROM crm_leads WHERE telefone_e164 = '${E164(1)}';`);
    r = await lista("reat_dez", { conversa: 7 });
    ok(!r.ids.includes(U(39)) && !r.ids.includes(U(12)) && r.ids.includes(U(1)) && r.total === 11,
      `conversa 7 dias: 39 (mensagem de entrada há 3) e 12 (ultima_msg_lead_em há 4) saem; 1 (só saída) fica (${r.total})`);
    r = await lista("reat_dez", { conversa: 2 });
    ok(r.ids.includes(U(39)) && r.ids.includes(U(12)) && r.total === 13, "conversa 2 dias: os dois voltam");
    ok((await lista("reat_dez")).total === 13, "sem exclui_respondeu_apos_dias: ninguém sai por conversa");

    // ---------------- segundo contato ----------------
    // 41: outra conta (sem assinatura) com o MESMO telefone do 38; recebeu reat_1 por ela
    await db.exec(`INSERT INTO profiles (user_id, celular, nome) VALUES ('${U(41)}', '${CEL(38)}', 'Outra Conta');`);
    await db.exec(`INSERT INTO crm_contato_campanha (campanha, destinatario_user_id, resultado, enviado_em, atualizado_em) VALUES
      ${contato("reat_1", 1, "enviado", dias(6))},
      ${contato("reat_1", 12, "enviado", dias(3))},
      ${contato("reat_1", 37, "enviado", dias(7))},
      ${contato("reat_1", 36, "enviado", dias(7))},
      ${contato("reat_1", 31, "enviado", dias(8))},
      ${contato("reat_1", 28, "enviado", dias(6))},
      ${contato("reat_1", 29, "enviado", dias(6))},
      ${contato("reat_1", 24, "falhou", dias(6))},
      ${contato("reat_1", 41, "enviado", dias(6))},
      ${contato("outra2", 29, "enviado", dias(20))};
      INSERT INTO crm_leads (telefone_e164, primeiro_contato_em, ultimo_contato_em, ultima_msg_lead_em)
        VALUES ('${E164(37)}', ${dias(10)}, ${dias(2)}, NULL),
               ('${E164(36)}', ${dias(10)}, ${dias(1)}, ${dias(1)}),
               ('${E164(31)}', ${dias(12)}, ${dias(10)}, ${dias(10)});
      INSERT INTO crm_lead_mensagens (lead_id, wa_message_id, direcao, autor, texto, enviada_em)
        SELECT id, 'M-37', 'entrada', 'lead', 'quero voltar', ${dias(2)} FROM crm_leads WHERE telefone_e164 = '${E164(37)}';
      INSERT INTO crm_lead_mensagens (lead_id, wa_message_id, direcao, autor, texto, enviada_em)
        SELECT id, 'M-31', 'entrada', 'lead', 'oi', ${dias(10)} FROM crm_leads WHERE telefone_e164 = '${E164(31)}';`);
    const seg = { segundo: true, anterior: "reat_1" };
    r = await lista("reat_2", seg);
    ok(ns(r) === "1,31,28,38", `segundo contato: só quem recebeu reat_1 há 5+ dias e não respondeu, por dias; 38 recebeu pela outra conta do mesmo telefone (${ns(r)})`);
    ok(r.total === 4 && r.pausa === 1, `segundo contato: total 3, pausa 1 (o 29, por outra2) (${r.total}/${r.pausa})`);
    const foraSeg = { 12: "recebeu há só 3 dias", 37: "respondeu (mensagem de entrada depois)", 36: "respondeu (ultima_msg_lead_em depois)",
      2: "não recebeu a anterior", 24: "só falhou na anterior", 29: "pausa por OUTRA campanha continua", 39: "não recebeu a anterior" };
    for (const [n, motivo] of Object.entries(foraSeg)) ok(!r.ids.includes(U(+n)), `segundo contato, fora: ${n} (${motivo})`);
    ok(r.ids.includes(U(31)), "segundo contato: mensagem de ANTES do envio não conta como resposta (31)");
    r = await lista("reat_2", { ...seg, apos: 2 });
    ok(r.ids.includes(U(12)) && r.total === 5, `dias_apos_anterior 2: o 12 (3 dias) entra (${r.total})`);
    r = await lista("reat_2", { ...seg, apos: 7 });
    ok(ns(r) === "31", `dias_apos_anterior 7: só o 31 (8 dias) (${ns(r)})`);
    r = await lista("reat_2");
    ok(ns(r) === "30,39,2,24,11" && r.pausa === 10,
      `modo normal: os 8 telefones que receberam reat_1 vão para a PAUSA (a anterior só é ignorada no segundo contato) + 26 e 27 (${ns(r)}/${r.pausa})`);
    r = await lista("reat_2", { segundo: true, anterior: "outra" });
    ok(ns(r) === "27" && r.pausa === 1,
      `segundo contato de 'outra': o 27 (recebeu 'outra' há 10 dias) entra porque a anterior não conta; o 28 recebeu reat_1 há 6 dias: pausa (o 38 nunca recebeu 'outra': nem conta) (${ns(r)}/${r.pausa})`);
    await db.exec(`INSERT INTO crm_contato_campanha (campanha, destinatario_user_id, resultado, enviado_em, atualizado_em) VALUES
      ${contato("reat_2", 1, "enviado", dias(0))};`);
    r = await lista("reat_2", seg);
    ok(ns(r) === "31,28,38", `segundo contato: quem já recebeu reat_2 sai (${ns(r)})`);
    r = await lista("reat_2", { ...seg, ids: [U(31), U(12)] });
    ok(ns(r) === "31" && r.total === 1, "segundo contato com user_ids");

    // ---------------- validações no banco ----------------
    const chamar = (a) => erro(`SELECT public.crm_reativacao_contato($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid[])`, a);
    const B = ["reat_x", 15, 120, 3, 120, false, null, 5, null, null];
    const com = (i, v) => B.map((x, j) => (j === i ? v : x));
    for (const [args, nome] of [
      [com(0, "AB"), "campanha curta"], [com(0, "Reat"), "campanha maiúscula"], [com(0, null), "campanha nula"],
      [com(1, 0), "limite 0"], [com(1, 51), "limite 51"], [com(2, 29), "pausa 29"], [com(2, 366), "pausa 366"],
      [com(3, -1), "min -1"], [com(3, 366), "min 366"], [com(4, 0), "max 0"], [com(4, 366), "max 366"],
      [[...B.slice(0, 3), 30, 30, ...B.slice(5)], "max = min"], [[...B.slice(0, 3), 40, 30, ...B.slice(5)], "max < min"],
      [com(5, null), "segundo nulo"], [com(6, "reat_1"), "anterior sem segundo contato"],
      [[...B.slice(0, 5), true, null, 5, null, null], "segundo sem anterior"], [[...B.slice(0, 5), true, "reat_x", 5, null, null], "anterior = campanha"],
      [[...B.slice(0, 5), true, "Reat 1", 5, null, null], "anterior inválida"],
      [[...B.slice(0, 5), true, "reat_1", 1, null, null], "dias_apos 1"], [[...B.slice(0, 5), true, "reat_1", 31, null, null], "dias_apos 31"],
      [com(8, 0), "conversa 0"], [com(8, 91), "conversa 91"],
    ]) ok(/inválid/.test(await chamar(args)), `recusa ${nome}`);
    ok(/user_ids inválido/.test(await chamar(com(9, Array.from({ length: 11 }, (_, i) => U(i + 1))))), "recusa 11 user_ids");
    ok(/user_ids inválido/.test(await chamar(com(9, []))), "recusa user_ids vazio");
    ok((await chamar(B)) === "" && (await chamar([...B.slice(0, 3), 0, 1, true, "reat_1", 2, 1, null])) === ""
       && (await chamar([...B.slice(0, 3), 364, 365, true, "reat_1", 30, 90, [U(1)]])) === "", "aceita as bordas válidas");

    // ---------------- privilégios ----------------
    for (const [papel, uid] of [["anon", null], ["authenticated", U(1)], ["authenticated", ADMIN]]) {
      await como(papel, uid);
      ok(/permission denied/.test(await erro("SELECT public.crm_reativacao_contato('reat_dez', 15, 120, 3, 120)")),
        `${papel}${uid === ADMIN ? " (admin)" : ""} sem EXECUTE`);
    }
    await como("service_role");
    ok((await erro("SELECT public.crm_reativacao_contato('reat_dez', 15, 120, 3, 120)")) === "", "service_role executa");
    await db.exec("RESET ROLE");

    // ---------------- nada gravado ----------------
    const [{ n: linhasTabela }] = await q("SELECT count(*)::int n FROM crm_contato_campanha");
    await lista("reat_dez");
    const [{ n: depois }] = await q("SELECT count(*)::int n FROM crm_contato_campanha");
    ok(linhasTabela === depois, "a lista não grava nada");

    // ---------------- rollback ----------------
    const antesRb = JSON.stringify(await lista("reat_dez"));
    await db.exec(s.rollback);
    const [{ f1 }] = await q(`SELECT to_regprocedure('public.crm_reativacao_contato(${ASSINATURA})') f1`);
    ok(f1 === null, "rollback apaga a função");
    ok(await defs(DEPENDENCIAS) === depsAntes, "rollback não mexe nas dependências");
    const [{ n: aposRb }] = await q("SELECT count(*)::int n FROM crm_contato_campanha");
    ok(aposRb === depois, "rollback não apaga o registro de envios");
    const [d3] = await q(DIAGNOSTICO);
    ok(d3.ok_funcao_ainda_nao_existe === true, "diagnóstico depois do rollback: função não existe");
    await db.exec(s.mig);
    ok(JSON.stringify(await lista("reat_dez")) === antesRb, "reaplicar depois do rollback devolve o mesmo lote (pausa e envios mantidos)");
  } catch (e) {
    ok(false, `exceção: ${e.message}`);
  } finally {
    await db.close();
  }
  return falhas;
}

// ---------------------------------------------------------------------------
// Verificações estáticas
// ---------------------------------------------------------------------------
function estaticas() {
  const falhas = [];
  const ok = (c, m) => { console.log(`${c ? "OK   " : "FALHA"} ${m}`); if (!c) falhas.push(m); };
  const sc = ORIG.mig.replace(/--.*$/gm, "");
  ok(/^\s*BEGIN;/m.test(sc) && /COMMIT;\s*$/.test(sc), "migration em BEGIN/COMMIT");
  ok(/SET LOCAL lock_timeout = '3s';/.test(ORIG.mig) && /SET LOCAL statement_timeout = '60s';/.test(ORIG.mig), "lock_timeout 3s e statement_timeout 60s");
  const criadas = [...sc.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
  ok(JSON.stringify(criadas) === JSON.stringify([NOVA]), `só cria a função nova (${criadas.join(", ")})`);
  ok(!/CREATE\s+TABLE|ALTER\s+TABLE|\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+public\.|INSERT\s+INTO/i.test(sc),
    "nenhuma tabela criada/alterada; nenhum DROP/TRUNCATE/DELETE/UPDATE/INSERT");
  ok(/SECURITY DEFINER\s+SET search_path = public/.test(sc), "SECURITY DEFINER com search_path fixo");
  ok(sc.includes(`REVOKE ALL ON FUNCTION public.${NOVA}(${ASSINATURA})\n  FROM PUBLIC, anon, authenticated;`)
     && sc.includes(`GRANT EXECUTE ON FUNCTION public.${NOVA}(${ASSINATURA})\n  TO service_role;`), "EXECUTE só para service_role");
  ok(!/\bemail\b/i.test(sc) && !/valor_centavos/.test(sc), "migration não lê e-mail nem valores");
  ok(ORIG.rollback.startsWith("-- NÃO RODE, só em emergência") && ORIG.rollback.includes(`DROP FUNCTION IF EXISTS public.${NOVA}(${ASSINATURA});`),
    "rollback começa com 'NÃO RODE, só em emergência' e apaga a função");
  ok(!/CREATE OR REPLACE|ALTER TABLE|DROP TABLE/i.test(ORIG.rollback.replace(/--.*$/gm, "")), "rollback não recria nada nem apaga tabela");
  ok(!/\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|GRANT|REVOKE|TRUNCATE)\b/i.test((DIAGNOSTICO + VERIFICACAO).replace(/--.*$/gm, "").replace(/'[^']*'/g, "")),
    "diagnóstico e verificação são só leitura");
  ok(!/\bemail\b/i.test(DIAGNOSTICO.replace(/--.*$/gm, "")) && !/pf\.nome|\bnome\b\s*(,|FROM)/i.test(DIAGNOSTICO.replace(/--.*$/gm, "")),
    "diagnóstico não lê e-mail nem nome");
  ok(!/MD5_/.test(VERIFICACAO), "reativacao-2-verificacao com o md5 preenchido");
  return falhas;
}

// ---------------------------------------------------------------------------
// Mutantes: cada um TEM que derrubar a suíte (rodam sem a verificação por md5).
// ---------------------------------------------------------------------------
const MUTANTES = [
  { nome: "regra 'já renovou' removida", de: "WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta", para: "WHERE NOT g.optout AND NOT g.ja_nesta" },
  { nome: "renovou: sem olhar data_proxima_cobranca", de: "(a.data_fim IS NULL OR a.data_proxima_cobranca > now())", para: "(a.data_fim IS NULL)" },
  { nome: "renovou: sem olhar PIX pago depois do vencimento", de: "\n             OR EXISTS (SELECT 1 FROM public.pagamentos_pix pp\n                         WHERE pp.user_id = cel.uid AND pp.status = 'paid' AND pp.paid_at >= cel.data_fim)", para: "" },
  { nome: "renovou: sem olhar outra conta do mesmo telefone", de: "\n             OR cel.tel IN (SELECT tel FROM tel_vigentes WHERE tel IS NOT NULL)", para: "" },
  { nome: "liberação temporária entra", de: "     WHERE a.liberacao_temp_id IS NOT NULL\n        OR (", para: "     WHERE (" },
  { nome: "sem janela de dias", de: "SELECT * FROM janela j WHERE j.dias BETWEEN p_dias_vencido_min AND p_dias_vencido_max", para: "SELECT * FROM janela j" },
  { nome: "janela sem o mínimo", de: "j.dias BETWEEN p_dias_vencido_min AND p_dias_vencido_max", para: "j.dias <= p_dias_vencido_max" },
  { nome: "janela exclusiva no máximo (120 sai)", de: "j.dias BETWEEN p_dias_vencido_min AND p_dias_vencido_max", para: "j.dias >= p_dias_vencido_min AND j.dias < p_dias_vencido_max" },
  { nome: "plano free regredido fica fora", de: " OR a.plano_tipo::text = 'free')\n       AND a.data_fim IS NOT NULL", para: ")\n       AND a.data_fim IS NOT NULL" },
  { nome: "plano trial entra", de: " OR a.plano_tipo::text = 'free')\n       AND a.data_fim IS NOT NULL", para: " OR a.plano_tipo::text IN ('free', 'trial'))\n       AND a.data_fim IS NOT NULL" },
  { nome: "sem exigir pagamento real", de: "SELECT p.user_id AS uid FROM public._crm_pagantes(ARRAY(SELECT uid FROM na_janela)) p", para: "SELECT uid FROM na_janela" },
  { nome: "admin / conta de teste / funcionário entram", de: "     WHERE public._crm_profile_elegivel(pf.user_id)\n", para: "" },
  { nome: "telefone fixo entra (qualquer +55)", de: "SELECT * FROM base WHERE tel ~ '^\\+55[1-9]{2}9[0-9]{8}$'", para: "SELECT * FROM base WHERE tel ~ '^\\+55'" },
  { nome: "opt-out pelo telefone ignorado", de: "(EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.telefone_e164 = cel.tel)\n             OR ", para: "(" },
  { nome: "opt-out pelo vínculo ignorado", de: "\n             OR EXISTS (SELECT 1 FROM public.crm_leads l WHERE l.opt_out AND l.cadastro_user_id = cel.uid)", para: "" },
  { nome: "sem dedupe por telefone", de: "     GROUP BY a.tel\n", para: "     GROUP BY a.tel, a.uid\n" },
  { nome: "dedupe pega o maior user_id", de: "(array_agg(a.uid ORDER BY a.uid))[1] AS uid", para: "(array_agg(a.uid ORDER BY a.uid DESC))[1] AS uid" },
  { nome: "dias do grupo de outra conta", de: "(array_agg(a.dias ORDER BY a.uid))[1] AS dias", para: "(array_agg(a.dias ORDER BY a.uid DESC))[1] AS dias" },
  { nome: "já enviado nesta campanha entra", de: "WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta", para: "WHERE NOT g.optout AND NOT g.renovou" },
  { nome: "pausa ignorada", de: "SELECT * FROM candidatos c WHERE NOT c.em_pausa", para: "SELECT * FROM candidatos c" },
  { nome: "'falhou' conta para a pausa", de: "WHERE k.resultado = 'enviado' AND k.enviado_em > now() - make_interval(days => p_pausa_dias)", para: "WHERE (k.resultado = 'falhou' OR k.enviado_em > now() - make_interval(days => p_pausa_dias))" },
  { nome: "pausa com prazo fixo de 120", de: "AND k.enviado_em > now() - make_interval(days => p_pausa_dias)", para: "AND k.enviado_em > now() - interval '120 days'" },
  { nome: "pausa nunca ignora a anterior", de: "                      AND NOT (p_segundo_contato AND k.campanha = p_campanha_anterior)\n", para: "" },
  // (equivalentes, fora da lista: "anterior_em IS NOT NULL" é redundante com a comparação de data, e
  //  "'falhou' na anterior vale" não muda nada porque 'falhou' sempre tem enviado_em nulo — CHECK da tabela)
  { nome: "segundo contato: não exige ter recebido a anterior", de: "        OR (g.anterior_em IS NOT NULL\n            AND g.anterior_em <= now() - make_interval(days => p_dias_apos_anterior)\n", para: "        OR (true\n" },
  { nome: "segundo contato: sem esperar dias_apos_anterior", de: "            AND g.anterior_em <= now() - make_interval(days => p_dias_apos_anterior)\n", para: "" },
  { nome: "segundo contato: resposta ignorada", de: "            AND NOT g.respondeu)", para: ")" },
  { nome: "segundo contato: resposta só pelas mensagens", de: "              EXISTS (SELECT 1 FROM public.crm_leads l\n                       WHERE l.telefone_e164 = a.tel AND l.ultima_msg_lead_em > a.anterior_em)\n              OR ", para: "              " },
  { nome: "segundo contato: resposta só pelo ultima_msg_lead_em", de: "\n              OR EXISTS (SELECT 1 FROM public.crm_leads l JOIN public.crm_lead_mensagens m ON m.lead_id = l.id\n                          WHERE l.telefone_e164 = a.tel AND m.direcao = 'entrada' AND m.enviada_em > a.anterior_em)", para: "" },
  { nome: "segundo contato: mensagem antiga conta como resposta", de: "AND m.direcao = 'entrada' AND m.enviada_em > a.anterior_em", para: "AND m.direcao = 'entrada'" },
  { nome: "segundo contato: qualquer campanha vale como anterior", de: "WHERE p_segundo_contato AND k.campanha = p_campanha_anterior AND k.resultado = 'enviado'", para: "WHERE p_segundo_contato AND k.resultado = 'enviado'" },
  { nome: "segundo contato: anterior só pela conta (não pelo telefone)", de: "WHERE p_segundo_contato AND k.campanha = p_campanha_anterior AND k.resultado = 'enviado'\n               AND (k.uid = cel.uid OR k.tel = cel.tel)", para: "WHERE p_segundo_contato AND k.campanha = p_campanha_anterior AND k.resultado = 'enviado'\n               AND k.uid = cel.uid" },
  { nome: "conversa recente ignorada", de: "WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta AND NOT g.conversando", para: "WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta" },
  { nome: "conversa recente conta saída", de: "WHERE l.telefone_e164 = cel.tel AND m.direcao = 'entrada'\n", para: "WHERE l.telefone_e164 = cel.tel\n" },
  { nome: "excluidos_por_pausa conta quem já recebeu nesta", de: "SELECT * FROM segundo_ok g WHERE NOT g.optout AND NOT g.renovou AND NOT g.ja_nesta AND NOT g.conversando", para: "SELECT * FROM segundo_ok g WHERE NOT g.optout AND NOT g.renovou AND (NOT g.ja_nesta OR g.em_pausa) AND NOT g.conversando" },
  { nome: "total_elegiveis = tamanho do lote", de: "'total_elegiveis', (SELECT count(*) FROM elegiveis)", para: "'total_elegiveis', (SELECT count(*) FROM lote)" },
  { nome: "ordem: mais antigos primeiro", de: "     ORDER BY e.falhou_antes, e.dias, e.uid\n", para: "     ORDER BY e.falhou_antes, e.dias DESC, e.uid\n" },
  { nome: "ordem: quem falhou não vai para o fim", de: "     ORDER BY e.falhou_antes, e.dias, e.uid\n", para: "     ORDER BY e.dias, e.uid\n" },
  { nome: "sem limite", de: "     LIMIT p_limite\n", para: "" },
  { nome: "filtro user_ids ignorado", de: "       AND (p_user_ids IS NULL OR a.user_id = ANY (p_user_ids))\n", para: "" },
  { nome: "aceita max = min", de: "IF p_dias_vencido_max <= p_dias_vencido_min THEN", para: "IF p_dias_vencido_max < p_dias_vencido_min THEN" },
  { nome: "aceita anterior = campanha", de: " OR p_campanha_anterior = p_campanha THEN", para: " THEN" },
  { nome: "sem REVOKE", de: `REVOKE ALL ON FUNCTION public.${NOVA}(${ASSINATURA})\n  FROM PUBLIC, anon, authenticated;`, para: "" },
  { nome: "rollback sem apagar a função", alvo: "rollback", de: `DROP FUNCTION IF EXISTS public.${NOVA}(${ASSINATURA});`, para: "" },
];

function aplicarMutante(m) {
  const s = { ...ORIG };
  const alvo = m.alvo ?? "mig";
  const antes = s[alvo];
  s[alvo] = antes.replace(m.de, () => m.para);
  if (s[alvo] === antes) throw new Error(`mutante "${m.nome}" não achou o trecho`);
  return s;
}

if (process.argv.includes("--hashes")) {
  const db = new PGlite();
  await db.exec(BASE); await db.exec(COLUNAS_TESTE); await db.exec(META_ADS);
  for (const sql of ANTERIORES) await db.exec(sql);
  await db.exec(ORIG.mig);
  console.log((await db.query(`SELECT md5(regexp_replace(prosrc, '\\s+', ' ', 'g')) h FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname = $1`, [NOVA])).rows[0].h);
  await db.close();
  process.exit(0);
}
const falhasEst = estaticas();
console.log("\n--- suíte ---");
const falhas = await suite(ORIG);
let falhasMut = 0;
if (process.argv.includes("--mutantes")) {
  console.log("\n--- mutantes (cada um precisa ser MORTO; sem a verificação por md5) ---");
  const base = await suite(ORIG, { silencioso: true, comVerificacao: false });
  console.log(base.length === 0 ? "OK    suíte sem a verificação passa sem mutação" : `FALHA suíte sem a verificação: ${base.join(" | ")}`);
  if (base.length) falhasMut++;
  for (const m of MUTANTES) {
    const f = await suite(aplicarMutante(m), { silencioso: true, comVerificacao: false });
    const morto = f.length > 0;
    if (!morto) falhasMut++;
    console.log(`${morto ? "MORTO" : "VIVO!"} ${m.nome}${morto ? ` — ${f.length} verificação(ões):` : ""}`);
    for (const x of f.slice(0, 2)) console.log(`        · ${x.slice(0, 120)}`);
  }
  console.log(`(${MUTANTES.length} mutantes)`);
}
const total = falhasEst.length + falhas.length + falhasMut;
console.log(total === 0 ? "\nTUDO OK" : `\n${total} FALHA(S)`);
process.exit(total ? 1 : 0);
