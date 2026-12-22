// Regras puras do nome da peça separada (sem banco, sem React).
// Rodar: node --test scripts/testes-os-nome-peca/regras.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ERROS_SEPARAR,
  linhasComPecaEmbutida,
  NOME_PECA_MAX,
  normalizarNomePeca,
  pecaSeparadaRenomeavel,
  renomearPecaSeparada,
  validarNomePeca,
} from "../../src/lib/ordemServico/separarPecaOS.ts";
import { indiceDaLinha, nomeServicoDaPecaSeparada } from "../../src/lib/ordemServico/juntarPecaSeparadaRecibo.ts";
import configuracoesPtBR from "../../src/locales/pt-BR/configuracoes.ts";
import configuracoesEs from "../../src/locales/es/configuracoes.ts";
import servicosPtBR from "../../src/locales/pt-BR/servicos.ts";
import servicosEs from "../../src/locales/es/servicos.ts";

test("validarNomePeca: vazio é opcional (nome padrão), 80 passa, 81 não", () => {
  assert.equal(NOME_PECA_MAX, 80);
  assert.deepEqual(validarNomePeca(""), { ok: true, nome: null });
  assert.deepEqual(validarNomePeca("   "), { ok: true, nome: null });
  assert.deepEqual(validarNomePeca(undefined), { ok: true, nome: null });
  assert.deepEqual(validarNomePeca("  Bateria iPhone 13 "), { ok: true, nome: "Bateria iPhone 13" });
  assert.deepEqual(validarNomePeca("a".repeat(80)), { ok: true, nome: "a".repeat(80) });
  assert.deepEqual(validarNomePeca(`  ${"a".repeat(80)}  `), { ok: true, nome: "a".repeat(80) });
  assert.deepEqual(validarNomePeca("a".repeat(81)), { ok: false, erro: "longo" });
  // Conta como o Postgres (char_length): emoji = 1.
  assert.equal(validarNomePeca("ç".repeat(79) + "🔋").ok, true);
});

test("normalizarNomePeca: sem quebra de linha nem tab", () => {
  assert.equal(normalizarNomePeca("Bateria\r\niPhone\t13\n"), "Bateria iPhone 13");
  assert.equal(normalizarNomePeca(null), "");
});

test("nomePadraoPeca da linha segue a regra da função SQL", () => {
  const [a, b, c] = linhasComPecaEmbutida({
    servicos_realizados: [
      { nome: "Troca de Bateria", preco: 200, peca_valor: 80 },
      { nome: "Troca de tela", preco: 300, peca_id: "p", peca_nome: " Tela X ", peca_valor: 100 },
      { nome: "  ", preco: 100, peca_valor: 10 },
    ],
  });
  assert.equal(a.nomePadraoPeca, "Peça - Troca de Bateria");
  assert.equal(b.nomePadraoPeca, "Tela X");
  assert.equal(c.nomePadraoPeca, "Peça - serviço");
});

test("ERROS_SEPARAR conhece nome_invalido e há texto pt-BR/es para ele e para o campo", () => {
  assert.ok((ERROS_SEPARAR as readonly string[]).includes("nome_invalido"));
  for (const loc of [configuracoesPtBR, configuracoesEs]) {
    const s = (loc as unknown as { nfse: { os: { separar: Record<string, unknown> } } }).nfse.os.separar;
    const falha = s.falha as Record<string, string>;
    for (const codigo of ERROS_SEPARAR) assert.ok(falha[codigo], codigo);
    assert.ok((s.erros as Record<string, string>).nome_longo);
    for (const k of ["nomePeca", "nomePecaPlaceholder", "nomePecaRevisao"]) assert.ok(s[k], k);
  }
  for (const loc of [servicosPtBR, servicosEs]) {
    const p = (loc as unknown as { pecaSeparada: Record<string, string> }).pecaSeparada;
    for (const k of ["origem", "origemSemServico", "renomear", "nomeCampo", "nomeConfirmar", "nomeCancelar"]) assert.ok(p[k], k);
    assert.match(p.origem, /\{\{servico\}\}/);
  }
});

