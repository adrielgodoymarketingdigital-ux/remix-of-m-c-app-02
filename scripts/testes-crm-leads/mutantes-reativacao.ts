// deno run --allow-read --allow-write --allow-run --allow-env scripts/testes-crm-leads/mutantes-reativacao.ts
//
// Mutantes da ação reativacao_contato da Edge Function crm-leads: cada um é
// aplicado numa CÓPIA dos arquivos (pasta temporária; o repositório não é
// tocado) e os testes Deno têm que FALHAR. Mutante vivo = teste fraco. As
// regras de elegibilidade têm mutantes próprios no PGlite
// (scripts/crm-leads/teste-pglite-reativacao.mjs --mutantes).

const raiz = new URL("../../", import.meta.url);
const ARQUIVOS = [
  "supabase/functions/crm-leads/contrato.ts",
  "supabase/functions/crm-leads/handler.ts",
  "supabase/functions/crm-leads/relatorio.ts", // importado pelo handler
  "supabase/functions/crm-leads/telefone.ts",
  "scripts/testes-crm-leads/reativacaoContato.test.ts",
];
const TESTES = ["scripts/testes-crm-leads/reativacaoContato.test.ts"];

interface Mutante { nome: string; arquivo: string; de: string; para: string }
const CONTRATO = "supabase/functions/crm-leads/contrato.ts";
const HANDLER = "supabase/functions/crm-leads/handler.ts";

const MUTANTES: Mutante[] = [
  // contrato
  { nome: "ação fora da lista", arquivo: CONTRATO, de: "  \"reativacao_contato\", // reativação", para: "  // \"reativacao_contato\", // reativação" },
  { nome: "min padrão 0", arquivo: CONTRATO, de: "export const DIAS_VENCIDO_MIN_PADRAO = 3;", para: "export const DIAS_VENCIDO_MIN_PADRAO = 0;" },
  { nome: "max padrão 90", arquivo: CONTRATO, de: "export const DIAS_VENCIDO_MAX_PADRAO = 120;", para: "export const DIAS_VENCIDO_MAX_PADRAO = 90;" },
  { nome: "dias_apos padrão 3", arquivo: CONTRATO, de: "export const DIAS_APOS_ANTERIOR_PADRAO = 5;", para: "export const DIAS_APOS_ANTERIOR_PADRAO = 3;" },
  { nome: "min aceita -1", arquivo: CONTRATO, de: "if (!inteiroEntre(min, 0, 365))", para: "if (!inteiroEntre(min, -1, 365))" },
  { nome: "min aceita 366", arquivo: CONTRATO, de: "if (!inteiroEntre(min, 0, 365))", para: "if (!inteiroEntre(min, 0, 366))" },
  { nome: "max aceita 366", arquivo: CONTRATO, de: "if (!inteiroEntre(max, 1, 365) || max <= min)", para: "if (!inteiroEntre(max, 1, 366) || max <= min)" },
  { nome: "max aceita igual ao min", arquivo: CONTRATO, de: "|| max <= min)", para: "|| max < min)" },
  { nome: "inteiro aceita quebrado", arquivo: CONTRATO, de: "typeof v === \"number\" && Number.isInteger(v) && v >= min", para: "typeof v === \"number\" && v >= min" },
  { nome: "segundo_contato aceita não booleano", arquivo: CONTRATO, de: "if (typeof segundo !== \"boolean\") return { ok: false, erro: \"segundo_contato_invalido\" };", para: "" },
  { nome: "segundo contato sem campanha_anterior", arquivo: CONTRATO, de: "if (typeof p.campanha_anterior !== \"string\" || !RE_CAMPANHA.test(p.campanha_anterior) || p.campanha_anterior === base.valor.campanha) {", para: "if (typeof p.campanha_anterior === \"number\") {" },
  { nome: "anterior pode ser a própria campanha", arquivo: CONTRATO, de: " || p.campanha_anterior === base.valor.campanha) {", para: ") {" },
  { nome: "dias_apos aceita 1", arquivo: CONTRATO, de: "inteiroEntre(p.dias_apos_anterior, 2, 30)", para: "inteiroEntre(p.dias_apos_anterior, 1, 30)" },
  { nome: "dias_apos aceita 31", arquivo: CONTRATO, de: "inteiroEntre(p.dias_apos_anterior, 2, 30)", para: "inteiroEntre(p.dias_apos_anterior, 2, 31)" },
  { nome: "anterior aceita sem segundo contato", arquivo: CONTRATO, de: "    if (!ausente(p.campanha_anterior)) return { ok: false, erro: \"campanha_anterior_invalida\" };\n", para: "" },
  { nome: "dias_apos aceito sem segundo contato", arquivo: CONTRATO, de: "    if (!ausente(p.dias_apos_anterior)) return { ok: false, erro: \"dias_apos_anterior_invalido\" };\n", para: "" },
  { nome: "conversa aceita 0", arquivo: CONTRATO, de: "inteiroEntre(p.exclui_respondeu_apos_dias, 1, 90)", para: "inteiroEntre(p.exclui_respondeu_apos_dias, 0, 90)" },
  { nome: "conversa aceita 91", arquivo: CONTRATO, de: "inteiroEntre(p.exclui_respondeu_apos_dias, 1, 90)", para: "inteiroEntre(p.exclui_respondeu_apos_dias, 1, 91)" },
  { nome: "sem reaproveitar a validação de pagantes", arquivo: CONTRATO, de: "  const base = lerParamsPagantes(p);\n  if (!base.ok) return base;", para: "  const base = { ok: true as const, valor: { campanha: String(p.campanha), limite: 15, pausa_dias: 120, user_ids: null } };" },
  // handler
  { nome: "handler não confere o telefone do banco", arquivo: HANDLER, de: "|| typeof o.telefone !== \"string\" || !ehCelularBrasil(o.telefone)\n              || typeof o.dias_vencido", para: "|| typeof o.telefone !== \"string\"\n              || typeof o.dias_vencido" },
  { nome: "handler não confere dias_vencido", arquivo: HANDLER, de: "\n              || typeof o.dias_vencido !== \"number\" || !Number.isInteger(o.dias_vencido) || o.dias_vencido < 0 || o.dias_vencido > 365", para: "" },
  { nome: "handler aceita dias negativo", arquivo: HANDLER, de: "|| o.dias_vencido < 0 ||", para: "||" },
  { nome: "handler não corta no limite", arquivo: HANDLER, de: "            if (itens.length >= v.limite) break;\n", para: "" },
  { nome: "handler manda o nome cru", arquivo: HANDLER, de: "user_id: o.user_id, primeiro_nome: primeiroNome(o.primeira_palavra), telefone: o.telefone, dias_vencido: o.dias_vencido,", para: "user_id: o.user_id, primeiro_nome: String(o.primeira_palavra ?? \"\"), telefone: o.telefone, dias_vencido: o.dias_vencido," },
  { nome: "handler repassa o item inteiro do banco", arquivo: HANDLER, de: "            itens.push({\n              user_id: o.user_id, primeiro_nome: primeiroNome(o.primeira_palavra), telefone: o.telefone, dias_vencido: o.dias_vencido,\n            });", para: "            itens.push({ ...o, primeiro_nome: primeiroNome(o.primeira_palavra) } as never);" },
  { nome: "handler ignora a janela pedida", arquivo: HANDLER, de: "p_dias_vencido_min: v.dias_vencido_min, p_dias_vencido_max: v.dias_vencido_max,", para: "p_dias_vencido_min: 3, p_dias_vencido_max: 120," },
  { nome: "handler ignora o segundo contato", arquivo: HANDLER, de: "p_segundo_contato: v.segundo_contato, p_campanha_anterior: v.campanha_anterior,", para: "p_segundo_contato: false, p_campanha_anterior: null," },
  { nome: "handler ignora exclui_respondeu", arquivo: HANDLER, de: "p_exclui_respondeu_apos_dias: v.exclui_respondeu_apos_dias,", para: "p_exclui_respondeu_apos_dias: null," },
  { nome: "handler ignora user_ids", arquivo: HANDLER, de: "            p_user_ids: v.user_ids,\n          }) as { itens?: unknown[]; total_elegiveis?: unknown; excluidos_por_pausa?: unknown } | null;\n          const itens: { user_id: string; primeiro_nome: string; telefone: string; dias_vencido: number }[]", para: "            p_user_ids: null,\n          }) as { itens?: unknown[]; total_elegiveis?: unknown; excluidos_por_pausa?: unknown } | null;\n          const itens: { user_id: string; primeiro_nome: string; telefone: string; dias_vencido: number }[]" },
  { nome: "handler chama a função de pagantes", arquivo: HANDLER, de: "await chamar(db, \"crm_reativacao_contato\"", para: "await chamar(db, \"crm_pagantes_contato\"" },
  { nome: "log leva os itens", arquivo: HANDLER, de: "            itens: itens.length, total_elegiveis: total, excluidos_por_pausa: pausa, descartados,\n          });\n          return json(200, { ok: true, itens, total_elegiveis: total, excluidos_por_pausa: pausa });\n        }\n\n        case \"contato_registrar\"", para: "            itens, total_elegiveis: total, excluidos_por_pausa: pausa, descartados,\n          });\n          return json(200, { ok: true, itens, total_elegiveis: total, excluidos_por_pausa: pausa });\n        }\n\n        case \"contato_registrar\"" },
  { nome: "log leva a campanha", arquivo: HANDLER, de: "segundo_contato: v.segundo_contato, filtro_ids:", para: "segundo_contato: v.segundo_contato, campanha: v.campanha, anterior: v.campanha_anterior, filtro_ids:" },
];

