// Fiscal 8: nota de produtos em PRODUÇÃO. A "Spedy de produção" é um objeto em memória
// (adaptador real, rede falsa): nenhuma chamada sai daqui.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "../_shared/fiscal/acesso.ts";
import { ADMIN, CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, DONO_LIBERADO, postJson, TITULAR_ID_FALSO } from "../_shared/testes/fiscalFake.ts";
import { CHAVE_REAL, CHAVE_TITULAR_PROD, TITULAR_PROD } from "../_shared/testes/producaoFake.ts";
import { blocosProducao, CSC_REAL, lojaProdutosReal, numeracaoGravada, type OpProducao, spedyReal } from "../_shared/testes/produtosProducaoFake.ts";
import { clienteCnpj, CNPJ_CLIENTE, CPF_CLIENTE, OS, spedyFalsa } from "../_shared/testes/produtosFake.ts";
import { MARCADOR_TITULAR } from "../_shared/fiscal/acesso.ts";
import { criarHandler } from "./emitirProdutos.ts";

type Loja = Awaited<ReturnType<typeof lojaProdutosReal>>;
const pedir = async (l: Loja, corpo: Linha = { confirmarNotaReal: true }, token = "token-dono") => {
  const r = await criarHandler(l.deps)(postJson(token, { ordem_servico_id: OS, ...corpo }));
  return { status: r.status, corpo: await r.json() as Linha & { nota?: Linha; pendencias?: string[] } };
};
async function emitir(op: OpProducao = {}, corpo?: Linha) {
  const l = await lojaProdutosReal(op);
  return { ...l, ...await pedir(l, corpo) };
}
const segredos = [CSC_REAL, CHAVE_REAL, CHAVE_TITULAR_PROD, CHAVE_EMPRESA_FALSA, CHAVE_TITULAR_FALSA, CPF_CLIENTE, "52998224725", CNPJ_CLIENTE, "11222333000181"];
const semSegredo = (...textos: unknown[]) => {
  const t = JSON.stringify(textos);
  for (const s of segredos) assert(!t.includes(s), `vazou ${s.slice(0, 6)}...`);
};

Deno.test("todas as camadas prontas: NFC-e e NF-e reais saem uma vez, com a empresa real, sem alterar nada na configuração do emissor", async () => {
  for (const [cliente, tipo, rota] of [[undefined, "nfce", "/consumer-invoices"], [clienteCnpj(), "nfe", "/product-invoices"]] as const) {
    const r = await emitir({ cliente });
    assertEquals(r.status, 200);
    assertEquals(r.real.emissoes().map((e) => [e.caminho, e.chave]), [[rota, CHAVE_REAL]]);
    assertEquals([r.real.pedidos.filter((p) => p.metodo === "PUT").length, r.sandbox.pedidos.length], [0, 0]);
    const n = r.tabelas.notas_fiscais[0];
    assertEquals([n.tipo, n.status, n.ambiente, n.ambiente_emissor], [tipo, "processando", "producao", "production"]);
    semSegredo(r.corpo, r.logs, n, r.tabelas.notas_fiscais_eventos);
  }
});

