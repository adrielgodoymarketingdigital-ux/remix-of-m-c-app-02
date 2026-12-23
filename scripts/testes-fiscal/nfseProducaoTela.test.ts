// deno test --no-check scripts/testes-fiscal/
// Tela da OS na NFS-e em produção controlada (src/lib/fiscal/nfse.ts e textos):
// a caixa só aparece conectada; em produção o botão do diálogo exige o checkbox
// e só então confirmarNotaReal: true vai no corpo; homologação fica igual.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ambienteNfseOS,
  corpoEmissaoNfse,
  fiscalConectado,
  mascararDocumento,
  podeConfirmarEmissao,
  valorMaoDeObraNfse,
} from "../../src/lib/fiscal/nfse.ts";
import ptBR from "../../src/locales/pt-BR/configuracoes.ts";
import es from "../../src/locales/es/configuracoes.ts";

const OS = "aaaaaaaa-0000-4000-8000-000000000001";

Deno.test("ambiente da caixa: homologação como antes; produção só com 'producao' explícito e conectado", () => {
  assertEquals(ambienteNfseOS({ spedy_company_id: "e1", ambiente: "homologacao" }), "homologacao");
  assertEquals(ambienteNfseOS({ spedy_company_id: "e1", ambiente: "producao" }), "producao");
  assertEquals(ambienteNfseOS({ spedy_company_id: null, ambiente: "producao" }), null);
  assertEquals(ambienteNfseOS({ spedy_company_id: "e1", ambiente: "production" }), null);
  assertEquals(ambienteNfseOS({ spedy_company_id: "e1", ambiente: null }), null);
  assertEquals(ambienteNfseOS(null), null);
  // fiscalConectado (homologação) não mudou.
  assertEquals(fiscalConectado({ spedy_company_id: "e1", ambiente: "producao" }), false);
  assertEquals(fiscalConectado({ spedy_company_id: "e1", ambiente: "homologacao" }), true);
});

Deno.test("confirmação de produção exige o checkbox; homologação não muda (sem checkbox)", () => {
  assertEquals(podeConfirmarEmissao("producao", false), false);
  assertEquals(podeConfirmarEmissao("producao", true), true);
  assertEquals(podeConfirmarEmissao("homologacao", false), true);
  assertEquals(podeConfirmarEmissao("homologacao", true), true);
});

Deno.test("corpo da emissão: confirmarNotaReal só em produção com checkbox; homologação igual a antes", () => {
  assertEquals(corpoEmissaoNfse(OS, "producao", true), { ordem_servico_id: OS, confirmarNotaReal: true });
  assertEquals(corpoEmissaoNfse(OS, "producao", false), { ordem_servico_id: OS });
  assertEquals(corpoEmissaoNfse(OS, "homologacao", true), { ordem_servico_id: OS });
  assertEquals(corpoEmissaoNfse(OS, "homologacao", false), { ordem_servico_id: OS });
});

Deno.test("CPF/CNPJ mascarado no resumo (nunca o número inteiro)", () => {
  assertEquals(mascararDocumento("123.456.789-09"), "***.456.789-**");
  assertEquals(mascararDocumento("11222333000181"), "**.222.333/0001-**");
  assertEquals(mascararDocumento(""), null);
  assertEquals(mascararDocumento(null), null);
  assertEquals(mascararDocumento("123"), null);
  assert(!String(mascararDocumento("12345678909")).includes("12345678909"));
});

Deno.test("valor do resumo = só mão de obra, mesma regra do servidor (null quando o servidor recusa)", () => {
  const avarias = {
    servicos_realizados: [
      { nome: "Troca de tela", preco: 120, peca_id: "p1", peca_valor: 300, peca_repassada: true },
      { nome: "Limpeza", preco: 50 },
    ],
    produtos_utilizados: [{ nome: "Película", preco_total: 40 }],
  };
  assertEquals(valorMaoDeObraNfse(avarias), 170);
  assertEquals(valorMaoDeObraNfse({ servicos_realizados: [{ preco: 100, peca_id: "p1" }] }), null); // peça embutida
  assertEquals(valorMaoDeObraNfse({ servicos_realizados: [] }), null); // sem mão de obra
  assertEquals(valorMaoDeObraNfse({ ...avarias, dados_pagamento: { desconto: 10 } }), null); // desconto
  assertEquals(valorMaoDeObraNfse(null), null);
});

Deno.test("textos: produção com os textos pedidos; homologação idêntica à de antes (pt-BR e es)", () => {
  const os = ptBR.nfse.os;
  assertEquals(os.tituloReal, "NFS-e REAL");
  assertEquals(os.confirmarTituloReal, "Emitir NFS-e REAL?");
  assertEquals(
    os.confirmarTextoReal,
    "Esta nota é REAL, tem valor fiscal e será enviada à prefeitura e à Receita. Se precisar cancelar, use o botão Cancelar NFS-e nesta mesma caixa, dentro do prazo do município; confirme com seu contador.",
  );
  assertEquals(os.checkboxReal, "Entendo que é uma nota fiscal real");
  // Homologação: exatamente os textos que já estavam na tela.
  assertEquals(os.titulo, "NFS-e (teste)");
  assertEquals(os.confirmarTitulo, "Emitir NFS-e de teste?");
  assertEquals(os.confirmarTexto, "Ambiente de TESTE (homologação): a nota não tem validade fiscal. Vai só a mão de obra da OS; peças não entram.");
  assertEquals(os.confirmar, "Emitir nota de teste");
  assertEquals(es.nfse.os.titulo, "NFS-e (prueba)");
  assertEquals(es.nfse.os.confirmarTitulo, "¿Emitir NFS-e de prueba?");
  // Toda chave nova existe nos dois idiomas.
  for (const k of Object.keys(os)) assert(k in es.nfse.os, `es sem nfse.os.${k}`);
  // Sem promessa de cancelamento pela tela.
  assert(!JSON.stringify(os).toLowerCase().includes("cancelar nota"));
});
