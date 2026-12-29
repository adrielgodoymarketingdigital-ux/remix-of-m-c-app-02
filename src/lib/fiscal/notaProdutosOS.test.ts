// node --test src/lib/fiscal/notaProdutosOS.test.ts
// Nota de produtos da OS (fases 5A/5B): itens, NFC-e × NF-e, valor fora da NFS-e e "O que falta".
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CadastroFiscalItem,
  chaveCadastro,
  type EntradaPendenciasProdutos,
  idsCadastroNotaProdutos,
  itensNotaProdutosOS,
  metodoPagamentoNota,
  modeloNotaProdutos,
  osTemItensNotaProdutos,
  type PerfilTributarioNota,
  perfisLinhaNotaProdutos,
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

test("peça separada sem origem e sem dados na linha: 'sem dados fiscais'", () => {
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

// ---------------------------------------------------------------- 5B
const ORIGEM = "0f8fad5b-d9cb-469f-a165-70867728950e";
const PERFIL_LINHA = "perfil-linha";
const separadaCom = (extra: Record<string, unknown>) => ({ ...pecaSeparada, ...extra });
const so = (item: Record<string, unknown>) => ({ produtos_utilizados: [item] });

test("5B itens: lê peca_origem_id (só uuid) e 'fiscal' só em item avulso", () => {
  const [a] = itensNotaProdutosOS(so(separadaCom({ peca_origem_id: ORIGEM, fiscal: { ncm: "85171300", unidade: "UN", tem_nota_entrada: false } })));
  assert.equal(a.pecaOrigemId, ORIGEM);
  assert.deepEqual(a.fiscalLinha, { ncm: "85171300", unidade: "UN", perfil_tributario_id: null, tem_nota_entrada: false });
  const [b] = itensNotaProdutosOS(so(separadaCom({ peca_origem_id: "peca-1", fiscal: {} })));
  assert.deepEqual([b.pecaOrigemId, b.fiscalLinha], [null, null]);
  const [c] = itensNotaProdutosOS(so({ ...pelicula, peca_origem_id: ORIGEM, fiscal: { ncm: "1" } }));
  assert.deepEqual([c.pecaOrigemId, c.fiscalLinha], [null, null]);
  const [d] = itensNotaProdutosOS(so(pecaSeparada));
  assert.deepEqual([d.pecaOrigemId, d.fiscalLinha], [null, null]);
});

test("5B ids a ler: estoque + peças de origem; perfis da linha", () => {
  const av = { produtos_utilizados: [pelicula, conector, separadaCom({ peca_origem_id: ORIGEM, fiscal: { perfil_tributario_id: PERFIL_LINHA } })] };
  assert.deepEqual(idsCadastroNotaProdutos(av), { produtos: ["prod-1"], pecas: [ORIGEM, "peca-1"].sort() });
  assert.deepEqual(perfisLinhaNotaProdutos(av), [PERFIL_LINHA]);
  assert.deepEqual(idsCadastroNotaProdutos(null), { produtos: [], pecas: [] });
});

test("5B peça separada com origem e cadastro completo: não aparece como pendente", () => {
  const e = base({
    avarias: so(separadaCom({ peca_origem_id: ORIGEM })),
    cadastros: { [chaveCadastro("peca", ORIGEM)]: cadOk },
  });
  const s = situacaoNotaProdutosOS(e);
  assert.deepEqual(s.pendencias, []);
  assert.deepEqual(s.avulsosPendentes, []);
  assert.deepEqual(s.avisoSemNotaEntrada, []);
});

test("5B origem com cadastro incompleto: pendências de campo com o nome; linha completa os buracos", () => {
  const incompleto: CadastroFiscalItem = { ncm: null, unidade: "UN", perfil_tributario_id: "perfil-nao-validado", tem_nota_entrada: null };
  const e = base({ avarias: so(separadaCom({ peca_origem_id: ORIGEM })), cadastros: { [chaveCadastro("peca", ORIGEM)]: incompleto } });
  const s = situacaoNotaProdutosOS(e);
  assert.deepEqual(s.pendencias, [
    { codigo: "item_sem_ncm", itens: ["Bateria iPhone 13"] },
    { codigo: "item_sem_perfil", itens: ["Bateria iPhone 13"] },
  ]);
  assert.deepEqual(s.avulsosPendentes, ["avulso-1"]);
  assert.deepEqual(s.avisoSemNotaEntrada, ["Bateria iPhone 13"]);
  // A linha completa NCM e perfil validado: zera.
  const e2 = base({
    avarias: so(separadaCom({ peca_origem_id: ORIGEM, fiscal: { ncm: "85171300", perfil_tributario_id: PERFIL_LINHA, tem_nota_entrada: true } })),
    cadastros: { [chaveCadastro("peca", ORIGEM)]: incompleto },
    perfisValidados: new Set(["perfil-ok", PERFIL_LINHA]),
  });
  const s2 = situacaoNotaProdutosOS(e2);
  assert.deepEqual([s2.pendencias, s2.avulsosPendentes, s2.avisoSemNotaEntrada], [[], [], []]);
});

test("5B cadastro de origem vem PRIMEIRO; linha só completa", () => {
  const e = base({
    avarias: so(separadaCom({ peca_origem_id: ORIGEM, fiscal: { ncm: "11111111", unidade: "CX", perfil_tributario_id: PERFIL_LINHA } })),
    cadastros: { [chaveCadastro("peca", ORIGEM)]: { ...cadOk, unidade: null } },
    perfisValidados: new Set(["perfil-ok", PERFIL_LINHA]),
  });
  // Nada falta: ncm do cadastro, unidade da linha, perfil do cadastro.
  assert.deepEqual(situacaoNotaProdutosOS(e).pendencias, []);
});

test("5B OS antiga (sem origem), dados só na linha: completa = não pendente; incompleta = campos", () => {
  const completa = base({
    avarias: so(separadaCom({ fiscal: { ncm: "85171300", unidade: "UN", perfil_tributario_id: PERFIL_LINHA, tem_nota_entrada: false } })),
    perfisValidados: new Set([PERFIL_LINHA]),
  });
  const s = situacaoNotaProdutosOS(completa);
  assert.deepEqual([s.pendencias, s.avulsosPendentes, s.avisoSemNotaEntrada], [[], [], ["Bateria iPhone 13"]]);
  const semPerfil = base({ avarias: so(separadaCom({ fiscal: { ncm: "85171300", unidade: "UN", perfil_tributario_id: null } })) });
  assert.deepEqual(codigos(semPerfil), ["item_sem_perfil"]);
  assert.deepEqual(situacaoNotaProdutosOS(semPerfil).avulsosPendentes, ["avulso-1"]);
});

test("5B origem apagada (cadastro não encontrado) e sem linha: 'sem dados fiscais' + botão", () => {
  const e = base({ avarias: so(separadaCom({ peca_origem_id: ORIGEM })), cadastros: {} });
  const s = situacaoNotaProdutosOS(e);
  assert.deepEqual(s.pendencias, [{ codigo: "peca_separada_sem_dados", itens: ["Bateria iPhone 13"] }]);
  assert.deepEqual(s.avulsosPendentes, ["avulso-1"]);
});

test("5B nota de entrada do avulso: cadastro, XML da peça de origem ou linha; regra ligada = pendente", () => {
  const cadSemNota: CadastroFiscalItem = { ...cadOk, tem_nota_entrada: null };
  const comum = { avarias: so(separadaCom({ peca_origem_id: ORIGEM })), cadastros: { [chaveCadastro("peca", ORIGEM)]: cadSemNota } };
  const ligada = { regime_tributario: "simples_nacional", serie_nfce: "1", serie_nfe: "1", exigir_nota_entrada: true };
  const s = situacaoNotaProdutosOS(base({ ...comum, config: ligada }));
  assert.deepEqual(s.pendencias, [{ codigo: "item_sem_nota_entrada", itens: ["Bateria iPhone 13"] }]);
  assert.deepEqual(s.avulsosPendentes, ["avulso-1"]);
  const xml = situacaoNotaProdutosOS(base({ ...comum, config: ligada, comXmlEntrada: new Set([chaveCadastro("peca", ORIGEM)]) }));
  assert.deepEqual([xml.pendencias, xml.avulsosPendentes], [[], []]);
  const linha = situacaoNotaProdutosOS(base({
    ...comum, config: ligada, avarias: so(separadaCom({ peca_origem_id: ORIGEM, fiscal: { tem_nota_entrada: true } })),
  }));
  assert.deepEqual(linha.pendencias, []);
  // Regra desligada: só aviso, e o item não fica pendente por causa disso.
  const desligada = situacaoNotaProdutosOS(base(comum));
  assert.deepEqual([desligada.pendencias, desligada.avulsosPendentes, desligada.avisoSemNotaEntrada], [[], [], ["Bateria iPhone 13"]]);
});

// ---------------------------------------------------------------------------
// 5C: o que só a emissão confere
// ---------------------------------------------------------------------------

const perfilOk: PerfilTributarioNota = {
  regime_tributario: "simples_nacional", cfop: "5102", csosn_cst: "102", origem: "0", pis_cofins: "49", uf: "SP", tipo_item: "produto",
};
const emissao = (perfil: Partial<PerfilTributarioNota> = {}, over: Partial<NonNullable<EntradaPendenciasProdutos["emissao"]>> = {}) => ({
  perfis: { "perfil-ok": { ...perfilOk, ...perfil } },
  ufLoja: "SP",
  pagamento: { forma_pagamento: "pix" },
  ...over,
});
const enderecoSP = { endereco: "Rua A", numero: "1", bairro: "Centro", cidade: "Araras", estado: "SP", cep: "13600-000" };

test("5C tudo certo: nada falta e os dados fiscais saem na ordem dos itens", () => {
  const s = situacaoNotaProdutosOS(base({
    avarias: { produtos_utilizados: [pelicula, conector] },
    cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, cest: "21.053.00" }, [chaveCadastro("peca", "peca-1")]: cadOk },
    emissao: emissao(),
  }));
  assert.deepEqual(s.pendencias, []);
  assert.deepEqual(s.fiscais, [
    { ncm: "85177900", unidade: "UN", cest: "2105300", perfilId: "perfil-ok" },
    { ncm: "85177900", unidade: "UN", cest: "", perfilId: "perfil-ok" },
  ]);
});

