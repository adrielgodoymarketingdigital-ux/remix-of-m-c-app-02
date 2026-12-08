// node --test scripts/testes-os-recebimento-duplicado/quitarContaReceberDaOS.test.ts
// Baixa da conta a receber da OS na entrega: nunca cria a 2ª conta de uma OS
// já recebida em Contas. Banco falso em memória, dados fictícios.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  quitarContaReceberDaOSCore,
  lerContaDaOSCore,
  planejarQuitacaoContaOS,
  escolherContaDaOS,
  mapaStatusContaPorOS,
  padraoNomeContaOS,
  fatiasDaQuitacaoOS,
  type ClienteBancoLike,
  type ContaReceberOSLinha,
  type ParametrosQuitacaoOS,
} from "../../src/lib/ordemServico/quitarContaReceberDaOS.core.ts";

type Linha = Record<string, unknown>;

/** ILIKE do Postgres → RegExp (com \% e \_ escapados). */
function ilikeParaRegex(padrao: string): RegExp {
  let re = "";
  for (let i = 0; i < padrao.length; i++) {
    const c = padrao[i];
    if (c === "\\" && i + 1 < padrao.length) {
      re += padrao[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "is");
}

function criarBanco(contasIniciais: Linha[], pagamentosIniciais: Linha[] = []) {
  const tabelas: Record<string, Linha[]> = {
    contas: contasIniciais.map((c) => ({ ...c })),
    pagamentos_contas: pagamentosIniciais.map((p) => ({ estornado: false, ...p })),
  };
  let seq = 0;
  const insercoes: Array<{ tabela: string; lote: number; emLista: boolean }> = [];

  // Réplica de sync_conta_from_pagamentos (migration 20260907000000).
  const sincronizar = (contaId: unknown) => {
    const conta = tabelas.contas.find((c) => c.id === contaId);
    if (!conta || !conta.usa_historico_pagamentos) return;
    const pags = tabelas.pagamentos_contas.filter((p) => p.conta_id === contaId && !p.estornado);
    const total = pags.reduce((a, p) => a + Number(p.valor), 0);
    const ultima = pags.map((p) => String(p.data_pagamento)).sort().pop() ?? null;
    const quitou = total >= Number(conta.valor) - 0.005;
    conta.valor_pago = total;
    conta.status = quitou ? "recebido" : "pendente";
    conta.data_pagamento = quitou ? ultima : null;
  };

  const cliente = {
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      let operacao: { tipo: "select" } | { tipo: "update"; dados: Linha } = { tipo: "select" };
      const construtor = {
        select() { operacao = { tipo: "select" }; return construtor; },
        update(dados: Linha) { operacao = { tipo: "update", dados }; return construtor; },
        insert(dados: Linha | Linha[]) {
          // Lista = um comando só: o CHECK (valor > 0) barra tudo, e o trigger
          // (AFTER ROW) roda depois de todas as linhas, como no Postgres.
          const lote = Array.isArray(dados) ? dados : [dados];
          insercoes.push({ tabela, lote: lote.length, emLista: Array.isArray(dados) });
          if (tabela === "pagamentos_contas" && lote.some((d) => !(Number(d.valor) > 0))) {
            return Promise.resolve({ data: null, error: { message: "violates check constraint pagamentos_contas_valor_check" } });
          }
          const linhas = lote.map((d) => ({ id: `novo-${++seq}`, created_at: `2026-11-07T00:00:${String(seq).padStart(2, "0")}Z`, estornado: false, ...d }));
          tabelas[tabela].push(...linhas);
          if (tabela === "pagamentos_contas") for (const l of linhas) sincronizar(l.conta_id);
          return Promise.resolve({ data: null, error: null });
        },
        eq(col: string, v: unknown) { filtros.push((l) => l[col] === v); return construtor; },
        is(col: string, v: unknown) { filtros.push((l) => (l[col] ?? null) === v); return construtor; },
        ilike(col: string, padrao: string) {
          const re = ilikeParaRegex(padrao);
          filtros.push((l) => re.test(String(l[col] ?? "")));
          return construtor;
        },
        then(ok: (r: { data: Linha[] | null; error: null }) => unknown, falha?: (e: unknown) => unknown) {
          const alvo = tabelas[tabela].filter((l) => filtros.every((f) => f(l)));
          if (operacao.tipo === "update") {
            for (const l of alvo) Object.assign(l, operacao.dados);
            return Promise.resolve({ data: null, error: null }).then(ok, falha);
          }
          return Promise.resolve({ data: alvo.map((l) => ({ ...l })), error: null }).then(ok, falha);
        },
      };
      return construtor;
    },
  } as unknown as ClienteBancoLike;

  return { cliente, tabelas, insercoes };
}

const USER = "u-teste";

const conta = (c: Partial<Linha> & { id: string }): Linha => ({
  user_id: USER,
  empresa_id: null,
  tipo: "receber",
  usa_historico_pagamentos: false,
  valor_pago: null,
  created_at: "2026-11-01T10:00:00Z",
  ...c,
});

const params = (numeroOS: string, extra: Partial<ParametrosQuitacaoOS> = {}): ParametrosQuitacaoOS => ({
  userId: USER,
  numeroOS,
  modo: "quitar",
  dataRecebimento: "2026-11-07",
  formaPagamento: "pix",
  camposConta: { data: "2026-11-07" },
  novaConta: {
    nome: `OS ${numeroOS} - Cliente Teste`,
    tipo: "receber",
    valor: 300,
    status: "recebido",
    os_numero: numeroOS,
    user_id: USER,
    data: "2026-11-07",
    data_pagamento: "2026-11-07",
  },
  ...extra,
});

const contasDaOS = (tabelas: Record<string, Linha[]>, n: string) =>
  tabelas.contas.filter((c) => c.os_numero === n && c.tipo === "receber");

test("A: conta já recebida em Contas + Entregue → não duplica nem altera", async () => {
  const original = conta({ id: "c1", os_numero: "9001", nome: "OS 9001 - Cliente Teste", valor: 300, status: "recebido", data: "2026-11-03", data_pagamento: "2026-11-03" });
  const { cliente, tabelas } = criarBanco([original]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9001"));
  assert.deepEqual(r, { status: "ja_quitada", contaId: "c1" });
  assert.equal(contasDaOS(tabelas, "9001").length, 1);
  assert.deepEqual(tabelas.contas[0], original, "a data do recebimento real não pode mudar");
});

test("A': conta recebida pelo modelo novo (histórico) + Entregue → não registra outro pagamento", async () => {
  const { cliente, tabelas } = criarBanco(
    [conta({ id: "c1", os_numero: "9001", valor: 300, valor_pago: 300, status: "recebido", usa_historico_pagamentos: true })],
    [{ id: "p1", conta_id: "c1", valor: 300, data_pagamento: "2026-11-03" }],
  );
  const r = await quitarContaReceberDaOSCore(cliente, params("9001"));
  assert.equal(r.status, "ja_quitada");
  assert.equal(tabelas.pagamentos_contas.length, 1);
  assert.equal(tabelas.contas.length, 1);
});

test("A'': 'pago' legado em conta a receber vale como quitada", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: "9001", valor: 300, status: "pago" })]);
  assert.equal((await quitarContaReceberDaOSCore(cliente, params("9001"))).status, "ja_quitada");
  assert.equal(tabelas.contas.length, 1);
});

