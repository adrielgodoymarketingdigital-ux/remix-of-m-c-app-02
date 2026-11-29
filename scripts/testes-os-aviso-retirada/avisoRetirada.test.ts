// TZ=America/Sao_Paulo deno test --no-check --no-lock scripts/testes-os-aviso-retirada/avisoRetirada.test.ts
// (ou bash scripts/testes-os-aviso-retirada/run.sh). Roda o módulo REAL de
// src/lib/ordemServico/avisoRetirada.ts — sem React, sem banco, sem rede.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  alternarAviso,
  avisoJaPassou,
  avisosParaMostrar,
  camposRetiradaParaGravar,
  chaveAdiamento,
  chaveDispensa,
  ehErroColunaInexistente,
  estadoRetiradaDaOS,
  lerMapa,
  lerMinutosDigitados,
  mascararHora,
  montarRetiradaISO,
  normalizarAvisos,
  podarMapa,
  proximoAvisoVencido,
  retiradaIncompleta,
  separarRetirada,
  sugerirHora,
  tempoRestante,
  textoTempoRestante,
  validarAvisos,
  type OSComRetirada,
} from "../../src/lib/ordemServico/avisoRetirada.ts";

const MIN = 60_000;
// 29/11/2026 14:00 em Brasília = 17:00 UTC.
const RETIRADA = "2026-11-29T17:00:00.000Z";
const R = Date.parse(RETIRADA);
const os = (avisos: number[] | null, extra: Partial<OSComRetirada> = {}): OSComRetirada => ({
  id: "os-1", retirada_prevista_em: RETIRADA, retirada_avisos_min: avisos, status: "em_andamento", ...extra,
});

Deno.test("fuso: o teste roda em America/Sao_Paulo", () => {
  assertEquals(Intl.DateTimeFormat().resolvedOptions().timeZone, "America/Sao_Paulo");
  assertEquals(new Date(R).getTimezoneOffset(), 180);
});

// --- 10 min e 5 min na mesma OS ------------------------------------------------
Deno.test("10 e 5 min: nada antes, 10 aos 10, 5 aos 5", () => {
  const o = os([10, 5]);
  assertEquals(proximoAvisoVencido(o, R - 11 * MIN, {}), null);
  assertEquals(proximoAvisoVencido(o, R - 10 * MIN, {})?.minutos, 10);
  assertEquals(proximoAvisoVencido(o, R - 6 * MIN, {})?.minutos, 10);
  // dispensou o de 10: some até vencer o de 5
  const d10 = { [chaveDispensa("os-1", RETIRADA, 10)]: R - 9 * MIN };
  assertEquals(proximoAvisoVencido(o, R - 6 * MIN, d10), null);
  assertEquals(proximoAvisoVencido(o, R - 5 * MIN, d10)?.minutos, 5);
});

Deno.test("aviso 'na hora' (0) vence exatamente no horário", () => {
  const o = os([0]);
  assertEquals(proximoAvisoVencido(o, R - 1, {}), null);
  assertEquals(proximoAvisoVencido(o, R, {})?.minutos, 0);
  assertEquals(textoTempoRestante(tempoRestante(R, R)), "agora");
});

// --- recuperação ---------------------------------------------------------------
Deno.test("app dormiu: aviso vencido há 3 min aparece com o tempo real", () => {
  const o = os([10]);
  const agora = R - 7 * MIN; // o aviso de 10 venceu há 3 min
  const a = proximoAvisoVencido(o, agora, {});
  assertEquals(a?.minutos, 10);
  assertEquals(textoTempoRestante(tempoRestante(agora, R)), "faltam 7 min");
});

Deno.test("app dormiu: 'na hora' vencido há 3 min → 'passou há 3 min'", () => {
  const agora = R + 3 * MIN;
  assertEquals(proximoAvisoVencido(os([0]), agora, {})?.minutos, 0);
  assertEquals(textoTempoRestante(tempoRestante(agora, R)), "passou há 3 min");
});

