// node --test src/lib/fiscal/reformaTributaria.test.ts
// (ou: deno test src/lib/fiscal/reformaTributaria.test.ts)
// Reforma tributária no navegador: avisos da OS, checklist da tela Fiscal e a
// cópia das regras do servidor. Datas sempre injetadas (nunca o relógio real).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ATIVIDADES_SIMPLES_NFSE,
  avisosReformaNfseOS,
  cnpjValido,
  cpfValido,
  DATA_CORTE_ATIVIDADE_SIMPLES,
  DATA_CORTE_TOMADOR_OBRIGATORIO,
  dataCorteTomadorBR,
  documentoTomadorValido,
  situacaoTomadorNfse,
  tomadorObrigatorio,
  tomadorValidoDoCliente,
} from "./reformaTributaria.ts";
import { checklistNfse } from "./nfse.ts";
import * as servidor from "../../../supabase/functions/_shared/fiscal/reformaTributaria.ts";
import ptBR from "../../locales/pt-BR/configuracoes.ts";
import es from "../../locales/es/configuracoes.ts";

import { tomadorDoCliente as servidorTomadorDoCliente } from "../../../supabase/functions/_shared/fiscal/nfseRegras.ts";
const servidorTomador = (c: Parameters<typeof servidorTomadorDoCliente>[0]) => servidorTomadorDoCliente(c);

const CLIENTE_OK = { nome: "Fulano", cpf: "123.456.789-09", cnpj: null };
const SEM_DOC = { nome: "Fulano", cpf: null, cnpj: null };

test("cópia do navegador igual ao servidor: datas de corte e lista de atividades", () => {
  assert.equal(DATA_CORTE_ATIVIDADE_SIMPLES, servidor.DATA_CORTE_ATIVIDADE_SIMPLES);
  assert.equal(DATA_CORTE_TOMADOR_OBRIGATORIO, servidor.DATA_CORTE_TOMADOR_OBRIGATORIO);
  assert.deepEqual([...ATIVIDADES_SIMPLES_NFSE], [...servidor.ATIVIDADES_SIMPLES_NFSE]);
  for (const v of ["123.456.789-09", "123.456.789-00", "11111111111", "11.222.333/0001-81", "11.222.333/0001-80", ""]) {
    assert.equal(cpfValido(v), servidor.cpfValido(v), v);
    assert.equal(cnpjValido(v), servidor.cnpjValido(v), v);
  }
  for (const v of ["123.456.789-09", "52998224725", "123.456.789-00", "222.222.222-22", "11.222.333/0001-81", "11.222.333/0001-80", "00000000000000", "1234567890", "", null]) {
    assert.equal(documentoTomadorValido(v), servidor.documentoTomadorValido(v), String(v));
  }
  for (const d of ["2026-12-31", "2027-01-01", "2027-03-10", ""]) assert.equal(tomadorObrigatorio(d), servidor.tomadorObrigatorio(d), d);
});

test("tomadorObrigatorio: 31/12/2026 não, 01/01/2027 sim; texto da data sai da constante", () => {
  assert.equal(tomadorObrigatorio("2026-12-31"), false);
  assert.equal(tomadorObrigatorio("2027-01-01"), true);
  assert.equal(dataCorteTomadorBR(), "01/01/2027");
});

test("documentoTomadorValido: máscara, dígitos verificadores, repetidos e tamanho", () => {
  for (const v of ["123.456.789-09", "12345678909", "11.222.333/0001-81", "11222333000181"]) assert.equal(documentoTomadorValido(v), true, v);
  for (const v of ["123.456.789-00", "111.111.111-11", "11.222.333/0001-80", "11111111111111", "1234567890", "123456789012", "", null]) {
    assert.equal(documentoTomadorValido(v), false, String(v));
  }
});

test("tomador válido: nome + documento com dígito verificador (mesma escolha do servidor)", () => {
  assert.equal(tomadorValidoDoCliente(CLIENTE_OK), true);
  assert.equal(tomadorValidoDoCliente({ nome: "Empresa", cnpj: "11.222.333/0001-81" }), true);
  assert.equal(tomadorValidoDoCliente({ nome: "Empresa", cpf: "11.222.333/0001-81" }), true); // CNPJ no campo CPF
  assert.equal(tomadorValidoDoCliente({ nome: "Fulano", cpf: "123.456.789-00" }), false);
  assert.equal(tomadorValidoDoCliente({ nome: " ", cpf: "123.456.789-09" }), false);
  assert.equal(tomadorValidoDoCliente(SEM_DOC), false);
  assert.equal(tomadorValidoDoCliente(null), false);
  // Vale o primeiro documento VÁLIDO (servidor faz igual): CNPJ inválido + CPF bom = válido (vai o CPF).
  assert.equal(tomadorValidoDoCliente({ nome: "X", cpf: "123.456.789-09", cnpj: "11.222.333/0001-80" }), true);
  for (const c of [{ nome: "X", cpf: "123.456.789-09", cnpj: "11.222.333/0001-80" }, { nome: "X", cpf: "123.456.789-00" }, { nome: "X", cnpj: "11222333000181" }]) {
    assert.equal(tomadorValidoDoCliente(c), servidor.tomadorValido(servidorTomador(c)), JSON.stringify(c));
  }
});