test("B: conta antiga sem os_numero 'OS N - …' já recebida → reconhece e não insere", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: null, nome: "OS 9002 - Cliente Teste", valor: 500, status: "recebido" })]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9002"));
  assert.deepEqual(r, { status: "ja_quitada", contaId: "c1" });
  assert.equal(tabelas.contas.length, 1);
});

test("B': conta antiga sem os_numero pendente → é a que recebe a baixa", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: null, nome: "os 9002 - Cliente Teste", valor: 500, status: "pendente" })]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9002"));
  assert.deepEqual(r, { status: "quitada", contaId: "c1" });
  assert.equal(tabelas.contas.length, 1);
  assert.equal(tabelas.contas[0].status, "recebido");
  assert.equal(tabelas.contas[0].data_pagamento, "2026-11-07");
  assert.equal(tabelas.contas[0].data, "2026-11-07");
});

test("C: Entregue sem recebimento prévio (pendente, modelo antigo) → 1 conta recebida", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: "9003", valor: 200, status: "pendente" })]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9003"));
  assert.deepEqual(r, { status: "quitada", contaId: "c1" });
  const contas = contasDaOS(tabelas, "9003");
  assert.equal(contas.length, 1);
  assert.equal(contas[0].status, "recebido");
});

test("C': OS sem conta nenhuma → insere exatamente uma, como antes", async () => {
  const { cliente, tabelas } = criarBanco([]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9004"));
  assert.deepEqual(r, { status: "inserida" });
  assert.equal(contasDaOS(tabelas, "9004").length, 1);
  // repetir a entrega não cria a 2ª
  assert.equal((await quitarContaReceberDaOSCore(cliente, params("9004"))).status, "ja_quitada");
  assert.equal(contasDaOS(tabelas, "9004").length, 1);
});

test("D: entregar a OS 12 não toca a conta pendente da OS 123 (nem da 1200)", async () => {
  const { cliente, tabelas } = criarBanco([
    conta({ id: "c123", os_numero: null, nome: "OS 123 - Cliente Teste", valor: 900, status: "pendente" }),
    conta({ id: "c1200", os_numero: null, nome: "OS 1200 - Cliente Teste", valor: 50, status: "pendente" }),
  ]);
  const r = await quitarContaReceberDaOSCore(cliente, params("12"));
  assert.deepEqual(r, { status: "inserida" });
  assert.equal(tabelas.contas.find((c) => c.id === "c123")?.status, "pendente");
  assert.equal(tabelas.contas.find((c) => c.id === "c1200")?.status, "pendente");
});

test("D': fallback por nome ignora conta COM os_numero de outra OS", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "x", os_numero: "77", nome: "OS 12 - nome reaproveitado", valor: 10, status: "pendente" })]);
  assert.equal((await quitarContaReceberDaOSCore(cliente, params("12"))).status, "inserida");
  assert.equal(tabelas.contas.find((c) => c.id === "x")?.status, "pendente");
});

