// deno test --no-check scripts/testes-fiscal/painelAdminFiscal.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  avisosDoPedido, impedeAprovar, marcadosNoPedido, nomesDosTipos,
  avisoLimiteProprio, descreverEvento, emiteProducao, estadoDaEmpresa, faltaProdutosProducao, formatarCnpj, lojasComLimiteProprio, podeDevolver, podeLigar, resumoFranquia, vagaDevolvivel, validarLimite
} from "../../src/lib/fiscal/painelAdminFiscal.ts";

Deno.test("podeLigar: só com LIGAR digitado (maiúsculas; espaços nas pontas tudo bem)", () => {
  assertEquals(podeLigar("LIGAR"), true);
  assertEquals(podeLigar("  LIGAR "), true);
  for (const t of ["", "ligar", "Ligar", "LIGA", "LIGAR!", "L I G A R", "SIM"]) assertEquals(podeLigar(t), false, t);
});

Deno.test("validarLimite: inteiro 0..100000; vazio volta ao padrão só no limite da loja", () => {
  assertEquals(validarLimite("50", true), { ok: true, valor: 50 });
  assertEquals(validarLimite(" 0 ", false), { ok: true, valor: 0 });
  assertEquals(validarLimite("100000", false), { ok: true, valor: 100000 });
  assertEquals(validarLimite("", true), { ok: true, valor: null });
  assertEquals(validarLimite("", false).ok, false);
  for (const t of ["-1", "1.5", "1,5", "abc", "100001", "1e3"]) assertEquals(validarLimite(t, true).ok, false, t);
});

Deno.test("resumoFranquia: soma das lojas contra 1.000; alerta em 800", () => {
  assertEquals(resumoFranquia([]), { total: 0, franquia: 1000, percentual: 0, nivel: "normal" });
  assertEquals(resumoFranquia([{ usadas: 500 }, { usadas: 299 }]).nivel, "normal");
  const r = resumoFranquia([{ usadas: 500 }, { usadas: 300 }]);
  assertEquals([r.total, r.percentual, r.nivel], [800, 80, "atencao"]);
  assertEquals(resumoFranquia([{ usadas: 1200 }]).nivel, "limite");
  assertEquals(resumoFranquia([{ usadas: Number.NaN }, { usadas: -3 }, { usadas: 2 }]).total, 2);
});

Deno.test("descreverEvento: frases simples", () => {
  assertEquals(descreverEvento({ tipo: "global", ligada: true, limite: null, nome_loja: null }), "Chave geral LIGADA");
  assertEquals(descreverEvento({ tipo: "loja", ligada: false, limite: null, nome_loja: "Maria" }), "Maria: não liberada");
  assert(descreverEvento({ tipo: "limite_loja", ligada: false, limite: null, nome_loja: null }).includes("padrão"));
  assertEquals(descreverEvento({ tipo: "limite_padrao", ligada: false, limite: 30, nome_loja: null }), "Limite padrão: 30 notas/mês");
});

const loja = (x = {}) => ({ decisao: "liberada", situacao: "liberada_admin", vaga_estado: null as string | null, empresa_criada: false, em_andamento: false, ...x });

Deno.test("produção: devolver só com DEVOLVER, sem empresa salva e sem ativação em andamento", () => {
  assertEquals(podeDevolver(" DEVOLVER "), true);
  for (const t of ["", "devolver", "LIGAR"]) assertEquals(podeDevolver(t), false, t);
  assertEquals(vagaDevolvivel(loja({ vaga_estado: "incerta" })), true);
  assertEquals(vagaDevolvivel(loja({ vaga_estado: "reservada" })), true);
  for (const x of [{}, { vaga_estado: "ativa", empresa_criada: true }, { vaga_estado: "reservada", empresa_criada: true }, { vaga_estado: "reservada", em_andamento: true }]) {
    assertEquals(vagaDevolvivel(loja(x)), false);
  }
});

Deno.test("produção: textos da empresa, do CNPJ e do histórico", () => {
  assertEquals(formatarCnpj("11222333000181"), "11.222.333/0001-81");
  assertEquals(formatarCnpj(null), "sem CNPJ");
  assertEquals(estadoDaEmpresa(loja()), "Sem empresa de produção");
  assert(estadoDaEmpresa(loja({ vaga_estado: "incerta" })).includes("INCERTA"));
  assertEquals(estadoDaEmpresa(loja({ vaga_estado: "reservada", em_andamento: true })), "Ativação em andamento");
  assertEquals(emiteProducao(loja({ vaga_estado: "ativa" })), true);
  assertEquals(emiteProducao(loja({ vaga_estado: "ativa", situacao: "bloqueada" })), false);
  assertEquals(emiteProducao(loja()), false);
  const e = (x: object) => descreverEvento({ tipo: "loja", ligada: false, limite: null, nome_loja: "Maria", ...x });
  assertEquals(e({ assunto: "producao_loja", detalhe: "nao_decidida" }), "Maria: produção não decidida");
  assertEquals(e({ assunto: "producao_vagas", detalhe: "vaga devolvida (estava incerta)" }), "Maria: vaga devolvida (estava incerta)");
  assertEquals(e({ tipo: "global", assunto: "producao_vagas", limite: 40, detalhe: "externas: 1" }), "Teto de vagas: 40 (externas: 1)");
  assertEquals(e({ tipo: "global", assunto: "producao_automatica", ligada: true }), "Produção automática LIGADA");
  assertEquals(e({ assunto: "homologacao", ligada: true }), "Maria: liberada");
});

