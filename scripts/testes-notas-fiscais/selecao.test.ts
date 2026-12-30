// node --test scripts/testes-notas-fiscais/selecao.test.ts
// Regras puras da seleção de notas e do "Exportar XML" das selecionadas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type NotaEntrada, type NotaSaida, paginar, planejarZipEntrada } from "../../src/lib/fiscal/listaNotas.ts";
import {
  algumPassaDoLimite, bloqueioEntrada, bloqueioSaida, comDadosAtuais, marcar, nomeZipSelecao, planejarSelecaoEntrada, planejarSelecaoSaida,
  type Selecao, selecoesDaLoja, selecoesVazias, situacaoSelecao,
} from "../../src/lib/fiscal/selecaoNotas.ts";
import pt from "../../src/locales/pt-BR/configuracoes.ts";
import es from "../../src/locales/es/configuracoes.ts";

const xml = { tipo: "xml" as const, caminho: "u/n/xml.xml" };
const saida = (id: string, x: Partial<NotaSaida> = {}): NotaSaida => ({
  id, tipo: "nfce", numero: id, serie: "1", status: "autorizada", ambiente: "producao", origem: "venda", origem_id: "g1", valor_total: 10,
  created_at: "2026-12-10T12:00:00Z", xml_url: null, pdf_url: null, copias: [xml], ...x,
});
const entrada = (id: string, x: Partial<NotaEntrada> = {}): NotaEntrada => ({
  id, emitente_nome: "Fornecedor", emitente_cnpj: "11222333000181", numero: id, serie: "1", chave_acesso: id.padStart(44, "3"),
  data_emissao: "2026-12-05T12:00:00Z", valor_total_centavos: 100, status: "concluida", xml_path: `u/${id}.xml`, itens: 1, ...x,
});
const varias = (q: number, x: Partial<NotaSaida> = {}, inicio = 1) => Array.from({ length: q }, (_, i) => saida(String(inicio + i), x));
const VAZIA: Selecao<NotaSaida> = new Map();
const HOJE = "2026-12-30";
const ids = (s: Selecao<unknown>) => [...s.keys()];

test("adicionar e remover: não altera a seleção anterior; marcar duas vezes não duplica", () => {
  const uma = marcar(VAZIA, [saida("1")], true, bloqueioSaida);
  const duas = marcar(uma, [saida("2")], true, bloqueioSaida);
  assert.deepEqual([ids(VAZIA), ids(uma), ids(duas)], [[], ["1"], ["1", "2"]]);
  assert.deepEqual(ids(marcar(duas, [saida("2")], true, bloqueioSaida)), ["1", "2"]);
  assert.deepEqual(ids(marcar(duas, [saida("1")], false, bloqueioSaida)), ["2"]);
});

test("sem XML não entra, com o motivo", () => {
  assert.equal(bloqueioSaida(saida("1")), null);
  assert.equal(bloqueioSaida(saida("1", { copias: [], xml_url: "u/antigo.xml" })), null);
  assert.equal(bloqueioSaida(saida("1", { status: "cancelada" })), null);
  assert.equal(bloqueioSaida(saida("1", { status: "cancelada", copias: [{ tipo: "xml_cancelamento", caminho: "c" }] })), "sem_copia");
  assert.equal(bloqueioSaida(saida("1", { copias: [{ tipo: "pdf", caminho: "p" }] })), "sem_copia");
  assert.equal(bloqueioSaida(saida("1", { status: "processando" })), "processando");
  for (const status of ["rejeitada", "erro"] as const) assert.equal(bloqueioSaida(saida("1", { status })), "nao_autorizada");
  assert.deepEqual([bloqueioEntrada(entrada("1")), bloqueioEntrada(entrada("1", { status: "cancelada" })), bloqueioEntrada(entrada("1", { xml_path: null }))], [null, null, "sem_xml"]);
  assert.deepEqual(ids(marcar(VAZIA, [saida("1"), saida("2", { status: "erro" }), saida("3", { copias: [] })], true, bloqueioSaida)), ["1"]);
});