test("padrão do nome escapa % e _ do número", () => {
  assert.equal(padraoNomeContaOS("12"), "OS 12 -%");
  assert.equal(padraoNomeContaOS("1_2%"), "OS 1\\_2\\% -%");
  assert.ok(!ilikeParaRegex(padraoNomeContaOS("1_2")).test("OS 1x2 - Cliente"));
});

test("pendente com histórico de pagamentos → registra o saldo e o trigger fecha a conta", async () => {
  const { cliente, tabelas } = criarBanco(
    [conta({ id: "c1", os_numero: "9005", valor: 300, valor_pago: 100, status: "pendente", usa_historico_pagamentos: true, empresa_id: "emp-1" })],
    [{ id: "p-entrada", conta_id: "c1", valor: 100, data_pagamento: "2026-11-01" }],
  );
  const r = await quitarContaReceberDaOSCore(cliente, params("9005", { camposConta: { data: "2026-11-07", forma_pagamento: "pix", status: "recebido" } }));
  assert.deepEqual(r, { status: "pagamento_registrado", contaId: "c1", quitou: true });
  const novo = tabelas.pagamentos_contas.find((p) => p.id !== "p-entrada");
  assert.ok(novo);
  assert.equal(novo.valor, 200);
  assert.equal(novo.forma_pagamento, "pix");
  assert.equal(novo.data_pagamento, "2026-11-07");
  assert.equal(novo.empresa_id, "emp-1");
  assert.equal(novo.observacao, "Quitação");
  const c = tabelas.contas[0];
  assert.equal(c.status, "recebido");
  assert.equal(c.valor_pago, 300);
  assert.equal(c.data_pagamento, "2026-11-07");
  assert.equal(c.data, "2026-11-07", "campos extras gravados");
  assert.equal(c.forma_pagamento, "pix");
  assert.equal(tabelas.contas.length, 1);
});