const AVULSA = { id: "avulso-1", nome: "Peça - Troca de bateria", avulso: true, separado_da_linha: "L-1" };
const CADASTRO = { id: "prod-1", nome: "Película" };

test("pecaSeparadaRenomeavel: só avulsa com linha de origem", () => {
  assert.equal(pecaSeparadaRenomeavel(AVULSA), true);
  assert.equal(pecaSeparadaRenomeavel({ id: "avulso-2", nome: "x", separado_da_linha: "0" }), true);
  assert.equal(pecaSeparadaRenomeavel(CADASTRO), false);
  assert.equal(pecaSeparadaRenomeavel({ id: "avulso-3", avulso: true }), false, "avulsa sem origem");
  assert.equal(pecaSeparadaRenomeavel({ id: "prod-9", separado_da_linha: "0" }), false, "item do cadastro com marca");
});

test("renomearPecaSeparada: troca só o nome do item; vazio/longo/cadastro recusados", () => {
  const lista = [CADASTRO, AVULSA];
  const r = renomearPecaSeparada(lista, "avulso-1", "  Bateria iPhone 13\n");
  assert.ok(r.ok);
  if (r.ok) {
    assert.deepEqual(r.produtos[1], { ...AVULSA, nome: "Bateria iPhone 13" });
    assert.equal(r.produtos[0], CADASTRO, "outro item intacto (mesma referência)");
  }
  assert.deepEqual(renomearPecaSeparada(lista, "avulso-1", "   "), { ok: false, erro: "vazio" });
  assert.deepEqual(renomearPecaSeparada(lista, "avulso-1", "x".repeat(81)), { ok: false, erro: "longo" });
  assert.deepEqual(renomearPecaSeparada(lista, "prod-1", "Novo"), { ok: false, erro: "nao_renomeavel" });
  assert.deepEqual(renomearPecaSeparada(lista, "nao-existe", "Novo"), { ok: false, erro: "nao_renomeavel" });
  assert.equal(lista[1].nome, "Peça - Troca de bateria", "não muta a lista original");
});

test("nomeServicoDaPecaSeparada: por linha_id, por posição, e não achou", () => {
  const servicos = [
    { nome: "Limpeza", preco: 50 },
    { nome: "Troca de bateria", preco: 100, peca_valor: 0, linha_id: "L-1" },
    { nome: "Troca de tela", preco: 120, peca_valor: 0 },
    { nome: "Conector", preco: 80, peca_valor: 30 },
  ];
  assert.equal(nomeServicoDaPecaSeparada(servicos, "L-1"), "Troca de bateria");
  assert.equal(nomeServicoDaPecaSeparada(servicos, "2"), "Troca de tela", "por posição com peca_valor 0");
  assert.equal(nomeServicoDaPecaSeparada(servicos, "0"), null, "posição sem a marca da separação");
  assert.equal(nomeServicoDaPecaSeparada(servicos, "3"), null, "posição com peça de novo (editada)");
  assert.equal(nomeServicoDaPecaSeparada(servicos, "1"), null, "posição de linha que tem linha_id");
  assert.equal(nomeServicoDaPecaSeparada(servicos, "L-9"), null);
  assert.equal(nomeServicoDaPecaSeparada(servicos, "9"), null);
  assert.equal(nomeServicoDaPecaSeparada(servicos, ""), null);
  assert.equal(nomeServicoDaPecaSeparada([{ nome: " ", peca_valor: 0, linha_id: "L" }], "L"), null, "serviço sem nome");
  // Mesma regra que os documentos usam.
  assert.equal(indiceDaLinha(servicos, "L-1"), 1);
  assert.equal(indiceDaLinha(servicos, "2"), 2);
});
