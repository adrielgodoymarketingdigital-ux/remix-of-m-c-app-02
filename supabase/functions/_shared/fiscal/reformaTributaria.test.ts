// deno test supabase/functions/_shared/fiscal/
// Reforma tributária: datas de corte (sempre injetadas), atividade do Simples,
// tomador obrigatório, CPF/CNPJ e traduções E0120 / atividade.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { montarCorpoNfse } from "./nfse.ts";
import { MOTIVO_ATIVIDADE_SIMPLES, MOTIVO_GENERICO, MOTIVO_INSCRICAO_MUNICIPAL, tomadorDoCliente, traduzirMotivo } from "./nfseRegras.ts";
import {
  apartirDe,
  ATIVIDADES_SIMPLES_NFSE,
  atividadeSimplesValida,
  cnpjValido,
  cpfValido,
  DATA_CORTE_ATIVIDADE_SIMPLES,
  DATA_CORTE_TOMADOR_OBRIGATORIO,
  decidirAtividadeSimples,
  documentoTomadorValido,
  MSG_REFORMA,
  tomadorFaltando,
  tomadorObrigatorio,
  tomadorValido,
} from "./reformaTributaria.ts";

Deno.test("datas de corte centralizadas", () => {
  assertEquals(DATA_CORTE_ATIVIDADE_SIMPLES, "2026-12-25");
  assertEquals(DATA_CORTE_TOMADOR_OBRIGATORIO, "2027-01-01");
  assertEquals(apartirDe("2026-12-24", DATA_CORTE_ATIVIDADE_SIMPLES), false);
  assertEquals(apartirDe("2026-12-25", DATA_CORTE_ATIVIDADE_SIMPLES), true);
  assertEquals(apartirDe("2026-12-31", DATA_CORTE_TOMADOR_OBRIGATORIO), false);
  assertEquals(apartirDe("2027-01-01", DATA_CORTE_TOMADOR_OBRIGATORIO), true);
  // Data ilegível: falha fechada (conta como depois do corte).
  assertEquals(apartirDe("", DATA_CORTE_TOMADOR_OBRIGATORIO), true);
  assertEquals(apartirDe("25/12/2026", DATA_CORTE_ATIVIDADE_SIMPLES), true);
});

Deno.test("lista de atividades: exatamente os 9 valores da Spedy para NFS-e, sem padrão", () => {
  assertEquals([...ATIVIDADES_SIMPLES_NFSE], [
    "servicesAnnexIII",
    "accountingServicesWithFixedIss",
    "servicesSubjectToFactorR",
    "municipalPassengerTransport",
    "movableGoodsRentalAndServicesWithoutIss",
    "civilConstructionAnnexIII",
    "civilConstructionAnnexIV",
    "servicesAnnexIV",
    "nonTaxedOperations",
  ]);
  for (const v of ATIVIDADES_SIMPLES_NFSE) assert(atividadeSimplesValida(v));
  for (const v of [null, undefined, "", "ServicesAnnexIII", "resaleOrIndustrializationAnnexI", 3]) assertEquals(atividadeSimplesValida(v), false);
});

Deno.test("decidirAtividadeSimples: ME/EPP, MEI e lucro, antes e depois de 25/12/2026", () => {
  const antes = "2026-12-24";
  const depois = "2026-12-25";
  assertEquals(decidirAtividadeSimples("simples_nacional", "servicesAnnexIV", antes), { ok: true, atividade: "servicesAnnexIV" });
  assertEquals(decidirAtividadeSimples("simples_nacional", "servicesAnnexIV", depois), { ok: true, atividade: "servicesAnnexIV" });
  assertEquals(decidirAtividadeSimples("simples_nacional", null, antes), { ok: true, atividade: null });
  assertEquals(decidirAtividadeSimples("simples_nacional", null, depois), { ok: false });
  assertEquals(decidirAtividadeSimples("simples_nacional", "inventado", depois), { ok: false });
  for (const regime of ["mei", "lucro_presumido", "lucro_real", null]) {
    assertEquals(decidirAtividadeSimples(regime, null, depois), { ok: true, atividade: null }, String(regime));
    assertEquals(decidirAtividadeSimples(regime, "servicesAnnexIII", depois), { ok: true, atividade: null }, String(regime));
  }
});

Deno.test("CPF e CNPJ: dígitos verificadores", () => {
  for (const v of ["123.456.789-09", "52998224725", "529.982.247-25"]) assert(cpfValido(v), v);
  for (const v of ["123.456.789-00", "11111111111", "1234567890", "", null]) assertEquals(cpfValido(v), false, String(v));
  for (const v of ["11.222.333/0001-81", "11222333000181"]) assert(cnpjValido(v), v);
  for (const v of ["11.222.333/0001-80", "00000000000000", "1122233300018", null]) assertEquals(cnpjValido(v), false, String(v));
});

Deno.test("tomador obrigatório só a partir de 01/01/2027; válido = nome + documento com DV correto", () => {
  const ok = tomadorDoCliente({ nome: "Fulano", cpf: "123.456.789-09" });
  const dvErrado = tomadorDoCliente({ nome: "Fulano", cpf: "123.456.789-00" });
  const cnpjNoCampoCpf = tomadorDoCliente({ nome: "Empresa", cpf: "11.222.333/0001-81" });
  assert(tomadorValido(ok));
  assert(tomadorValido(cnpjNoCampoCpf));
  assertEquals(tomadorValido(dvErrado), false);
  assertEquals(tomadorValido(null), false);
  assertEquals(tomadorValido({ nome: " ", documento: "12345678909", tipo: "cpf" }), false);

  for (const t of [null, dvErrado]) {
    assertEquals(tomadorFaltando(t, "2026-12-31"), false);
    assertEquals(tomadorFaltando(t, "2027-01-01"), true);
  }
  assertEquals(tomadorFaltando(ok, "2027-01-01"), false);
});