Deno.test("cada camada faltando recusa sozinha, sem linha gravada e sem envio", async () => {
  const casos: [string, OpProducao, number, string][] = [
    ["chave global desligada", { desligada: true }, 403, "fiscal_desligado"],
    ["fiscal não liberado para a loja", { statusDono: "nao_liberado" }, 403, ""],
    ["freio", { freio: true }, 503, "producao_desligada"],
    ["produção não decidida", { situacao: "nao_liberada" }, 409, "producao_nao_liberada"],
    ["produção bloqueada", { situacao: "bloqueada" }, 409, "producao_nao_liberada"],
    ["falta nota de teste", { situacao: "aguardando_teste" }, 409, "producao_falta_teste"],
    ["produtos não decidido", { decisaoProdutos: "nao_decidida" }, 409, "produtos_producao_nao_liberada"],
    ["produtos bloqueado", { decisaoProdutos: "bloqueada" }, 409, "produtos_producao_nao_liberada"],
    ["produtos com valor estranho", { decisaoProdutos: "sim" }, 409, "produtos_producao_nao_liberada"],
    ["leitura da liberação falhou", { decisaoProdutos: new Error("x") }, 503, "producao_indisponivel"],
    ["termos não aceitos", { semAceite: true }, 409, "termos_pendentes"],
    ["sem empresa real", { empresa: null }, 409, "producao_sem_empresa"],
    ["certificado vencido", { empresa: { certificado_validade: "2027-01-03" } }, 409, "producao_certificado"],
    ["CNPJ mudou", { empresa: { cnpj: "11444777000161" } }, 409, "producao_cnpj_mudou"],
    ["limite do mês", { uso: { usadas: 50, limite: 50 } }, 429, "limite_notas"],
    ["limite ilegível", { uso: new Error("x") }, 503, "limite_indisponivel"],
    ["sem CSC de produção", { segredo: { csc_producao_token_cifrado: null } }, 422, "pendencias"],
    ["CSC não enviado", { segredo: { csc_producao_enviado_em: null } }, 409, "csc_nao_enviado"],
    ["sem numeração", { numeracao: { nfe: numeracaoGravada() } }, 422, "pendencias"],
    ["numeração de outra empresa", { numeracao: { nfce: numeracaoGravada({ empresa: "outra" }) } }, 422, "pendencias"],
    ["numeração em andamento", { numeracao: { nfce: numeracaoGravada({ token: "t", tentativa_ate: "2027-01-04T15:01:00.000Z" }) } }, 409, "numeracao_em_andamento"],
    ["perfil não confirmado", { perfil: { validado_em: null } }, 422, "pendencias"],
    ["bloco em homologação no emissor", { real: spedyReal({ settings: { consumerInvoice: { ...blocosProducao().consumerInvoice, environmentType: "development" } } }) }, 409, "ambiente_empresa"],
    ["CSC do emissor é outro", { real: spedyReal({ settings: { consumerInvoice: { ...blocosProducao().consumerInvoice, tokenId: "000009" } } }) }, 409, "ambiente_empresa"],
  ];
  for (const [nome, op, status, motivo] of casos) {
    const r = await emitir(op);
    assertEquals([r.status, r.corpo.motivo ?? ""], [status, motivo], nome);
    assert(typeof r.corpo.error === "string" && r.corpo.error.length > 10, nome);
    assertEquals([r.tabelas.notas_fiscais.length, r.real.emissoes().length, r.sandbox.pedidos.length], [0, 0, 0], nome);
    semSegredo(r.corpo, r.logs, r.tabelas.notas_fiscais_eventos);
  }
});

Deno.test("sem confirmarNotaReal === true: recusa (inclusive 'true' em texto e 1)", async () => {
  for (const c of [{}, { confirmarNotaReal: "true" }, { confirmarNotaReal: 1 }, { confirmarNotaReal: false }]) {
    const r = await emitir({}, c);
    assertEquals([r.status, r.corpo.motivo, r.real.pedidos.length, r.tabelas.notas_fiscais.length], [409, "confirmacao_nota_real", 0, 0]);
  }
});

Deno.test("titular (admin): também precisa da liberação de produtos e para com o freio", async () => {
  const doAdmin = async (op: OpProducao) => {
    const l = await lojaProdutosReal({
      ...op,
      numeracao: { nfce: numeracaoGravada({ empresa: TITULAR_PROD }) },
      real: spedyFalsa({ settings: blocosProducao(), producao: { chaveTitular: CHAVE_TITULAR_PROD, chaveEmpresa: CHAVE_TITULAR_PROD } }),
      config: { user_id: ADMIN, spedy_company_id: TITULAR_PROD, certificado_validade: "2027-06-01", certificado_status: "valido" },
      segredo: { api_key_cifrada: MARCADOR_TITULAR },
      os: { user_id: ADMIN },
      deps: { titularId: () => TITULAR_ID_FALSO },
    });
    for (const t of ["produtos", "pecas", "clientes", "configuracoes_loja"]) l.tabelas[t].forEach((x) => (x.user_id = ADMIN));
    return { ...l, ...await pedir(l, { confirmarNotaReal: true }, "token-admin") };
  };
  const semLiberar = await doAdmin({ decisaoProdutos: "nao_decidida" });
  assertEquals([semLiberar.status, semLiberar.corpo.motivo, semLiberar.real.pedidos.length], [409, "produtos_producao_nao_liberada", 0]);
  const liberado = await doAdmin({});
  assertEquals([liberado.status, liberado.real.emissoes().map((e) => e.chave), liberado.sandbox.pedidos.length], [200, [CHAVE_TITULAR_PROD], 0]);
  const freio = await doAdmin({ freio: true });
  assertEquals([freio.status, freio.corpo.motivo, freio.real.pedidos.length], [503, "producao_desligada", 0]);
});