Deno.test("app dormiu: vencido há 40 min não mostra (limite = 30 min depois do horário)", () => {
  assertEquals(proximoAvisoVencido(os([0]), R + 40 * MIN, {}), null);
  // aviso de 10 vencido há 45 min (horário passou há 35)
  assertEquals(proximoAvisoVencido(os([10]), R + 35 * MIN, {}), null);
  // na borda: 30 min depois ainda mostra, 30 min + 1 ms não
  assertEquals(proximoAvisoVencido(os([0]), R + 30 * MIN, {})?.minutos, 0);
  assertEquals(proximoAvisoVencido(os([0]), R + 30 * MIN + 1, {}), null);
});

Deno.test("dois avisos vencidos juntos → um popup, o mais urgente; Entendi dispensa os dois", () => {
  const o = os([30, 10, 5]);
  const agora = R - 4 * MIN; // 30, 10 e 5 vencidos
  const lista = avisosParaMostrar([o], agora, {});
  assertEquals(lista.length, 1);
  assertEquals(lista[0].minutos, 5);
  assertEquals(lista[0].chavesVencidas.length, 3);
  const dispensados = Object.fromEntries(lista[0].chavesVencidas.map((k) => [k, agora]));
  assertEquals(avisosParaMostrar([o], agora + 2 * MIN, dispensados), []);
});

Deno.test("dispensado não repete (mesmo aparelho)", () => {
  const o = os([10]);
  const d = { [chaveDispensa("os-1", RETIRADA, 10)]: R - 10 * MIN };
  for (const t of [R - 10 * MIN, R - 5 * MIN, R, R + 20 * MIN]) assertEquals(proximoAvisoVencido(o, t, d), null);
});

Deno.test("horário alterado rearma (chave muda)", () => {
  const d = { [chaveDispensa("os-1", RETIRADA, 10)]: R - 10 * MIN };
  const novo = "2026-11-29T18:00:00.000Z";
  const o2 = os([10], { retirada_prevista_em: novo });
  assertEquals(proximoAvisoVencido(o2, Date.parse(novo) - 10 * MIN, d)?.minutos, 10);
  // mesmo instante escrito de outro jeito pelo PostgREST: mesma chave
  assertEquals(chaveDispensa("os-1", "2026-11-29T17:00:00+00:00", 10), chaveDispensa("os-1", RETIRADA, 10));
});

Deno.test("adiar 5 min: some e volta depois", () => {
  const o = os([10]);
  const agora = R - 10 * MIN;
  const adiados = { [chaveAdiamento("os-1", RETIRADA)]: agora + 5 * MIN };
  assertEquals(proximoAvisoVencido(o, agora + 4 * MIN, {}, adiados), null);
  assertEquals(proximoAvisoVencido(o, agora + 5 * MIN, {}, adiados)?.minutos, 10);
});

Deno.test("sem retirada / sem avisos / status entregue, cancelada ou estornado: nada", () => {
  assertEquals(proximoAvisoVencido(os([10], { retirada_prevista_em: null }), R, {}), null);
  assertEquals(proximoAvisoVencido(os(null), R, {}), null);
  assertEquals(proximoAvisoVencido(os([]), R, {}), null);
  for (const status of ["entregue", "cancelada", "estornado"]) assertEquals(proximoAvisoVencido(os([0], { status }), R, {}), null);
  for (const status of ["finalizado", "aguardando_retirada", "garantia", null]) assert(proximoAvisoVencido(os([0], { status }), R, {}));
});

Deno.test("várias OS: ordenadas pelo horário", () => {
  const a = os([10], { id: "a", retirada_prevista_em: "2026-11-29T17:05:00.000Z" });
  const b = os([10], { id: "b" });
  assertEquals(avisosParaMostrar([a, b], R, {}).map((x) => x.osId), ["b", "a"]);
});

// --- formulário → payload -------------------------------------------------------
Deno.test("sem retirada: payload SEM as colunas novas (deploy antes da migration)", () => {
  assertEquals(camposRetiradaParaGravar({ data: "", hora: "", avisos: null }, null, R), {});
  assertEquals(camposRetiradaParaGravar({ data: "", hora: "", avisos: [10] }, { retirada_prevista_em: null }, R), {});
  // OS antiga sem a coluna (undefined)
  assertEquals(camposRetiradaParaGravar({ data: "", hora: "", avisos: null }, {}, R), {});
});

