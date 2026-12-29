// Fiscal 9: nota de produtos da VENDA DO PDV. Emissor em memória (adaptador real, rede
// falsa), em homologação e em produção: nenhuma chamada sai daqui. Dados falsos.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "../_shared/fiscal/acesso.ts";
import { integrationIdProdutos } from "../_shared/fiscal/produtos.ts";
import { ADMIN, CHAVE_EMPRESA_FALSA, DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { CHAVE_REAL } from "../_shared/testes/producaoFake.ts";
import { lojaProdutosReal, numeracaoGravada, type OpProducao } from "../_shared/testes/produtosProducaoFake.ts";
import { clienteCnpj, CNPJ_CLIENTE, CPF_CLIENTE, CSC_FALSO, linhaPeca, linhaVenda, loja5c, OS, spedyFalsa, VENDA } from "../_shared/testes/produtosFake.ts";
import { criarHandler as criarCancelar } from "../fiscal-produtos-cancelar/cancelarProdutos.ts";
import { criarHandler as criarConsultar } from "../fiscal-produtos-consultar/consultarProdutos.ts";
import { criarHandler } from "./emitirProdutos.ts";

type Op = NonNullable<Parameters<typeof loja5c>[0]>;
type Loja = Awaited<ReturnType<typeof loja5c>>;
type Resposta = Linha & { nota?: Linha; pendencias?: string[]; faltando?: string[] };
const pedir = async (l: Pick<Loja, "deps">, corpo: Linha = {}, token = "token-dono") => {
  const r = await criarHandler(l.deps)(postJson(token, { grupo_venda: VENDA, ...corpo }));
  return { status: r.status, corpo: await r.json() as Resposta };
};
/** A venda nunca muda por causa da nota: confere em TODA emissão destes testes. */
async function emitir(op: Op = {}, corpo: Linha = {}) {
  const l = await loja5c(op);
  const antes = structuredClone(l.tabelas.vendas);
  const r = await pedir(l, corpo);
  assertEquals(l.tabelas.vendas, antes, "a venda foi alterada");
  return { ...l, ...r };
}
const semSegredo = (...textos: unknown[]) => {
  const t = JSON.stringify(textos);
  for (const s of [CSC_FALSO, CHAVE_EMPRESA_FALSA, CHAVE_REAL, CPF_CLIENTE, "52998224725", CNPJ_CLIENTE, "11222333000181"]) assert(!t.includes(s), `vazou ${s.slice(0, 6)}...`);
};
const somaCent = (l: Linha[], campo: string) => l.reduce((t, x) => t + Math.round(Number(x[campo] ?? 0) * 100), 0);

Deno.test("venda com CPF: NFC-e com produto e peça, quantidade e unitário; linha com origem 'venda' e o grupo_venda", async () => {
  const r = await emitir();
  assertEquals(r.status, 200);
  const [envio] = r.spedy.emissoes();
  assertEquals([r.spedy.emissoes().length, envio.caminho], [1, "/consumer-invoices"]);
  assertEquals(envio.corpo?.integrationId, await integrationIdProdutos("nfce", VENDA, 1));
  assertEquals(envio.corpo?.payments, [{ method: "pix", amount: 70.1 }]);
  assertEquals((envio.corpo?.items as Linha[]).map((i) => [i.description, i.quantity, i.unitAmount, i.totalAmount, "discountAmount" in i]), [
    ["Película 3D", 2, 20, 40, false], ["Conector", 1, 30.1, 30.1, false],
  ]);
  const n = r.tabelas.notas_fiscais[0];
  assertEquals([n.tipo, n.origem, n.origem_id, n.status, n.valor_total, n.referencia], ["nfce", "venda", VENDA, "processando", 70.1, `produtos-venda-${VENDA}-1`]);
  semSegredo(r.corpo, r.logs, n, r.tabelas.notas_fiscais_eventos);
});

Deno.test("mesmos itens na OS e na venda: o corpo enviado é o mesmo (só muda o integrationId)", async () => {
  const l = await loja5c();
  await criarHandler(l.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  const v = await emitir();
  const sem = (c: Linha | null) => ({ ...c, integrationId: "" });
  assertEquals(sem(v.spedy.emissoes()[0].corpo), sem(l.spedy.emissoes()[0].corpo));
});

Deno.test("desconto: rateado em centavos, bruto − desconto = pago, na nota e no pagamento", async () => {
  // 10,00 em 3 partes iguais, como o PDV grava (sem arredondar).
  const parte = { valor_desconto_manual: 10 / 3 };
  const r = await emitir({ vendas: [linhaVenda(parte), linhaPeca(parte), linhaVenda({ ...parte, quantidade: 1, total: 9.99, data: "2027-01-04T14:00:02Z" })] });
  assertEquals(r.status, 200);
  const c = r.spedy.emissoes()[0].corpo!;
  const itens = c.items as Linha[];
  assertEquals([somaCent(itens, "totalAmount"), somaCent(itens, "discountAmount"), c.payments], [8009, 1000, [{ method: "pix", amount: 70.09 }]]);
  assertEquals(itens.map((i) => i.discountAmount), [4.99, 3.75, 1.26]);
  assertEquals(r.tabelas.notas_fiscais[0].valor_total, 70.09);
});

Deno.test("pagamento: dinheiro, débito e crédito; duas formas somam o total; mesma forma duas vezes vira uma", async () => {
  const com = async (extra: Linha) => (await emitir({ vendas: [linhaVenda(extra), linhaPeca(extra)] })).spedy.emissoes()[0].corpo?.payments;
  assertEquals(await com({ forma_pagamento: "dinheiro" }), [{ method: "money", amount: 70.1 }]);
  assertEquals(await com({ forma_pagamento: "debito" }), [{ method: "debitCard", amount: 70.1 }]);
  assertEquals(await com({ forma_pagamento: "credito_parcelado" }), [{ method: "creditCard", amount: 70.1 }]);
  assertEquals(await com({ forma_pagamento: "dinheiro", segunda_forma_pagamento: "pix", valor_segunda_forma: 20.05 }), [
    { method: "money", amount: 50.05 }, { method: "pix", amount: 20.05 },
  ]);
  assertEquals(await com({ segunda_forma_pagamento: "pix", valor_segunda_forma: 20 }), [{ method: "pix", amount: 70.1 }]);
});

Deno.test("a linha auxiliar da 2ª forma não vira item", async () => {
  const f = { segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 20 };
  const r = await emitir({ vendas: [linhaVenda(f), linhaPeca(f), linhaVenda({ total: 11.4, forma_pagamento: "dinheiro", observacoes: "pagamento_duplo_secundario" })] });
  assertEquals([r.status, (r.spedy.emissoes()[0].corpo?.items as Linha[]).length, r.tabelas.notas_fiscais[0].valor_total], [200, 2, 70.1]);
});

Deno.test("bloqueios da venda: 422 com o motivo, nada enviado nem gravado", async () => {
  const casos: [string, Op, string[]][] = [
    ["a receber", { vendas: [linhaVenda({ forma_pagamento: "a_receber" })] }, ["venda_a_receber"]],
    ["a receber já recebida", { vendas: [linhaVenda({ forma_pagamento: "a_receber", recebido: true })] }, ["venda_a_receber"]],
    ["parcelada pela loja", { vendas: [1, 2].map((n) => linhaVenda({ forma_pagamento: "a_receber", parcela_numero: n, total_parcelas: 2 })) }, ["venda_a_receber"]],
    ["2ª forma a receber", { vendas: [linhaVenda({ segunda_forma_pagamento: "a_receber", valor_segunda_forma: 10 })] }, ["venda_a_receber"]],
    ["aparelho", { vendas: [linhaVenda({ tipo: "dispositivo", produto_id: null, dispositivo_id: OS, observacoes: "iPhone 13" }), linhaPeca()] }, ["aparelho"]],
    ["só aparelho", { vendas: [linhaVenda({ tipo: "dispositivo", produto_id: null, dispositivo_id: OS })] }, ["aparelho"]],
    ["troca", { vendas: [linhaVenda({ valor_troca: 5 })] }, ["venda_com_troca"]],
    ["forma personalizada", { vendas: [linhaVenda({ forma_pagamento: "outro", observacoes: "Película [forma:Vale]" })] }, ["pagamento_indefinido"]],
    ["2ª forma maior que o total", { vendas: [linhaVenda({ segunda_forma_pagamento: "dinheiro", valor_segunda_forma: 40 })] }, ["pagamento_indefinido"]],
    ["um item cancelado", { vendas: [linhaVenda(), linhaPeca({ cancelada: true })] }, ["venda_cancelada"]],
    ["CPF inválido", { cliente: { cpf: "111.111.111-11" } }, ["cliente_documento_invalido"]],
    ["CNPJ inválido", { cliente: clienteCnpj({ cnpj: "11.222.333/0001-80" }) }, ["cliente_documento_invalido"]],
    ["sem NCM", { produto: { ncm: null } }, ["item_sem_ncm"]],
    ["sem perfil", { produto: { perfil_tributario_id: null } }, ["item_sem_perfil"]],
    ["perfil pede ICMS-ST", { perfil: { csosn_cst: "202" } }, ["st_sem_valores"]],
    ["produto de outro usuário", { produto: { user_id: ADMIN } }, ["item_sem_cadastro"]],
    ["sem CSC", { segredo: { csc_token_cifrado: null } }, ["loja_sem_csc"]],
    ["CNPJ sem endereço", { cliente: clienteCnpj({ cep: null }) }, ["cliente_cnpj_sem_endereco"]],
  ];
  for (const [nome, op, codigos] of casos) {
    const r = await emitir(op);
    assertEquals([r.status, r.corpo.motivo, r.corpo.pendencias], [422, "pendencias", codigos], nome);
    assert(r.corpo.faltando!.every((f) => f && !/undefined|\bna OS\b(?!, )/.test(f)), nome);
    assertEquals([r.spedy.emissoes().length, r.tabelas.notas_fiscais.length], [0, 0], nome);
  }
});

Deno.test("modelo pelo documento do cliente: sem cliente e CPF = NFC-e; CNPJ (até na coluna do CPF) = NF-e; o navegador não escolhe", async () => {
  const sem = (v: Linha) => ({ ...v, cliente_id: null });
  for (const [op, tipo] of [
    [{ cliente: null, vendas: [sem(linhaVenda()), sem(linhaPeca())] }, "nfce"], [{}, "nfce"],
    [{ cliente: clienteCnpj() }, "nfe"], [{ cliente: clienteCnpj({ cnpj: null, cpf: CNPJ_CLIENTE }) }, "nfe"],
  ] as [Op, string][]) {
    const r = await emitir(op, { modelo: "nfe", tipo: "nfe", ambiente: "producao", valor: 1 });
    assertEquals([r.status, r.tabelas.notas_fiscais[0].tipo, r.tabelas.notas_fiscais[0].ambiente], [200, tipo, "homologacao"]);
  }
});

Deno.test("quem e qual venda: outra loja, filial, apagada, inexistente, clientes misturados, corpo com os dois ids e cliente ilegível", async () => {
  const st = async (op: Op, corpo: Linha = {}, token?: string) => {
    const l = await loja5c(op);
    const r = await pedir(l, corpo, token);
    assertEquals([l.spedy.emissoes().length, l.tabelas.notas_fiscais.length], [0, 0]);
    return r.status;
  };
  assertEquals(await st({ vendas: [linhaVenda({ user_id: ADMIN })] }), 404);
  assertEquals(await st({ vendas: [linhaVenda({ cancelada: true, deleted_at: "2027-01-04" })] }), 404);
  assertEquals(await st({ vendas: [] }), 404);
  assertEquals(await st({ vendas: [linhaVenda({ empresa_id: OS })] }), 409);
  assertEquals(await st({ vendas: [linhaVenda(), linhaPeca({ cliente_id: null })] }), 409);
  assertEquals(await st({}, { ordem_servico_id: OS }), 400);
  assertEquals(await st({}, { grupo_venda: "x" }), 400);
  assertEquals(await st({ foraDoAr: ["clientes"] }), 500);
  assertEquals(await st({ foraDoAr: ["vendas"] }), 500);
  assert([401, 403].includes(await st({}, {}, "token-funcionario")));
});

Deno.test("nota duplicada: segundo pedido e dois cliques juntos devolvem a mesma; a OS de outro id não interfere", async () => {
  const l = await loja5c();
  const [a, b] = await Promise.all([pedir(l), pedir(l)]);
  const c = await pedir(l);
  assertEquals([a.status, b.status, c.status, c.corpo.existente], [200, 200, 200, true]);
  assertEquals([l.spedy.emissoes().length, l.tabelas.notas_fiscais.length], [1, 1]);
  await criarHandler(l.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  assertEquals(l.tabelas.notas_fiscais.map((n) => n.origem), ["venda", "os"]);
});

Deno.test("falha da nota: recusada, sem resposta ou 500 não alteram a venda; dá para tentar de novo", async () => {
  let falhar: Response | null = new Response('{"message":"CSC invalido"}', { status: 400 });
  const l = await loja5c({ spedy: spedyFalsa({ falhar: (p) => (p.metodo === "POST" ? falhar : null) }) });
  const antes = structuredClone(l.tabelas.vendas);
  assertEquals([(await pedir(l)).status, l.tabelas.notas_fiscais[0].status], [502, "erro"]);
  falhar = null;
  assertEquals([(await pedir(l)).status, l.tabelas.notas_fiscais.map((n) => n.status)], [200, ["erro", "processando"]]);
  const incerto = await emitir({ spedy: spedyFalsa({ falhar: (p) => (p.metodo === "POST" ? new Response("", { status: 504 }) : null) }) });
  assertEquals([incerto.status, incerto.corpo.nota?.status], [202, "processando"]);
  assertEquals(l.tabelas.vendas, antes);
});

Deno.test("venda cancelada entre a leitura e o envio: nada é enviado e a nota fica com erro", async () => {
  const l = await loja5c();
  const db = l.deps.db;
  l.deps.db = {
    from: (t: string) => {
      const b = db.from(t);
      if (t !== "notas_fiscais") return b;
      const inserir = b.insert.bind(b);
      b.insert = (p: Linha) => (l.tabelas.vendas.forEach((v) => (v.cancelada = true)), inserir(p));
      return b;
    },
  };
  const r = await pedir(l);
  assertEquals([r.status, r.corpo.motivo, l.spedy.emissoes().length, l.tabelas.notas_fiscais[0].status], [409, "venda_cancelada", 0, "erro"]);
});

Deno.test("consultar e cancelar servem para a venda: autoriza com XML/PDF, cancela com motivo e depois emite outra", async () => {
  const spedy = spedyFalsa({ aoCancelar: { status: "canceled" } });
  const l = await loja5c({ spedy });
  await pedir(l);
  const id = l.tabelas.notas_fiscais[0].id;
  spedy.autorizar();
  const c = await (await criarConsultar(l.deps)(postJson("token-dono", { nota_id: id }))).json();
  assertEquals([c.nota.status, c.nota.numero, l.arquivos.size], ["autorizada", "41", 2]);
  const curto = await criarCancelar(l.deps)(postJson("token-dono", { nota_id: id, motivo: "curto", confirmarCancelamento: true }));
  assertEquals([curto.status, spedy.cancelamentos().length], [400, 0]);
  const k = await criarCancelar(l.deps)(postJson("token-dono", { nota_id: id, motivo: "Cliente desistiu da compra", confirmarCancelamento: true }));
  assertEquals([k.status, (await k.json()).cancelamento, l.tabelas.notas_fiscais[0].status], [200, "cancelada", "cancelada"]);
  assert(l.tabelas.vendas.every((v) => v.cancelada === false), "cancelar a nota não cancela a venda");
  assertEquals([(await pedir(l)).status, l.tabelas.notas_fiscais.map((n) => [n.status, n.tentativa])], [200, [["cancelada", 1], ["processando", 2]]]);
});

Deno.test("PRODUÇÃO: com tudo pronto sai uma nota real; sem confirmarNotaReal === true, nenhuma", async () => {
  const l = await lojaProdutosReal();
  for (const c of [{}, { confirmarNotaReal: "true" }, { confirmarNotaReal: 1 }]) {
    const r = await pedir(l, c);
    assertEquals([r.status, r.corpo.motivo, l.real.pedidos.length], [409, "confirmacao_nota_real", 0]);
  }
  const r = await pedir(l, { confirmarNotaReal: true });
  const n = l.tabelas.notas_fiscais[0];
  assertEquals([r.status, l.real.emissoes().map((e) => e.chave), l.sandbox.pedidos.length], [200, [CHAVE_REAL], 0]);
  assertEquals([n.origem, n.ambiente, n.ambiente_emissor], ["venda", "producao", "production"]);
  semSegredo(r.corpo, l.logs, n, l.tabelas.notas_fiscais_eventos);
});

Deno.test("PRODUÇÃO: cada camada faltando recusa a venda sozinha, sem linha gravada e sem envio", async () => {
  const casos: [string, OpProducao, number, string][] = [
    ["chave global desligada", { desligada: true }, 403, "fiscal_desligado"],
    ["loja não liberada", { statusDono: "nao_liberado" }, 403, ""],
    ["freio", { freio: true }, 503, "producao_desligada"],
    ["produção não liberada", { situacao: "nao_liberada" }, 409, "producao_nao_liberada"],
    ["falta nota de teste", { situacao: "aguardando_teste" }, 409, "producao_falta_teste"],
    ["produtos não liberado", { decisaoProdutos: "nao_decidida" }, 409, "produtos_producao_nao_liberada"],
    ["termos", { semAceite: true }, 409, "termos_pendentes"],
    ["sem empresa real", { empresa: null }, 409, "producao_sem_empresa"],
    ["certificado vencido", { empresa: { certificado_validade: "2027-01-03" } }, 409, "producao_certificado"],
    ["CNPJ mudou", { empresa: { cnpj: "11444777000161" } }, 409, "producao_cnpj_mudou"],
    ["limite do mês", { uso: { usadas: 50, limite: 50 } }, 429, "limite_notas"],
    ["sem CSC", { segredo: { csc_producao_token_cifrado: null } }, 422, "pendencias"],
    ["CSC não enviado", { segredo: { csc_producao_enviado_em: null } }, 409, "csc_nao_enviado"],
    ["sem numeração", { numeracao: { nfe: numeracaoGravada() } }, 422, "pendencias"],
    ["perfil não confirmado", { perfil: { validado_em: null } }, 422, "pendencias"],
  ];
  for (const [nome, op, status, motivo] of casos) {
    const l = await lojaProdutosReal(op);
    const r = await pedir(l, { confirmarNotaReal: true });
    assertEquals([r.status, r.corpo.motivo ?? ""], [status, motivo], nome);
    assertEquals([l.tabelas.notas_fiscais.length, l.real.emissoes().length, l.sandbox.pedidos.length], [0, 0, 0], nome);
  }
});

Deno.test("PRODUÇÃO: nota de TESTE ativa na mesma venda não passa por real nem duplica", async () => {
  const l = await lojaProdutosReal({ notas: [{ id: "t", user_id: DONO_LIBERADO, tipo: "nfce", origem: "venda", origem_id: VENDA, status: "autorizada", ambiente: "homologacao", tentativa: 1, spedy_id: "x" }] });
  const r = await pedir(l, { confirmarNotaReal: true });
  assertEquals([r.status, r.corpo.motivo, l.real.pedidos.length], [409, "nota_outro_ambiente", 0]);
  assert(/venda/.test(String(r.corpo.error)) && !/OS/.test(String(r.corpo.error)));
});
