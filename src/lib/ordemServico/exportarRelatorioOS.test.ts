// deno test -A --no-check src/lib/ordemServico/exportarRelatorioOS.test.ts
// Exportação CSV de OS: origem do cliente e tipo de mídia saem como rótulo legível.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrdemServico } from "../../hooks/useOrdensServico.ts";
import { COLUNAS_DISPONIVEIS, COLUNAS_PADRAO, resolverValorColuna } from "./exportarRelatorioOS.ts";

function os(extra: Partial<OrdemServico> = {}): OrdemServico {
  return {
    id: "os-1",
    numero_os: "OS-123",
    created_at: "2026-11-30T14:05:00",
    data_saida: null,
    dispositivo_marca: "Apple",
    dispositivo_modelo: "iPhone 13",
    dispositivo_imei: "356789012345678",
    dispositivo_numero_serie: null,
    defeito_relatado: "Tela quebrada",
    total: 450.5,
    localizacao_fisica: "Gaveta 2",
    cliente: { id: "c1", nome: "Maria", telefone: "(11) 98888-7777", cpf: "123" },
    ...extra,
  } as unknown as OrdemServico;
}

const val = (o: OrdemServico, col: string) => resolverValorColuna(o, col, "Em andamento");

test("origem conhecida → rótulo", () => {
  assert.equal(val(os({ origem_cliente: "indicacao" }), "origem_cliente"), "Indicação");
  assert.equal(val(os({ origem_cliente: "chatgpt_ads" }), "origem_cliente"), "ChatGPT Ads");
  assert.equal(val(os({ origem_cliente: "instagram" }), "origem_cliente"), "Instagram");
});

test("origem desconhecida → valor cru", () => {
  assert.equal(val(os({ origem_cliente: "kwai" }), "origem_cliente"), "kwai");
  // chave herdada de Object.prototype não pode virar função/texto estranho
  assert.equal(val(os({ origem_cliente: "constructor" }), "origem_cliente"), "constructor");
});

test("origem nula/vazia/ausente → vazio", () => {
  assert.equal(val(os({ origem_cliente: null }), "origem_cliente"), "");
  assert.equal(val(os({ origem_cliente: "" }), "origem_cliente"), "");
  assert.equal(val(os(), "origem_cliente"), "");
});

test("tipo_midia: conhecido → rótulo, desconhecido → cru, nulo → vazio", () => {
  assert.equal(val(os({ tipo_midia: "anuncio" }), "tipo_midia"), "Anúncio");
  assert.equal(val(os({ tipo_midia: "organico" }), "tipo_midia"), "Orgânico");
  assert.equal(val(os({ tipo_midia: "influencer" }), "tipo_midia"), "influencer");
  assert.equal(val(os({ tipo_midia: null }), "tipo_midia"), "");
  assert.equal(val(os(), "tipo_midia"), "");
});

test("telefone: só o telefone do cliente da OS", () => {
  assert.equal(val(os(), "telefone"), "(11) 98888-7777");
  assert.equal(val(os({ cliente: { id: "c1", nome: "Maria", telefone: null, cpf: null } }), "telefone"), "");
  assert.equal(val(os({ cliente: undefined }), "telefone"), "");
});

test("relatório padrão: mesmas colunas, mesma ordem, mesmos valores de antes", () => {
  assert.deepEqual(COLUNAS_PADRAO, ["numero_os", "created_at", "cliente", "dispositivo", "defeito_relatado", "status", "total"]);
  const colunas = COLUNAS_DISPONIVEIS.filter((c) => COLUNAS_PADRAO.includes(c.id));
  assert.deepEqual(colunas.map((c) => c.label), [
    "Nº OS", "Data de Entrada", "Cliente", "Dispositivo", "Defeito Relatado", "Status", "Valor Total",
  ]);
  const o = os({ origem_cliente: "instagram", tipo_midia: "anuncio" });
  assert.deepEqual(colunas.map((c) => val(o, c.id)), [
    "OS-123", "30/11/2026 14:05", "Maria", "Apple iPhone 13", "Tela quebrada", "Em andamento", "450,5",
  ]);
});

test("colunas novas logo após Telefone; as demais na ordem de antes", () => {
  assert.deepEqual(COLUNAS_DISPONIVEIS.map((c) => c.id), [
    "numero_os", "created_at", "data_saida", "cliente", "telefone", "origem_cliente", "tipo_midia",
    "dispositivo", "imei", "defeito_relatado", "status", "total", "localizacao_fisica",
  ]);
  assert.equal(val(os(), "localizacao_fisica"), "Gaveta 2");
  assert.equal(val(os(), "imei"), "356789012345678");
});
