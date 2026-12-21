// node --test src/lib/ordemServico/juntarPecaSeparadaRecibo.test.ts
// "Mostrar só o total no recibo": regra única dos documentos do cliente.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decidirJuntarPecaSeparada, itensDocumentoCliente, juntarPecaSeparadaAtiva, osTemPecaSeparada } from "./juntarPecaSeparadaRecibo.ts";
import { valorLinhaProduto, valorLinhaServico } from "./totaisPecasOS.ts";
import { maoDeObraDaOS } from "../../../supabase/functions/_shared/fiscal/nfseRegras.ts";

// OS depois de "Separar a peça" (como a função SQL grava).
const telaSeparada = { id: "s1", nome: "Troca de tela", preco: 120, custo: 0, peca_valor: 0, lucro: 120, custo_confirmado: true };
const limpeza = { id: "s2", nome: "Limpeza", preco: 50, custo: 0, lucro: 50 };
const pecaAvulsa = {
  id: "avulso-1", nome: "Tela iPhone 11", tipo: "peca" as const, quantidade: 1,
  preco_unitario: 180, custo_unitario: 120, preco_total: 180, avulso: true, separado_da_linha: "0",
};
const pelicula = { id: "prod-1", nome: "Película", tipo: "produto" as const, quantidade: 1, preco_unitario: 30, custo_unitario: 5, preco_total: 30 };
const pecaCadastro = { id: "peca-cad", nome: "Bateria", tipo: "peca" as const, quantidade: 2, preco_unitario: 40, custo_unitario: 20, preco_total: 80 };

const totalDoc = (r: { servicos: Parameters<typeof valorLinhaServico>[0][]; produtos: Parameters<typeof valorLinhaProduto>[0][] }) =>
  Math.round((r.servicos.reduce((t, s) => t + valorLinhaServico(s), 0) + r.produtos.reduce((t, p) => t + valorLinhaProduto(p), 0)) * 100) / 100;

test("opção da loja: só true liga; ausente/false/null = desligada", () => {
  assert.equal(juntarPecaSeparadaAtiva({ layout_os_config: { juntar_peca_separada_recibo: true } }), true);
  assert.equal(juntarPecaSeparadaAtiva({ layout_os_config: { juntar_peca_separada_recibo: false } }), false);
  assert.equal(juntarPecaSeparadaAtiva({ layout_os_config: { juntar_peca_separada_recibo: null } }), false);
  assert.equal(juntarPecaSeparadaAtiva({ layout_os_config: {} }), false);
  assert.equal(juntarPecaSeparadaAtiva({ layout_os_config: null }), false);
  assert.equal(juntarPecaSeparadaAtiva(undefined), false);
});

test("desligada: devolve os mesmos arrays (comportamento atual idêntico)", () => {
  const servicos = [telaSeparada, limpeza];
  const produtos = [pecaAvulsa, pelicula];
  const r = itensDocumentoCliente(servicos, produtos, false);
  assert.equal(r.servicos, servicos);
  assert.equal(r.produtos, produtos);
});

test("ligada: serviço = mão de obra + venda da peça; a peça avulsa some; total igual", () => {
  const servicos = [telaSeparada, limpeza];
  const produtos = [pecaAvulsa, pelicula, pecaCadastro];
  const r = itensDocumentoCliente(servicos, produtos, true);
  assert.deepEqual(r.servicos.map((s) => [s.nome, s.preco]), [["Troca de tela", 300], ["Limpeza", 50]]);
  assert.deepEqual(r.produtos.map((p) => p.nome), ["Película", "Bateria"]);
  assert.equal(totalDoc(r), totalDoc({ servicos, produtos }));
  // Não altera o que foi recebido (os valores gravados da OS).
  assert.equal(telaSeparada.preco, 120);
  assert.equal(produtos.length, 3);
  // NFS-e continua só com a mão de obra (ela lê a OS gravada, não o documento).
  const nfse = maoDeObraDaOS({ servicos_realizados: servicos, produtos_utilizados: produtos });
  assert.equal(nfse.ok && nfse.valor, 170);
});

test("só peça com separado_da_linha entra; peça do cadastro e produto ficam como hoje", () => {
  const servicos = [{ ...limpeza, peca_valor: 0 }];
  const produtos = [pecaCadastro, pelicula];
  const r = itensDocumentoCliente(servicos, produtos, true);
  assert.equal(r.servicos, servicos);
  assert.equal(r.produtos, produtos);
});

