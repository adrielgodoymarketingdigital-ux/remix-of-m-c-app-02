// node --test scripts/testes-conta-fornecedor-os/regra.test.ts
// Conta a pagar do fornecedor de um serviço da OS. Banco falso, dados fictícios.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  gravarContasFornecedor,
  planoContasNovaOS,
  prepararContasEdicaoOS,
  prepararContasNovaOS,
  type LinhaServicoFornecedor,
} from "../../src/lib/ordemServico/contaFornecedorOS.core.ts";
import { ehDespesaOperacional } from "../../src/lib/financeiro/despesasOperacionais.ts";
import { linhaTemPecaEmbutida } from "../../src/lib/ordemServico/separarPecaOS.ts";
import { isContaVencida, vencimentoNaLista } from "../../src/lib/contas/contaVencida.ts";
import { criarBanco, type Linha } from "./bancoFalso.ts";

const DONO = "dono";
const HOJE = "2026-12-30";
let seq = 0;
const novoId = () => `conta-${++seq}`;

const placa = (extra: Partial<LinhaServicoFornecedor> = {}): LinhaServicoFornecedor => ({
  id: "s1", nome: "Reparo de placa", custo: 150,
  peca_fornecedor_id: "f1", peca_fornecedor_nome: "Parceira",
  peca_status_pagamento: "a_pagar", peca_data_pagamento: "2026-12-29", ...extra,
});
const conta = (extra: Linha = {}): Linha => ({
  id: "c1", tipo: "pagar", nome: "Peça: Reparo de placa - Parceira (OS 10)", valor: 150, valor_pago: 0, status: "pendente",
  data: "2026-12-29", fornecedor_id: "f1", empresa_id: null, os_numero: "10", user_id: DONO, created_at: "2026-12-29T13:00:00Z",
  descricao: "Peça", categoria: "Fornecedores", ...extra,
});
const solta = (extra: Linha = {}): Linha => conta({ nome: "Peça: Reparo de placa - Parceira", os_numero: null, ...extra });
const receber = (os: string, criadaEm: string): Linha => ({ id: `r-${os}`, tipo: "receber", nome: `OS ${os}`, os_numero: os, user_id: DONO, status: "pendente", valor: 300, created_at: criadaEm });
const semFornecedor = (): LinhaServicoFornecedor => ({ id: "s1", nome: "Reparo de placa", custo: 150 });
const ordem = (id: string, servicos: LinhaServicoFornecedor[], criadaEm: string): Linha => ({ id, user_id: DONO, created_at: criadaEm, avarias: { servicos_realizados: servicos } });

type Banco = ReturnType<typeof criarBanco>;
async function editar(b: Banco, antes: LinhaServicoFornecedor[], agora: LinhaServicoFornecedor[], os = { id: "os10", numero: "10", criadaEm: "2026-12-29T12:00:00Z" }, empresaId: string | null = null) {
  const destino = { numeroOS: os.numero, userId: DONO, empresaId };
  const plano = await prepararContasEdicaoOS(b.cliente, { ...destino, osId: os.id, osCriadaEm: os.criadaEm, linhas: agora, linhasAntes: antes, hoje: HOJE, novoId });
  const escritasNaLeitura = b.escritas.length;
  const erros = await gravarContasFornecedor(b.cliente, plano, destino);
  return { plano, erros, escritasNaLeitura, linhas: agora.map((l, i) => ({ ...l, peca_conta_id: plano.contaIdPorLinha[i] })) };
}
const pagar = (b: Banco) => b.contas.filter((c) => c.tipo === "pagar");

test("caso do dono: criar com data errada, corrigir na OS → a MESMA conta muda", async () => {
  const b = criarBanco();
  const linhas = [placa()];
  const ids = prepararContasNovaOS(linhas, novoId);
  assert.equal(b.escritas.length, 0);
  await gravarContasFornecedor(b.cliente, planoContasNovaOS(linhas, ids, "10", HOJE), { numeroOS: "10", userId: DONO, empresaId: "loja1" });
  assert.equal(pagar(b).length, 1);
  const c = pagar(b)[0];
  assert.deepEqual([c.os_numero, c.user_id, c.empresa_id, c.data, c.valor, c.status, c.fornecedor_id], ["10", DONO, "loja1", "2026-12-29", 150, "pendente", "f1"]);
  assert.equal(c.id, ids[0]);
  assert.ok(isContaVencida(c as never, new Date("2026-12-30T00:00:00")));

  const salva = [{ ...linhas[0], peca_conta_id: ids[0] }];
  await editar(b, salva, [{ ...salva[0], peca_data_pagamento: "2027-01-15" }]);
  assert.equal(pagar(b).length, 1);
  assert.equal(pagar(b)[0].data, "2027-01-15");
  assert.ok(!isContaVencida(pagar(b)[0] as never, new Date("2026-12-30T00:00:00")));
  assert.equal(vencimentoNaLista(pagar(b)[0] as never), "2027-01-15");
});