test("histórico com saldo zerado mas status pendente → não registra pagamento de 0", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: "9006", valor: 300, valor_pago: 300, status: "pendente", usa_historico_pagamentos: true })]);
  assert.equal((await quitarContaReceberDaOSCore(cliente, params("9006"))).status, "ja_quitada");
  assert.equal(tabelas.pagamentos_contas.length, 0);
  assert.equal(tabelas.contas.length, 1);
});

test("duplicadas já existentes: recebida + pendente → nada; nenhuma 3ª conta", async () => {
  const { cliente, tabelas } = criarBanco([
    conta({ id: "orig", os_numero: "9007", valor: 300, status: "recebido", created_at: "2026-11-01T10:00:00Z" }),
    conta({ id: "dup", os_numero: "9007", valor: 300, status: "pendente", created_at: "2026-11-02T10:00:00Z" }),
  ]);
  assert.deepEqual(await quitarContaReceberDaOSCore(cliente, params("9007")), { status: "ja_quitada", contaId: "orig" });
  assert.equal(contasDaOS(tabelas, "9007").length, 2);
  assert.equal(tabelas.contas.find((c) => c.id === "dup")?.status, "pendente");
});

test("duplicadas pendentes → baixa só na mais antiga", async () => {
  const { cliente, tabelas } = criarBanco([
    conta({ id: "nova", os_numero: "9008", valor: 300, status: "pendente", created_at: "2026-11-05T10:00:00Z" }),
    conta({ id: "velha", os_numero: "9008", valor: 300, status: "pendente", created_at: "2026-11-01T10:00:00Z" }),
  ]);
  assert.deepEqual(await quitarContaReceberDaOSCore(cliente, params("9008")), { status: "quitada", contaId: "velha" });
  assert.equal(tabelas.contas.find((c) => c.id === "nova")?.status, "pendente");
});

test("manter_pendente (saldo a prazo): conta recebida → nada; pendente → atualiza; nenhuma → insere", async () => {
  const camposConta = { valor: 200, valor_pago: 100, status: "pendente", data_vencimento: "2026-12-01", forma_pagamento: "pix" };
  const novaConta = { nome: "OS 9009 - Cliente Teste", tipo: "receber", valor: 200, status: "pendente", os_numero: "9009", user_id: USER };

  const b1 = criarBanco([conta({ id: "c1", os_numero: "9009", valor: 300, status: "recebido" })]);
  assert.equal((await quitarContaReceberDaOSCore(b1.cliente, params("9009", { modo: "manter_pendente", camposConta, novaConta }))).status, "ja_quitada");
  assert.equal(b1.tabelas.contas.length, 1);
  assert.equal(b1.tabelas.contas[0].status, "recebido");

  const b2 = criarBanco([conta({ id: "c1", os_numero: "9009", valor: 300, status: "pendente" })]);
  assert.deepEqual(await quitarContaReceberDaOSCore(b2.cliente, params("9009", { modo: "manter_pendente", camposConta, novaConta })), { status: "pendente_atualizada", contaId: "c1" });
  assert.equal(b2.tabelas.contas[0].data_vencimento, "2026-12-01");
  assert.equal(b2.tabelas.pagamentos_contas.length, 0);

  const b3 = criarBanco([]);
  assert.equal((await quitarContaReceberDaOSCore(b3.cliente, params("9009", { modo: "manter_pendente", camposConta, novaConta }))).status, "inserida");
  assert.equal(b3.tabelas.contas.length, 1);
});