test("5C sem `emissao` a lista é a das fases 5A/5B (perfil não é olhado por dentro)", () => {
  assert.deepEqual(codigos(base()), []);
});

test("5C perfil incompleto ou com código que a nota ainda não leva: bloqueia, sem valor padrão", () => {
  for (const p of [
    { cfop: null }, { cfop: "51" }, { cfop: "1102" }, { csosn_cst: null }, { csosn_cst: "101" }, { csosn_cst: "201" }, { csosn_cst: "900" },
    { origem: null }, { origem: "9" }, { pis_cofins: null }, { pis_cofins: "01" },
  ]) assert.deepEqual(codigos(base({ emissao: emissao(p) })), ["perfil_incompleto"], JSON.stringify(p));
  assert.deepEqual(codigos(base({ emissao: emissao({}, { perfis: {} }) })), ["perfil_incompleto"]);
});

test("5C perfil de outro regime, outro estado ou outro tipo; regime/UF nulos no perfil valem para todos", () => {
  for (const p of [{ regime_tributario: "mei" }, { uf: "MG" }, { tipo_item: "servico" }, { tipo_item: "aparelho_usado" }]) {
    assert.deepEqual(codigos(base({ emissao: emissao(p) })), ["perfil_incompativel"], JSON.stringify(p));
  }
  assert.deepEqual(codigos(base({ emissao: emissao({ regime_tributario: null, uf: null }) })), []);
});