Deno.test("envio incerto: fica 'processando', nunca reenvia; o segundo clique confere e não cria outra", async () => {
  const l = await lojaProdutosReal({ real: spedyReal({ falhar: (p) => (p.metodo === "POST" ? new Response("", { status: 504 }) : null) }) });
  const r = await pedir(l);
  assertEquals([r.status, r.corpo.nota?.status, r.corpo.nota?.incerto], [202, "processando", true]);
  const r2 = await pedir(l);
  assertEquals([r2.status, r2.corpo.existente], [200, true]);
  assertEquals([l.real.emissoes().length, l.tabelas.notas_fiscais.length], [1, 1]);
});

Deno.test("dois cliques juntos: uma nota só", async () => {
  const l = await lojaProdutosReal();
  await Promise.all([pedir(l), pedir(l)]);
  assertEquals([l.real.emissoes().length, l.tabelas.notas_fiscais.length], [1, 1]);
});

Deno.test("rejeição: 'rejeitada' com motivo em português; corrigir e emitir de novo usa a mesma chave no emissor", async () => {
  const l = await lojaProdutosReal();
  await pedir(l);
  const { criarHandler: consultar } = await import("../fiscal-produtos-consultar/consultarProdutos.ts");
  Object.assign(l.real.notas[0], { status: "rejected", processingDetail: { code: "464", message: "Rejeicao: Codigo de Hash no QR-Code difere do calculado" } });
  const n = l.tabelas.notas_fiscais[0];
  const c = await (await consultar(l.deps)(postJson("token-dono", { nota_id: n.id }))).json();
  assertEquals(c.nota.status, "rejeitada");
  assert(/CSC/.test(c.nota.motivo_erro) && !/Rejeicao/.test(c.nota.motivo_erro), c.nota.motivo_erro);
  const r = await pedir(l);
  assertEquals([r.status, l.tabelas.notas_fiscais.map((x) => x.status), l.real.notas.length], [200, ["rejeitada", "processando"], 1]);
  const [a, b] = l.real.emissoes();
  assertEquals(a.corpo?.integrationId, b.corpo?.integrationId);
});

Deno.test("nota de TESTE ativa na mesma OS: não é devolvida como real nem duplica", async () => {
  const r = await emitir({ notas: [{ id: "t", user_id: DONO_LIBERADO, tipo: "nfce", origem: "os", origem_id: OS, status: "autorizada", ambiente: "homologacao", tentativa: 1, spedy_id: "x" }] });
  assertEquals([r.status, r.corpo.motivo, r.real.pedidos.length], [409, "nota_outro_ambiente", 0]);
});

Deno.test("numeração aberta entre a conferência e a gravação: a nota não é enviada", async () => {
  const l = await lojaProdutosReal();
  const db = l.deps.db;
  l.deps.db = {
    from: (t: string) => {
      const b = db.from(t);
      if (t !== "notas_fiscais") return b;
      const inserir = b.insert.bind(b);
      b.insert = (p: Linha) => (Object.assign(l.numeracao().nfce, { token: "outro", tentativa_ate: "2027-01-04T15:04:00.000Z" }), inserir(p));
      return b;
    },
  };
  const r = await pedir(l);
  assertEquals([r.status, r.corpo.motivo, l.real.emissoes().length, l.tabelas.notas_fiscais[0].status], [409, "numeracao_em_andamento", 0, "erro"]);
});
