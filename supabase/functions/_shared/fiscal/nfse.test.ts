// deno test supabase/functions/_shared/fiscal/nfse.test.ts
// Corpo da NFS-e, status, arquivos e regras puras da OS (sem rede).
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  arquivoReal,
  corpoSemDadosPessoais,
  integrationIdDaNota,
  integrationIdNfse,
  montarCorpoNfse,
  statusDaNota,
  TIPO_TRIBUTACAO,
} from "./nfse.ts";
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

const MSG_E0041 = "O município da empresa no emissor não confere com o município do CNPJ. Ajuste o endereço da empresa no painel da Spedy.";
const TEXTO_E0041 = "O município emissor não corresponde ao município do emitente MEI ou ME/EPP no CNPJ.";

Deno.test("motivo E0041: CNPJ do emitente não vira pedido de documento do cliente", () => {
  // (a) nota sem tomador
  assertEquals(traduzirMotivo({ codigo: "E0041", mensagem: TEXTO_E0041, semTomador: true }), MSG_E0041);
  // (b) nota com tomador
  assertEquals(traduzirMotivo({ codigo: "E0041", mensagem: TEXTO_E0041, semTomador: false }), MSG_E0041);
  // só o código, só o texto, código em minúsculas
  assertEquals(traduzirMotivo({ codigo: "e0041", semTomador: true }), MSG_E0041);
  assertEquals(traduzirMotivo({ mensagem: TEXTO_E0041, semTomador: true }), MSG_E0041);
  assertEquals(traduzirMotivo({ mensagem: TEXTO_E0041 }), MSG_E0041);
});

Deno.test("motivo: tomador ausente só quando o texto fala do tomador", () => {
  // (c) texto que cita o tomador/receiver
  assertEquals(traduzirMotivo({ mensagem: "CPF/CNPJ do tomador nao informado", semTomador: true }), MOTIVO_DOCUMENTO_TOMADOR);
  assertEquals(traduzirMotivo({ mensagem: "Documento do tomador obrigatório", semTomador: true }), MOTIVO_DOCUMENTO_TOMADOR);
  assertEquals(traduzirMotivo({ mensagem: "receiver is required", semTomador: true }), MOTIVO_DOCUMENTO_TOMADOR);
  // CPF/CNPJ do emitente/prestador não é do cliente, com ou sem tomador
  for (const semTomador of [true, false]) {
    assertEquals(traduzirMotivo({ mensagem: "CNPJ do emitente inválido", semTomador }), MOTIVO_GENERICO);
    assertEquals(traduzirMotivo({ mensagem: "CNPJ do prestador não habilitado", semTomador }), MOTIVO_GENERICO);
    assertEquals(traduzirMotivo({ mensagem: "Documento inválido", semTomador }), MOTIVO_GENERICO);
  }
  // CPF/CNPJ sem dono no texto continua como dado do cliente (nota com tomador)
  assert(traduzirMotivo({ mensagem: "CPF invalido" }).includes("cadastro do cliente"));
});

Deno.test("motivo: casos antigos seguem iguais", () => {
  const casos: [Parameters<typeof traduzirMotivo>[0], string][] = [
    [{ codigo: "SPD003" }, "O emissor recusou os dados antes de enviar. Confira os códigos da NFS-e e a alíquota na tela Fiscal."],
    [{ codigo: "SPD004" }, "Esta nota já estava autorizada no emissor. Clique em Atualizar status."],
    [{ codigo: "SPD005" }, "O emissor não aceita este tipo de serviço ou operação neste município."],
    [{ codigo: "SPD999" }, "O emissor não conseguiu falar com a prefeitura. Clique em Atualizar status em alguns minutos."],
    [{ mensagem: "Certificado expirado" }, "Houve um problema com o certificado digital. Confira o certificado na tela Fiscal."],
    [{ mensagem: "Alíquota informada inválida" }, "A alíquota foi recusada. Confira a alíquota do Simples Nacional com seu contador."],
    [{ mensagem: "Código de tributação nacional inexistente" }, "O código de tributação nacional foi recusado. Confira com seu contador na tela Fiscal."],
    [{ mensagem: "Código NBS inválido" }, "O código NBS foi recusado. Confira com seu contador na tela Fiscal."],
    [{ mensagem: "DPS com numero ja utilizado" }, "A numeração da nota já foi usada. Ajuste a sequência no painel do emissor e tente de novo."],
    [{ mensagem: "CNPJ do tomador invalido" }, "Os dados do cliente foram recusados. Confira o nome e o CPF ou CNPJ no cadastro do cliente."],
    [{ mensagem: "Tomador obrigatorio", semTomador: true }, MOTIVO_DOCUMENTO_TOMADOR],
    [{ codigo: "999", mensagem: "Rejeicao 999: falha qualquer do municipio" }, MOTIVO_GENERICO],
  ];
  for (const [entrada, esperado] of casos) assertEquals(traduzirMotivo(entrada), esperado, JSON.stringify(entrada));
});

Deno.test("integrationIdNfse: tentativa 1 = id da OS; 2 e 3 diferentes, UUID de 36, estáveis; entrada inválida lança", async () => {
  const os = "aaaaaaaa-0000-4000-8000-000000000001";
  assertEquals(await integrationIdNfse(os, 1), os);
  const t2 = await integrationIdNfse(os, 2);
  const t3 = await integrationIdNfse(os, 3);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  for (const v of [t2, t3]) {
    assert(uuid.test(v), v);
    assert(v.length <= 36);
    assert(v !== os);
  }
  assert(t2 !== t3);
  assertEquals(await integrationIdNfse(os, 2), t2);
  assertEquals(await integrationIdNfse(os.toUpperCase(), 2), t2);
  assert(t2 !== await integrationIdNfse("aaaaaaaa-0000-4000-8000-000000000002", 2));
  for (const t of [0, -1, 1.5]) {
    let lancou = false;
    try { await integrationIdNfse(os, t); } catch { lancou = true; }
    assert(lancou, String(t));
  }
  // O gravado na linha vale mais que a conta; sem gravado, a conta pela tentativa.
  assertEquals(await integrationIdDaNota({ origem_id: os, tentativa: 3, payload_enviado: { integrationId: t2 } }), t2);
  assertEquals(await integrationIdDaNota({ origem_id: os, tentativa: 3, payload_enviado: { receiver: null } }), t3);
  assertEquals(await integrationIdDaNota({ origem_id: os, tentativa: 1 }), os);
});