test("conta de outra loja com o mesmo número não é tocada", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "outra", user_id: "u-outra", os_numero: "9010", valor: 300, status: "pendente" })]);
  assert.equal((await quitarContaReceberDaOSCore(cliente, params("9010"))).status, "inserida");
  assert.equal(tabelas.contas.find((c) => c.id === "outra")?.status, "pendente");
});

test("lerContaDaOS / escolherContaDaOS: quitada mais antiga, senão a mais antiga", async () => {
  const { cliente } = criarBanco([
    conta({ id: "pend-velha", os_numero: "9011", status: "pendente", created_at: "2026-10-01T00:00:00Z" }),
    conta({ id: "rec-nova", os_numero: "9011", status: "recebido", created_at: "2026-11-01T00:00:00Z" }),
    conta({ id: "rec-velha", os_numero: "9011", status: "recebido", created_at: "2026-10-15T00:00:00Z" }),
  ]);
  assert.deepEqual(await lerContaDaOSCore(cliente, USER, "9011"), { id: "rec-velha", status: "recebido" });
  assert.equal(await lerContaDaOSCore(cliente, USER, "nao-existe"), null);
  assert.equal(
    escolherContaDaOS([
      { id: "b", status: "pendente", created_at: "2026-11-02" },
      { id: "a", status: "pendente", created_at: "2026-11-01" },
    ])?.id,
    "a",
  );
});

test("mapaStatusContaPorOS: com duplicadas vence a quitada, em qualquer ordem", () => {
  const linhas = [
    { os_numero: "1", status: "recebido" },
    { os_numero: "1", status: "pendente" },
    { os_numero: "2", status: "pendente" },
    { os_numero: "2", status: "recebido" },
    { os_numero: "3", status: "pendente" },
    { os_numero: null, status: "recebido" },
  ];
  const m = mapaStatusContaPorOS(linhas);
  assert.equal(m.get("1"), "recebido");
  assert.equal(m.get("2"), "recebido");
  assert.equal(m.get("3"), "pendente");
  assert.equal(m.size, 3);
});

test("planejar: pendente sem os_numero só vale se nenhuma conta tiver o os_numero", () => {
  const comNumero: ContaReceberOSLinha = { id: "n", status: "pendente", valor: 1, valor_pago: 0, usa_historico_pagamentos: false, created_at: "2026-11-02", user_id: USER, empresa_id: null, os_numero: "5" };
  const porNome: ContaReceberOSLinha = { ...comNumero, id: "nome", os_numero: null, nome: "OS 5 - x", status: "recebido" };
  assert.deepEqual(planejarQuitacaoContaOS([comNumero], [porNome], "5", "quitar"), { acao: "quitar_direto", contaId: "n" });
  assert.deepEqual(planejarQuitacaoContaOS([], [porNome], "5", "quitar"), { acao: "nada", motivo: "ja_quitada", contaId: "nome" });
});

// ── Quitação em duas formas (pagamentos_contas por forma) ──────────────────

const contaHistorico = (id: string, numeroOS: string, valor: number, valorPago = 0): Linha =>
  conta({ id, os_numero: numeroOS, valor, valor_pago: valorPago, status: "pendente", usa_historico_pagamentos: true, empresa_id: "emp-1" });

const pagamentosDaConta = (tabelas: Record<string, Linha[]>, contaId: string) =>
  tabelas.pagamentos_contas.filter((p) => p.conta_id === contaId && p.observacao === "Quitação");

/** Silencia e captura console.warn durante fn. */
async function comAvisos<T>(fn: () => Promise<T>): Promise<{ r: T; avisos: string[] }> {
  const avisos: string[] = [];
  const original = console.warn;
  console.warn = (...a: unknown[]) => { avisos.push(a.map(String).join(" ")); };
  try {
    return { r: await fn(), avisos };
  } finally {
    console.warn = original;
  }
}

