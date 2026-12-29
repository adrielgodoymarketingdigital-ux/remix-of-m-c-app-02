// Numeração de produção (Fiscal 8), contra uma Spedy de produção em memória.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "../_shared/fiscal/acesso.ts";
import { DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { EMPRESA_REAL } from "../_shared/testes/producaoFake.ts";
import { blocosProducao, CSC_REAL, CSC_REAL_ID, lojaProdutosReal, type OpProducao, spedyReal } from "../_shared/testes/produtosProducaoFake.ts";
import { criarHandler } from "./gravarNumeracao.ts";

const DEV = { environmentType: "development", series: "1", nextNumber: 1 };
const novaNoEmissor = (falhar?: Parameters<typeof spedyReal>[0]) => spedyReal({ settings: { consumerInvoice: DEV, productInvoice: { ...DEV, danfePrintLayout: "portrait" } }, ...falhar });
const CORPO = { modelo: "nfce", serie: "002", proximo_numero: "101", confirmar: true };
async function gravar(op: OpProducao = {}, corpo: Linha = {}, token = "token-dono") {
  const l = await lojaProdutosReal({ numeracao: {}, real: novaNoEmissor(), segredo: { csc_producao_enviado_em: null }, ...op });
  const texto = await (await criarHandler(l.deps)(postJson(token, { ...CORPO, ...corpo }))).text();
  assert(![texto, ...l.logs, JSON.stringify(l.tabelas)].join().includes(CSC_REAL), "CSC vazou");
  return { ...l, corpo: JSON.parse(texto) };
}

Deno.test("NFC-e: grava série, número, produção e CSC de uma vez, relê e marca; só o bloco dela", async () => {
  const r = await gravar();
  assertEquals(r.corpo, { gravada: true, modelo: "nfce", serie: "2", proximo_numero: 101 });
  assertEquals(r.real.pedidos.map((p) => `${p.metodo} ${p.caminho}`), ["GET", "PUT", "GET"].map((m) => `${m} /companies/${EMPRESA_REAL}/settings`));
  assertEquals(r.real.pedidos[1].corpo, { consumerInvoice: { environmentType: "production", series: "2", nextNumber: 101, tokenId: CSC_REAL_ID, csc: CSC_REAL } });
  const n = r.numeracao().nfce;
  assertEquals([n.serie, n.proximo, !!n.gravada_em, n.tentativa_ate, !!r.tabelas.fiscal_segredos[0].csc_producao_enviado_em], ["2", 101, true, null, true]);
  assertEquals(r.sandbox.pedidos.length, 0);
});

Deno.test("NF-e: não precisa de CSC e mantém o resto do bloco", async () => {
  const r = await gravar({ segredo: { csc_producao_token_cifrado: null } }, { modelo: "nfe" });
  assertEquals([r.corpo.gravada, r.real.settings.productInvoice], [true, { environmentType: "production", series: "2", nextNumber: 101, danfePrintLayout: "portrait" }]);
});

Deno.test("uma única vez; número menor, nota em processamento, sem CSC e outra em andamento recusam", async () => {
  const gravada = await lojaProdutosReal();
  const r = await (await criarHandler(gravada.deps)(postJson("token-dono", CORPO))).json();
  assertEquals([r.motivo, gravada.real.pedidos.length], ["ja_gravada", 0]);
  const casos: [OpProducao, string][] = [
    [{ real: spedyReal({ settings: { consumerInvoice: { ...blocosProducao().consumerInvoice, series: "2", nextNumber: 500 } } }) }, "numero_menor"],
    [{ notas: [{ id: "p", user_id: DONO_LIBERADO, tipo: "nfce", ambiente: "producao", status: "processando", origem_id: "outra" }] }, "nota_processando"],
    [{ segredo: { csc_producao_token_cifrado: null } }, "sem_csc"],
    [{ numeracao: { nfce: { empresa: EMPRESA_REAL, token: "x", tentativa_ate: "2027-01-04T15:03:00.000Z" } } }, "em_andamento"],
  ];
  for (const [op, motivo] of casos) {
    const x = await gravar(op);
    assertEquals([x.corpo.motivo, x.real.pedidos.filter((p) => p.metodo === "PUT").length, x.numeracao().nfce?.gravada_em ?? null], [motivo, 0, null], motivo);
  }
});

Deno.test("resposta incerta: não marca como gravada e a trava segue até vencer; recusa clara libera a trava", async () => {
  const incerto = await gravar({ real: novaNoEmissor({ falhar: (p) => { if (p.metodo === "PUT") throw new TypeError("rede"); return null; } }) });
  assertEquals([incerto.corpo.motivo, incerto.numeracao().nfce.gravada_em ?? null, !!incerto.numeracao().nfce.tentativa_ate], ["emissor", null, true]);
  const recusa = await gravar({ real: novaNoEmissor({ falhar: (p) => (p.metodo === "PUT" ? new Response("{}", { status: 400 }) : null) }) });
  assertEquals([recusa.corpo.motivo, recusa.numeracao().nfce.gravada_em ?? null, recusa.numeracao().nfce.tentativa_ate], ["emissor", null, null]);
});

Deno.test("entrada inválida, sem confirmar, homologação, não liberada e quem não é o dono: nada chega ao emissor", async () => {
  for (const c of [{ modelo: "nfse" }, { serie: "0" }, { serie: "1000" }, { serie: "1a" }, { proximo_numero: "0" }, { proximo_numero: 5 }, { proximo_numero: "" }]) {
    const r = await gravar({}, c);
    assertEquals([typeof r.corpo.error, r.real.pedidos.length], ["string", 0]);
  }
  assertEquals((await gravar({}, { confirmar: "sim" })).corpo.motivo, "confirmar");
  assertEquals((await gravar({ config: { ambiente: "homologacao" } })).corpo.motivo, "so_producao");
  assertEquals((await gravar({ decisaoProdutos: "nao_decidida" })).corpo.motivo, "produtos_producao_nao_liberada");
  for (const t of ["token-lojista", "token-funcionario", "token-gerente", "nada"]) assertEquals((await gravar({}, {}, t)).real.pedidos.length, 0, t);
});
