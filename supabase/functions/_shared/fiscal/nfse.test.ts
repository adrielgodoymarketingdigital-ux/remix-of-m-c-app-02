// deno test supabase/functions/_shared/fiscal/nfse.test.ts
// Corpo da NFS-e, status, arquivos e regras puras da OS (sem rede).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { arquivoReal, corpoSemDadosPessoais, montarCorpoNfse, statusDaNota, TIPO_TRIBUTACAO } from "./nfse.ts";
import {
  descricaoDoServico,
  issPodeSerRetido,
  maoDeObraDaOS,
  MOTIVO_DOCUMENTO_TOMADOR,
  MOTIVO_GENERICO,
  pendenciasNfse,
  tomadorDoCliente,
  traduzirMotivo,
  DESCRICAO_PADRAO_SERVICO,
} from "./nfseRegras.ts";

const dados = {
  integrationId: "aaaaaaaa-0000-4000-8000-000000000001",
  descricao: "OS 1 - Troca de tela",
  valor: 120.004,
  codigoTributacaoNacional: " 08.02.01 ",
  codigoServicoMunicipal: "001",
  codigoNbs: "",
  itemListaServico: "1.06",
  aliquotaSimples: 6.5,
  tomador: null,
};

Deno.test("corpo: só campos documentados, tributação nacional e municipal só com dígitos, alíquota em approximateTaxes", () => {
  const c = montarCorpoNfse(dados);
  assertEquals(c, {
    integrationId: dados.integrationId,
    issue: true,
    sendEmailToCustomer: false,
    description: "OS 1 - Troca de tela",
    nationalTaxationCode: "080201",
    taxationType: TIPO_TRIBUTACAO,
    total: { invoiceAmount: 120 },
    cityServiceCode: "001",
    federalServiceCode: "1.06",
    approximateTaxes: { simplesNacionalRate: 6.5 },
  });
  // Nunca ambiente, série, número nem issRate.
  const texto = JSON.stringify(c);
  for (const proibido of ["simulation", "environmentType", "rpsNumber", "rpsSeries", "issRate"]) assert(!texto.includes(proibido));
});

Deno.test("corpo: tomador só quando há documento; cópia para o banco sem nome nem documento", () => {
  const c = montarCorpoNfse({ ...dados, aliquotaSimples: null, tomador: { nome: "Fulano", documento: "11222333000181" } });
  assertEquals(c.receiver, { name: "Fulano", federalTaxNumber: "11222333000181" });
  assertEquals("approximateTaxes" in c, false);
  const copia = corpoSemDadosPessoais(c);
  assertEquals(copia.receiver, { tipoDocumento: "cnpj" });
  assert(!JSON.stringify(copia).includes("Fulano"));
  assertEquals(corpoSemDadosPessoais(montarCorpoNfse(dados)).receiver, null);
});

Deno.test("status do emissor -> status da nota", () => {
  const casos: [string, string][] = [
    ["authorized", "autorizada"], ["rejected", "rejeitada"], ["denied", "rejeitada"], ["canceled", "cancelada"],
    ["removed", "erro"], ["disabled", "erro"], ["created", "processando"], ["enqueued", "processando"],
    ["received", "processando"], ["inContingent", "processando"], ["valorNovo", "processando"],
  ];
  for (const [de, para] of casos) assertEquals(statusDaNota(de), para, de);
});

Deno.test("arquivo: binário passa, base64 (com ou sem aspas) decodifica, lixo é recusado", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const dec = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);
  assertEquals(dec(arquivoReal(enc("%PDF-1.4 x"), "pdf")), "%PDF-1.4 x");
  assertEquals(dec(arquivoReal(enc("﻿<?xml?><a/>"), "xml")), "<?xml?><a/>");
  assertEquals(dec(arquivoReal(enc(btoa("%PDF-1.7 y")), "pdf")), "%PDF-1.7 y");
  assertEquals(dec(arquivoReal(enc(`"${btoa("<NFSe/>")}"`), "xml")), "<NFSe/>");
  assertEquals(arquivoReal(enc("{\"message\":\"erro\"}"), "pdf"), null);
  assertEquals(arquivoReal(enc(btoa("<xml/>")), "pdf"), null);
  assertEquals(arquivoReal(enc(""), "xml"), null);
});

Deno.test("mão de obra: peça repassada fora, peças fora, peça embutida/desconto/sem serviço bloqueiam", () => {
  const ok = maoDeObraDaOS({
    servicos_realizados: [
      { nome: "Troca de tela", preco: 120, peca_id: "p", peca_valor: 300, peca_repassada: true },
      { nome: "Limpeza", preco: "50.5", quantidade: 2 },
      { nome: "Brinde", preco: 0 },
    ],
    produtos_utilizados: [{ preco_total: 999 }],
  });
  assert(ok.ok);
  if (ok.ok) {
    assertEquals(ok.valor, 170.5);
    assertEquals(descricaoDoServico("77", ok.linhas), "OS 77 - Troca de tela; Limpeza (x2)");
  }
  // Descrição obrigatória: sem número e sem nome de serviço, usa a padrão (sem dados do cliente).
  assertEquals(descricaoDoServico(null, [{ nome: " ", quantidade: 1 }]), "Serviço de conserto e manutenção de aparelho");
  assertEquals(descricaoDoServico("  ", []), DESCRICAO_PADRAO_SERVICO);
  assertEquals(descricaoDoServico("12", [{ nome: "", quantidade: 1 }]), "OS 12 - Serviço de conserto e manutenção de aparelho");
  assertEquals(descricaoDoServico("", [{ nome: "Limpeza", quantidade: 1 }, { nome: "", quantidade: 2 }]), "Limpeza");
  assertEquals(descricaoDoServico(null, [], "  "), "");
  assertEquals(maoDeObraDaOS({ servicos_realizados: [{ preco: 400, peca_valor: 250 }] }), { ok: false, motivo: "peca_embutida" });
  assertEquals(maoDeObraDaOS({ servicos_realizados: [{ preco: 400, peca_id: "x", peca_repassada: false }] }), { ok: false, motivo: "peca_embutida" });
  assertEquals(maoDeObraDaOS({ servicos_realizados: [{ preco: 100 }], dados_pagamento: { desconto: 5 } }), { ok: false, motivo: "desconto" });
  assertEquals(maoDeObraDaOS({ produtos_utilizados: [{ preco_total: 50 }] }), { ok: false, motivo: "sem_mao_de_obra" });
  assertEquals(maoDeObraDaOS(null), { ok: false, motivo: "sem_mao_de_obra" });
  assertEquals(maoDeObraDaOS("lixo"), { ok: false, motivo: "sem_mao_de_obra" });
});