test("tomador na caixa da OS: aviso antes de 01/01/2027, bloqueio depois, nada enquanto carrega", () => {
  assert.equal(situacaoTomadorNfse(undefined, "2027-01-01"), null);
  assert.deepEqual(situacaoTomadorNfse(CLIENTE_OK, "2026-12-31"), { tipo: "ok" });
  assert.deepEqual(situacaoTomadorNfse(CLIENTE_OK, "2027-01-01"), { tipo: "ok" });
  assert.deepEqual(situacaoTomadorNfse(SEM_DOC, "2026-12-31"), { tipo: "pedir", bloqueia: false, semCliente: false });
  assert.deepEqual(situacaoTomadorNfse(SEM_DOC, "2027-01-01"), { tipo: "pedir", bloqueia: true, semCliente: false });
  assert.deepEqual(situacaoTomadorNfse({ nome: "F", cpf: "123.456.789-00" }, "2027-01-01"), { tipo: "pedir", bloqueia: true, semCliente: false });
  // OS sem cliente cadastrado (avulso).
  assert.deepEqual(situacaoTomadorNfse(null, "2026-12-23"), { tipo: "pedir", bloqueia: false, semCliente: true });
  assert.deepEqual(situacaoTomadorNfse(null, "2027-01-01"), { tipo: "pedir", bloqueia: true, semCliente: true });
});

test("aviso da OS: atividade do Simples só para ME/EPP a partir de 25/12/2026", () => {
  const c = {};
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: null, hoje: "2026-12-24" }), []);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: null, hoje: "2026-12-25" }), ["atividadeSimples"]);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: "inventado", hoje: "2026-12-25" }), ["atividadeSimples"]);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: "servicesAnnexIV", hoje: "2026-12-25" }), []);
  for (const regime of ["mei", "lucro_presumido", null]) {
    assert.deepEqual(avisosReformaNfseOS({ ...c, regime, atividade: null, hoje: "2026-12-26" }), [], String(regime));
  }
  // O tomador não entra mais nesta lista (caixa própria com o campo do documento).
  assert.deepEqual(avisosReformaNfseOS({ regime: "simples_nacional", atividade: null, hoje: "2027-01-02" }), ["atividadeSimples"]);
});

test("checklist da tela Fiscal: item da atividade só no Simples Nacional", () => {
  const base = { spedy_company_id: "x", certificado_status: "valido", nfse_codigo_tributacao_nacional: "010701", nfse_aliquota_simples: 6, nfse_revisado_contador: true };
  const sn = checklistNfse({ ...base, regime_tributario: "simples_nacional", nfse_atividade_simples: null }, "2026-12-21");
  assert.deepEqual(sn.find((i) => i.item === "atividade"), { item: "atividade", ok: false });
  const snOk = checklistNfse({ ...base, regime_tributario: "simples_nacional", nfse_atividade_simples: "servicesAnnexIII" }, "2026-12-21");
  assert.deepEqual(snOk.find((i) => i.item === "atividade"), { item: "atividade", ok: true });
  const mei = checklistNfse({ ...base, regime_tributario: "mei" }, "2026-12-21");
  assert.equal(mei.some((i) => i.item === "atividade"), false);
});

test("textos: avisos da OS, rótulos das 9 atividades e item do checklist em pt-BR e es", () => {
  for (const loc of [ptBR, es]) {
    const nfse = (loc as unknown as { nfse: Record<string, unknown> }).nfse;
    const os = nfse.os as { avisos: Record<string, string>; tomador: Record<string, unknown> };
    assert.ok(os.avisos.atividadeSimples);
    for (const k of ["avisoAntes", "avisoBloqueio", "semClienteAntes", "semClienteBloqueio", "campo", "salvar", "invalido", "salvo"]) {
      assert.ok(os.tomador[k], k);
    }
    for (const k of ["avisoAntes", "avisoBloqueio", "semClienteAntes", "semClienteBloqueio"]) assert.match(String(os.tomador[k]), /\{\{data\}\}/, k);
    for (const k of ["invalido", "sessao", "naoEncontrado", "falha"]) assert.ok((os.tomador.erro as Record<string, string>)[k], k);
    assert.ok((nfse.checklist as Record<string, string>).atividade);
    const rotulos = nfse.atividadesSimples as Record<string, string>;
    for (const a of ATIVIDADES_SIMPLES_NFSE) assert.ok(rotulos[a], a);
    for (const k of ["atividadeSimples", "atividadeSimplesNaoInformada", "atividadeSimplesObrigatoria", "atividadeSimplesAjuda"]) assert.ok(nfse[k], k);
  }
  const ptOs = (ptBR as unknown as { nfse: { os: { avisos: Record<string, string>; tomador: Record<string, string> } } }).nfse.os;
  const pt = ptOs.avisos;
  assert.equal(ptOs.tomador.avisoAntes, "A partir de {{data}} a NFS-e exige CPF ou CNPJ do cliente. Peça o documento agora.");
  assert.match(pt.atividadeSimples, /Configure a atividade do Simples Nacional da sua loja/);
});
