// deno test supabase/functions/fiscal-produtos-emitir/
// Emissão da nota de produtos (NFC-e/NF-e) contra um sandbox da Spedy em memória
// (adaptador real, rede falsa). Nenhum dado real.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "../_shared/fiscal/acesso.ts";
import { integrationIdProdutos } from "../_shared/fiscal/produtos.ts";
import { MSG_PRODUTOS } from "../_shared/fiscal/produtosAcesso.ts";
import { ADMIN, CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { clienteCnpj, CNPJ_CLIENTE, CPF_CLIENTE, CSC_FALSO, itemEstoque, loja5c, OS, PERFIL, spedyFalsa } from "../_shared/testes/produtosFake.ts";
import { criarHandler } from "./emitirProdutos.ts";

type Op = Parameters<typeof loja5c>[0];
const pedir = (l: Awaited<ReturnType<typeof loja5c>>, corpo: Linha = {}, token = "token-dono") =>
  criarHandler(l.deps)(postJson(token, { ordem_servico_id: OS, ...corpo }));
async function emitir(op: Op = {}, corpo: Linha = {}) {
  const l = await loja5c(op);
  const r = await pedir(l, corpo);
  return { ...l, status: r.status, corpo: await r.json() as Linha & { nota?: Linha; faltando?: string[]; pendencias?: string[] } };
}
const segredos = [CSC_FALSO, CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, CPF_CLIENTE, "52998224725", CNPJ_CLIENTE, "11222333000181"];
const semSegredo = (...textos: unknown[]) => {
  const t = textos.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n");
  for (const s of segredos) assert(!t.includes(s), `vazou ${s.slice(0, 6)}...`);
};

Deno.test("cliente CPF -> NFC-e: corpo conforme a documentação, só peças/produtos, linha 'processando'", async () => {
  const r = await emitir();
  assertEquals(r.status, 200);
  const [envio] = r.spedy.emissoes();
  assertEquals([r.spedy.emissoes().length, envio.caminho, envio.chave], [1, "/consumer-invoices", CHAVE_EMPRESA_FALSA]);
  const imposto = { icms: { origin: 0, csosn: 102 }, pis: { cst: 49 }, cofins: { cst: 49 } };
  assertEquals(envio.corpo, {
    integrationId: await integrationIdProdutos("nfce", OS, 1),
    issue: true,
    sendEmailToCustomer: false,
    effectiveDate: "2027-01-04T15:00:00.000Z",
    operationNature: "Venda de mercadoria",
    isFinalCustomer: true,
    receiver: { name: "Cliente Falso Silva", federalTaxNumber: "52998224725" },
    payments: [{ method: "pix", amount: 70.1 }],
    items: [
      { code: "dddddddd-0000-4000-8000-0000000005c1", description: "Película 3D", ncm: "39199090", cfop: 5102, unit: "UN", quantity: 2, unitAmount: 20, unitTax: "UN", quantityTax: 2, unitTaxAmount: 20, totalAmount: 40, taxes: imposto },
      { code: "dddddddd-0000-4000-8000-0000000005c2", description: "Conector", ncm: "85177900", cest: "2105300", cfop: 5102, unit: "UN", quantity: 1, unitAmount: 30.1, unitTax: "UN", quantityTax: 1, unitTaxAmount: 30.1, totalAmount: 30.1, taxes: imposto },
    ],
  });
  const n = r.tabelas.notas_fiscais[0];
  assertEquals([n.tipo, n.origem, n.status, n.ambiente, n.valor_total, n.tentativa, n.ambiente_emissor], ["nfce", "os", "processando", "homologacao", 70.1, 1, "development"]);
  assertEquals((n.payload_enviado as Linha).receiver, { tipoDocumento: "cpf" });
  semSegredo(r.corpo, r.logs, n, r.tabelas.notas_fiscais_eventos);
});

Deno.test("sem cliente, e cliente sem documento válido -> NFC-e sem destinatário", async () => {
  for (const cliente of [null, { cpf: null }, { cpf: "111.111.111-11" }]) {
    const r = await emitir({ cliente });
    assertEquals([r.status, r.tabelas.notas_fiscais[0].tipo, "receiver" in r.spedy.emissoes()[0].corpo!], [200, "nfce", false]);
  }
});

Deno.test("cliente CNPJ -> NF-e com endereço, sem CSC e sem mexer no bloco da NFC-e", async () => {
  const r = await emitir({ cliente: clienteCnpj({ inscricao_estadual: "110.042.490.114" }), segredo: { csc_id: null, csc_token_cifrado: null } });
  assertEquals([r.status, r.tabelas.notas_fiscais[0].tipo], [200, "nfe"]);
  assertEquals(r.spedy.emissoes()[0].caminho, "/product-invoices");
  assertEquals(r.spedy.emissoes()[0].corpo?.receiver, {
    name: "Cliente Falso Silva",
    federalTaxNumber: "11222333000181",
    stateTaxNumber: "110042490114",
    address: { street: "Rua Falsa", number: "10", district: "Centro", postalCode: "13600000", city: { name: "Araras", state: "SP" }, additionalInformation: "Sala 2" },
  });
  assertEquals(r.spedy.pedidos.filter((p) => p.metodo === "PUT").length, 0);
  semSegredo(r.corpo, r.logs, r.tabelas.notas_fiscais, r.tabelas.notas_fiscais_eventos);
});

Deno.test("o modelo nunca vem do navegador", async () => {
  const r = await emitir({}, { modelo: "nfe", tipo: "nfe", ambiente: "producao" });
  assertEquals([r.status, r.spedy.emissoes()[0].caminho], [200, "/consumer-invoices"]);
});

Deno.test("item sem NCM, sem perfil, perfil não validado, inativo ou incompleto: 422, nada enviado nem gravado", async () => {
  const casos: [Op, string][] = [
    [{ produto: { ncm: null } }, "item_sem_ncm"],
    [{ produto: { unidade: "" } }, "item_sem_unidade"],
    [{ produto: { perfil_tributario_id: null } }, "item_sem_perfil"],
    [{ perfil: { validado_em: null } }, "item_sem_perfil"],
    [{ perfil: { ativo: false } }, "item_sem_perfil"],
    [{ perfil: { origem: null } }, "perfil_incompleto"],
    [{ perfil: { pis_cofins: null } }, "perfil_incompleto"],
    [{ perfil: { cfop: "6102" } }, "cfop_destino"],
    [{ perfil: { uf: "MG" } }, "perfil_incompativel"],
    [{ segredo: { csc_token_cifrado: null } }, "loja_sem_csc"],
    [{ config: { serie_nfce: null } }, "loja_sem_serie"],
    [{ os: { avarias: { produtos_utilizados: [itemEstoque()], dados_pagamento: { forma: "a_prazo" } } } }, "pagamento_indefinido"],
    [{ os: { avarias: { produtos_utilizados: [itemEstoque()], dados_pagamento: { forma: "pix", desconto: 5 } } } }, "os_com_desconto"],
    [{ os: { avarias: { servicos_realizados: [{ preco: 10 }], dados_pagamento: { forma: "pix" } } } }, "sem_itens"],
    [{ cliente: clienteCnpj({ cep: null }) }, "cliente_cnpj_sem_endereco"],
    // Produto de OUTRO usuário nunca serve de cadastro.
    [{ produto: { user_id: ADMIN } }, "item_sem_cadastro"],
  ];
  for (const [op, codigo] of casos) {
    const r = await emitir(op);
    assertEquals([r.status, r.corpo.motivo, r.corpo.pendencias], [422, "pendencias", [codigo]], codigo);
    assert(r.corpo.faltando!.length === 1);
    assertEquals([r.spedy.emissoes().length, r.tabelas.notas_fiscais.length], [0, 0], codigo);
  }
});

Deno.test("nota de entrada exigida: sem marca no cadastro bloqueia; XML importado do próprio usuário vale, cancelado ou de outro não", async () => {
  const com = async (importacao: Linha | null) => {
    const l = await loja5c({ config: { exigir_nota_entrada: true }, produto: { tem_nota_entrada: null }, itens: [itemEstoque()] });
    if (importacao) {
      l.tabelas.compras_xml_itens = [{ id: "x", produto_id: itemEstoque().id, importacao_id: "imp" }];
      l.tabelas.compras_xml_importadas = [{ id: "imp", user_id: DONO_LIBERADO, status: "concluida", ...importacao }];
    }
    return (await pedir(l)).status;
  };
  assertEquals([await com(null), await com({}), await com({ status: "cancelada" }), await com({ user_id: ADMIN })], [422, 200, 422, 422]);
});

Deno.test("PRODUÇÃO: recusa em português, sem chamar o emissor (dono e admin)", async () => {
  const r = await emitir({ config: { ambiente: "producao" } });
  assertEquals([r.status, r.corpo.motivo, r.corpo.error], [409, "producao_nao_liberada", MSG_PRODUTOS.producao]);
  assert(/em produção ainda não liberada/.test(String(r.corpo.error)));
  assertEquals([r.spedy.pedidos.length, r.tabelas.notas_fiscais.length, r.eventos()], [0, 0, ["producao_nao_liberada"]]);
  const l = await loja5c({ config: { ambiente: "producao", user_id: ADMIN } });
  assertEquals([(await pedir(l, {}, "token-admin")).status, l.spedy.pedidos.length], [409, 0]);
});

Deno.test("acesso: sem token, dono não liberado, funcionário e gerente não emitem; OS de outro usuário não é achada", async () => {
  const l = await loja5c();
  for (const [t, s] of [["nada", 401], ["token-lojista", 403], ["token-funcionario", 403], ["token-gerente", 403]] as const) assertEquals((await pedir(l, {}, t)).status, s, t);
  assertEquals((await pedir(l, { ordem_servico_id: "x" })).status, 400);
  assertEquals((await emitir({ os: { user_id: ADMIN } })).status, 404);
  assertEquals((await emitir({ os: { deleted_at: "2027-01-01" } })).status, 404);
  assertEquals((await emitir({ os: { empresa_id: "filial" } })).status, 409);
  assertEquals(l.spedy.pedidos.length, 0);
});

Deno.test("limite do mês: 429 no limite, 503 se não der para ler; termos não aceitos 409; nada vai ao emissor", async () => {
  const cheio = await emitir({ deps: { usoNotasMes: () => Promise.resolve({ usadas: 50, limite: 50 }) } });
  assertEquals([cheio.status, cheio.corpo.motivo, cheio.spedy.pedidos.length], [429, "limite_notas", 0]);
  const fora = await emitir({ deps: { usoNotasMes: () => Promise.reject(new Error("x")) } });
  assertEquals([fora.status, fora.corpo.motivo, fora.spedy.pedidos.length], [503, "limite_indisponivel", 0]);
  const l = await loja5c();
  l.tabelas.fiscal_aceites = [];
  const r = await pedir(l);
  assertEquals([r.status, (await r.json()).motivo, l.spedy.pedidos.length], [409, "termos_pendentes", 0]);
  const semLer = await emitir({ foraDoAr: ["fiscal_aceites"] });
  assertEquals([semLer.status, semLer.corpo.motivo, semLer.spedy.pedidos.length], [503, "termos_indisponivel", 0]);
});

Deno.test("loja não conectada ou certificado inválido/vencido/sem validade: 400", async () => {
  for (const config of [{ spedy_company_id: null }, { certificado_status: "vencido" }, { certificado_validade: "2027-01-03" }, { certificado_validade: null }]) {
    const r = await emitir({ config });
    assertEquals([r.status, r.corpo.faltando?.length, r.spedy.pedidos.length], [400, 1, 0]);
  }
});

Deno.test("erro de leitura em QUALQUER tabela usada: recusa, nunca envia", async () => {
  for (const t of ["fiscal_config", "fiscal_segredos", "ordens_servico", "clientes", "configuracoes_loja", "produtos", "pecas", "compras_xml_itens", "fiscal_perfis_tributarios", "notas_fiscais"]) {
    const r = await emitir({ foraDoAr: [t] });
    assert(r.status >= 500, `${t}: ${r.status}`);
    assertEquals(r.spedy.emissoes().length, 0, t);
  }
  const semCliente = await loja5c();
  semCliente.tabelas.clientes = [];
  assertEquals([(await pedir(semCliente)).status, semCliente.spedy.emissoes().length], [500, 0]);
});

Deno.test("duplo clique: duas chamadas simultâneas emitem UMA nota; a terceira devolve a existente", async () => {
  const l = await loja5c();
  const rs = await Promise.all([pedir(l), pedir(l), pedir(l)]);
  assertEquals(rs.map((r) => r.status), [200, 200, 200]);
  assertEquals([l.spedy.emissoes().length, l.tabelas.notas_fiscais.length], [1, 1]);
  const de_novo = await (await pedir(l)).json();
  assertEquals([de_novo.existente, de_novo.nota.id, l.spedy.emissoes().length], [true, l.tabelas.notas_fiscais[0].id, 1]);
});

Deno.test("documento do cliente trocado depois de emitir: não sai segunda nota de outro modelo", async () => {
  const l = await loja5c();
  await pedir(l);
  Object.assign(l.tabelas.clientes[0], clienteCnpj());
  const r = await (await pedir(l)).json();
  assertEquals([r.existente, r.nota.tipo, l.spedy.emissoes().length], [true, "nfce", 1]);
});

Deno.test("NFS-e ativa da mesma OS não atrapalha nem é tocada; as chaves de idempotência são diferentes", async () => {
  const nfse = { id: "n-nfse", user_id: DONO_LIBERADO, tipo: "nfse", origem: "os", origem_id: OS, status: "autorizada", tentativa: 1, spedy_id: "s1", ambiente: "homologacao" };
  const r = await emitir({ notas: [{ ...nfse }] });
  assertEquals([r.status, r.tabelas.notas_fiscais.length], [200, 2]);
  assertEquals(r.tabelas.notas_fiscais[0], nfse);
  const ids = [OS, await integrationIdProdutos("nfce", OS, 1), await integrationIdProdutos("nfe", OS, 1), await integrationIdProdutos("nfce", OS, 2)];
  assertEquals(new Set(ids).size, 4);
  assert(ids.every((i) => i.length === 36));
});

Deno.test("CSC: envia quando nunca foi enviado, quando o ID mudou ou sumiu no emissor; depois de enviado não repete", async () => {
  const puts = (s: ReturnType<typeof spedyFalsa>) => s.pedidos.filter((p) => p.metodo === "PUT");
  const r = await emitir();
  assertEquals(puts(r.spedy).length, 1);
  assertEquals(puts(r.spedy)[0].corpo, { consumerInvoice: { environmentType: "development", series: "1", nextNumber: 1, allowOfflineContingency: false, tokenId: "1", csc: CSC_FALSO } });
  assertEquals(r.tabelas.fiscal_segredos[0].csc_enviado_em, "2027-01-04T15:00:00.000Z");
  const pronto = (extra: Linha) => spedyFalsa({ settings: { consumerInvoice: { environmentType: "development", series: "1", nextNumber: 1, tokenId: "000001", csc: "guardado", ...extra } } });
  const enviado = { csc_enviado_em: "2027-01-01T00:00:00Z" };
  for (const [extra, esperado] of [[{}, 0], [{ tokenId: "2" }, 1], [{ csc: null }, 1], [{ environmentType: "simulation" }, 1]] as [Linha, number][]) {
    const s = pronto(extra);
    assertEquals((await emitir({ segredo: enviado, spedy: s })).status, 200);
    assertEquals(puts(s).length, esperado, JSON.stringify(extra));
  }
});

Deno.test("empresa em PRODUÇÃO no emissor: recusa sem alterar nada; nota devolvida fora da homologação nunca vale", async () => {
  for (const [bloco, cliente] of [["consumerInvoice", undefined], ["productInvoice", clienteCnpj()]] as const) {
    const spedy = spedyFalsa({ settings: { [bloco]: { environmentType: "production", series: "1", nextNumber: 90 } } });
    const r = await emitir({ spedy, cliente });
    assertEquals([r.status, r.corpo.motivo], [409, "ambiente_empresa"]);
    assertEquals([spedy.pedidos.filter((p) => p.metodo !== "GET").length, r.tabelas.notas_fiscais.length], [0, 0]);
  }
  const r = await emitir({ spedy: spedyFalsa({ ambienteDaNota: "production" }) });
  assertEquals([r.status, r.tabelas.notas_fiscais[0].status], [502, "erro"]);
});

Deno.test("falha da Spedy NUNCA grava autorizada: recusa = erro; queda/500 = em conferência; rejeição = rejeitada", async () => {
  const falha = (f: () => Response) => spedyFalsa({ falhar: (p) => (p.metodo === "POST" ? f() : null) });
  const eco = JSON.stringify({ errors: [{ message: `NCM inválido para ${CPF_CLIENTE} Cliente Falso Silva 52998224725` }] });
  const casos: [ReturnType<typeof spedyFalsa>, number, string][] = [
    [falha(() => new Response(eco, { status: 400 })), 502, "erro"],
    [falha(() => new Response(eco, { status: 401 })), 502, "erro"],
    [falha(() => new Response(eco, { status: 500 })), 202, "processando"],
    [falha(() => new Response("nada", { status: 200 })), 202, "processando"],
    [falha(() => { throw new TypeError("rede"); }), 202, "processando"],
    [spedyFalsa({ statusAoEmitir: "rejected" }), 200, "rejeitada"],
    [spedyFalsa({ statusAoEmitir: "authorized" }), 200, "processando"], // só a consulta marca autorizada
  ];
  for (const [spedy, status, gravado] of casos) {
    const r = await emitir({ spedy });
    assertEquals([r.status, r.tabelas.notas_fiscais[0].status], [status, gravado]);
    semSegredo(r.corpo, r.logs, r.tabelas.notas_fiscais, r.tabelas.notas_fiscais_eventos);
    assert(!JSON.stringify(r.tabelas.notas_fiscais_eventos).includes("Cliente Falso Silva"));
  }
  const ncm = await emitir({ spedy: falha(() => new Response(eco, { status: 400 })) });
  assert(/NCM/.test(String(ncm.corpo.error)));
});

Deno.test("falha ao preparar a empresa no emissor: 502, nenhuma nota gravada", async () => {
  const r = await emitir({ spedy: spedyFalsa({ falhar: (p) => (p.metodo === "PUT" ? new Response(`csc ${CSC_FALSO}`, { status: 400 }) : null) }) });
  assertEquals([r.status, r.corpo.motivo, r.tabelas.notas_fiscais.length], [502, "configurar_emissor", 0]);
  semSegredo(r.corpo, r.logs, r.tabelas.notas_fiscais_eventos);
});

Deno.test("tentar de novo: rejeitada do mesmo modelo usa a MESMA chave; cancelada e denegada usam chave nova", async () => {
  for (const [statusRemoto, mesma] of [["rejected", true], ["canceled", false], ["denied", false]] as const) {
    const l = await loja5c({ spedy: spedyFalsa({ statusAoEmitir: "rejected" }) });
    await pedir(l);
    l.spedy.notas[0].status = statusRemoto;
    await pedir(l);
    const [a, b] = l.spedy.emissoes().map((p) => p.corpo?.integrationId);
    assertEquals([l.spedy.emissoes().length, a === b], [2, mesma], statusRemoto);
    assertEquals(l.tabelas.notas_fiscais.map((n) => n.tentativa), [1, 2]);
  }
});

Deno.test("tentativa anterior que o emissor AUTORIZOU: não reenvia, reativa a linha", async () => {
  // Envio sem resposta, mas a nota chegou; a linha virou "erro" sem spedy_id.
  const l = await loja5c({ spedy: spedyFalsa({ statusAoEmitir: "rejected" }) });
  await pedir(l);
  l.spedy.autorizar();
  Object.assign(l.tabelas.notas_fiscais[0], { status: "erro", spedy_id: null });
  // O cliente ganhou CNPJ nesse meio-tempo: procura no modelo em que foi enviada.
  Object.assign(l.tabelas.clientes[0], clienteCnpj());
  const r = await (await pedir(l)).json();
  assertEquals([r.existente, r.nota.status, r.nota.tipo, l.spedy.emissoes().length], [true, "processando", "nfce", 1]);
  assertEquals(l.tabelas.notas_fiscais[0].spedy_id, l.spedy.notas[0].id);
});

Deno.test("sem conseguir conferir a tentativa anterior: 502, não reenvia", async () => {
  const l = await loja5c({ spedy: spedyFalsa({ statusAoEmitir: "rejected", falhar: (p) => (p.metodo === "GET" && p.caminho.startsWith("/consumer-invoices/") ? new Response("", { status: 500 }) : null) }) });
  await pedir(l);
  assertEquals([(await pedir(l)).status, l.spedy.emissoes().length], [502, 1]);
});

Deno.test("a partir de 01/03/2027 PIS/COFINS saem do corpo (SPD008); origem e CSOSN continuam", async () => {
  const r = await emitir({ deps: { hoje: () => "2027-03-01" } });
  const itens = r.spedy.emissoes()[0].corpo?.items as Linha[];
  assertEquals(itens[0].taxes, { icms: { origin: 0, csosn: 102 } });
});

Deno.test("peça separada do serviço: usa a peça de origem ou os dados da linha", async () => {
  const separada = { id: "avulso-1", nome: "Tela", tipo: "peca", quantidade: 1, preco_total: 180, avulso: true, separado_da_linha: "s1" };
  const linha = await emitir({ itens: [{ ...separada, fiscal: { ncm: "85177900", unidade: "UN", perfil_tributario_id: PERFIL, tem_nota_entrada: true } }] });
  assertEquals([linha.status, (linha.spedy.emissoes()[0].corpo?.items as Linha[])[0].code], [200, "avulso-1"]);
  const sem = await emitir({ itens: [separada] });
  assertEquals([sem.status, sem.corpo.pendencias], [422, ["peca_separada_sem_dados"]]);
});

Deno.test("CSC falso não aparece em NADA gravado, respondido ou logado (só no PUT ao emissor)", async () => {
  const r = await emitir();
  semSegredo(r.corpo, r.logs, r.tabelas.notas_fiscais, r.tabelas.notas_fiscais_eventos, r.tabelas.fiscal_segredos, r.tabelas.fiscal_config);
  const com = r.spedy.pedidos.filter((p) => JSON.stringify(p).includes(CSC_FALSO));
  assertEquals(com.map((p) => p.metodo), ["PUT"]);
});

// Fase 6: perfil da loja, crédito (101) e ICMS-ST (201/202).
const DA_LOJA: Linha = { user_id: DONO_LIBERADO, validado_em: null, confirmado_em: "2027-01-03T10:00:00Z", regime_tributario: null, uf: null };
const impostoIcms = (l: { spedy: ReturnType<typeof spedyFalsa> }, i = 0) =>
  ((l.spedy.emissoes()[0].corpo!.items as Linha[])[i].taxes as Linha).icms as Linha;

Deno.test("fase 6: perfil da loja confirmado e completo emite; o corpo do 102 é o mesmo do modelo validado", async () => {
  const [loja, modelo] = [await emitir({ perfil: DA_LOJA }), await emitir()];
  assertEquals([loja.status, modelo.status], [200, 200]);
  assertEquals(loja.spedy.emissoes()[0].corpo, modelo.spedy.emissoes()[0].corpo);
  assertEquals(impostoIcms(loja), { origin: 0, csosn: 102 });
});

Deno.test("fase 6: perfil de OUTRA loja, pendente, desativado ou incompleto: 422 com o que falta, nada enviado", async () => {
  const casos: [Linha, string, string][] = [
    [{ user_id: ADMIN }, "item_sem_perfil", "Perfis fiscais"],
    [{ user_id: ADMIN, validado_em: "2027-01-02" }, "item_sem_perfil", "Perfis fiscais"],
    [{ ativo: false }, "item_sem_perfil", "Perfis fiscais"],
    [{ confirmado_em: null }, "perfil_incompleto", "confirmação com o contador"],
    [{ origem: null, pis_cofins: null }, "perfil_incompleto", "origem, PIS/COFINS"],
    [{ csosn_cst: "101" }, "perfil_incompleto", "alíquota de crédito"],
    [{ csosn_cst: "900" }, "perfil_incompleto", "ainda não sai na nota"],
  ];
  for (const [extra, codigo, texto] of casos) {
    const r = await emitir({ perfil: { ...DA_LOJA, ...extra } });
    assertEquals([r.status, r.corpo.pendencias, r.spedy.emissoes().length, r.tabelas.notas_fiscais.length], [422, [codigo], 0, 0], JSON.stringify(extra));
    assert(r.corpo.faltando![0].includes(texto), r.corpo.faltando![0]);
  }
});

Deno.test("fase 6: 101 envia snCreditRate e snCreditAmount por item (R$ 100,00 a 1,25% = R$ 1,25)", async () => {
  const r = await emitir({
    cliente: clienteCnpj({ inscricao_estadual: "110042490114" }),
    perfil: { ...DA_LOJA, csosn_cst: "101", aliquota_credito_sn: 1.25 },
    itens: [itemEstoque({ preco_unitario: 50, preco_total: 100 })],
  });
  assertEquals([r.status, impostoIcms(r)], [200, { origin: 0, csosn: 101, snCreditRate: 1.25, snCreditAmount: 1.25 }]);
});

Deno.test("fase 6: 102 e 500 não levam crédito nem ST, mesmo com valores esquecidos no perfil e na linha", async () => {
  for (const [cfop, csosn_cst] of [["5102", "102"], ["5405", "500"]]) {
    const r = await emitir({ perfil: { ...DA_LOJA, cfop, csosn_cst, aliquota_credito_sn: 1.25 }, itens: [itemEstoque({ icms_st: { modalidade: 4, base: 40, aliquota: 10, valor: 4 } })] });
    assertEquals([r.status, impostoIcms(r)], [200, { origin: 0, csosn: Number(csosn_cst) }]);
  }
});

Deno.test("fase 6: 202 com CFOP 6403 sem os valores da ST bloqueia; com eles, monta o ICMS-ST informado", async () => {
  const op = (icms_st?: Linha, extra: Linha = {}): Op => ({
    cliente: clienteCnpj({ estado: "MG", inscricao_estadual: "0623079040081" }),
    perfil: { ...DA_LOJA, cfop: "6403", csosn_cst: "202", ...extra },
    itens: [itemEstoque(icms_st ? { icms_st } : {})],
  });
  const st = { modalidade: 4, base: 60, aliquota: 18, valor: 10.8 };
  const sem = await emitir(op());
  assertEquals([sem.status, sem.corpo.pendencias, sem.spedy.emissoes().length], [422, ["st_sem_valores"], 0]);
  assert(sem.corpo.faltando![0].includes("base, alíquota e valor"));
  const maior = await emitir(op({ ...st, valor: 10.86 }));
  assertEquals([maior.status, maior.corpo.pendencias, maior.spedy.emissoes().length], [422, ["st_divergente"], 0]);
  assert(maior.corpo.faltando![0].includes("maior que base x alíquota (confira com seu contador)"));
  // Já descontado o ICMS próprio: menor que base × alíquota, vai como informado.
  const menor = await emitir(op({ ...st, valor: 6 }));
  assertEquals([menor.status, impostoIcms(menor).stAmount], [200, 6]);
  const com = await emitir(op(st));
  assertEquals([com.status, com.spedy.emissoes()[0].caminho], [200, "/product-invoices"]);
  assertEquals(impostoIcms(com), { origin: 0, csosn: 202, baseTaxStModality: 4, baseTaxSt: 60, stRate: 18, stAmount: 10.8 });
  const c201 = await emitir(op(st, { csosn_cst: "201", aliquota_credito_sn: 2.5 }));
  assertEquals(impostoIcms(c201), { origin: 0, csosn: 201, baseTaxStModality: 4, baseTaxSt: 60, stRate: 18, stAmount: 10.8, snCreditRate: 2.5, snCreditAmount: 1 });
});

Deno.test("fase 6: produção continua recusada com perfil da loja pronto", async () => {
  const r = await emitir({ perfil: DA_LOJA, config: { ambiente: "producao" } });
  assertEquals([r.status, r.corpo.motivo, r.spedy.pedidos.length], [409, "producao_nao_liberada", 0]);
});