test("desistir da OS: preparar não grava nada", async () => {
  const b = criarBanco([conta()]);
  prepararContasNovaOS([placa()], novoId);
  const plano = await prepararContasEdicaoOS(b.cliente, { numeroOS: "10", userId: DONO, empresaId: null, osId: "os10", osCriadaEm: null, linhas: [placa({ peca_data_pagamento: "2027-01-15" })], linhasAntes: [placa()], hoje: HOJE, novoId });
  assert.equal(plano.acoes[0].tipo, "atualizar");
  assert.equal(b.escritas.length, 0);
});

test("OS antiga (sem o id): acha pelo nome exato, muda a data e guarda o id", async () => {
  const b = criarBanco([conta()]);
  const r = await editar(b, [placa()], [placa({ peca_data_pagamento: "2027-01-15" })]);
  assert.equal(pagar(b).length, 1);
  assert.equal(b.contas[0].data, "2027-01-15");
  assert.equal(r.linhas[0].peca_conta_id, "c1");
  assert.deepEqual(b.escritas.map((e) => Object.keys(e.dados)), [["data"]]);
});

test("OS antiga com fornecedor trocado na edição: mesma conta, não duplica", async () => {
  const b = criarBanco([conta()]);
  await editar(b, [placa()], [placa({ peca_fornecedor_id: "f2", peca_fornecedor_nome: "Outra" })]);
  assert.equal(pagar(b).length, 1);
  assert.deepEqual([b.contas[0].fornecedor_id, b.contas[0].nome], ["f2", "Peça: Reparo de placa - Outra (OS 10)"]);
});

test("conta paga: nada muda e nenhuma outra nasce", async () => {
  for (const id of [undefined, "c1"]) {
    const b = criarBanco([conta({ status: "pago", valor_pago: 150, data_pagamento: "2026-12-29" })]);
    const antes = JSON.stringify(b.contas);
    await editar(b, [placa({ peca_conta_id: id })], [placa({ peca_conta_id: id, peca_data_pagamento: "2027-01-15", custo: 999, peca_fornecedor_id: "f2", peca_fornecedor_nome: "Outra" })]);
    assert.equal(JSON.stringify(b.contas), antes);
    assert.equal(b.escritas.length, 0);
  }
});

test("paga entre a leitura e a gravação: não muda", async () => {
  const b = criarBanco([conta()]);
  const destino = { numeroOS: "10", userId: DONO, empresaId: null };
  const plano = await prepararContasEdicaoOS(b.cliente, { ...destino, osId: "os10", osCriadaEm: null, linhas: [placa({ peca_data_pagamento: "2027-01-15" })], linhasAntes: [placa()], hoje: HOJE, novoId });
  b.contas[0].status = "pago";
  await gravarContasFornecedor(b.cliente, plano, destino);
  assert.equal(b.contas[0].data, "2026-12-29");
});

test("paga em parte: só a data", async () => {
  const b = criarBanco([conta({ valor_pago: 50 })]);
  await editar(b, [placa()], [placa({ peca_data_pagamento: "2027-01-15", custo: 999, peca_fornecedor_id: "f2", peca_fornecedor_nome: "Outra" })]);
  assert.deepEqual(b.escritas.map((e) => e.dados), [{ data: "2027-01-15" }]);
  assert.equal(pagar(b).length, 1);
});

test("salvar várias vezes não duplica nem regrava", async () => {
  const b = criarBanco([conta()]);
  let linhas: LinhaServicoFornecedor[] = [placa()];
  for (let i = 0; i < 3; i++) linhas = (await editar(b, linhas, linhas)).linhas;
  assert.equal(pagar(b).length, 1);
  assert.equal(b.escritas.length, 0);
});

test("data corrigida no menu Contas não volta atrás ao salvar a OS por outro motivo", async () => {
  const b = criarBanco([conta({ data: "2027-02-10" })]);
  await editar(b, [placa()], [placa({ custo: 200 })]);
  assert.deepEqual([b.contas[0].data, b.contas[0].valor], ["2027-02-10", 200]);
});