test("5C CFOP × destino: NFC-e só 5xxx; NF-e 5xxx no estado e 6xxx fora", () => {
  const nfe = (estado: string) => ({ cnpj: CNPJ, ...enderecoSP, estado });
  assert.deepEqual(codigos(base({ emissao: emissao({ cfop: "6102" }) })), ["cfop_destino"]);
  assert.deepEqual(codigos(base({ cliente: nfe("SP"), emissao: emissao() })), []);
  assert.deepEqual(codigos(base({ cliente: nfe("sp"), emissao: emissao() })), []);
  assert.deepEqual(codigos(base({ cliente: nfe("MG"), emissao: emissao() })), ["cfop_destino"]);
  assert.deepEqual(codigos(base({ cliente: nfe("MG"), emissao: emissao({ cfop: "6102" }) })), []);
  assert.deepEqual(codigos(base({ cliente: nfe("SP"), emissao: emissao({ cfop: "6102" }) })), ["cfop_destino"]);
  // Estado por extenso ou CEP curto: endereço incompleto (não adivinha).
  assert.deepEqual(codigos(base({ cliente: nfe("São Paulo"), emissao: emissao() })), ["cliente_cnpj_sem_endereco"]);
  assert.deepEqual(codigos(base({ cliente: { ...nfe("SP"), cep: "136" }, emissao: emissao() })), ["cliente_cnpj_sem_endereco"]);
});

