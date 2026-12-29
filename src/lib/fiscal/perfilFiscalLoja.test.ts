// node --test src/lib/fiscal/perfilFiscalLoja.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { type FormPerfilFiscal, formDoModelo, formDoPerfil, type PerfilFiscal, resumoParaContador, validarPerfilFiscal } from "./perfilFiscalLoja.ts";

const perfil = (p: Partial<PerfilFiscal> = {}): PerfilFiscal => ({
  id: "p1", nome: "Peça nacional", descricao: null, ativo: true, user_id: "dono", confirmado_em: null, regime_tributario: null,
  cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", aliquota_credito_sn: null, uf: null, tipo_item: "produto", ...p,
});
const form = (f: Partial<FormPerfilFiscal> = {}): FormPerfilFiscal => ({ ...formDoPerfil(perfil()), ...f });
const erros = (f: Partial<FormPerfilFiscal>, confirmado: boolean) => {
  const r = validarPerfilFiscal(form(f), confirmado);
  return "erros" in r ? r.erros : [];
};
const rotulos = { titulo: "Perfil fiscal", cfop: "CFOP", csosn: "CSOSN", origem: "Origem", pisCofins: "PIS/COFINS", aliquota: "Alíquota de crédito (%)", aPreencher: "a preencher", rodape: "Pode conferir?" };

test("usar modelo: origem e alíquota SEMPRE vazias, mesmo que o modelo tenha", () => {
  assert.deepEqual(formDoModelo(perfil({ csosn_cst: "101", origem: "0", aliquota_credito_sn: 1.25 })),
    { nome: "Peça nacional", cfop: "5102", csosn_cst: "101", origem: "", pis_cofins: "49", aliquota_credito_sn: "" });
});

test("sem confirmar guarda pela metade, mas o que foi preenchido tem de estar no formato", () => {
  const vazio = { cfop: "", csosn_cst: "", origem: "", pis_cofins: "" };
  assert.deepEqual(erros(vazio, false), []);
  assert.deepEqual(erros(vazio, true), ["cfop", "csosn", "origem", "pis_cofins"]);
  assert.deepEqual(erros({ cfop: "1102", pis_cofins: "4", nome: " " }, false), ["nome", "cfop", "pis_cofins"]);
});

test("alíquota: obrigatória no 101/201 ao confirmar, vírgula aceita, descartada nos outros", () => {
  assert.deepEqual(erros({ csosn_cst: "101" }, true), ["aliquota_credito"]);
  assert.deepEqual(erros({ csosn_cst: "101" }, false), []);
  for (const a of ["0", "101", "abc"]) assert.deepEqual(erros({ csosn_cst: "201", aliquota_credito_sn: a }, false), ["aliquota_credito"], a);
  const ok = validarPerfilFiscal(form({ csosn_cst: "101", aliquota_credito_sn: "1,25" }), true);
  assert.ok(ok.ok && ok.dados.aliquota_credito_sn === 1.25);
  const sem = validarPerfilFiscal(form({ csosn_cst: "202", aliquota_credito_sn: "1.25" }), true);
  assert.ok(sem.ok && sem.dados.aliquota_credito_sn === null);
});

test("resumo para o contador: só os campos do perfil, mesmo que o objeto traga dados de cliente", () => {
  const comLixo = { ...perfil({ csosn_cst: "101", origem: null, aliquota_credito_sn: 1.25 }), cliente: "Maria Silva", cpf: "52998224725", telefone: "19999990000" } as PerfilFiscal;
  const texto = resumoParaContador(comLixo, rotulos);
  assert.equal(texto, "Perfil fiscal: Peça nacional\nCFOP: 5102\nCSOSN: 101\nOrigem: a preencher\nPIS/COFINS: 49\nAlíquota de crédito (%): 1,25%\nPode conferir?");
  assert.doesNotMatch(texto, /Maria|529|19999|dono|p1/);
  assert.doesNotMatch(resumoParaContador(perfil(), rotulos), /Alíquota/);
});
