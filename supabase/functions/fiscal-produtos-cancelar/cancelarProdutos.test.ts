// Cancelamento da nota de produtos (Fiscal 8), em homologação e em produção, contra a
// Spedy em memória. Nada sai daqui.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { Linha } from "../_shared/fiscal/acesso.ts";
import { copiasFake } from "../_shared/testes/copiasFake.ts";
import { ADMIN, DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { CHAVE_REAL } from "../_shared/testes/producaoFake.ts";
import { AGORA, lojaProdutosReal, type OpProducao, spedyReal } from "../_shared/testes/produtosProducaoFake.ts";
import { clienteCnpj, loja5c, OS, spedyFalsa } from "../_shared/testes/produtosFake.ts";
import { criarHandler as consultarHandler } from "../fiscal-produtos-consultar/consultarProdutos.ts";
import { criarHandler as emitirHandler } from "../fiscal-produtos-emitir/emitirProdutos.ts";
import { criarHandler } from "./cancelarProdutos.ts";

const MOTIVO = "Cliente Falso Silva desistiu da compra do acessório";
type Spedy = ReturnType<typeof spedyFalsa>;
type Loja = Awaited<ReturnType<typeof loja5c>>;
const pos = async (h: (r: Request) => Promise<Response>, corpo: Linha, token = "token-dono") => {
  const r = await h(postJson(token, corpo));
  return { status: r.status, corpo: await r.json() as Linha & { nota?: Linha } };
};
const nota = (l: Loja) => l.tabelas.notas_fiscais[0];
const cancelar = (l: Loja, extra: Linha = {}, token?: string) =>
  pos(criarHandler(l.deps), { nota_id: nota(l).id, motivo: MOTIVO, confirmarCancelamento: true, ...extra }, token);
const consultar = (l: Loja) => pos(consultarHandler(l.deps), { nota_id: nota(l).id });
const emitir = (l: Loja) => pos(emitirHandler(l.deps), { ordem_servico_id: OS, confirmarNotaReal: true });

/** Loja com uma nota de produtos já autorizada. */
async function autorizada(real: boolean, op: OpProducao & { emissor?: Parameters<typeof spedyReal>[0] } = {}): Promise<{ l: Loja; s: Spedy }> {
  const { emissor, ...resto } = op;
  let l: Loja, s: Spedy;
  if (real) {
    const x = await lojaProdutosReal({ ...resto, real: spedyReal(emissor) });
    [l, s] = [x, x.real];
  } else {
    l = await loja5c({ ...resto, spedy: spedyFalsa(emissor) });
    s = l.spedy;
  }
  await emitir(l);
  s.autorizar();
  await consultar(l);
  assertEquals(nota(l).status, "autorizada");
  return { l, s };
}
const recusa = (texto: string) => (p: { metodo: string }) =>
  p.metodo === "DELETE" ? new Response(JSON.stringify({ errors: [{ message: texto }] }), { status: 400 }) : null;

Deno.test("cancelar: pedido assíncrono fica aguardando; só 'canceled' marca; depois a OS emite nota nova", async () => {
  for (const real of [false, true]) {
    for (const [cliente, rota] of [[undefined, "consumer-invoices"], [clienteCnpj(), "product-invoices"]] as const) {
      const { l, s } = await autorizada(real, { cliente });
      const r = await cancelar(l);
      assertEquals([r.status, r.corpo.cancelamento, r.corpo.nota?.status], [200, "aguardando", "autorizada"]);
      assertEquals(s.cancelamentos().map((p) => [p.caminho, p.corpo]), [[`/${rota}/${nota(l).spedy_id}`, { reason: MOTIVO }]]);
      if (real) assertEquals([s.cancelamentos()[0].chave, l.spedy.pedidos.length], [CHAVE_REAL, 0]);
      const c1 = await consultar(l);
      assertEquals([c1.corpo.cancelamento, nota(l).status], ["aguardando", "autorizada"]);
      // Repetir o clique não repete o pedido.
      assertEquals([(await cancelar(l)).corpo.cancelamento, s.cancelamentos().length], ["aguardando", 1]);
      Object.assign(s.notas[0], { status: "canceled", cancellation: { protocol: "prot-canc-8" } });
      await consultar(l);
      const n = nota(l);
      assertEquals([n.status, n.motivo_cancelamento, (n.retorno as Linha).cancelamento_protocolo, n.cancelada_em], ["cancelada", MOTIVO, "prot-canc-8", AGORA]);
      assert(!!n.xml_url, "os arquivos guardados continuam");
      assert(!JSON.stringify([l.logs, l.tabelas.notas_fiscais_eventos]).includes("desistiu"), "motivo em log ou evento");
      const nova = await emitir(l);
      assertEquals([nova.status, l.tabelas.notas_fiscais.map((x) => x.status), s.emissoes().length], [200, ["cancelada", "processando"], 2]);
      assert(s.emissoes()[0].corpo?.integrationId !== s.emissoes()[1].corpo?.integrationId, "nota nova, chave nova");
    }
  }
});

Deno.test("emissor já responde 'canceled': cancelada na hora", async () => {
  const { l } = await autorizada(true, { emissor: { aoCancelar: { status: "canceled" } } });
  const r = await cancelar(l);
  assertEquals([r.status, r.corpo.cancelamento, r.corpo.nota?.status], [200, "cancelada", "cancelada"]);
  assertEquals([(await cancelar(l)).corpo.motivo], ["ja_cancelada"]);
});

Deno.test("cópia privada: guardada com o XML do cancelamento, na hora ou pela consulta; falhar não desfaz o cancelamento", async () => {
  const falhar = (p: { caminho: string }) =>
    p.caminho.endsWith("/events")
      ? new Response(JSON.stringify([{ id: "ev1", type: "cancellation", hasXml: true }]))
      : p.caminho.endsWith("/events/ev1/xml")
      ? new Response("<procEventoNFe/>")
      : null;
  const tipos = (c: ReturnType<typeof copiasFake>) => c.linhas.map((x) => [x.tipo, x.user_id]).sort();
  const todas = ["pdf", "xml", "xml_cancelamento"].map((t) => [t, DONO_LIBERADO]);
  for (const real of [false, true]) {
    const c = copiasFake();
    const na = await autorizada(real, { deps: { copias: c.copias }, emissor: { falhar, aoCancelar: { status: "canceled" } } });
    assertEquals(tipos(c), todas.slice(0, 2));
    assertEquals([(await cancelar(na.l)).corpo.cancelamento, tipos(c)], ["cancelada", todas]);
    if (real) assertEquals([na.s.pedidos.filter((p) => p.caminho.includes("-invoices/")).every((p) => p.chave === CHAVE_REAL), na.l.spedy.pedidos.length], [true, 0]);

    const d = copiasFake();
    const depois = await autorizada(real, { deps: { copias: d.copias }, emissor: { falhar } });
    await cancelar(depois.l);
    assertEquals(tipos(d), todas.slice(0, 2), "aguardando: ainda não há o que copiar");
    depois.s.notas[0].status = "canceled";
    assertEquals([(await consultar(depois.l)).corpo.nota?.status, tipos(d)], ["cancelada", todas]);

    const f = await autorizada(real, { deps: { copias: copiasFake({ falharGravar: true }).copias }, emissor: { falhar, aoCancelar: { status: "canceled" } } });
    const r = await cancelar(f.l);
    assertEquals([r.status, r.corpo.cancelamento, nota(f.l).status, nota(f.l).motivo_erro], [200, "cancelada", "cancelada", null]);
  }
});

Deno.test("motivo curto, vazio, longo ou com quebra de linha, e falta de confirmação: 400 sem falar com o emissor", async () => {
  const { l, s } = await autorizada(true);
  const antes = s.pedidos.length;
  for (const [extra, motivo] of [
    [{ motivo: "curto demais" }, "motivo_curto"], [{ motivo: "              x" }, "motivo_curto"], [{ motivo: "" }, "motivo_vazio"], [{ motivo: undefined }, "motivo_vazio"],
    [{ motivo: "a".repeat(256) }, "motivo_longo"], [{ motivo: "motivo com quebra\nde linha" }, "motivo_quebra_linha"],
    [{ confirmarCancelamento: "true" }, "confirmacao_cancelamento"], [{ confirmarCancelamento: undefined }, "confirmacao_cancelamento"],
  ] as [Linha, string][]) {
    const r = await cancelar(l, extra);
    assertEquals([r.status, r.corpo.motivo], [400, motivo]);
  }
  assertEquals([s.pedidos.length, nota(l).motivo_cancelamento ?? null], [antes, null]);
});

Deno.test("incerto (rede, 5xx, resposta sem nota): 502, nada marcado, e dá para pedir de novo", async () => {
  const casos: (() => Response)[] = [() => { throw new TypeError("rede"); }, () => new Response("", { status: 503 }), () => new Response("{}", { status: 200 })];
  for (const f of casos) {
    let cair = true;
    const { l, s } = await autorizada(true, { emissor: { falhar: (p) => (p.metodo === "DELETE" && cair ? f() : null) } });
    const r = await cancelar(l);
    assertEquals([r.status, r.corpo.motivo, nota(l).status, nota(l).motivo_cancelamento ?? null], [502, "incerto", "autorizada", null]);
    assert(/Consultar situação/.test(String(r.corpo.error)));
    assertEquals(s.cancelamentos().length, 1, "não repete sozinho");
    cair = false;
    assertEquals((await cancelar(l)).corpo.cancelamento, "aguardando");
  }
});

Deno.test("recusa da Sefaz: mensagem em português, nota segue autorizada; 'já cancelada' lá é conferida; SPD002 aguarda", async () => {
  const a = await autorizada(true, { emissor: { falhar: recusa("Rejeicao: Prazo de cancelamento superior ao previsto na Legislacao") } });
  const r = await cancelar(a.l);
  assertEquals([r.status, r.corpo.motivo, nota(a.l).status, nota(a.l).motivo_cancelamento ?? null], [422, "cancelamento_recusado", "autorizada", null]);
  assert(/prazo da Sefaz/.test(String(r.corpo.error)) && !/Rejeicao/.test(String(r.corpo.error)));
  const b = await autorizada(false, { emissor: { falhar: recusa("nota ja cancelada") } });
  b.s.notas[0].status = "canceled";
  assertEquals((await cancelar(b.l)).corpo.cancelamento, "cancelada");
  const c = await autorizada(true, { emissor: { falhar: recusa("SPD002 em processamento") } });
  assertEquals([(await cancelar(c.l)).corpo.cancelamento, nota(c.l).status], ["aguardando", "autorizada"]);
});

Deno.test("recusa que chega depois: a consulta explica e a loja pode pedir de novo; sem recusa, só após 10 minutos", async () => {
  const { l, s } = await autorizada(true);
  await cancelar(l);
  s.notas[0].processingDetail = { code: "501", message: "Rejeicao: Prazo de cancelamento superior ao previsto" };
  const r = await consultar(l);
  assertEquals([r.corpo.cancelamento, nota(l).status], ["recusado", "autorizada"]);
  assert(/prazo/.test(String(nota(l).motivo_erro)));
  await cancelar(l);
  assertEquals(s.cancelamentos().length, 2);
  s.notas[0].processingDetail = null;
  await cancelar(l);
  assertEquals(s.cancelamentos().length, 2);
  l.deps.agora = () => "2027-01-04T15:11:00.000Z";
  await cancelar(l);
  assertEquals(s.cancelamentos().length, 3);
});

Deno.test("quem pode: outro usuário, funcionário e gerente não; nota processando, rejeitada ou NFS-e não; freio e bloqueio não impedem", async () => {
  const { l, s } = await autorizada(true);
  for (const t of ["token-lojista", "token-funcionario", "token-gerente", "nada"]) assert((await cancelar(l, {}, t)).status >= 401, t);
  for (const [campos, status] of [[{ user_id: ADMIN }, 403], [{ tipo: "nfse" }, 404], [{ status: "processando" }, 409], [{ status: "rejeitada" }, 409], [{ status: "erro" }, 409]] as [Linha, number][]) {
    const antes = { ...nota(l) };
    Object.assign(nota(l), campos);
    const r = await cancelar(l);
    assert(r.status === status || (status === 403 && r.status === 404), `${JSON.stringify(campos)} ${r.status}`);
    Object.assign(nota(l), antes);
  }
  assertEquals(s.cancelamentos().length, 0);
  l.deps.producao!.loja!.freioLigado = () => true;
  l.deps.producao!.decisaoProdutos = () => Promise.resolve("bloqueada");
  l.deps.acessoDono = () => Promise.resolve("nao_liberado");
  assertEquals([nota(l).user_id, (await cancelar(l)).corpo.cancelamento], [DONO_LIBERADO, "aguardando"]);
});
