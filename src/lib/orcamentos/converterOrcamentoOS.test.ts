// deno test -A --no-check src/lib/orcamentos/converterOrcamentoOS.test.ts
// Conversão de orçamento em OS: payload, status inicial, mensagens de erro e
// as ligações da tela (rota de destino, Visualizar, número com nova tentativa).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ErroConversao,
  ROTA_LISTA_OS,
  STATUS_INICIAL_OS_CONVERTIDA,
  defeitoRelatadoDoOrcamento,
  diagnosticoErro,
  escaparIlike,
  marcadorConversao,
  mensagemErroConversao,
  montarPayloadOSDoOrcamento,
  nomeClienteDoOrcamento,
  validarOrcamentoParaConversao,
  type OrcamentoConversao,
} from "./converterOrcamentoOS.ts";

const RAIZ = new URL("../../../", import.meta.url);
const ler = (caminho: string) => readFileSync(new URL(caminho, RAIZ), "utf8");

const base = (extra: Partial<OrcamentoConversao> = {}): OrcamentoConversao => ({
  numero_orcamento: "ORC-0007",
  cliente_id: "cli-1",
  cliente_nome: "Fulano Teste",
  itens: [
    { tipo: "servico", descricao: "Troca de tela" },
    { tipo: "produto", descricao: "Tela OLED" },
    { tipo: "servico", descricao: "Limpeza" },
  ],
  valor_total: 350,
  tipo_dispositivo: "celular",
  marca_dispositivo: "Apple",
  modelo_dispositivo: "iPhone 13",
  cor_dispositivo: "Azul",
  ...extra,
});

const payload = (o: OrcamentoConversao, empresaId: string | null = "emp-1") =>
  montarPayloadOSDoOrcamento({ orcamento: o, numeroOS: "OS-000123", userId: "dono-1", clienteId: "cli-1", empresaId });

test("status inicial é o mesmo do fluxo normal (aguardando_aprovacao), nunca 'aguardando'", () => {
  assert.equal(STATUS_INICIAL_OS_CONVERTIDA, "aguardando_aprovacao");
  assert.equal(payload(base()).status, "aguardando_aprovacao");
  // Wizard e Simplificada gravam o mesmo valor.
  assert.match(ler("src/components/ordens/ordem-servico-wizard/handleSubmitOrdemServico.ts"), /status: formData\.status \|\| "aguardando_aprovacao"/);
  assert.match(ler("src/components/ordens/DialogOrdemServicoSimplificada.tsx"), /status: "aguardando_aprovacao"/);
});

test("payload completo com cliente vinculado", () => {
  assert.deepEqual(payload(base()), {
    numero_os: "OS-000123",
    user_id: "dono-1",
    cliente_id: "cli-1",
    dispositivo_tipo: "celular",
    dispositivo_marca: "Apple",
    dispositivo_modelo: "iPhone 13",
    dispositivo_cor: "Azul",
    defeito_relatado: "Troca de tela, Limpeza",
    total: 350,
    status: "aguardando_aprovacao",
    empresa_id: "emp-1",
    avarias: { observacoes_internas: "Convertido do orçamento ORC-0007" },
  });
});

test("colunas NOT NULL nunca vão nulas (tipo/marca/modelo/defeito)", () => {
  const p = payload(base({
    tipo_dispositivo: null, marca_dispositivo: null, fabricante: null, modelo_dispositivo: undefined, cor_dispositivo: null,
    itens: [],
  }));
  assert.equal(p.dispositivo_tipo, "celular");
  assert.equal(p.dispositivo_marca, "");
  assert.equal(p.dispositivo_modelo, "");
  assert.equal(p.dispositivo_cor, "");
  assert.equal(p.defeito_relatado, "");
});

test("marca cai para o fabricante quando o orçamento não tem marca", () => {
  assert.equal(payload(base({ marca_dispositivo: "", fabricante: "Samsung" })).dispositivo_marca, "Samsung");
});

test("valor 0 (ou inválido) grava total nulo, como o fluxo normal", () => {
  assert.equal(payload(base({ valor_total: 0 })).total, null);
  assert.equal(payload(base({ valor_total: Number.NaN })).total, null);
});

test("itens só de produto: defeito relatado usa todos os itens", () => {
  const itens = [{ tipo: "produto", descricao: "Bateria" }, { tipo: "produto", descricao: " Capinha " }];
  assert.equal(defeitoRelatadoDoOrcamento(itens), "Bateria, Capinha");
});

test("descrições vazias não deixam vírgulas soltas", () => {
  assert.equal(defeitoRelatadoDoOrcamento([{ tipo: "servico", descricao: "  " }, { tipo: "servico", descricao: "Tela" }]), "Tela");
});

test("empresa nula (matriz desconhecida) segue nula", () => {
  assert.equal(payload(base(), null).empresa_id, null);
});

