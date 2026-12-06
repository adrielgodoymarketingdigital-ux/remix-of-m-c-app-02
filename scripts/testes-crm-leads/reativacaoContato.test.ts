// deno test --no-check --allow-read scripts/testes-crm-leads/
// Reativação de ex-assinantes: ação reativacao_contato da Edge Function
// crm-leads, com banco FALSO (sem rede). Prova validações (400 com código
// por parâmetro), padrões, o que vai para o banco, a defesa do telefone/
// dias, o primeiro nome, o limite e que o log nunca leva telefone nem nome.
// As regras de elegibilidade são provadas no PGlite
// (scripts/crm-leads/teste-pglite-reativacao.mjs). Dados fictícios.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { criarHandler, type RpcCliente } from "../../supabase/functions/crm-leads/handler.ts";
import { lerEnvelope, lerParamsReativacao } from "../../supabase/functions/crm-leads/contrato.ts";

const SEGREDO = "s".repeat(40);
const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const HEX = "abcdef00-0000-4000-8000-0000000000aa";
const TEL = (n: number) => `+55119900000${String(n).padStart(2, "0")}`;

function montar(respostas: Record<string, unknown> = {}) {
  const chamadas: { fn: string; args?: Record<string, unknown> }[] = [];
  const logs: string[] = [];
  const db: RpcCliente = {
    rpc(fn, args) {
      chamadas.push({ fn, args });
      const r = respostas[fn];
      if (r instanceof Error) return Promise.resolve({ data: null, error: { code: "22023" } });
      return Promise.resolve({ data: r ?? null, error: null });
    },
  };
  const handler = criarHandler({
    segredo: SEGREDO, db: () => db, hojeBrasilia: () => "2026-12-06",
    log: (m, d) => logs.push(m + " " + JSON.stringify(d)),
  });
  const pedir = async (corpo: unknown, headers: Record<string, string> = { "x-crm-secret": SEGREDO }) => {
    const r = await handler(new Request("http://local/crm-leads", { method: "POST", headers, body: JSON.stringify(corpo) }));
    return { status: r.status, corpo: await r.json() };
  };
  return { pedir, chamadas, logs };
}

const PADRAO = {
  p_campanha: "reativacao_1_2026_12", p_limite: 15, p_pausa_dias: 120, p_dias_vencido_min: 3, p_dias_vencido_max: 120,
  p_segundo_contato: false, p_campanha_anterior: null, p_dias_apos_anterior: 5, p_exclui_respondeu_apos_dias: null, p_user_ids: null,
};

const LISTA = {
  itens: [
    { user_id: U(1), primeira_palavra: "MARIA", telefone: TEL(1), dias_vencido: 3 },
    { user_id: U(2), primeira_palavra: "", telefone: TEL(2), dias_vencido: 10 },
    { user_id: U(3), primeira_palavra: "joão", telefone: "+551133334444", dias_vencido: 12 },  // fixo: sai
    { user_id: U(4), primeira_palavra: "ana", telefone: "+351912345678", dias_vencido: 12 },   // estrangeiro: sai
    { user_id: "nao-uuid", primeira_palavra: "x", telefone: TEL(5), dias_vencido: 12 },          // id ruim: sai
    { user_id: U(6), primeira_palavra: "bia", telefone: TEL(6), dias_vencido: "12" },            // dias não numérico: sai
    { user_id: U(7), primeira_palavra: "caio", telefone: TEL(7), dias_vencido: -1 },             // dias negativo: sai
    { user_id: U(8), primeira_palavra: "dani", telefone: TEL(8), dias_vencido: 1.5 },            // dias quebrado: sai
    { user_id: U(9), primeira_palavra: "ângela", telefone: TEL(9), dias_vencido: 120, email: "x@exemplo.invalid", plano_tipo: "basico_mensal" },
  ],
  total_elegiveis: 42,
  excluidos_por_pausa: 5,
};

