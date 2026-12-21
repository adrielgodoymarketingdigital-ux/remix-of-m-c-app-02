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
  tomadorValidoDoCliente,
} from "./reformaTributaria.ts";
import { checklistNfse } from "./nfse.ts";
import * as servidor from "../../../supabase/functions/_shared/fiscal/reformaTributaria.ts";
import ptBR from "../../locales/pt-BR/configuracoes.ts";
import es from "../../locales/es/configuracoes.ts";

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
});

test("tomador válido: nome + documento com dígito verificador (mesma escolha do servidor)", () => {
  assert.equal(tomadorValidoDoCliente(CLIENTE_OK), true);
  assert.equal(tomadorValidoDoCliente({ nome: "Empresa", cnpj: "11.222.333/0001-81" }), true);
  assert.equal(tomadorValidoDoCliente({ nome: "Empresa", cpf: "11.222.333/0001-81" }), true); // CNPJ no campo CPF
  assert.equal(tomadorValidoDoCliente({ nome: "Fulano", cpf: "123.456.789-00" }), false);
  assert.equal(tomadorValidoDoCliente({ nome: " ", cpf: "123.456.789-09" }), false);
  assert.equal(tomadorValidoDoCliente(SEM_DOC), false);
  assert.equal(tomadorValidoDoCliente(null), false);
  // CNPJ com 14 dígitos vence o CPF (servidor faz igual): CNPJ inválido = inválido, mesmo com CPF bom.
  assert.equal(tomadorValidoDoCliente({ nome: "X", cpf: "123.456.789-09", cnpj: "11.222.333/0001-80" }), false);
});

test("aviso da OS: tomador só a partir de 01/01/2027", () => {
  const base = { regime: "simples_nacional", atividade: "servicesAnnexIII" };
  assert.deepEqual(avisosReformaNfseOS({ ...base, cliente: SEM_DOC, hoje: "2026-12-31" }), []);
  assert.deepEqual(avisosReformaNfseOS({ ...base, cliente: SEM_DOC, hoje: "2027-01-01" }), ["tomadorObrigatorio"]);
  assert.deepEqual(avisosReformaNfseOS({ ...base, cliente: null, hoje: "2027-01-01" }), ["tomadorObrigatorio"]);
  assert.deepEqual(avisosReformaNfseOS({ ...base, cliente: CLIENTE_OK, hoje: "2027-01-01" }), []);
  // Cliente ainda carregando: não avisa.
  assert.deepEqual(avisosReformaNfseOS({ ...base, cliente: undefined, hoje: "2027-01-01" }), []);
  // Vale para qualquer regime (MEI também).
  assert.deepEqual(avisosReformaNfseOS({ regime: "mei", atividade: null, cliente: SEM_DOC, hoje: "2027-02-01" }), ["tomadorObrigatorio"]);
});

test("aviso da OS: atividade do Simples só para ME/EPP a partir de 25/12/2026", () => {
  const c = { cliente: CLIENTE_OK };
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: null, hoje: "2026-12-24" }), []);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: null, hoje: "2026-12-25" }), ["atividadeSimples"]);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: "inventado", hoje: "2026-12-25" }), ["atividadeSimples"]);
  assert.deepEqual(avisosReformaNfseOS({ ...c, regime: "simples_nacional", atividade: "servicesAnnexIV", hoje: "2026-12-25" }), []);
  for (const regime of ["mei", "lucro_presumido", null]) {
    assert.deepEqual(avisosReformaNfseOS({ ...c, regime, atividade: null, hoje: "2026-12-26" }), [], String(regime));
  }
  // Os dois, na ordem em que o servidor bloqueia.
  assert.deepEqual(
    avisosReformaNfseOS({ regime: "simples_nacional", atividade: null, cliente: SEM_DOC, hoje: "2027-01-02" }),
    ["atividadeSimples", "tomadorObrigatorio"],
  );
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
    const os = nfse.os as { avisos: Record<string, string> };
    assert.ok(os.avisos.atividadeSimples);
    assert.ok(os.avisos.tomadorObrigatorio);
    assert.ok((nfse.checklist as Record<string, string>).atividade);
    const rotulos = nfse.atividadesSimples as Record<string, string>;
    for (const a of ATIVIDADES_SIMPLES_NFSE) assert.ok(rotulos[a], a);
    for (const k of ["atividadeSimples", "atividadeSimplesNaoInformada", "atividadeSimplesObrigatoria", "atividadeSimplesAjuda"]) assert.ok(nfse[k], k);
  }
  const pt = (ptBR as unknown as { nfse: { os: { avisos: Record<string, string> } } }).nfse.os.avisos;
  assert.match(pt.tomadorObrigatorio, /Cadastre o CPF ou CNPJ do cliente para emitir a NFS-e/);
  assert.match(pt.atividadeSimples, /Configure a atividade do Simples Nacional da sua loja/);
});
