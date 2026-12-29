// deno test supabase/functions/fiscal-config-salvar/
// Corpo da gravação da configuração fiscal: só a lista fixa de campos; texto
// vazio vira null; formatos conferidos no servidor.
import { assertEquals } from "jsr:@std/assert@1";
import { validarCorpo } from "./validarCorpo.ts";

const ok = (corpo: unknown) => {
  const r = validarCorpo(corpo);
  if (!r.ok) throw new Error(`esperava ok, veio erro: ${r.erro}`);
  return r.dados;
};
const erro = (corpo: unknown) => {
  const r = validarCorpo(corpo);
  if (r.ok) throw new Error(`esperava erro, veio ok: ${JSON.stringify(r.dados)}`);
  return r.erro;
};

Deno.test("aceita os 6 campos e normaliza (CNAE só dígitos, série NFS-e maiúscula)", () => {
  assertEquals(ok({
    regime_tributario: "simples_nacional",
    cnae: "9511-8/00",
    codigo_ibge_municipio: "3550308",
    serie_nfse: "a1",
    serie_nfe: "1",
    serie_nfce: "001",
  }), {
    regime_tributario: "simples_nacional",
    cnae: "9511800",
    codigo_ibge_municipio: "3550308",
    serie_nfse: "A1",
    serie_nfe: "1",
    serie_nfce: "001",
  });
});

Deno.test("texto vazio ou só espaços vira null; null continua null; corpo vazio é válido", () => {
  assertEquals(ok({ cnae: "", serie_nfe: "   ", regime_tributario: null }), { cnae: null, serie_nfe: null, regime_tributario: null });
  assertEquals(ok({}), {});
});

Deno.test("recusa qualquer campo fora da lista, inclusive os forçados pelo servidor", () => {
  for (const extra of ["user_id", "empresa_id", "ambiente", "ativo", "spedy_company_id", "certificado_status", "id"]) {
    assertEquals(erro({ cnae: "9511800", [extra]: "x" }), `Campos não permitidos: ${extra}.`, extra);
  }
  assertEquals(erro({ ambiente: "producao", ativo: true }), "Campos não permitidos: ambiente, ativo.");
});

Deno.test("recusa corpo que não é objeto", () => {
  for (const corpo of [null, [], "texto", 42, true]) {
    assertEquals(erro(corpo), "Corpo inválido: envie um objeto JSON.", JSON.stringify(corpo));
  }
});

Deno.test("recusa valor que não é texto nem null", () => {
  assertEquals(erro({ serie_nfe: 1 }), "Série da NF-e: envie texto ou null.");
  assertEquals(erro({ regime_tributario: { a: 1 } }), "Regime tributário: envie texto ou null.");
});

Deno.test("formatos: regime, CNAE, IBGE e séries", () => {
  assertEquals(erro({ regime_tributario: "isento" }).startsWith("Regime tributário: deve ser um de"), true);
  assertEquals(erro({ cnae: "123" }), "CNAE: deve ter 7 dígitos.");
  assertEquals(erro({ cnae: "95118OO" }), "CNAE: deve ter 7 dígitos.");
  assertEquals(erro({ codigo_ibge_municipio: "355030" }), "Código IBGE do município: deve ter 7 dígitos.");
  assertEquals(erro({ codigo_ibge_municipio: "3550-308" }), "Código IBGE do município: deve ter 7 dígitos.");
  assertEquals(erro({ serie_nfe: "1000" }), "Série da NF-e: use de 1 a 3 dígitos.");
  assertEquals(erro({ serie_nfce: "A" }), "Série da NFC-e: use de 1 a 3 dígitos.");
  assertEquals(erro({ serie_nfse: "RPS-1" }), "Série da NFS-e: use até 5 letras ou números.");
});

Deno.test("NFS-e (fase 4): tributação nacional/municipal só dígitos, NBS e item como digitados, alíquota com vírgula ou ponto", () => {
  assertEquals(ok({
    nfse_codigo_tributacao_nacional: " 08.02.01 ",
    nfse_codigo_servico_municipal: "001",
    nfse_codigo_nbs: "1.2205.19.00",
    nfse_item_lista_servico: "1.06",
    nfse_aliquota_simples: "6,5",
    nfse_revisado_contador: true,
  }), {
    nfse_codigo_tributacao_nacional: "080201",
    nfse_codigo_servico_municipal: "001",
    nfse_codigo_nbs: "1.2205.19.00",
    nfse_item_lista_servico: "1.06",
    nfse_aliquota_simples: "6.5",
    nfse_revisado_contador: true,
  });
  assertEquals(ok({ nfse_aliquota_simples: "", nfse_codigo_nbs: null, nfse_revisado_contador: false }), {
    nfse_aliquota_simples: null, nfse_codigo_nbs: null, nfse_revisado_contador: false,
  });
});