test("2 formas pagas na entrega → 2 linhas (Dinheiro 70 + PIX 50), soma = saldo, conta recebida", async () => {
  const { cliente, tabelas, insercoes } = criarBanco([contaHistorico("c1", "9101", 120)]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9101", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 70 }, { forma: "pix", valor: 50 }],
  }));
  assert.deepEqual(r, { status: "pagamento_registrado", contaId: "c1", quitou: true });
  const pags = pagamentosDaConta(tabelas, "c1");
  assert.deepEqual(pags.map((p) => [p.forma_pagamento, p.valor]), [["dinheiro", 70], ["pix", 50]]);
  for (const p of pags) {
    assert.equal(p.data_pagamento, "2026-11-07");
    assert.equal(p.user_id, USER);
    assert.equal(p.empresa_id, "emp-1");
  }
  assert.deepEqual(insercoes.filter((i) => i.tabela === "pagamentos_contas"), [{ tabela: "pagamentos_contas", lote: 2, emLista: true }], "um comando só");
  const c = tabelas.contas[0];
  assert.equal(c.status, "recebido");
  assert.equal(c.valor_pago, 120, "valor_pago = soma, sem duplicar");
  assert.equal(c.data_pagamento, "2026-11-07");
});

test("2 formas com entrada → as 2 linhas somam só o restante; entrada intacta", async () => {
  const { cliente, tabelas } = criarBanco(
    [contaHistorico("c1", "9102", 300, 100)],
    [{ id: "p-entrada", conta_id: "c1", valor: 100, data_pagamento: "2026-11-01", forma_pagamento: "pix", observacao: "Entrada" }],
  );
  // saldo = 300 − 100 = 200, dividido 150 dinheiro + 50 cartão (fatiasDoSaldoOS)
  const r = await quitarContaReceberDaOSCore(cliente, params("9102", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 150 }, { forma: "cartao_debito", valor: 50 }],
  }));
  assert.deepEqual(r, { status: "pagamento_registrado", contaId: "c1", quitou: true });
  assert.deepEqual(pagamentosDaConta(tabelas, "c1").map((p) => [p.forma_pagamento, p.valor]), [["dinheiro", 150], ["cartao_debito", 50]]);
  assert.equal(tabelas.pagamentos_contas.find((p) => p.id === "p-entrada")?.valor, 100);
  assert.equal(tabelas.contas[0].valor_pago, 300);
  assert.equal(tabelas.contas[0].status, "recebido");
});

test("1 forma (sem fatias ou com 1 fatia) → exatamente o insert de antes", async () => {
  const esperado = {
    conta_id: "c1",
    user_id: USER,
    empresa_id: "emp-1",
    valor: 120,
    data_pagamento: "2026-11-07",
    forma_pagamento: "dinheiro",
    observacao: "Quitação",
  };
  for (const extra of [{}, { fatiasPagamento: [{ forma: "dinheiro", valor: 120 }] }, { fatiasPagamento: [] }]) {
    const { cliente, tabelas, insercoes } = criarBanco([contaHistorico("c1", "9103", 120)]);
    const r = await quitarContaReceberDaOSCore(cliente, params("9103", { formaPagamento: "dinheiro", ...extra }));
    assert.deepEqual(r, { status: "pagamento_registrado", contaId: "c1", quitou: true });
    const pags = pagamentosDaConta(tabelas, "c1");
    assert.equal(pags.length, 1);
    const { id: _id, created_at: _c, estornado: _e, ...gravado } = pags[0];
    assert.deepEqual(gravado, esperado);
    assert.deepEqual(insercoes.filter((i) => i.tabela === "pagamentos_contas"), [{ tabela: "pagamentos_contas", lote: 1, emLista: false }]);
  }
});