test("5C NCM/unidade com formato errado, item sem valor, loja sem UF, regime fora do Simples", () => {
  const cad = (c: Partial<CadastroFiscalItem>) => ({ cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, ...c } } });
  assert.deepEqual(codigos(base({ ...cad({ ncm: "8517" }), emissao: emissao() })), ["ncm_invalido"]);
  assert.deepEqual(codigos(base({ ...cad({ unidade: "UNIDADE" }), emissao: emissao() })), ["unidade_invalida"]);
  assert.deepEqual(codigos(base({ avarias: { produtos_utilizados: [{ ...pelicula, preco_total: 0 }] }, emissao: emissao() })), ["item_sem_valor"]);
  assert.deepEqual(codigos(base({ emissao: emissao({}, { ufLoja: null }) })), ["loja_sem_uf"]);
  assert.deepEqual(
    codigos(base({ config: { regime_tributario: "lucro_presumido", serie_nfce: "1" }, emissao: emissao({ regime_tributario: "lucro_presumido" }) })),
    ["loja_regime_nao_suportado"],
  );
});

test("5C item sem NCM ou sem perfil validado continua bloqueando com `emissao`", () => {
  const cad = (c: Partial<CadastroFiscalItem>) => ({ cadastros: { [chaveCadastro("produto", "prod-1")]: { ...cadOk, ...c } } });
  assert.deepEqual(codigos(base({ ...cad({ ncm: null }), emissao: emissao() })), ["item_sem_ncm"]);
  assert.deepEqual(codigos(base({ ...cad({ perfil_tributario_id: null }), emissao: emissao() })), ["item_sem_perfil"]);
  assert.deepEqual(codigos(base({ perfisValidados: new Set<string>(), emissao: emissao() })), ["item_sem_perfil"]);
});

test("5C pagamento: uma forma só; duas formas, a prazo, vazio ou desconhecido = null", () => {
  const dp = (d: Record<string, unknown>) => ({ dados_pagamento: d });
  assert.equal(metodoPagamentoNota(dp({ forma: "dinheiro" }), null), "money");
  assert.equal(metodoPagamentoNota({}, { forma_pagamento: "credito_parcelado" }), "creditCard");
  assert.equal(metodoPagamentoNota(dp({ forma: "debito" }), { forma_pagamento: "pix" }), "debitCard");
  assert.equal(metodoPagamentoNota(dp({ forma: "pix", entrada: 50 }), null), "pix");
  assert.equal(metodoPagamentoNota(dp({ forma: "credito", entrada: 50, forma_pagamento_entrada: "credito_parcelado" }), null), "creditCard");
  assert.equal(metodoPagamentoNota(dp({ forma: "pix", entrada: 50, forma_pagamento_entrada: "dinheiro" }), null), null);
  assert.equal(metodoPagamentoNota(dp({ forma: "pix" }), { segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 10 }), null);
  assert.equal(metodoPagamentoNota(dp({ forma: "a_prazo" }), null), null);
  assert.equal(metodoPagamentoNota(dp({ forma: "a_prazo", entrada: 50, forma_pagamento_entrada: "pix" }), null), null);
  assert.equal(metodoPagamentoNota(null, null), null);
  assert.equal(metodoPagamentoNota(dp({ forma: "constructor" }), null), null);
  assert.deepEqual(codigos(base({ emissao: emissao({}, { pagamento: null }) })), ["pagamento_indefinido"]);
});