test("selecionar a página e depois o filtro inteiro", () => {
  const todas = [...varias(60), saida("x", { status: "processando" })];
  const p1 = paginar(todas, 1).itens, p2 = paginar(todas, 2).itens;
  const ver = (s: Selecao<NotaSaida>, pagina = p1) => { const r = situacaoSelecao(s, pagina, todas, bloqueioSaida); return [r.pagina, r.filtro]; };
  assert.deepEqual(ver(VAZIA), [false, null]);
  assert.deepEqual(ver(marcar(VAZIA, p1.slice(0, 2), true, bloqueioSaida)), ["indeterminate", null]);
  const pagina = marcar(VAZIA, p1, true, bloqueioSaida);
  assert.equal(pagina.size, 25);
  assert.deepEqual(ver(pagina), [true, "oferecer"]);
  assert.deepEqual(ver(pagina, p2), [false, null]);
  const filtro = marcar(pagina, todas, true, bloqueioSaida);
  assert.equal(filtro.size, 60);
  assert.deepEqual([ver(filtro), ver(filtro, p2)], [[true, "completo"], [true, "completo"]]);
  const s = situacaoSelecao(filtro, p1, todas, bloqueioSaida);
  assert.deepEqual([s.selecionaveisFiltro, s.bloqueadasFiltro], [60, 1]);
  assert.equal(marcar(filtro, p1, false, bloqueioSaida).size, 35);
});

test("uma página só: não oferece o filtro; página sem nenhum XML: caixa desligada, mas o filtro é oferecido", () => {
  const poucas = varias(3);
  assert.equal(situacaoSelecao(marcar(VAZIA, poucas, true, bloqueioSaida), poucas, poucas, bloqueioSaida).filtro, null);
  const semXml = varias(25, { status: "erro" }), todas = [...semXml, ...varias(4, {}, 100)];
  const s = situacaoSelecao(VAZIA, semXml, todas, bloqueioSaida);
  assert.deepEqual([s.pagina, s.selecionaveisPagina, s.filtro], [false, 0, "oferecer"]);
  assert.equal(situacaoSelecao(VAZIA, semXml, semXml, bloqueioSaida).filtro, null);
});

test("sobrevive a trocar filtro e período: a nota que saiu da lista continua, e usa o dado mais novo se foi relida", () => {
  const s = marcar(VAZIA, [saida("1"), saida("2")], true, bloqueioSaida);
  assert.deepEqual(comDadosAtuais(s, []).map((n) => n.id), ["1", "2"]);
  const nova = saida("2", { status: "cancelada" });
  const r = comDadosAtuais(s, [nova, saida("3")]);
  assert.deepEqual(r.map((n) => [n.id, n.status]), [["1", "autorizada"], ["2", "cancelada"]]);
});

test("Saída e Entrada não se misturam; trocar de loja zera as duas, e voltar não traz de volta", () => {
  const a = { ...selecoesVazias("A"), saida: marcar(VAZIA, [saida("1")], true, bloqueioSaida) };
  assert.deepEqual([a.saida.size, a.entrada.size], [1, 0]);
  const b = { ...a, entrada: marcar(a.entrada, [entrada("9")], true, bloqueioEntrada) };
  assert.deepEqual([ids(b.saida), ids(b.entrada)], [["1"], ["9"]]);
  assert.equal(selecoesDaLoja(b, "A"), b);
  const outra = selecoesDaLoja(b, "B");
  assert.deepEqual([outra.loja, outra.saida.size, outra.entrada.size], ["B", 0, 0]);
  assert.equal(selecoesDaLoja(outra, "A").saida.size, 0);
});

test("N = 1: XML direto, sem ZIP; nada selecionado: nada", () => {
  assert.deepEqual(planejarSelecaoSaida([], HOJE), { tipo: "nada" });
  assert.deepEqual(planejarSelecaoEntrada([], HOJE), { tipo: "nada" });
  const n = saida("1"), t = saida("2", { ambiente: "homologacao" }), e = entrada("3");
  assert.deepEqual(planejarSelecaoSaida([n], HOJE), { tipo: "xml", nota: n });
  assert.deepEqual(planejarSelecaoSaida([t], HOJE), { tipo: "xml", nota: t });
  assert.deepEqual(planejarSelecaoEntrada([e], HOJE), { tipo: "xml", nota: e });
  // O XML sumiu entre marcar e exportar: vai para o relatório, e não falha calado.
  const sumiu = planejarSelecaoSaida([saida("1", { copias: [] })], HOJE);
  assert.ok(sumiu.tipo === "zip" && sumiu.pacotes[0].plano.fora[0].motivo === "sem_copia");
});

