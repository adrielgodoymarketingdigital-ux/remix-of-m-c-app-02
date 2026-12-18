// node --test src/lib/ordemServico/secoesRecolhiveisOS.test.ts
// Seções recolhíveis do cadastro de OS: escolha lembrada no aparelho e resumos.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SECOES_RECOLHIVEIS,
  chaveSecoesRecolhidas,
  contarItensChecklist,
  gravarSecoesRecolhidas,
  lerSecoesRecolhidas,
  primeiraLinha,
  resumoDispositivo,
  rotuloOrigemCliente,
  type ArmazenamentoSecoes,
} from "./secoesRecolhiveisOS.ts";

const memoria = (): ArmazenamentoSecoes & { dados: Map<string, string> } => {
  const dados = new Map<string, string>();
  return { dados, getItem: (c) => dados.get(c) ?? null, setItem: (c, v) => void dados.set(c, v) };
};

test("Dados do Cliente nunca é recolhível, nas duas telas", () => {
  for (const ids of Object.values(SECOES_RECOLHIVEIS)) {
    assert.ok(!ids.some((id) => /cliente/i.test(id)));
  }
  assert.ok(SECOES_RECOLHIVEIS.simplificada.includes("checklist"));
  assert.ok(SECOES_RECOLHIVEIS.simplificada.includes("financeiro"));
});

test("sem nada guardado: todas abertas", () => {
  assert.deepEqual(lerSecoesRecolhidas("simplificada", memoria()), []);
  assert.deepEqual(lerSecoesRecolhidas("completa", null), []);
});

test("grava e relê, separado por tela", () => {
  const m = memoria();
  gravarSecoesRecolhidas("simplificada", ["checklist", "servicos"], m);
  gravarSecoesRecolhidas("completa", ["resumo"], m);
  assert.deepEqual(lerSecoesRecolhidas("simplificada", m), ["checklist", "servicos"]);
  assert.deepEqual(lerSecoesRecolhidas("completa", m), ["resumo"]);
  assert.ok(m.dados.has(chaveSecoesRecolhidas("simplificada")));
  assert.notEqual(chaveSecoesRecolhidas("simplificada"), chaveSecoesRecolhidas("completa"));
});

test("ignora ids desconhecidos, repetidos e de outra tela (ex.: cliente)", () => {
  const m = memoria();
  m.setItem(chaveSecoesRecolhidas("simplificada"), JSON.stringify(["cliente", "checklist", "checklist", 3, "resumo"]));
  assert.deepEqual(lerSecoesRecolhidas("simplificada", m), ["checklist"]);
  gravarSecoesRecolhidas("completa", ["cliente", "dispositivo", "dispositivo"], m);
  assert.deepEqual(JSON.parse(m.dados.get(chaveSecoesRecolhidas("completa"))!), ["dispositivo"]);
});

test("conteúdo inválido no aparelho = todas abertas", () => {
  const m = memoria();
  m.setItem(chaveSecoesRecolhidas("completa"), "{não é json");
  assert.deepEqual(lerSecoesRecolhidas("completa", m), []);
  m.setItem(chaveSecoesRecolhidas("completa"), JSON.stringify({ checklist: true }));
  assert.deepEqual(lerSecoesRecolhidas("completa", m), []);
});

test("localStorage bloqueado ou cheio: não lança, só não lembra", () => {
  const bloqueado: ArmazenamentoSecoes = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
  };
  assert.doesNotThrow(() => gravarSecoesRecolhidas("simplificada", ["checklist"], bloqueado));
  assert.deepEqual(lerSecoesRecolhidas("simplificada", bloqueado), []);
  // Sem window (Node): o padrão é "sem armazenamento", também sem lançar.
  assert.doesNotThrow(() => gravarSecoesRecolhidas("simplificada", ["checklist"]));
  assert.deepEqual(lerSecoesRecolhidas("simplificada"), []);
});

test("resumo do dispositivo: Marca Modelo com o que houver", () => {
  assert.equal(resumoDispositivo("Apple", "iPhone 13"), "Apple iPhone 13");
  assert.equal(resumoDispositivo(" Samsung ", ""), "Samsung");
  assert.equal(resumoDispositivo("", "  "), "");
  assert.equal(resumoDispositivo(null, undefined), "");
});

test("checklist: conta só os itens marcados (true)", () => {
  assert.equal(contarItensChecklist({ tela: true, camera: false, wifi: true }), 2);
  assert.equal(contarItensChecklist({}), 0);
  assert.equal(contarItensChecklist(undefined), 0);
});

test("primeira linha do defeito e rótulo da origem", () => {
  assert.equal(primeiraLinha("  Tela quebrada\nnão liga  "), "Tela quebrada");
  assert.equal(primeiraLinha(""), "");
  assert.equal(rotuloOrigemCliente("chatgpt_ads"), "ChatGPT Ads");
  assert.equal(rotuloOrigemCliente("indicacao"), "Indicação");
  assert.equal(rotuloOrigemCliente(""), "");
  assert.equal(rotuloOrigemCliente("novo_canal"), "novo_canal");
});