test("várias linhas separadas: cada peça soma na sua linha (linha_id e posição)", () => {
  const servicos = [
    limpeza,
    { ...telaSeparada, linha_id: "L-tela" },
    { id: "s3", nome: "Bateria", preco: 60, custo: 0, peca_valor: 0 },
  ];
  const produtos = [
    pelicula,
    { ...pecaAvulsa, id: "avulso-2", nome: "Bateria nova", preco_unitario: 90, preco_total: 90, separado_da_linha: "2" },
    { ...pecaAvulsa, separado_da_linha: "L-tela" },
  ];
  const r = itensDocumentoCliente(servicos, produtos, true);
  assert.deepEqual(r.servicos.map((s) => s.preco), [50, 300, 150]);
  assert.deepEqual(r.produtos.map((p) => p.nome), ["Película"]);
  assert.equal(totalDoc(r), totalDoc({ servicos, produtos }));
});

test("linha de origem não achada (OS editada depois): a peça continua aparecendo, nada some", () => {
  const casos = [
    // posição aponta para uma linha sem a marca da separação
    { servicos: [limpeza], produtos: [{ ...pecaAvulsa, separado_da_linha: "0" }] },
    // posição fora da lista
    { servicos: [telaSeparada], produtos: [{ ...pecaAvulsa, separado_da_linha: "4" }] },
    // linha_id que não existe mais
    { servicos: [{ ...telaSeparada, linha_id: "L-1" }], produtos: [{ ...pecaAvulsa, separado_da_linha: "L-9" }] },
    // linha da posição ganhou linha_id: não casa pela posição
    { servicos: [{ ...telaSeparada, linha_id: "L-1" }], produtos: [{ ...pecaAvulsa, separado_da_linha: "0" }] },
  ];
  for (const c of casos) {
    const r = itensDocumentoCliente(c.servicos, c.produtos, true);
    assert.equal(r.produtos.length, 1);
    assert.equal(totalDoc(r), totalDoc(c));
  }
});

test("preço unitário acompanha (linha de quantidade 1) e preço em texto vira número", () => {
  const r = itensDocumentoCliente([{ ...telaSeparada, preco: "120", preco_unitario: 120, quantidade: 1 }], [pecaAvulsa], true);
  assert.equal(r.servicos[0].preco, 300);
  assert.equal(r.servicos[0].preco_unitario, 300);
  // Centavos sem erro de ponto flutuante.
  const c = itensDocumentoCliente([{ ...telaSeparada, preco: 0.1 }], [{ ...pecaAvulsa, preco_total: 0.2 }], true);
  assert.equal(c.servicos[0].preco, 0.3);
});

test("escolha na hora: a escolha manual vence o padrão da loja; sem escolha vale o da loja", () => {
  const ligada = { layout_os_config: { juntar_peca_separada_recibo: true } };
  const desligada = { layout_os_config: { juntar_peca_separada_recibo: false } };
  assert.equal(decidirJuntarPecaSeparada(false, ligada), false);
  assert.equal(decidirJuntarPecaSeparada(true, desligada), true);
  assert.equal(decidirJuntarPecaSeparada(true, undefined), true);
  assert.equal(decidirJuntarPecaSeparada(undefined, ligada), true);
  assert.equal(decidirJuntarPecaSeparada(null, ligada), true);
  assert.equal(decidirJuntarPecaSeparada(undefined, desligada), false);
  assert.equal(decidirJuntarPecaSeparada(null, null), false);
});

test("osTemPecaSeparada: só OS com peça de separado_da_linha mostra a escolha e o aviso", () => {
  assert.equal(osTemPecaSeparada({ produtos_utilizados: [pelicula, pecaAvulsa] }), true);
  assert.equal(osTemPecaSeparada({ produtos_utilizados: [pelicula, pecaCadastro] }), false);
  assert.equal(osTemPecaSeparada({ produtos_utilizados: [{ ...pecaAvulsa, separado_da_linha: "" }] }), false);
  // Peça avulsa sem a marca da separação não conta (só a criada por "Separar a peça").
  assert.equal(osTemPecaSeparada({ produtos_utilizados: [{ id: "avulso-9", tipo: "peca", avulso: true }] }), false);
  assert.equal(osTemPecaSeparada({ servicos_realizados: [telaSeparada] }), false);
  assert.equal(osTemPecaSeparada({ produtos_utilizados: "x" }), false);
  assert.equal(osTemPecaSeparada(null), false);
  assert.equal(osTemPecaSeparada(undefined), false);
});