Deno.test("sem limite: histórico claro e aviso de quem continua com limite próprio (0 conta)", () => {
  const e = (x: object) => descreverEvento({ tipo: "limite_loja", ligada: true, limite: null, nome_loja: "Maria", assunto: "homologacao", detalhe: null, ...x });
  assertEquals(e({ detalhe: "sem limite" }), "Maria: sem limite de notas");
  assertEquals(e({ tipo: "limite_padrao", nome_loja: null, detalhe: "sem limite" }), "Limite padrão: sem limite de notas");
  assertEquals(e({}), "Maria: limite volta ao padrão");
  assertEquals(lojasComLimiteProprio([{ limite_notas_mes: 0 }, { limite_notas_mes: null }, { limite_notas_mes: 7 }]), 2);
  assertEquals([avisoLimiteProprio(0), avisoLimiteProprio(1), avisoLimiteProprio(2)],
    [null, "1 loja tem limite próprio e continua limitada.", "2 lojas têm limite próprio e continuam limitadas."]);
});

Deno.test("Fiscal 8: o que falta para a nota de produtos e o texto do histórico", () => {
  const l = { user_id: "u", nome_loja: "Maria", decisao: "liberada", titular: false, empresa_ativa: true, csc_enviado: true, nfce_numerada: true, nfe_numerada: true };
  assertEquals(faltaProdutosProducao(l), []);
  assertEquals(faltaProdutosProducao({ ...l, empresa_ativa: false, csc_enviado: false, nfce_numerada: false, nfe_numerada: false }).length, 4);
  const t = descreverEvento({ tipo: "loja", ligada: true, limite: null, nome_loja: "Maria", assunto: "producao_loja", detalhe: "produtos: liberada" });
  assert(t.startsWith("Maria") && /produtos/.test(t), t);
});

Deno.test("Fiscal simples: histórico do plano, bloqueio, capacidade e pedido recusado", () => {
  const e = (x: object) => descreverEvento({ tipo: "loja", ligada: true, limite: null, nome_loja: "Maria", assunto: "homologacao", detalhe: null, ...x });
  const g = { nome_loja: null };
  assertEquals(e({ ...g, tipo: "global", detalhe: "acesso por plano" }), "Acesso pelo plano LIGADO");
  assertEquals(e({ ...g, tipo: "global", ligada: false, detalhe: "acesso por plano" }), "Acesso pelo plano desligado");
  assertEquals(e({ ...g, tipo: "limite_padrao", limite: 100, detalhe: "plano profissional" }), "Plano Profissional: 100 notas/mês");
  assertEquals(e({ ...g, tipo: "limite_padrao", detalhe: "plano ultra: sem limite" }), "Plano Ultra: sem limite de notas");
  assertEquals(e({ ligada: false, detalhe: "fiscal bloqueado" }), "Maria: fiscal bloqueado");
  assertEquals(e({ detalhe: "fiscal desbloqueado" }), "Maria: fiscal desbloqueado");
  assertEquals(e({ assunto: "producao_loja", ligada: false, detalhe: "pedido recusado" }), "Maria: pedido de nota real recusado");
  assertEquals(e({ ...g, tipo: "global", assunto: "producao_vagas", limite: 60, detalhe: "teste, externas: 1, franquia: 1000 notas" }),
    "Vagas de teste: 60 (externas: 1, franquia: 1000 notas)");
  assertEquals([resumoFranquia([{ usadas: 1600 }], 2000).nivel, resumoFranquia([{ usadas: 1600 }], 2000).percentual], ["atencao", 80]);
});

Deno.test("Fiscal simples: o que vem marcado, o que impede e os avisos do pedido", () => {
  const p = { tipos: ["nfse", "nfce"], servico_liberado: false, produtos_liberados: false, cnpj_mudou: false, com_acesso: true, testes: ["nfse"], certificado_validade: "2027-05-01" };
  assertEquals(marcadosNoPedido(p), { servico: true, produtos: true });
  assertEquals(marcadosNoPedido({ ...p, tipos: ["nfse"] }), { servico: true, produtos: false });
  assertEquals(marcadosNoPedido({ ...p, tipos: ["nfe"] }), { servico: true, produtos: true }); // a loja começa pelo serviço
  assertEquals(marcadosNoPedido({ ...p, tipos: ["nfe"], servico_liberado: true }), { servico: false, produtos: true });
  assertEquals(impedeAprovar(p), null);
  assert(impedeAprovar({ ...p, cnpj_mudou: true })?.includes("CNPJ"));
  assert(impedeAprovar({ ...p, com_acesso: false })?.includes("acesso"));
  assertEquals(avisosDoPedido(p, "2027-05-01"), ["Sem nota de teste autorizada: NFC-e (produtos)."]);
  assertEquals(avisosDoPedido({ ...p, testes: null, certificado_validade: null }, "2027-05-01").length, 2);
  assertEquals(nomesDosTipos([]), "nenhum");
});
