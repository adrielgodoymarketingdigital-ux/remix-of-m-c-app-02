// node --test src/lib/fiscal/notaProdutosOS.test.ts
// Nota de produtos da OS (fase 5A): itens, NFC-e × NF-e, valor fora da NFS-e e "O que falta".
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CadastroFiscalItem,
  chaveCadastro,
  type EntradaPendenciasProdutos,
  itensNotaProdutosOS,
  modeloNotaProdutos,
  osTemItensNotaProdutos,
  situacaoNotaProdutosOS,
  valorForaDaNfse,
} from "./notaProdutosOS.ts";

const CNPJ = "11222333000181";
const CPF = "52998224725";

const pecaSeparada = {
  id: "avulso-1", nome: "Bateria iPhone 13", tipo: "peca", quantidade: 1,
  preco_unitario: 150, custo_unitario: 80, preco_total: 150, avulso: true, separado_da_linha: "l1",
};
const pelicula = { id: "prod-1", nome: "Película 3D", tipo: "produto", quantidade: 2, preco_unitario: 20, custo_unitario: 5, preco_total: 40 };
const conector = { id: "peca-1", nome: "Conector", tipo: "peca", quantidade: 1, preco_unitario: 30.1, custo_unitario: 10, preco_total: 30.1 };

const avarias = (extra: Record<string, unknown> = {}) => ({
  servicos_realizados: [{ nome: "Troca de bateria", preco: 100 }],
  produtos_utilizados: [pecaSeparada, pelicula, conector],
  ...extra,
});

const cadOk: CadastroFiscalItem = { ncm: "8517.79.00", unidade: "UN", perfil_tributario_id: "perfil-ok", tem_nota_entrada: true };

const base = (over: Partial<EntradaPendenciasProdutos> = {}): EntradaPendenciasProdutos => ({
  avarias: { produtos_utilizados: [pelicula] },
  cliente: { cpf: CPF },
  cadastros: { [chaveCadastro("produto", "prod-1")]: cadOk, [chaveCadastro("peca", "peca-1")]: cadOk },
  perfisValidados: new Set(["perfil-ok"]),
  comXmlEntrada: new Set(),
  config: { regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1", exigir_nota_entrada: false },
  loja: { inscricao_estadual: "123456789" },
  cscConfigurado: true,
  ...over,
});
const codigos = (e: EntradaPendenciasProdutos) => situacaoNotaProdutosOS(e).pendencias.map((p) => p.codigo);

test("itens: peça separada, produto e peça de estoque, com origem e valor", () => {
  const itens = itensNotaProdutosOS(avarias());
  assert.deepEqual(itens.map((i) => [i.id, i.origem, i.tipo, i.valor]), [
    ["avulso-1", "peca_separada", "peca", 150],
    ["prod-1", "estoque", "produto", 40],
    ["peca-1", "estoque", "peca", 30.1],
  ]);
  assert.equal(valorForaDaNfse(avarias()), 220.1);
  assert.equal(osTemItensNotaProdutos(avarias()), true);
});

test("itens: OS só de serviço, avarias vazia/estranha => nada (caixa fica sem abas)", () => {
  assert.deepEqual(itensNotaProdutosOS({ servicos_realizados: [{ preco: 100 }] }), []);
  assert.deepEqual(itensNotaProdutosOS(null), []);
  assert.deepEqual(itensNotaProdutosOS({ produtos_utilizados: "x" }), []);
  assert.deepEqual(itensNotaProdutosOS({ produtos_utilizados: [null, 3, { nome: "sem id" }] }), []);
  assert.equal(osTemItensNotaProdutos({ servicos_realizados: [{ preco: 100 }] }), false);
  assert.equal(valorForaDaNfse(undefined), 0);
});

test("itens: sem preco_total usa unitário × quantidade; avulso sem separado_da_linha é 'avulso'", () => {
  const [a, b] = itensNotaProdutosOS({ produtos_utilizados: [
    { id: "p", nome: "Capinha", tipo: "produto", quantidade: 3, preco_unitario: 9.99 },
    { id: "avulso-x", nome: "Peça", tipo: "peca", preco_total: 10 },
  ] });
  assert.equal(a.valor, 29.97);
  assert.equal(b.origem, "avulso");
  assert.equal(b.quantidade, 1);
});

test("modelo: CNPJ válido = NF-e (também digitado no campo CPF); CPF, inválido ou sem cliente = NFC-e", () => {
  assert.equal(modeloNotaProdutos({ cnpj: CNPJ }), "nfe");
  assert.equal(modeloNotaProdutos({ cnpj: "11.222.333/0001-81" }), "nfe");
  assert.equal(modeloNotaProdutos({ cpf: CNPJ }), "nfe");
  assert.equal(modeloNotaProdutos({ cpf: CPF }), "nfce");
  assert.equal(modeloNotaProdutos({ cnpj: "11222333000100" }), "nfce");
  assert.equal(modeloNotaProdutos(null), "nfce");
  assert.equal(modeloNotaProdutos({}), "nfce");
});

test("tudo certo: sem pendência, valor e modelo NFC-e", () => {
  const s = situacaoNotaProdutosOS(base());
  assert.deepEqual(s.pendencias, []);
  assert.equal(s.modelo, "nfce");
  assert.equal(s.valor, 40);
  assert.deepEqual(s.avisoSemNotaEntrada, []);
});

test("sem itens", () => {
  assert.deepEqual(codigos(base({ avarias: {} })), ["sem_itens"]);
});

test("item sem NCM, sem unidade, sem perfil e perfil não validado (com o nome do item)", () => {
  const s = situacaoNotaProdutosOS(base({
    avarias: { produtos_utilizados: [pelicula, conector] },
    cadastros: {
      [chaveCadastro("produto", "prod-1")]: { ...cadOk, ncm: " ", unidade: null },
      [chaveCadastro("peca", "peca-1")]: { ...cadOk, perfil_tributario_id: "perfil-sem-validacao" },
    },
  }));
  assert.deepEqual(s.pendencias, [
    { codigo: "item_sem_ncm", itens: ["Película 3D"] },
    { codigo: "item_sem_unidade", itens: ["Película 3D"] },
    { codigo: "item_sem_perfil", itens: ["Conector"] },
  ]);
  assert.deepEqual(codigos(base({ cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, perfil_tributario_id: null } } })), ["item_sem_perfil"]);
});