Deno.test("formData sem o campo (undefined/null) = sem horário, não quebra", () => {
  assertEquals(camposRetiradaParaGravar(undefined, null, R), {});
  assertEquals(camposRetiradaParaGravar(null, { retirada_prevista_em: RETIRADA }, R), { retirada_prevista_em: null, retirada_avisos_min: null });
  assert(!retiradaIncompleta(undefined));
});

Deno.test("limpar numa OS que tinha horário: NULL nas duas", () => {
  assertEquals(camposRetiradaParaGravar({ data: "", hora: "", avisos: null }, { retirada_prevista_em: RETIRADA }, R), {
    retirada_prevista_em: null, retirada_avisos_min: null,
  });
});

Deno.test("data com hora inválida: não mexe e o formulário trava", () => {
  const e = { data: "2026-11-29", hora: "14:", avisos: [10] };
  assert(retiradaIncompleta(e));
  assertEquals(camposRetiradaParaGravar(e, { retirada_prevista_em: RETIRADA }, R), {});
  assert(!retiradaIncompleta({ data: "", hora: "", avisos: null }));
});

Deno.test("criar com horário: ISO em UTC + avisos; os que já passaram saem", () => {
  const agora = R - 8 * MIN; // 13:52 Brasília
  const c = camposRetiradaParaGravar({ data: "2026-11-29", hora: "14:00", avisos: [10, 5, 0] }, null, agora);
  assertEquals(c, { retirada_prevista_em: RETIRADA, retirada_avisos_min: [5, 0] });
  // avisos null = padrão (10)
  assertEquals(camposRetiradaParaGravar({ data: "2026-11-29", hora: "14:00", avisos: null }, null, R - 60 * MIN).retirada_avisos_min, [10]);
});

Deno.test("editar mantendo o horário: lista mantida mesmo com avisos já passados", () => {
  const c = camposRetiradaParaGravar({ data: "2026-11-29", hora: "14:00", avisos: [10] }, { retirada_prevista_em: "2026-11-29T17:00:00+00:00" }, R);
  assertEquals(c, { retirada_prevista_em: RETIRADA, retirada_avisos_min: [10] });
});

Deno.test("retirada no passado: grava (permite salvar), sem avisos", () => {
  const c = camposRetiradaParaGravar({ data: "2026-11-29", hora: "14:00", avisos: [10, 0] }, null, R + 60 * MIN);
  assertEquals(c, { retirada_prevista_em: RETIRADA, retirada_avisos_min: [] });
  assert(avisoJaPassou(R + 60 * MIN, R, 0));
});

// --- fuso: montagem data + hora ---------------------------------------------------
Deno.test("fuso America/Sao_Paulo: data + hora local → UTC e volta", () => {
  assertEquals(montarRetiradaISO("2026-11-29", "14:00"), RETIRADA);
  assertEquals(montarRetiradaISO("2026-11-29", "23:30"), "2026-11-30T02:30:00.000Z");
  assertEquals(montarRetiradaISO("2026-12-31", "22:15"), "2027-01-01T01:15:00.000Z");
  assertEquals(separarRetirada("2026-11-30T02:30:00+00:00"), { data: "2026-11-29", hora: "23:30" });
  assertEquals(separarRetirada(null), { data: "", hora: "" });
  assertEquals(estadoRetiradaDaOS({ retirada_prevista_em: RETIRADA, retirada_avisos_min: [5, 10, 5] }), { data: "2026-11-29", hora: "14:00", avisos: [10, 5] });
  assertEquals(estadoRetiradaDaOS({}), { data: "", hora: "", avisos: null });
});

Deno.test("data/hora inválidas → null", () => {
  for (const [d, h] of [["2026-02-31", "10:00"], ["2026-11-29", "24:00"], ["2026-11-29", "9:00"], ["29/11/2026", "10:00"], ["2026-11-29", ""]]) {
    assertEquals(montarRetiradaISO(d, h), null, `${d} ${h}`);
  }
});

Deno.test("sugestão de hora: agora + 2 h arredondada para cima em 15 min", () => {
  assertEquals(sugerirHora(Date.parse("2026-11-29T13:07:00-03:00")), "15:15");
  assertEquals(sugerirHora(Date.parse("2026-11-29T13:00:00-03:00")), "15:00");
  assertEquals(sugerirHora(Date.parse("2026-11-29T13:00:45-03:00")), "15:00");
  assertEquals(sugerirHora(Date.parse("2026-11-29T13:01:00-03:00")), "15:15");
  assertEquals(sugerirHora(Date.parse("2026-11-29T22:50:00-03:00")), "01:00");
});