Deno.test("NFS-e (fase 4.1): tributação nacional aceita qualquer formato e grava 6 dígitos", () => {
  for (const digitado of ["010701", "01.07.01", "01 07 01", " 0107.01 ", "01-07-01"]) {
    assertEquals(ok({ nfse_codigo_tributacao_nacional: digitado }), { nfse_codigo_tributacao_nacional: "010701" }, digitado);
  }
  for (const ruim of ["14.01", "1401011", "14A101", "1,401,01", "x".repeat(31)]) {
    assertEquals(
      erro({ nfse_codigo_tributacao_nacional: ruim }),
      "Código de tributação nacional: deve ter 6 dígitos, só números.",
      ruim,
    );
  }
});

Deno.test("NFS-e (fase 4.1): serviço municipal, quando informado, tem 3 dígitos; NBS e item continuam livres", () => {
  assertEquals(ok({ nfse_codigo_servico_municipal: "0.01" }), { nfse_codigo_servico_municipal: "001" });
  assertEquals(ok({ nfse_codigo_servico_municipal: "" }), { nfse_codigo_servico_municipal: null });
  for (const ruim of ["1", "0001", "A01", "14.01"]) {
    assertEquals(erro({ nfse_codigo_servico_municipal: ruim }), "Código do serviço no município: deve ter 3 dígitos, só números.", ruim);
  }
  assertEquals(ok({ nfse_codigo_nbs: "1.2205.19.00", nfse_item_lista_servico: "14.01" }), {
    nfse_codigo_nbs: "1.2205.19.00", nfse_item_lista_servico: "14.01",
  });
});

Deno.test("NFS-e (fase 4): recusa NBS com espaço, alíquota fora da faixa e revisado não booleano", () => {
  erro({ nfse_codigo_nbs: "1 2205" });
  for (const a of ["0", "100,01", "-1", "6,555", "seis"]) erro({ nfse_aliquota_simples: a });
  assertEquals(ok({ nfse_aliquota_simples: "100" }), { nfse_aliquota_simples: "100" });
  erro({ nfse_revisado_contador: "true" });
  erro({ nfse_revisado_contador: null });
});

Deno.test("reforma: atividade do Simples aceita só os 9 valores da Spedy (exatos); vazio/null limpa", () => {
  for (const v of [
    "servicesAnnexIII",
    "accountingServicesWithFixedIss",
    "servicesSubjectToFactorR",
    "municipalPassengerTransport",
    "movableGoodsRentalAndServicesWithoutIss",
    "civilConstructionAnnexIII",
    "civilConstructionAnnexIV",
    "servicesAnnexIV",
    "nonTaxedOperations",
  ]) {
    assertEquals(ok({ nfse_atividade_simples: v }), { nfse_atividade_simples: v });
  }
  assertEquals(ok({ nfse_atividade_simples: "  servicesAnnexIII  " }), { nfse_atividade_simples: "servicesAnnexIII" });
  assertEquals(ok({ nfse_atividade_simples: "" }), { nfse_atividade_simples: null });
  assertEquals(ok({ nfse_atividade_simples: null }), { nfse_atividade_simples: null });
  for (const v of ["servicesannexiii", "anexo III", "resaleOrIndustrializationAnnexI"]) {
    assertEquals(erro({ nfse_atividade_simples: v }).startsWith("Atividade do Simples Nacional: deve ser um de:"), true, v);
  }
  assertEquals(erro({ nfse_atividade_simples: 3 }), "Atividade do Simples Nacional: envie texto ou null.");
});

Deno.test("PDV (Fiscal 9): ao fechar a venda aceita só os três valores; vazio/null volta ao padrão", () => {
  for (const v of ["perguntar", "emitir", "so_fechar"]) assertEquals(validarCorpo({ pdv_ao_fechar: v }), { ok: true, dados: { pdv_ao_fechar: v } });
  for (const v of [null, "", "  "]) assertEquals(validarCorpo({ pdv_ao_fechar: v }), { ok: true, dados: { pdv_ao_fechar: "perguntar" } });
  for (const v of ["sempre", "EMITIR", true, 1]) assertEquals(validarCorpo({ pdv_ao_fechar: v }).ok, false);
});