test("cadastro apagado/não encontrado; mapa usa tipo + id (peça com id de produto não serve)", () => {
  assert.deepEqual(codigos(base({ cadastros: {} })), ["item_sem_cadastro"]);
  assert.deepEqual(codigos(base({ cadastros: { [chaveCadastro("peca", "prod-1")]: cadOk } })), ["item_sem_cadastro"]);
});

test("peça separada: sempre 'sem dados fiscais' (não tem cadastro)", () => {
  const s = situacaoNotaProdutosOS(base({ avarias: { produtos_utilizados: [pecaSeparada] } }));
  assert.deepEqual(s.pendencias, [{ codigo: "peca_separada_sem_dados", itens: ["Bateria iPhone 13"] }]);
  assert.deepEqual(s.avisoSemNotaEntrada, ["Bateria iPhone 13"]);
});

test("nota de entrada, regra DESLIGADA: só aviso, nunca pendência", () => {
  const s = situacaoNotaProdutosOS(base({ cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, tem_nota_entrada: null } } }));
  assert.deepEqual(s.pendencias, []);
  assert.deepEqual(s.avisoSemNotaEntrada, ["Película 3D"]);
  // config ausente (ou coluna ainda não criada) = desligada
  const semConfig = situacaoNotaProdutosOS(base({ config: { regime_tributario: "mei", serie_nfce: "1" }, cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, tem_nota_entrada: false } } }));
  assert.ok(!semConfig.pendencias.some((p) => p.codigo === "item_sem_nota_entrada"));
});

test("nota de entrada, regra LIGADA: pendência; XML de compra importado conta como nota", () => {
  const config = { regime_tributario: "simples_nacional", serie_nfce: "1", exigir_nota_entrada: true };
  const semNota = { [chaveCadastro("produto", "prod-1")]: { ...cadOk, tem_nota_entrada: false } };
  const s = situacaoNotaProdutosOS(base({ config, cadastros: semNota }));
  assert.deepEqual(s.pendencias, [{ codigo: "item_sem_nota_entrada", itens: ["Película 3D"] }]);
  assert.deepEqual(s.avisoSemNotaEntrada, []);
  assert.deepEqual(codigos(base({ config, cadastros: semNota, comXmlEntrada: new Set([chaveCadastro("produto", "prod-1")]) })), []);
  // peça separada entra também na lista de nota de entrada
  const sep = situacaoNotaProdutosOS(base({ config, avarias: { produtos_utilizados: [pecaSeparada] } }));
  assert.deepEqual(sep.pendencias.map((p) => p.codigo), ["peca_separada_sem_dados", "item_sem_nota_entrada"]);
});

test("loja: sem regime, sem IE, sem série da NFC-e, sem CSC", () => {
  assert.deepEqual(
    codigos(base({ config: { regime_tributario: null, serie_nfce: "" }, loja: { inscricao_estadual: " " }, cscConfigurado: false })),
    ["loja_sem_regime", "loja_sem_ie", "loja_sem_serie", "loja_sem_csc"],
  );
  assert.deepEqual(codigos(base({ config: null, loja: null, cscConfigurado: null })), ["loja_sem_regime", "loja_sem_ie", "loja_sem_serie"]);
});

test("NF-e (cliente CNPJ): série da NF-e, CSC não importa, endereço completo obrigatório", () => {
  const endereco = { endereco: "Rua A", numero: "10", bairro: "Centro", cidade: "Araras", estado: "SP", cep: "13600000" };
  const s = situacaoNotaProdutosOS(base({ cliente: { cnpj: CNPJ, ...endereco }, cscConfigurado: false }));
  assert.equal(s.modelo, "nfe");
  assert.deepEqual(s.pendencias, []);
  assert.deepEqual(codigos(base({ cliente: { cnpj: CNPJ, ...endereco, numero: "" } })), ["cliente_cnpj_sem_endereco"]);
  assert.deepEqual(codigos(base({ cliente: { cnpj: CNPJ, ...endereco }, config: { regime_tributario: "mei", serie_nfce: "1", serie_nfe: null } })), ["loja_sem_serie"]);
  // NFC-e não pede endereço
  assert.deepEqual(codigos(base({ cliente: { cpf: CPF } })), []);
});

test("OS com desconto", () => {
  assert.deepEqual(codigos(base({ avarias: { produtos_utilizados: [pelicula], dados_pagamento: { desconto: 5 } } })), ["os_com_desconto"]);
  assert.deepEqual(codigos(base({ avarias: { produtos_utilizados: [pelicula], dados_pagamento: { desconto: 0 } } })), []);
});
