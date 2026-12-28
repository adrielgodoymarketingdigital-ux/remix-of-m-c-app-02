// deno test --no-lock --no-check scripts/testes-fiscal/producaoLojaTela.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { comCertificadoReal, envioEmProducao, etapaProducao, numeracaoInicial } from "../../src/lib/fiscal/producaoLoja.ts";
import { CAMPOS_DONO_EM_PRODUCAO } from "../../supabase/functions/fiscal-config-salvar/salvarConfig.ts";
import { validarNumeracao } from "../../supabase/functions/_shared/fiscal/configurarNfseProducao.ts";

const p = (situacao: string, estado: string | null) => ({ situacao, estado, certificado_status: "valido", certificado_validade: "2027-01-01" });

Deno.test("etapa: só liberada mostra a ativação; ativa troca o certificado mesmo bloqueada; incerta é do suporte", () => {
  for (const [s, e, r] of [
    ["nao_liberada", null, "nenhuma"], ["bloqueada", null, "nenhuma"], ["falta_teste", null, "nenhuma"], ["bloqueada", "reservada", "nenhuma"], ["qualquer", null, "nenhuma"],
    ["liberada_admin", null, "ativar"], ["liberada_automatica", "reservada", "ativar"],
    ["liberada_admin", "incerta", "suporte"], ["bloqueada", "ativa", "ativa"],
  ] as const) assertEquals(etapaProducao(p(s, e)), r, `${s} ${e}`);
  assertEquals([etapaProducao(null), etapaProducao(undefined)], ["nenhuma", "nenhuma"]);
});

Deno.test("próximo número = último + 1; o servidor aceita tudo o que a tela aceita", () => {
  const n = (jaEmitiu: boolean | null, serie = "", ultimoNumero = "") => numeracaoInicial({ jaEmitiu, serie, ultimoNumero });
  assertEquals(n(null, "1", "5"), null);
  assertEquals(n(false, "9", "9"), { serie: "1", proximoNumero: 1 });
  assertEquals(n(true, " 01 ", "42"), { serie: "1", proximoNumero: 43 });
  for (const [s, u] of [["", "1"], ["0", "1"], ["A", "1"], ["1", ""], ["1", "0"], ["1", "4,2"], ["1", "999999999"], ["123456", "1"]]) assertEquals(n(true, s, u), null, `${s}/${u}`);
  for (const r of [n(false)!, n(true, "99999", "999999998")!]) assertEquals(validarNumeracao(r.serie, String(r.proximoNumero)), r);
});

Deno.test("em produção a tela envia exatamente os campos que o servidor aceita do dono", () => {
  const completo = { regime_tributario: "mei", nfse_aliquota_simples: "6", nfse_atividade_simples: null, cnae: "1" };
  assertEquals(envioEmProducao(completo), { nfse_aliquota_simples: "6", nfse_atividade_simples: null });
  assertEquals(Object.keys(envioEmProducao(completo)).sort(), [...CAMPOS_DONO_EM_PRODUCAO].sort());
});

Deno.test("certificado mostrado: o real só com a loja ativa; senão a config volta IGUAL (admin nunca muda)", () => {
  const c = { certificado_status: "vencido", certificado_validade: "2020-01-01", cnae: "1" };
  assertEquals(comCertificadoReal(c, null) === c, true);
  assertEquals(comCertificadoReal(c, p("liberada_admin", "reservada")) === c, true);
  assertEquals(comCertificadoReal(c, p("x", "ativa")), { ...c, certificado_status: "valido", certificado_validade: "2027-01-01" });
});