Deno.test("tomador: CNPJ, CPF, CNPJ digitado no campo CPF, sem documento ou sem nome = nenhum", () => {
  assertEquals(tomadorDoCliente({ nome: " Ana ", cpf: "123.456.789-09" }), { nome: "Ana", documento: "12345678909", tipo: "cpf" });
  assertEquals(tomadorDoCliente({ nome: "Loja", cpf: "11.222.333/0001-81" })?.tipo, "cnpj");
  assertEquals(tomadorDoCliente({ nome: "Loja", cnpj: "11222333000181", cpf: "12345678909" })?.tipo, "cnpj");
  assertEquals(tomadorDoCliente({ nome: "Ana", cpf: "123" }), null);
  assertEquals(tomadorDoCliente({ nome: "", cpf: "12345678909" }), null);
  assertEquals(tomadorDoCliente(null), null);
});

Deno.test("ISS retido: só CNPJ; mesma cidade/UF ou desconhecida bloqueia", () => {
  const cnpj = { tipo: "cnpj" as const };
  const loja = { cidade: "Araras", estado: "SP" };
  assertEquals(issPodeSerRetido(cnpj, { cidade: "ARARAS", estado: "sp" }, loja), true);
  assertEquals(issPodeSerRetido(cnpj, { cidade: "São Paulo", estado: "SP" }, { cidade: "Sao Paulo", estado: "SP" }), true);
  assertEquals(issPodeSerRetido(cnpj, { cidade: "Limeira", estado: "SP" }, loja), false);
  assertEquals(issPodeSerRetido(cnpj, { cidade: "Araras", estado: "MG" }, loja), false);
  assertEquals(issPodeSerRetido(cnpj, { cidade: "", estado: "SP" }, loja), true);
  assertEquals(issPodeSerRetido(cnpj, { cidade: "Limeira", estado: "SP" }, null), true);
  assertEquals(issPodeSerRetido({ tipo: "cpf" }, { cidade: "Araras", estado: "SP" }, loja), false);
  assertEquals(issPodeSerRetido(null, null, null), false);
});

Deno.test("pré-requisitos: lista em português; alíquota só no Simples", () => {
  const completo = {
    spedy_company_id: "e", certificado_status: "valido", certificado_validade: "2027-01-01", regime_tributario: "simples_nacional",
    nfse_codigo_tributacao_nacional: "140101", nfse_aliquota_simples: 6, nfse_revisado_contador: true,
  };
  assertEquals(pendenciasNfse(completo, "2026-12-16"), []);
  assertEquals(pendenciasNfse({ ...completo, regime_tributario: "mei", nfse_aliquota_simples: null }, "2026-12-16"), []);
  assertEquals(pendenciasNfse({ ...completo, nfse_aliquota_simples: 0 }, "2026-12-16"), ["Alíquota do Simples Nacional sobre serviços (%)"]);
  assertEquals(pendenciasNfse({ ...completo, certificado_validade: "2026-12-15" }, "2026-12-16"), ["Certificado digital válido"]);
  assertEquals(pendenciasNfse({}, "2026-12-16").length, 5);
  // Tributação nacional: 6 dígitos (pontos e espaços não contam).
  assertEquals(pendenciasNfse({ ...completo, nfse_codigo_tributacao_nacional: "01.07.01" }, "2026-12-16"), []);
  for (const ruim of ["14.01", "1401011", "14A101", ""]) {
    assertEquals(pendenciasNfse({ ...completo, nfse_codigo_tributacao_nacional: ruim }, "2026-12-16"), ["Código de tributação nacional (6 dígitos)"], ruim);
  }
});

Deno.test("motivo: códigos SPD, palavras, tomador sem documento e o genérico", () => {
  assertEquals(traduzirMotivo({ codigo: "spd004" }), "Esta nota já estava autorizada no emissor. Clique em Atualizar status.");
  assert(traduzirMotivo({ mensagem: "Alíquota informada inválida" }).includes("alíquota"));
  assert(traduzirMotivo({ mensagem: "Certificado expirado" }).includes("certificado"));
  assert(traduzirMotivo({ mensagem: "DPS com numero ja utilizado" }).includes("numeração"));
  assertEquals(traduzirMotivo({ mensagem: "Tomador obrigatorio", semTomador: true }), MOTIVO_DOCUMENTO_TOMADOR);
  assert(traduzirMotivo({ mensagem: "CNPJ do tomador invalido" }).includes("cadastro do cliente"));
  assertEquals(traduzirMotivo({ mensagem: "algo que ninguém previu" }), MOTIVO_GENERICO);
  assertEquals(traduzirMotivo({}), MOTIVO_GENERICO);
});
