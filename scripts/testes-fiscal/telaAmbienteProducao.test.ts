// deno test --no-check scripts/testes-fiscal/
// Tela Fiscal com a loja em produção (ligada pelo suporte): ambiente da config
// só leitura, coerência config x emissor e textos pt-BR/es de ambiente.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { AMBIENTE_EMISSOR_ESPERADO, ambienteConfigFiscal, ambienteEmissorCoerente } from "../../src/lib/fiscal/nfse.ts";
import ptBR from "../../src/locales/pt-BR/configuracoes.ts";
import es from "../../src/locales/es/configuracoes.ts";

Deno.test("ambienteConfigFiscal: só 'producao' explícito é produção; o resto (inclusive sem config) é homologação", () => {
  assertEquals(ambienteConfigFiscal("producao"), "producao");
  for (const v of ["homologacao", null, undefined, "", "production", "PRODUCAO", "prod"]) {
    assertEquals(ambienteConfigFiscal(v as string), "homologacao", String(v));
  }
});

Deno.test("coerência config x emissor: homologação = development, produção = production; o resto diverge", () => {
  assertEquals(AMBIENTE_EMISSOR_ESPERADO, { homologacao: "development", producao: "production" });
  assert(ambienteEmissorCoerente("homologacao", "development"));
  assert(ambienteEmissorCoerente(null, "development"));
  assert(ambienteEmissorCoerente("producao", "production"));
  assert(!ambienteEmissorCoerente("producao", "development"));
  assert(!ambienteEmissorCoerente("homologacao", "production"));
  assert(!ambienteEmissorCoerente("producao", "simulation"));
  assert(!ambienteEmissorCoerente("producao", null));
  assert(!ambienteEmissorCoerente("homologacao", undefined));
});

Deno.test("textos de ambiente: pt-BR pedidos, es preenchido, sem prometer 'nenhuma nota' em produção", () => {
  assertEquals(ptBR.fiscalAmbiente.descricaoProducao, "Produção: liberada só para contas autorizadas");
  assertEquals(ptBR.conexaoEmissor.descricaoProducao, "Ambiente de produção: notas têm valor fiscal.");
  assertEquals(ptBR.conexaoEmissor.producaoManual, "Em produção, o certificado e a empresa são configurados à mão. Fale com o suporte.");
  for (const t of [ptBR.conexaoEmissor.descricaoProducao, ptBR.nfse.descricaoProducao, ptBR.fiscalAmbiente.subtituloProducao]) {
    assert(!/nenhuma nota/i.test(t) && !/homologa/i.test(t) && !/teste/i.test(t), t);
  }
  for (const bloco of ["fiscalAmbiente", "conexaoEmissor"] as const) {
    assertEquals(Object.keys(es[bloco]).sort(), Object.keys(ptBR[bloco]).sort(), bloco);
    for (const [k, v] of Object.entries(es[bloco])) assert(typeof v === "string" && v.trim().length > 0, `${bloco}.${k}`);
  }
  for (const k of ["descricaoProducao", "avisoAmbienteProducao"] as const) {
    assert(es.nfse[k].trim().length > 0 && ptBR.nfse[k].trim().length > 0, k);
  }
});
