// node --test src/lib/fiscal/cidadeAtendida.test.ts
// (ou: deno test src/lib/fiscal/cidadeAtendida.test.ts)
// Aviso de cidade atendida da tela Fiscal: status -> texto e cor, e quando verificar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { apresentacaoCidade, podeVerificarCidade, regimeParaVerificar } from "./cidadeAtendida.ts";
import ptBR from "../../locales/pt-BR/configuracoes.ts";
import es from "../../locales/es/configuracoes.ts";

test("atendida: verde, sem botão", () => {
  const a = apresentacaoCidade({ status: "atendida" });
  assert.equal(a.tom, "verde");
  assert.equal(a.titulo, "atendida.titulo");
  assert.equal(a.tentarDeNovo, false);
  assert.match(a.classes, /emerald/);
});

test("não atendida: âmbar, explicação conforme o motivo, sem botão", () => {
  for (const [motivo, descricao] of [
    ["sem_emissor_nacional", "naoAtendida.descricao"],
    [undefined, "naoAtendida.descricao"],
    ["cidade_nao_integrada", "naoAtendida.descricaoNaoIntegrada"],
    ["regime_nao_suportado", "naoAtendida.descricaoRegime"],
  ] as const) {
    const a = apresentacaoCidade({ status: "nao_atendida", motivo });
    assert.deepEqual([a.tom, a.titulo, a.descricao, a.tentarDeNovo], ["ambar", "naoAtendida.titulo", descricao, false]);
    assert.match(a.classes, /amber/);
  }
});

test("indisponível ou erro na chamada: neutro, com botão de tentar de novo", () => {
  for (const r of [{ status: "indisponivel" as const }, null]) {
    const a = apresentacaoCidade(r);
    assert.deepEqual([a.tom, a.titulo, a.descricao, a.tentarDeNovo], ["neutro", "indisponivel.titulo", "indisponivel.descricao", true]);
    assert.doesNotMatch(a.classes, /emerald|amber|red|destructive/);
  }
  assert.equal(apresentacaoCidade({ status: "indisponivel", motivo: "limite" }).descricao, "indisponivel.descricaoLimite");
});

test("toda chave usada existe em pt-BR e es", () => {
  const ler = (obj: unknown, caminho: string) =>
    caminho.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
  const casos = [
    apresentacaoCidade({ status: "atendida" }),
    apresentacaoCidade({ status: "nao_atendida", motivo: "sem_emissor_nacional" }),
    apresentacaoCidade({ status: "nao_atendida", motivo: "cidade_nao_integrada" }),
    apresentacaoCidade({ status: "nao_atendida", motivo: "regime_nao_suportado" }),
    apresentacaoCidade({ status: "indisponivel" }),
    apresentacaoCidade({ status: "indisponivel", motivo: "limite" }),
  ];
  for (const loc of [ptBR, es]) {
    for (const a of casos) {
      for (const k of [a.titulo, a.descricao]) assert.equal(typeof ler(loc.cidadeAtendida, k), "string", k);
    }
    for (const k of ["verificando", "tentarDeNovo"]) assert.equal(typeof ler(loc.cidadeAtendida, k), "string", k);
  }
});

test("só verifica com código IBGE válido; regime só Simples/MEI", () => {
  assert.equal(podeVerificarCidade("3503307"), true);
  for (const v of ["", null, undefined, "350330", "0503307", "35033a7"]) assert.equal(podeVerificarCidade(v), false);
  assert.equal(regimeParaVerificar("mei"), "mei");
  assert.equal(regimeParaVerificar("simples_nacional"), "simples_nacional");
  assert.equal(regimeParaVerificar("lucro_real"), undefined);
  assert.equal(regimeParaVerificar(null), undefined);
});
