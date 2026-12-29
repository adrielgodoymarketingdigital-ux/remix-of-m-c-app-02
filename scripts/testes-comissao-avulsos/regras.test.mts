// node --test scripts/testes-comissao-avulsos/regras.test.mts
// Regras puras da comissão de avulsos (src/lib/comissao/comissaoAvulsos.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularAvulsosDoFuncionario, comissaoDaVendaAvulsa, comissaoDoServicoAvulso, resumirAvulsos, servicoAvulsoContaComissao,
} from "../../src/lib/comissao/comissaoAvulsos.ts";
import { calcularComissaoSistemaA } from "../../src/lib/comissao/sistemaA.ts";

const func = (p = {}) => ({
  id: "ana", cargo: "Vendedor", comissao_tipo: null, comissao_valor: 0, comissao_escopo: null, comissoes_por_cargo: null, ...p,
}) as Parameters<typeof calcularAvulsosDoFuncionario>[0];
const geral = (escopo: string, tipo = "porcentagem", valor = 10) => func({ comissao_tipo: tipo, comissao_valor: valor, comissao_escopo: escopo });
const TIPOS = [{ id: "t-tela", nome: "Troca de tela" }, { id: "t-bat", nome: "Bateria" }, { id: "t-tela-ip", nome: "Troca de tela iPhone" }];
const cfg = (tipo: string, valor: number, t = "porcentagem") => ({ funcionario_id: "ana", tipo_servico_id: tipo, comissao_tipo: t, comissao_valor: valor });
const venda = (p = {}) => ({ id: "v", funcionario_id: "ana", descricao: "Capinha", valor: 100, created_at: "2026-11-10T15:00:00Z", deleted_at: null, ...p });
const servico = (p = {}) => ({ id: "s", funcionario_id: "ana", nome: "Limpeza", custo: 0, preco: 200, status: "finalizado", created_at: "2026-11-11T15:00:00Z", ...p });

test("venda avulsa: percentual por escopo, igual a uma venda de produto do PDV", () => {
  for (const [escopo, esperado] of [["vendas_produtos", 10], ["vendas_todos", 10], ["tudo", 10], ["vendas_dispositivos", 0], ["servicos_os", 0]] as const) {
    assert.equal(comissaoDaVendaAvulsa(geral(escopo), 100), esperado, escopo);
    assert.equal(comissaoDaVendaAvulsa(geral(escopo), 100), calcularComissaoSistemaA(geral(escopo), 100, 0, 0, 1, 0).parteVendas);
  }
});
test("venda avulsa: valor fixo conta 1 por venda", () => {
  assert.equal(comissaoDaVendaAvulsa(geral("vendas_todos", "valor_fixo", 5), 100), 5);
  assert.equal(comissaoDaVendaAvulsa(geral("servicos_os", "valor_fixo", 5), 100), 0);
});
test("comissão por cargo: soma os cargos, venda e serviço separados", () => {
  const f = func({ comissoes_por_cargo: { Vendedor: { tipo: "porcentagem", valor: 5, escopo: "vendas_todos" }, "Técnico": { tipo: "porcentagem", valor: 20, escopo: "servicos_os" } } });
  assert.equal(comissaoDaVendaAvulsa(f, 100), 5);
  assert.equal(comissaoDoServicoAvulso(f, { nome: "x", preco: 100, custo: 40 }, [], []).comissao, 20);
});
test("serviço avulso sem Comissão por Tipo: comissão geral sobre o preço (custo não entra)", () => {
  assert.deepEqual(comissaoDoServicoAvulso(geral("servicos_os"), { nome: "x", preco: 200, custo: 150 }, [], []), { comissao: 20, aviso: null });
  assert.equal(comissaoDoServicoAvulso(geral("vendas_todos"), { nome: "x", preco: 200, custo: 0 }, [], []).comissao, 0);
});
test("serviço avulso com Comissão por Tipo: acha pelo nome; sem tipo ou ambíguo = 0 com aviso", () => {
  const f = geral("tudo");
  assert.deepEqual(comissaoDoServicoAvulso(f, { nome: "BATERIA iPhone 11", preco: 200, custo: 0 }, [cfg("t-bat", 15)], TIPOS), { comissao: 30, aviso: null });
  assert.deepEqual(comissaoDoServicoAvulso(f, { nome: "Limpeza", preco: 200, custo: 0 }, [cfg("t-bat", 15)], TIPOS), { comissao: 0, aviso: "sem_tipo" });
  const dois = [cfg("t-tela", 10), cfg("t-tela-ip", 30)];
  assert.deepEqual(comissaoDoServicoAvulso(f, { nome: "Troca de tela iPhone 13", preco: 200, custo: 0 }, dois, TIPOS), { comissao: 0, aviso: "ambiguo" });
  assert.equal(comissaoDoServicoAvulso(f, { nome: "Bateria", preco: 200, custo: 0 }, [cfg("t-bat", 25, "valor_fixo")], TIPOS).comissao, 25);
});
test("sobre lucro: usa o custo digitado; vazio = 0; nunca negativa", () => {
  const f = { ...geral("tudo"), comissao_calculo: "lucro" as const };
  const c = (preco: number, custo: number) => comissaoDoServicoAvulso(f, { nome: "Bateria", preco, custo }, [cfg("t-bat", 10)], TIPOS).comissao;
  assert.equal(c(200, 50), 15);
  assert.equal(c(200, 0), 20);
  assert.equal(c(100, 150), 0);
});
test("fora: sem funcionário, de outro, apagada, cancelado, estornado, outro período", () => {
  const avulsos = {
    vendas: [venda(), venda({ id: "v2", funcionario_id: null }), venda({ id: "v3", funcionario_id: "bruno" }), venda({ id: "v4", deleted_at: "2026-11-12T00:00:00Z" })],
    servicos: [servico(), ...["cancelada", "Cancelado", "estornado", " ESTORNADA "].map((status, i) => servico({ id: `c${i}`, status })), servico({ id: "e", status: "entregue" }), servico({ id: "n", funcionario_id: null })],
    tiposServico: [],
  };
  const itens = calcularAvulsosDoFuncionario(geral("tudo"), avulsos, []);
  assert.deepEqual(itens.map((i) => [i.origem, i.id]), [["servico", "s"], ["servico", "e"], ["venda", "v"]]);
  assert.deepEqual(resumirAvulsos(itens), { quantidade: 3, valor: 500, comissao: 50 });
  assert.deepEqual(resumirAvulsos(itens, "venda"), { quantidade: 1, valor: 100, comissao: 10 });
  assert.equal(calcularAvulsosDoFuncionario(geral("tudo"), avulsos, [], () => false).length, 0);
  assert.equal(servicoAvulsoContaComissao(null), true);
});