Deno.test("máscara de hora", () => {
  assertEquals(mascararHora("1430"), "14:30");
  assertEquals(mascararHora("14:3"), "14:3");
  assertEquals(mascararHora("ab9"), "9");
  assertEquals(mascararHora("143099"), "14:30");
});

// --- lista inválida ------------------------------------------------------------------
Deno.test("lista inválida: duplicados, mais de 5, fora de 0–1440", () => {
  assertEquals(validarAvisos([10, 10]), { ok: false, motivo: "duplicado" });
  assertEquals(validarAvisos([1, 2, 3, 4, 5, 6]), { ok: false, motivo: "maximo" });
  assertEquals(validarAvisos([-1]), { ok: false, motivo: "faixa" });
  assertEquals(validarAvisos([1441]), { ok: false, motivo: "faixa" });
  assertEquals(validarAvisos([2.5]), { ok: false, motivo: "faixa" });
  assertEquals(validarAvisos([1440, 0, 30]), { ok: true });
  assertEquals(validarAvisos([]), { ok: true });
  // normalização: sempre sai válida
  assertEquals(normalizarAvisos([10, 10, 5, -1, 2000, "15", null, 2.5]), [15, 10, 5]);
  // mais de 5: ficam os 5 mais próximos do horário
  assertEquals(normalizarAvisos([60, 30, 15, 10, 5, 0, 1]), [15, 10, 5, 1, 0]);
  assertEquals(normalizarAvisos("lixo"), []);
  for (const l of [[10, 10], [1, 2, 3, 4, 5, 6, 7], [-5, 3000]]) assertEquals(validarAvisos(normalizarAvisos(l)), { ok: true });
});

Deno.test("chips: alternar e limite de 5", () => {
  assertEquals(alternarAviso([10], 5), [10, 5]);
  assertEquals(alternarAviso([10, 5], 10), [5]);
  assertEquals(alternarAviso([30, 15, 10, 5, 0], 45), [30, 15, 10, 5, 0]);
  assertEquals(lerMinutosDigitados("45"), 45);
  assertEquals(lerMinutosDigitados("1441"), null);
  assertEquals(lerMinutosDigitados("-3"), null);
  assertEquals(lerMinutosDigitados(""), null);
});

Deno.test("texto do tempo", () => {
  assertEquals(textoTempoRestante(tempoRestante(R - 7 * MIN - 10_000, R)), "faltam 8 min");
  assertEquals(textoTempoRestante(tempoRestante(R - 30_000, R)), "agora");
  assertEquals(textoTempoRestante(tempoRestante(R + 4 * MIN + 59_000, R)), "passou há 4 min");
  assertEquals(textoTempoRestante(tempoRestante(R - 80 * MIN, R)), "faltam 1 h 20 min");
  assertEquals(textoTempoRestante(tempoRestante(R - 120 * MIN, R)), "faltam 2 h");
});

Deno.test("localStorage: lixo vira mapa vazio; poda remove antigos", () => {
  assertEquals(lerMapa(null), {});
  assertEquals(lerMapa("{x"), {});
  assertEquals(lerMapa("[1]"), {});
  assertEquals(lerMapa('{"a":1,"b":"x"}'), { a: 1 });
  assertEquals(podarMapa({ a: R, b: R - 4 * 24 * 60 * MIN }, R), { a: R });
});

Deno.test("erro de coluna inexistente é reconhecido; outros não", () => {
  assert(ehErroColunaInexistente({ code: "42703", message: "column ordens_servico.retirada_prevista_em does not exist" }));
  assert(ehErroColunaInexistente({ code: "PGRST204", message: "Could not find the 'retirada_avisos_min' column" }));
  assert(ehErroColunaInexistente({ code: null, message: "column ordens_servico.retirada_avisos_min does not exist" }));
  assert(!ehErroColunaInexistente({ code: "PGRST301", message: "JWT expired" }));
  assert(!ehErroColunaInexistente(null));
});