Deno.test("reativacao_contato: sem segredo = 401 e nada vai ao banco", async () => {
  const t = montar({ crm_reativacao_contato: LISTA });
  assertEquals((await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" }, {})).status, 401);
  assertEquals((await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" }, { "x-crm-secret": "errado" })).status, 401);
  assertEquals(t.chamadas.length, 0);
});

Deno.test("reativacao_contato: padrões (15, 120, 3, 120, sem segundo contato) e argumentos exatos para o banco", async () => {
  const t = montar({ crm_reativacao_contato: { itens: [], total_elegiveis: 0, excluidos_por_pausa: 0 } });
  const r = await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" });
  assertEquals(r, { status: 200, corpo: { ok: true, itens: [], total_elegiveis: 0, excluidos_por_pausa: 0 } });
  assertEquals(t.chamadas, [{ fn: "crm_reativacao_contato", args: PADRAO }]);

  // exemplo do contrato, com os nulos explícitos
  await t.pedir({
    acao: "reativacao_contato", campanha: "reativacao_1_2026_12", limite: 15, pausa_dias: 120, dias_vencido_min: 3,
    dias_vencido_max: 120, exclui_respondeu_apos_dias: null,
  });
  assertEquals(t.chamadas[1].args, PADRAO);

  await t.pedir({
    acao: "reativacao_contato", campanha: "reat_2", limite: 50, pausa_dias: 30, dias_vencido_min: 0, dias_vencido_max: 365,
    segundo_contato: true, campanha_anterior: "reat_1", dias_apos_anterior: 7, exclui_respondeu_apos_dias: 14,
    user_ids: [HEX.toUpperCase(), HEX, U(8)],
  });
  assertEquals(t.chamadas[2].args, {
    p_campanha: "reat_2", p_limite: 50, p_pausa_dias: 30, p_dias_vencido_min: 0, p_dias_vencido_max: 365,
    p_segundo_contato: true, p_campanha_anterior: "reat_1", p_dias_apos_anterior: 7, p_exclui_respondeu_apos_dias: 14,
    p_user_ids: [HEX, U(8)],
  });

  await t.pedir({ acao: "reativacao_contato", campanha: "reat_2", segundo_contato: true, campanha_anterior: "reat_1" });
  assertEquals(t.chamadas[3].args, { ...PADRAO, p_campanha: "reat_2", p_segundo_contato: true, p_campanha_anterior: "reat_1", p_dias_apos_anterior: 5 });
});

Deno.test("reativacao_contato: validações (400 com código, sem chamar o banco)", async () => {
  const t = montar({ crm_reativacao_contato: LISTA });
  const C = { campanha: "reat_ok" };
  const S = { ...C, segundo_contato: true, campanha_anterior: "reat_1" };
  const casos: [Record<string, unknown>, string][] = [
    [{}, "campanha_invalida"],
    [{ campanha: "ab" }, "campanha_invalida"],
    [{ campanha: "Reativacao" }, "campanha_invalida"],
    [{ campanha: "reat ok" }, "campanha_invalida"],
    [{ campanha: 7 }, "campanha_invalida"],
    [{ ...C, limite: 0 }, "limite_invalido"],
    [{ ...C, limite: 51 }, "limite_invalido"],
    [{ ...C, limite: "15" }, "limite_invalido"],
    [{ ...C, pausa_dias: 29 }, "pausa_dias_invalido"],
    [{ ...C, pausa_dias: 366 }, "pausa_dias_invalido"],
    [{ ...C, dias_vencido_min: -1 }, "dias_vencido_min_invalido"],
    [{ ...C, dias_vencido_min: 366 }, "dias_vencido_min_invalido"],
    [{ ...C, dias_vencido_min: 2.5 }, "dias_vencido_min_invalido"],
    [{ ...C, dias_vencido_min: "3" }, "dias_vencido_min_invalido"],
    [{ ...C, dias_vencido_max: 0 }, "dias_vencido_max_invalido"],
    [{ ...C, dias_vencido_max: 366 }, "dias_vencido_max_invalido"],
    [{ ...C, dias_vencido_max: 60.5 }, "dias_vencido_max_invalido"],
    [{ ...C, dias_vencido_min: 30, dias_vencido_max: 30 }, "dias_vencido_max_invalido"],
    [{ ...C, dias_vencido_min: 30, dias_vencido_max: 20 }, "dias_vencido_max_invalido"],
    [{ ...C, dias_vencido_min: 200 }, "dias_vencido_max_invalido"], // 200 > padrão 120
    [{ ...C, segundo_contato: "true" }, "segundo_contato_invalido"],
    [{ ...C, segundo_contato: 1 }, "segundo_contato_invalido"],
    [{ ...C, segundo_contato: true }, "campanha_anterior_invalida"],
    [{ ...C, segundo_contato: true, campanha_anterior: "R1" }, "campanha_anterior_invalida"],
    [{ ...C, segundo_contato: true, campanha_anterior: "reat_ok" }, "campanha_anterior_invalida"],
    [{ ...C, campanha_anterior: "reat_1" }, "campanha_anterior_invalida"],
    [{ ...C, segundo_contato: false, campanha_anterior: "reat_1" }, "campanha_anterior_invalida"],
    [{ ...C, dias_apos_anterior: 5 }, "dias_apos_anterior_invalido"],
    [{ ...S, dias_apos_anterior: 1 }, "dias_apos_anterior_invalido"],
    [{ ...S, dias_apos_anterior: 31 }, "dias_apos_anterior_invalido"],
    [{ ...S, dias_apos_anterior: 5.5 }, "dias_apos_anterior_invalido"],
    [{ ...C, exclui_respondeu_apos_dias: 0 }, "exclui_respondeu_apos_dias_invalido"],
    [{ ...C, exclui_respondeu_apos_dias: 91 }, "exclui_respondeu_apos_dias_invalido"],
    [{ ...C, exclui_respondeu_apos_dias: "7" }, "exclui_respondeu_apos_dias_invalido"],
    [{ ...C, user_ids: [] }, "user_ids_invalido"],
    [{ ...C, user_ids: ["x"] }, "user_ids_invalido"],
    [{ ...C, user_ids: Array.from({ length: 11 }, (_, i) => U(i + 1)) }, "user_ids_invalido"],
  ];
  for (const [params, erro] of casos) {
    assertEquals(await t.pedir({ acao: "reativacao_contato", ...params }), { status: 400, corpo: { erro } }, JSON.stringify(params));
  }
  assertEquals(t.chamadas.length, 0);
  // bordas válidas
  for (const p of [
    { limite: 1 }, { limite: 50 }, { pausa_dias: 30 }, { pausa_dias: 365 }, { dias_vencido_min: 0 }, { dias_vencido_min: 119 },
    { dias_vencido_min: 0, dias_vencido_max: 1 }, { dias_vencido_min: 364, dias_vencido_max: 365 }, { segundo_contato: false },
    { segundo_contato: null }, { campanha_anterior: null, dias_apos_anterior: null }, { exclui_respondeu_apos_dias: 1 },
    { exclui_respondeu_apos_dias: 90 }, { ...S, dias_apos_anterior: 2 }, { ...S, dias_apos_anterior: 30 }, { ...S, dias_apos_anterior: null },
    { user_ids: [U(1)] },
  ]) {
    assertEquals((await t.pedir({ acao: "reativacao_contato", ...C, ...p })).status, 200, JSON.stringify(p));
  }
});

Deno.test("reativacao_contato: saída só com user_id, primeiro_nome, telefone e dias_vencido; descarta o que não confere", async () => {
  const t = montar({ crm_reativacao_contato: LISTA });
  const r = await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" });
  assertEquals(r, {
    status: 200,
    corpo: {
      ok: true,
      itens: [
        { user_id: U(1), primeiro_nome: "Maria", telefone: TEL(1), dias_vencido: 3 },
        { user_id: U(2), primeiro_nome: "", telefone: TEL(2), dias_vencido: 10 },
        { user_id: U(9), primeiro_nome: "Ângela", telefone: TEL(9), dias_vencido: 120 },
      ],
      total_elegiveis: 42,
      excluidos_por_pausa: 5,
    },
  });
  for (const it of r.corpo.itens) assertEquals(Object.keys(it).sort(), ["dias_vencido", "primeiro_nome", "telefone", "user_id"]);
  const tudo = JSON.stringify(r.corpo);
  assert(!tudo.includes("@") && !tudo.includes("basico_mensal"), "não devolve e-mail nem plano");
});

Deno.test("reativacao_contato: nunca devolve mais que o limite, mesmo se o banco mandar mais", async () => {
  const t = montar({ crm_reativacao_contato: LISTA });
  const r = await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12", limite: 2 });
  assertEquals(r.corpo.itens.map((i: { user_id: string }) => i.user_id), [U(1), U(2)]);
});

Deno.test("reativacao_contato: resposta vazia/nula do banco = lista vazia com zeros", async () => {
  const t = montar({ crm_reativacao_contato: null });
  assertEquals((await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" })).corpo,
    { ok: true, itens: [], total_elegiveis: 0, excluidos_por_pausa: 0 });
});

Deno.test("reativacao_contato: log só com contagens (sem telefone, nome, id ou campanha)", async () => {
  const t = montar({ crm_reativacao_contato: LISTA });
  await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12", segundo_contato: true, campanha_anterior: "reat_anterior" });
  const tudo = t.logs.join("\n");
  assertEquals(t.logs.length, 1);
  assert(tudo.includes("reativacao_contato") && tudo.includes('"itens":3') && tudo.includes('"total_elegiveis":42')
    && tudo.includes('"excluidos_por_pausa":5') && tudo.includes('"descartados":6') && tudo.includes('"segundo_contato":true'), tudo);
  for (const proibido of ["+55", "9900000", "Maria", "MARIA", "ngela", "0000-0000-0000", "reativacao_1_2026_12", "reat_anterior", "exemplo"]) {
    assert(!tudo.includes(proibido), `log contém ${proibido}: ${tudo}`);
  }
});

Deno.test("reativacao_contato: erro do banco = 500 só com o código", async () => {
  const t = montar({ crm_reativacao_contato: new Error("x") });
  assertEquals(await t.pedir({ acao: "reativacao_contato", campanha: "reativacao_1_2026_12" }), { status: 500, corpo: { erro: "interno", codigo: "22023" } });
});

Deno.test("reativacao_contato: outras ações continuam iguais (pagantes_contato chama a função dela)", async () => {
  const t = montar({ crm_pagantes_contato: { itens: [], total_elegiveis: 0, excluidos_por_pausa: 0 } });
  await t.pedir({ acao: "pagantes_contato", campanha: "feedback_nov" });
  assertEquals(t.chamadas, [{ fn: "crm_pagantes_contato", args: { p_campanha: "feedback_nov", p_limite: 15, p_pausa_dias: 120, p_user_ids: null } }]);
});

Deno.test("lerParamsReativacao / envelope", () => {
  assertEquals(lerParamsReativacao({ campanha: "abc" }), {
    ok: true,
    valor: {
      campanha: "abc", limite: 15, pausa_dias: 120, user_ids: null, dias_vencido_min: 3, dias_vencido_max: 120,
      segundo_contato: false, campanha_anterior: null, dias_apos_anterior: 5, exclui_respondeu_apos_dias: null,
    },
  });
  assertEquals(lerEnvelope({ acao: "reativacao_contato", campanha: "abc" }), { ok: true, acao: "reativacao_contato", itens: [], params: { campanha: "abc" } });
});