test("só as selecionadas; mistura de reais e teste = 2 ZIPs, cada nota no seu", () => {
  const so = planejarSelecaoSaida(varias(2), HOJE);
  assert.ok(so.tipo === "zip");
  assert.deepEqual(so.pacotes.map((p) => [p.nome, p.plano.arquivos.map((a) => a.nome)]), [["notas-saida-selecao-2026-12-30.zip", ["nfce-000001-001.xml", "nfce-000002-001.xml"]]]);
  const mista = planejarSelecaoSaida([saida("1"), saida("2", { ambiente: "homologacao" }), saida("3")], HOJE);
  assert.ok(mista.tipo === "zip");
  assert.deepEqual(mista.pacotes.map((p) => [p.nome, p.teste, p.plano.arquivos.map((a) => a.nome)]), [
    ["notas-saida-selecao-2026-12-30.zip", false, ["nfce-000001-001.xml", "nfce-000003-001.xml"]],
    ["notas-saida-teste-selecao-2026-12-30.zip", true, ["nfce-000002-001.xml"]],
  ]);
  const teste = planejarSelecaoSaida(varias(2, { ambiente: "homologacao" }), HOJE);
  assert.ok(teste.tipo === "zip" && teste.pacotes.length === 1 && teste.pacotes[0].nome === "notas-saida-teste-selecao-2026-12-30.zip");
  assert.equal(nomeZipSelecao("entrada", HOJE), "notas-entrada-selecao-2026-12-30.zip");
});

test("nota cancelada no ZIP leva o XML do cancelamento, como no do período; nunca PDF", () => {
  const r = planejarSelecaoSaida([saida("1"), saida("9", { status: "cancelada", copias: [xml, { tipo: "pdf", caminho: "p" }, { tipo: "xml_cancelamento", caminho: "c" }] })], HOJE);
  assert.ok(r.tipo === "zip");
  assert.deepEqual(r.pacotes[0].plano.arquivos.map((a) => a.nome), ["nfce-000001-001.xml", "nfce-000009-001.xml", "nfce-000009-001-cancelamento.xml"]);
});

test("Entrada: a cancelada escolhida vai; mesma chave duas vezes não se apaga; o ZIP do período não mudou", () => {
  const notas = [entrada("1"), entrada("2", { status: "cancelada", chave_acesso: entrada("1").chave_acesso })];
  const r = planejarSelecaoEntrada(notas, HOJE), chave = entrada("1").chave_acesso;
  assert.ok(r.tipo === "zip" && r.pacotes.length === 1);
  assert.deepEqual(r.pacotes[0].plano.arquivos.map((a) => a.nome), [`${chave}.xml`, `${chave}-2.xml`]);
  assert.deepEqual(planejarZipEntrada(notas).arquivos.map((a) => a.nome), [`${chave}.xml`]);
});

test("limite de 500 arquivos por ZIP: 500 passa, 501 não; um acima segura os dois", () => {
  const passa = (notas: NotaSaida[]) => { const r = planejarSelecaoSaida(notas, HOJE); assert.ok(r.tipo === "zip"); return algumPassaDoLimite(r.pacotes); };
  assert.equal(passa(varias(500)), false);
  assert.equal(passa(varias(501)), true);
  assert.equal(passa([...varias(500), ...varias(500, { ambiente: "homologacao" }, 1000)]), false);
  assert.equal(passa([saida("0"), ...varias(501, { ambiente: "homologacao" }, 1000)]), true);
});

test("textos: mesmas chaves e mesmas variáveis em pt-BR e es", () => {
  const folhas = (o: object, p = ""): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[p + k, (v.match(/\{\{\w+\}\}/g) ?? []).sort().join()] as [string, string]] : folhas(v, `${p}${k}.`)));
  assert.deepEqual(folhas(es.notasFiscais), folhas(pt.notasFiscais));
});
