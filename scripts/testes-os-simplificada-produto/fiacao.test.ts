// Fiação da OS Simplificada (leitura do fonte; o dialog depende de Supabase e
// não roda aqui): o total vem de calcularTotaisOSSimplificada com os produtos,
// os produtos vão para avarias/estoque/ResumoFinanceiro como na OS completa.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";

const fonte = await Deno.readTextFile(new URL("../../src/components/ordens/DialogOrdemServicoSimplificada.tsx", import.meta.url));
const conta = (trecho: string) => fonte.split(trecho).length - 1;

Deno.test("total calculado com serviços + produtos + desconto + entrada", () => {
  assertMatch(fonte, /calcularTotaisOSSimplificada\(\{\s*servicos: formData\.servicos,\s*produtos: formData\.produtos,\s*desconto: formData\.desconto,\s*mostrarEntrada: formData\.mostrarEntrada,\s*valorEntrada: formData\.valorEntrada,\s*\}\)/);
  // a conta antiga (só serviços) não pode sobrar
  assertEquals(conta("totalServicos - formData.desconto"), 0);
  assertEquals(conta("totalServicos"), 0);
});

Deno.test("dados_pagamento usa subtotal/total/entrada/saldo do cálculo", () => {
  assertMatch(fonte, /if \(subtotal > 0 \|\| formData\.formaPagamento \|\| formData\.desconto > 0\)/);
  assertMatch(fonte, /subtotal,\s*total,\s*entrada: entradaPaga,\s*saldo,/);
});

Deno.test("produtos_utilizados no formato da OS completa, ausente sem produto", () => {
  assertMatch(fonte, /produtos_utilizados: formData\.produtos\.length > 0\s*\?\s*produtosUtilizadosParaGravar\(formData\.produtos\)\s*:\s*undefined,/);
});

Deno.test("baixa de estoque como na criação da OS completa, só com produto", () => {
  assertMatch(fonte, /if \(formData\.produtos\.length > 0\) \{\s*await baixarEstoqueNovaOS\(\s*\{ userId: effectiveUserId, numeroOS, clienteId, formaPagamento: formData\.formaPagamento \},\s*formData\.produtos,\s*\);/);
  // depois do insert da OS (precisa do numeroOS) e antes da conta a receber
  const iInsert = fonte.indexOf("gerarNumeroOSComRetry(effectiveUserId");
  const iBaixa = fonte.indexOf("await baixarEstoqueNovaOS(");
  const iConta = fonte.indexOf("await criarContaAReceberOS(");
  assert(iInsert > 0 && iInsert < iBaixa && iBaixa < iConta, `ordem errada: ${iInsert} ${iBaixa} ${iConta}`);
});

Deno.test("conta a receber e taxa de cartão usam o total novo", () => {
  assertMatch(fonte, /if \(total > 0\) \{\s*await criarContaAReceberOS\(\{[\s\S]*?total,\s*entradaPaga,/);
  assertMatch(fonte, /calcularTaxa\(taxaSel, formData\.formaPagamento, undefined, total\)/);
  assertEquals(conta("calcularTaxa(taxaSel, formData.formaPagamento, undefined, total)"), 2);
  assertMatch(fonte, /total: total > 0 \? total : null,/);
});

Deno.test("tela: SelecionadorProduto abaixo dos serviços e produtos no ResumoFinanceiro", () => {
  assertMatch(fonte, /<SelecionadorProduto\s*value=\{formData\.produtos\}\s*onChange=\{\(produtos\) => setFormData\(\(atual\) => \(\{ \.\.\.atual, produtos \}\)\)\}/);
  assertMatch(fonte, /<ResumoFinanceiro\s*servicos=\{formData\.servicos\}\s*produtos=\{formData\.produtos\}/);
  const iServ = fonte.indexOf("<SelecionadorServico");
  const iProd = fonte.indexOf("<SelecionadorProduto");
  const iResumo = fonte.indexOf("<ResumoFinanceiro");
  assert(iServ < iProd && iProd < iResumo);
});

Deno.test("formulário começa e reabre sem produto", () => {
  assertMatch(fonte, /servicos: \[\],\s*produtos: \[\],/);
  assertMatch(fonte, /setFormData\(formDataInicial\);/);
});

Deno.test("i18n: chave do cartão existe em pt-BR e es", async () => {
  assertMatch(fonte, /t\("osSimplificada\.produtosPecas"\)/);
  for (const lingua of ["pt-BR", "es"]) {
    const loc = await Deno.readTextFile(new URL(`../../src/locales/${lingua}/servicos.ts`, import.meta.url));
    assertMatch(loc, /osSimplificada: \{\s*produtosPecas: "[^"]+",\s*\}/, lingua);
  }
});