Deno.test("tomadorObrigatorio: 31/12/2026 não, 01/01/2027 sim (constante de corte, data ilegível bloqueia)", () => {
  assertEquals(tomadorObrigatorio("2026-12-31"), false);
  assertEquals(tomadorObrigatorio("2026-12-23"), false);
  assertEquals(tomadorObrigatorio(DATA_CORTE_TOMADOR_OBRIGATORIO), true);
  assertEquals(tomadorObrigatorio("2027-01-01"), true);
  assertEquals(tomadorObrigatorio("2027-06-30"), true);
  assertEquals(tomadorObrigatorio(""), true);
});

Deno.test("documentoTomadorValido: CPF e CNPJ com e sem máscara; DV errado, repetidos e tamanho errado recusados", () => {
  for (const v of ["123.456.789-09", "12345678909", "529.982.247-25", " 529 982 247 25 ", "11.222.333/0001-81", "11222333000181"]) {
    assert(documentoTomadorValido(v), v);
  }
  const invalidos = [
    "123.456.789-00", "123.456.789-19", // DV errado
    "000.000.000-00", "111.111.111-11", "99999999999", // CPF repetido
    "11.222.333/0001-80", "11.222.333/0001-91", // DV errado
    "00.000.000/0000-00", "11111111111111", // CNPJ repetido
    "1234567890", "123456789012", "1122233300018", "112223330001811", // tamanho
    "", "abc", null, undefined, 12345678909,
  ];
  for (const v of invalidos) assertEquals(documentoTomadorValido(v), false, String(v));
});

Deno.test("tomadorDoCliente: só documento válido vai ao emissor; prefere o válido quando há dois", () => {
  assertEquals(tomadorDoCliente({ nome: "Fulano", cpf: "123.456.789-00" }), null);
  assertEquals(tomadorDoCliente({ nome: "Fulano", cnpj: "11.222.333/0001-80" }), null);
  // CNPJ inválido + CPF válido: vai o CPF (antes ia o CNPJ inválido e a Spedy recusava).
  assertEquals(tomadorDoCliente({ nome: "Fulano", cnpj: "11.222.333/0001-80", cpf: "123.456.789-09" }),
    { nome: "Fulano", documento: "12345678909", tipo: "cpf" });
  // Os dois válidos: CNPJ primeiro (como antes).
  assertEquals(tomadorDoCliente({ nome: "Loja", cnpj: "11222333000181", cpf: "12345678909" })?.tipo, "cnpj");
});

Deno.test("mensagem do bloqueio de 2027", () => {
  assertEquals(
    MSG_REFORMA.tomadorObrigatorio,
    "A partir de 01/01/2027 a NFS-e exige CPF ou CNPJ do cliente. Cadastre o documento do cliente e tente de novo.",
  );
});

Deno.test("montarCorpoNfse: simplesNacionalActivity na raiz só quando informada", () => {
  const base = {
    integrationId: "os-1",
    descricao: "OS 1 - Troca",
    valor: 100,
    codigoTributacaoNacional: "010701",
    codigoServicoMunicipal: null,
    codigoNbs: null,
    itemListaServico: null,
    aliquotaSimples: null,
    tomador: null,
  };
  assertEquals(montarCorpoNfse({ ...base, atividadeSimples: "servicesAnnexIII" }).simplesNacionalActivity, "servicesAnnexIII");
  assertEquals("simplesNacionalActivity" in montarCorpoNfse({ ...base, atividadeSimples: null }), false);
  assertEquals("simplesNacionalActivity" in montarCorpoNfse(base), false);
});

Deno.test("traduzirMotivo: E0120 explica remover a inscrição municipal na Spedy (por código ou texto)", () => {
  assertEquals(traduzirMotivo({ codigo: "E0120" }), MOTIVO_INSCRICAO_MUNICIPAL);
  assertEquals(traduzirMotivo({ codigo: "e0120", mensagem: "x" }), MOTIVO_INSCRICAO_MUNICIPAL);
  assertEquals(traduzirMotivo({ mensagem: "IM do prestador não deve ser informado" }), MOTIVO_INSCRICAO_MUNICIPAL);
  assertEquals(traduzirMotivo({ mensagem: "Inscrição Municipal do prestador não deve ser informada" }), MOTIVO_INSCRICAO_MUNICIPAL);
  // Mesmo numa nota sem tomador, a regra da IM vence a do tomador ausente.
  assertEquals(traduzirMotivo({ codigo: "E0120", mensagem: "IM do prestador não deve ser informado", semTomador: true }), MOTIVO_INSCRICAO_MUNICIPAL);
  assert(MOTIVO_INSCRICAO_MUNICIPAL.includes("Spedy"));
  assert(MOTIVO_INSCRICAO_MUNICIPAL.includes("inscrição municipal"));
});

Deno.test("traduzirMotivo: rejeição por falta da atividade do Simples aponta a tela Fiscal", () => {
  assertEquals(traduzirMotivo({ mensagem: "Atividade do Simples Nacional não informada" }), MOTIVO_ATIVIDADE_SIMPLES);
  assertEquals(traduzirMotivo({ mensagem: "simplesNacionalActivity is required" }), MOTIVO_ATIVIDADE_SIMPLES);
  assertEquals(traduzirMotivo({ mensagem: "algo totalmente diferente" }), MOTIVO_GENERICO);
});