test("sem cliente_id e sem nome → SEM_CLIENTE; só espaços também", () => {
  assert.equal(validarOrcamentoParaConversao(base({ cliente_id: undefined, cliente_nome: undefined }))?.code, "SEM_CLIENTE");
  assert.equal(validarOrcamentoParaConversao(base({ cliente_id: "", cliente_nome: "   " }))?.code, "SEM_CLIENTE");
  assert.equal(validarOrcamentoParaConversao(base({ cliente_id: undefined, cliente_nome: "Ana" })), null);
  assert.equal(validarOrcamentoParaConversao(base({ cliente_id: "cli-9", cliente_nome: "" })), null);
});

test("sem telefone não bloqueia a conversão", () => {
  assert.equal(validarOrcamentoParaConversao(base({ cliente_id: undefined, cliente_nome: "Ana" })), null);
});

test("nome com acento e espaços sobrando é normalizado, acento preservado", () => {
  assert.equal(nomeClienteDoOrcamento({ cliente_nome: "  José   da  Conceição " }), "José da Conceição");
  assert.equal(nomeClienteDoOrcamento({ cliente_nome: null }), "");
});

test("ilike compara o nome literalmente (% _ \\ escapados)", () => {
  assert.equal(escaparIlike("Ana_100%"), "Ana\\_100\\%");
  assert.equal(escaparIlike("C:\\x"), "C:\\\\x");
  assert.equal(escaparIlike("João"), "João");
});

test("marcador da conversão é estável (usado para não duplicar a OS)", () => {
  assert.equal(marcadorConversao("ORC-0007"), "Convertido do orçamento ORC-0007");
});

test("mensagens de erro em português por causa", () => {
  const casos: [unknown, string][] = [
    [new ErroConversao("SEM_CLIENTE"), "Orçamento sem cliente"],
    [{ code: "42501", message: 'new row violates row-level security policy for table "ordens_servico"' }, "Sem permissão"],
    [{ message: 'new row violates row-level security policy for table "clientes"' }, "Sem permissão"],
    [{ code: "PGRST301", message: "JWT expired" }, "Sessão expirada"],
    [new Error("Usuário não autenticado"), "Sessão expirada"],
    [new TypeError("Failed to fetch"), "Sem conexão"],
    [new TypeError("Load failed"), "Sem conexão"],
    [{ code: "23505", message: "duplicate key value violates unique constraint" }, "Número de OS em uso"],
    [{ code: "23502", message: 'null value in column "defeito_relatado"' }, "Erro ao converter"],
    [undefined, "Erro ao converter"],
  ];
  for (const [err, titulo] of casos) {
    const m = mensagemErroConversao(err);
    assert.equal(m.titulo, titulo, JSON.stringify(err));
    // Nunca o texto técnico cru.
    assert.doesNotMatch(m.descricao, /violates|duplicate key|JWT|null value|fetch/i);
  }
});

test("console recebe só etapa + code/details/hint, sem a linha com dados do cliente", () => {
  const d = diagnosticoErro("criar_os", { code: "23502", details: "Failing row contains (...)", hint: null, message: "x" });
  assert.deepEqual(d, { etapa: "criar_os", code: "23502", details: "[linha omitida]", hint: undefined });
  const chave = diagnosticoErro("criar_os", { code: "23505", details: "Key (numero_os, user_id)=(OS-1, u) already exists.", hint: "h" });
  assert.deepEqual(chave, { etapa: "criar_os", code: "23505", details: "Key (numero_os, user_id)=(OS-1, u) already exists.", hint: "h" });
});

test("tela: destino é a rota da lista de OS que existe no App", () => {
  assert.equal(ROTA_LISTA_OS, "/os");
  assert.match(ler("src/App.tsx"), /<Route path="\/os" element=/);
  const dialogo = ler("src/components/orcamentos/DialogConverterOrcamentoOS.tsx");
  assert.doesNotMatch(dialogo, /\/ordem-servico/);
  assert.match(dialogo, /navigate\(ROTA_LISTA_OS\)/);
});

test("tela: mesmo dono/loja e mesma nova tentativa de número do fluxo normal", () => {
  const dialogo = ler("src/components/orcamentos/DialogConverterOrcamentoOS.tsx");
  assert.match(dialogo, /resolverIdentidadeOS\(user\.id, isProprietario, empresaAtiva\)/);
  assert.match(dialogo, /gerarNumeroOSComRetry\(effectiveUserId/);
  assert.doesNotMatch(dialogo, /status: "aguardando"/);
  // Falha ao marcar o orçamento é tratada (antes era ignorada).
  assert.match(dialogo, /error: erroMarcar/);
  // Proteção contra OS duplicada: procura a OS pelo marcador antes de criar.
  assert.match(dialogo, /avarias->>observacoes_internas", marcadorConversao\(/);
});

test("tela: Visualizar abre o mesmo diálogo da lista (não navega para /os ignorando os dados)", () => {
  const pagina = ler("src/pages/Orcamentos.tsx");
  assert.match(pagina, /<DialogVisualizarOrcamento[\s\S]*?onConverterOS=\{handleConverterOS\}/);
  assert.match(pagina, /orcamento=\{orcamentoConverter\}/);
  const visualizar = ler("src/components/orcamentos/DialogVisualizarOrcamento.tsx");
  assert.match(visualizar, /if \(onConverterOS\) \{\s*onConverterOS\(orcamento\);/);
});
