// node --test src/lib/ordemServico/separarPecaOS.test.ts
// "Separar a peça" para a NFS-e: regras puras do navegador. A gravação (função
// SQL) é testada em scripts/testes-os-separar-peca/separarPeca.pglite.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  codigoErroSeparar,
  ERROS_SEPARAR,
  itemAvulsoOS,
  linhasComPecaEmbutida,
  maoDeObraAposSeparar,
  mostrarDicaSepararPeca,
  situacaoPecaEmbutida,
  validarVendaPeca,
} from "./separarPecaOS.ts";
import { maoDeObraDaOS } from "../../../supabase/functions/_shared/fiscal/nfseRegras.ts";
import ptBR from "../../locales/pt-BR/configuracoes.ts";
import es from "../../locales/es/configuracoes.ts";

const tela = { id: "s1", nome: "Troca de tela", preco: 300, custo: 120, peca_id: "p1", peca_nome: "Tela", peca_valor: 120 };

test("linhasComPecaEmbutida: mesma regra de maoDeObraDaOS (servidor) para travar por peça embutida", () => {
  const casos: Record<string, unknown>[] = [
    tela,
    { id: "s2", nome: "Botão", preco: 70, custo: 25, peca_valor: 25 },
    { id: "s3", nome: "Conector", preco: 90, custo: 0, peca_id: "p9" },
    { id: "s4", nome: "Limpeza", preco: 50, custo: 0 },
    { id: "s5", nome: "Tela repassada", preco: 180, custo: 120, peca_id: "p1", peca_valor: 120, peca_repassada: true },
    { id: "s6", nome: "Custo do cadastro", preco: 80, custo: 30 },
    { id: "s7", nome: "Peça zero", preco: 80, custo: 0, peca_valor: 0 },
  ];
  for (const linha of casos) {
    const av = { servicos_realizados: [linha] };
    const servidor = maoDeObraDaOS(av);
    const trava = "motivo" in servidor && servidor.motivo === "peca_embutida";
    assert.equal(linhasComPecaEmbutida(av).length > 0, trava, String(linha.id));
  }
});

test("linhasComPecaEmbutida: índice, chave (linha_id ou índice), preço, custo e quantidade", () => {
  const av = {
    servicos_realizados: [
      { id: "x", nome: "Limpeza", preco: 50 },
      tela,
      { ...tela, linha_id: "L-9", quantidade: 3, nome: "  Bateria  ", preco: "200", peca_valor: undefined, custo: 80 },
    ],
  };
  assert.deepEqual(linhasComPecaEmbutida(av), [
    { indice: 1, chave: "1", nome: "Troca de tela", preco: 300, custo: 120, comQuantidade: false, nomePadraoPeca: "Tela" },
    { indice: 2, chave: "L-9", nome: "Bateria", preco: 200, custo: 80, comQuantidade: true, nomePadraoPeca: "Tela" },
  ]);
  assert.deepEqual(linhasComPecaEmbutida(null), []);
  assert.deepEqual(linhasComPecaEmbutida({ servicos_realizados: "x" }), []);
});

test("validarVendaPeca: vazio, 0 e o limite preço − 0,01 aceitos; >= preço e negativo recusados", () => {
  assert.deepEqual(validarVendaPeca(300, ""), { ok: false, erro: "vazio" });
  assert.deepEqual(validarVendaPeca(300, "   "), { ok: false, erro: "vazio" });
  assert.deepEqual(validarVendaPeca(300, "0"), { ok: true, venda: 0 });
  assert.deepEqual(validarVendaPeca(300, "180"), { ok: true, venda: 180 });
  assert.deepEqual(validarVendaPeca(300, "180,50"), { ok: true, venda: 180.5 });
  assert.deepEqual(validarVendaPeca(300, "180.5"), { ok: true, venda: 180.5 });
  assert.deepEqual(validarVendaPeca(3000, "1.234,56"), { ok: true, venda: 1234.56 });
  assert.deepEqual(validarVendaPeca(300, "299.99"), { ok: true, venda: 299.99 });
  assert.deepEqual(validarVendaPeca(300, "300"), { ok: false, erro: "maior_que_preco" });
  assert.deepEqual(validarVendaPeca(300, "300.001"), { ok: false, erro: "centavos" });
  assert.deepEqual(validarVendaPeca(300, "450"), { ok: false, erro: "maior_que_preco" });
  assert.deepEqual(validarVendaPeca(300, "-1"), { ok: false, erro: "negativo" });
  assert.deepEqual(validarVendaPeca(300, "10.005"), { ok: false, erro: "centavos" });
  assert.deepEqual(validarVendaPeca(300, "abc"), { ok: false, erro: "invalido" });
  assert.deepEqual(validarVendaPeca(300, "1e2"), { ok: false, erro: "invalido" });
  // Serviço com preço 0 (só peça): não sobra mão de obra, nenhum valor serve.
  assert.deepEqual(validarVendaPeca(0, "0"), { ok: false, erro: "maior_que_preco" });
});