test("soma das formas não fecha com o saldo → nada em lista, 1 linha como antes + aviso", async () => {
  // Conta já recebeu R$ 20 em Contas: saldo 100, mas as fatias somam 120.
  const { cliente, tabelas, insercoes } = criarBanco(
    [contaHistorico("c1", "9104", 120, 20)],
    [{ id: "p-contas", conta_id: "c1", valor: 20, data_pagamento: "2026-11-05", forma_pagamento: "pix" }],
  );
  const { r, avisos } = await comAvisos(() => quitarContaReceberDaOSCore(cliente, params("9104", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 70 }, { forma: "pix", valor: 50 }],
  })));
  assert.deepEqual(r, { status: "pagamento_registrado", contaId: "c1", quitou: true });
  assert.deepEqual(pagamentosDaConta(tabelas, "c1").map((p) => [p.forma_pagamento, p.valor]), [["dinheiro", 100]]);
  assert.ok(!insercoes.some((i) => i.emLista), "não inseriu as fatias");
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /OS 9104.*registrar_pagamento.*soma/);
  // diferença de 1 centavo também cai no antigo
  assert.equal(fatiasDaQuitacaoOS([{ forma: "dinheiro", valor: 70 }, { forma: "pix", valor: 49.99 }], 120).linhas, null);
  assert.ok(fatiasDaQuitacaoOS([{ forma: "dinheiro", valor: 70.1 }, { forma: "pix", valor: 49.9 }], 120).linhas, "fecha ao centavo sem erro de ponto flutuante");
});

test("fatia de valor zero não vira linha (e com 1 fatia útil é o caminho de 1 forma)", async () => {
  const { cliente, tabelas, insercoes } = criarBanco([contaHistorico("c1", "9105", 120)]);
  const { r, avisos } = await comAvisos(() => quitarContaReceberDaOSCore(cliente, params("9105", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 120 }, { forma: "pix", valor: 0 }],
  })));
  assert.equal(r.status, "pagamento_registrado");
  assert.deepEqual(pagamentosDaConta(tabelas, "c1").map((p) => [p.forma_pagamento, p.valor]), [["dinheiro", 120]]);
  assert.ok(!insercoes.some((i) => i.emLista));
  assert.equal(avisos.length, 0);
  assert.deepEqual(
    fatiasDaQuitacaoOS([{ forma: "dinheiro", valor: 60 }, { forma: "pix", valor: 0 }, { forma: "cartao_credito", valor: 60 }], 120).linhas,
    [{ forma: "dinheiro", valor: 60 }, { forma: "cartao_credito", valor: 60 }],
  );
});

test("2ª forma a prazo: fatia a prazo nunca vira pagamento (cai no caminho de 1 forma)", async () => {
  for (const aPrazo of ["a_prazo", "a_receber"]) {
    assert.deepEqual(fatiasDaQuitacaoOS([{ forma: "dinheiro", valor: 70 }, { forma: aPrazo, valor: 50 }], 70), { linhas: null, motivo: null });
  }
  const { cliente, tabelas } = criarBanco([contaHistorico("c1", "9106", 120)]);
  await quitarContaReceberDaOSCore(cliente, params("9106", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 70 }, { forma: "a_prazo", valor: 50 }],
  }));
  assert.ok(!pagamentosDaConta(tabelas, "c1").some((p) => p.forma_pagamento === "a_prazo"));
});

test("modelo antigo (sem histórico) ignora as fatias: quita direto, como antes", async () => {
  const { cliente, tabelas } = criarBanco([conta({ id: "c1", os_numero: "9107", valor: 120, status: "pendente" })]);
  const r = await quitarContaReceberDaOSCore(cliente, params("9107", {
    formaPagamento: "dinheiro",
    fatiasPagamento: [{ forma: "dinheiro", valor: 70 }, { forma: "pix", valor: 50 }],
  }));
  assert.deepEqual(r, { status: "quitada", contaId: "c1" });
  assert.equal(tabelas.pagamentos_contas.length, 0);
});