test("nomes parecidos não se misturam (Tela × Tela iPhone)", async () => {
  const b = criarBanco([
    conta({ id: "iphone", nome: "Peça: Tela iPhone - Parceira (OS 10)" }),
    conta({ id: "tela", nome: "Peça: Tela - Parceira (OS 10)" }),
  ]);
  const tela = placa({ id: "a", nome: "Tela" }), iphone = placa({ id: "b", nome: "Tela iPhone" });
  await editar(b, [tela, iphone], [{ ...tela, peca_data_pagamento: "2027-01-15" }, iphone]);
  assert.equal(b.contas.find((c) => c.id === "tela")!.data, "2027-01-15");
  assert.equal(b.contas.find((c) => c.id === "iphone")!.data, "2026-12-29");
  assert.equal(pagar(b).length, 2);
});

test("serviço repetido: cada linha com a sua conta, na mesma ordem ou trocada", async () => {
  const b = criarBanco([conta({ id: "c1" }), conta({ id: "c2" })]);
  const l1 = placa({ linha_id: "l1", peca_conta_id: "c1" }), l2 = placa({ linha_id: "l2", peca_conta_id: "c2" });
  await editar(b, [l1, l2], [{ ...l2, peca_data_pagamento: "2027-01-15" }, l1]);
  assert.deepEqual(b.contas.map((c) => c.data), ["2026-12-29", "2027-01-15"]);
  assert.equal(pagar(b).length, 2);
});

test("id de conta de outra OS (linha copiada) nunca é usado", async () => {
  const b = criarBanco([conta({ id: "x", os_numero: "77", nome: "Peça: Reparo de placa - Parceira (OS 77)" })]);
  await editar(b, [], [placa({ peca_conta_id: "x", peca_data_pagamento: "2027-01-15" })]);
  assert.equal(b.contas[0].data, "2026-12-29");
  assert.equal(pagar(b).length, 2);
});

test("falha ao ler as contas: não cria às cegas e avisa", async () => {
  const b = criarBanco([conta()], [], (_t, op) => op === "select");
  const r = await editar(b, [placa()], [placa({ peca_data_pagamento: "2027-01-15" })]);
  assert.equal(b.escritas.length, 0);
  assert.equal(r.erros.length, 1);
});

test("Já Pago ou custo zero: nenhuma conta", async () => {
  const b = criarBanco();
  const linhas = [placa({ peca_status_pagamento: "pago" }), placa({ custo: 0 }), semFornecedor()];
  assert.deepEqual(prepararContasNovaOS(linhas, novoId), [undefined, undefined, undefined]);
  await editar(b, linhas, linhas);
  assert.equal(b.escritas.length, 0);
});

// ---- conta solta -----------------------------------------------------------
const OS10 = { id: "os10", numero: "10", criadaEm: "2026-12-29T08:00:00Z" };
const ligar = (contas: Linha[], ordens: Linha[] = [], linha = placa({ peca_data_pagamento: "2027-01-15" }), empresa: string | null = null) => {
  const b = criarBanco([receber("10", "2026-12-29T13:05:00Z"), ...contas], ordens);
  return editar(b, [semFornecedor()], [linha], OS10, empresa).then((r) => ({ b, ...r }));
};

test("solta e única: liga à OS e muda a data, sem criar outra", async () => {
  const { b, linhas, plano } = await ligar([solta()], [ordem("os10", [semFornecedor()], OS10.criadaEm)]);
  assert.equal(pagar(b).length, 1);
  const c = pagar(b)[0];
  assert.deepEqual([c.id, c.os_numero, c.data, c.nome], ["c1", "10", "2027-01-15", "Peça: Reparo de placa - Parceira (OS 10)"]);
  assert.equal(linhas[0].peca_conta_id, "c1");
  assert.equal(plano.avisos.length, 0);
});

test("solta: cada condição que falha impede a ligação e cria a conta nova, com aviso", async () => {
  const casos: Array<[string, Linha[]]> = [
    ["nenhuma", []],
    ["duas iguais", [solta(), solta({ id: "c2" })]],
    ["paga", [solta({ status: "pago" })]],
    ["paga em parte", [solta({ valor_pago: 10 })]],
    ["já tem OS", [solta({ os_numero: "9" })]],
    ["outro nome", [solta({ nome: "Peça: Reparo de placa X - Parceira" })]],
    ["outro fornecedor", [solta({ fornecedor_id: "f2" })]],
    ["outro valor", [solta({ valor: 151 })]],
    ["mais de 24 h antes", [solta({ created_at: "2026-12-28T13:04:59Z" })]],
    ["depois da OS", [solta({ created_at: "2026-12-29T13:06:00Z" })]],
    ["de outro usuário", [solta({ user_id: "outro" })]],
    ["conta a receber", [solta({ tipo: "receber" })]],
  ];
  for (const [nome, contas] of casos) {
    const { b, plano } = await ligar(contas);
    const original = JSON.stringify(contas);
    assert.equal(JSON.stringify(b.contas.slice(1, 1 + contas.length)), original, `${nome}: soltas intactas`);
    assert.equal(b.contas.length, 1 + contas.length + 1, `${nome}: uma conta nova`);
    assert.equal(b.contas.at(-1)!.os_numero, "10", nome);
    assert.equal(plano.avisos.length, 1, `${nome}: aviso`);
  }
});