test("maoDeObraAposSeparar: preço − venda em centavos; total da linha + peça = preço", () => {
  assert.equal(maoDeObraAposSeparar(300, 180), 120);
  assert.equal(maoDeObraAposSeparar(0.3, 0.1), 0.2);
  for (const [preco, venda] of [[300, 180], [99.9, 33.33], [1234.56, 0], [10, 9.99]]) {
    assert.equal(Math.round((maoDeObraAposSeparar(preco, venda) + venda) * 100) / 100, preco);
  }
});

test("situacaoPecaEmbutida: NFS-e autorizada/processando não oferece o botão", () => {
  const linhas = linhasComPecaEmbutida({ servicos_realizados: [tela] });
  assert.deepEqual(situacaoPecaEmbutida(linhas, "autorizada"), { tipo: "ja_tem_nfse" });
  assert.deepEqual(situacaoPecaEmbutida(linhas, "processando"), { tipo: "ja_tem_nfse" });
  assert.deepEqual(situacaoPecaEmbutida(linhas, "rejeitada"), { tipo: "separar", linhas });
  assert.deepEqual(situacaoPecaEmbutida(linhas, "erro"), { tipo: "separar", linhas });
  assert.deepEqual(situacaoPecaEmbutida(linhas, null), { tipo: "separar", linhas });
  assert.deepEqual(situacaoPecaEmbutida([], "autorizada"), { tipo: "nenhuma" });
  assert.deepEqual(situacaoPecaEmbutida([], null), { tipo: "nenhuma" });
});

test("codigoErroSeparar: lê o código do RAISE da função SQL", () => {
  assert.equal(codigoErroSeparar("os_separar:nfse_existente"), "nfse_existente");
  assert.equal(codigoErroSeparar("ERROR: os_separar:venda_invalida (P0001)"), "venda_invalida");
  assert.equal(codigoErroSeparar("os_separar:inventado"), "desconhecido");
  assert.equal(codigoErroSeparar("permission denied"), "desconhecido");
  assert.equal(codigoErroSeparar(undefined), "desconhecido");
});

test("códigos de erro da função SQL = lista do navegador", async () => {
  const { readFileSync } = await import("node:fs");
  // Versão atual da função (20261222130000 = 20261222120000 + nome da peça).
  const sql = readFileSync(new URL("../../../supabase/migrations/20261222130000_os_separar_peca_nome.sql", import.meta.url), "utf8");
  const doSql = [...new Set([...sql.matchAll(/'os_separar:([a-z_]+)'/g)].map((m) => m[1]))].sort();
  assert.deepEqual(doSql, [...ERROS_SEPARAR].sort());
});

test("mostrarDicaSepararPeca: custo de peça na linha e nenhuma peça separada", () => {
  assert.equal(mostrarDicaSepararPeca([{ peca_valor: 120 }], []), true);
  assert.equal(mostrarDicaSepararPeca([{ peca_valor: "120" }], [{ tipo: "produto" }]), true);
  assert.equal(mostrarDicaSepararPeca([{ peca_valor: 120 }], [{ tipo: "peca" }]), false);
  assert.equal(mostrarDicaSepararPeca([{ peca_valor: 120, peca_repassada: true }], []), false);
  assert.equal(mostrarDicaSepararPeca([{ peca_valor: 0 }], []), false);
  assert.equal(mostrarDicaSepararPeca([{}], []), false);
  assert.equal(mostrarDicaSepararPeca([], []), false);
});

test("itemAvulsoOS: pela marca ou pelo prefixo do id", () => {
  assert.equal(itemAvulsoOS({ id: "avulso-123", avulso: true }), true);
  assert.equal(itemAvulsoOS({ id: "avulso-123" }), true);
  assert.equal(itemAvulsoOS({ id: "x", avulso: true }), true);
  assert.equal(itemAvulsoOS({ id: "8f1c0c2e-uuid-do-cadastro" }), false);
  assert.equal(itemAvulsoOS(null), false);
});

test("textos pt-BR e es: explicação pedida e todos os erros traduzidos", () => {
  assert.equal(
    ptBR.nfse.os.separar.explicacao,
    "Esta OS tem uma peça embutida no preço do serviço. A NFS-e só pode conter a mão de obra. Separe a peça para emitir.",
  );
  assert.equal(ptBR.nfse.os.separar.botao, "Separar a peça");
  assert.equal(ptBR.nfse.os.separar.jaTemNfse, "Esta OS já tem NFS-e.");
  assert.equal(ptBR.nfse.os.separar.totalNaoMuda, "O total da OS e o lucro não mudam.");
  assert.equal(
    ptBR.nfse.os.dicaCadastro,
    "Para emitir NFS-e, lance a peça como item separado (com valor de venda). O serviço fica só com a mão de obra.",
  );
  for (const loc of [ptBR, es]) {
    for (const c of [...ERROS_SEPARAR, "desconhecido"] as const) {
      assert.ok(String(loc.nfse.os.separar.falha[c] ?? "").length > 0, c);
    }
    for (const e of ["vazio", "invalido", "negativo", "centavos", "maior_que_preco"] as const) {
      assert.ok(String(loc.nfse.os.separar.erros[e] ?? "").length > 0, e);
    }
  }
  assert.notEqual(es.nfse.os.separar.explicacao, ptBR.nfse.os.separar.explicacao);
});