async function rodar(dir: string): Promise<boolean> {
  const p = new Deno.Command("deno", { args: ["test", "--no-check", "--allow-read", ...TESTES], cwd: dir, stdout: "null", stderr: "null" });
  return (await p.output()).success;
}

async function copiar(dir: string, mut?: Mutante) {
  for (const a of ARQUIVOS) {
    const destino = `${dir}/${a}`;
    await Deno.mkdir(destino.slice(0, destino.lastIndexOf("/")), { recursive: true });
    let texto = await Deno.readTextFile(new URL(a, raiz));
    if (mut && mut.arquivo === a) {
      if (!texto.includes(mut.de)) throw new Error(`mutante "${mut.nome}" não achou o trecho em ${a}`);
      texto = texto.replace(mut.de, () => mut.para);
    }
    await Deno.writeTextFile(destino, texto);
  }
}

const base = await Deno.makeTempDir({ prefix: "mut-reativacao-" });
await copiar(base);
if (!(await rodar(base))) {
  console.error("FALHA: os testes não passam nem sem mutação");
  Deno.exit(1);
}
console.log("OK    testes passam na cópia sem mutação");

let vivos = 0;
for (const m of MUTANTES) {
  const dir = await Deno.makeTempDir({ prefix: "mut-reativacao-" });
  await copiar(dir, m);
  const passou = await rodar(dir);
  if (passou) vivos++;
  console.log(`${passou ? "VIVO!" : "MORTO"} ${m.nome}`);
  await Deno.remove(dir, { recursive: true });
}
await Deno.remove(base, { recursive: true });
console.log(vivos === 0 ? `\nTODOS OS ${MUTANTES.length} MUTANTES MORTOS` : `\n${vivos} MUTANTE(S) VIVO(S)`);
Deno.exit(vivos ? 1 : 0);