test("solta de outra loja não é ligada", async () => {
  const { b } = await ligar([solta({ empresa_id: "lojaB" })], [], undefined, "lojaA");
  assert.equal(pagar(b).length, 2);
  assert.equal(b.contas[1].os_numero, null);
});

test("duas OS iguais no mesmo dia: nunca mistura, em qualquer ordem de edição", async () => {
  const OS11 = { id: "os11", numero: "11", criadaEm: "2026-12-29T08:00:00Z" };
  const nova = () => placa({ peca_data_pagamento: "2027-01-15" });
  for (const ordemEdicao of [[OS10, OS11], [OS11, OS10]]) {
    const b = criarBanco(
      [receber("10", "2026-12-29T13:05:00Z"), receber("11", "2026-12-29T17:05:00Z"),
        solta({ id: "da10", created_at: "2026-12-29T13:00:00Z" }), solta({ id: "da11", created_at: "2026-12-29T17:00:00Z" })],
      [ordem("os10", [semFornecedor()], OS10.criadaEm), ordem("os11", [semFornecedor()], OS11.criadaEm)],
    );
    for (const os of ordemEdicao) {
      const r = await editar(b, [semFornecedor()], [nova()], os);
      b.ordens.find((o) => o.id === os.id)!.avarias = { servicos_realizados: r.linhas };
    }
    // Nenhuma solta foi parar na OS errada, e cada OS tem exatamente uma conta.
    assert.notEqual(b.contas.find((c) => c.id === "da10")!.os_numero, "11");
    assert.notEqual(b.contas.find((c) => c.id === "da11")!.os_numero, "10");
    for (const n of ["10", "11"]) assert.equal(pagar(b).filter((c) => c.os_numero === n).length, 1);
  }
});

test("duas OS iguais, só uma conta solta (da outra OS): não liga", async () => {
  const b = criarBanco(
    [receber("10", "2026-12-29T13:05:00Z"), receber("11", "2026-12-29T17:05:00Z"), solta({ created_at: "2026-12-29T13:00:00Z" })],
    [ordem("os10", [semFornecedor()], OS10.criadaEm), ordem("os11", [semFornecedor()], "2026-12-29T08:00:00Z")],
  );
  await editar(b, [semFornecedor()], [placa()], { id: "os11", numero: "11", criadaEm: "2026-12-29T08:00:00Z" });
  assert.equal(b.contas.find((c) => c.id === "c1")!.os_numero, null);
  assert.equal(pagar(b).length, 2);
});

test("solta ligada por outra OS no meio do caminho: cria a própria", async () => {
  const b = criarBanco([receber("10", "2026-12-29T13:05:00Z"), solta()]);
  const destino = { numeroOS: "10", userId: DONO, empresaId: null };
  const plano = await prepararContasEdicaoOS(b.cliente, { ...destino, osId: "os10", osCriadaEm: null, linhas: [placa()], linhasAntes: [semFornecedor()], hoje: HOJE, novoId });
  b.contas[1].os_numero = "99";
  await gravarContasFornecedor(b.cliente, plano, destino);
  assert.equal(b.contas[1].os_numero, "99");
  assert.equal(pagar(b).filter((c) => c.os_numero === "10").length, 1);
});

// ---- o que não pode mudar --------------------------------------------------
test("lucro: conta de peça fica fora das despesas com ou sem número da OS", () => {
  assert.equal(ehDespesaOperacional(solta() as never), false);
  assert.equal(ehDespesaOperacional(conta() as never), false);
});

test("NFS-e: a linha do botão Novo não vira peça embutida", () => {
  assert.equal(linhaTemPecaEmbutida({ ...placa({ peca_conta_id: "c1" }) }), false);
});

test("lista: conta a pagar mostra a data; conta a receber segue como era", () => {
  const base = { data: "2027-01-15", data_vencimento: undefined, os_numero: "10" };
  assert.equal(vencimentoNaLista({ ...base, tipo: "pagar" }), "2027-01-15");
  assert.equal(vencimentoNaLista({ ...base, tipo: "receber" }), null);
  assert.equal(vencimentoNaLista({ ...base, tipo: "receber", data_vencimento: "2027-02-01" }), "2027-02-01");
  assert.equal(vencimentoNaLista({ ...base, tipo: "receber", os_numero: undefined }), "2027-01-15");
});
