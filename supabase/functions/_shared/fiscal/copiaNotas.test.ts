// deno test supabase/functions/_shared/fiscal/copiaNotas.test.ts
// Fiscal 7 (D): cópia privada do XML e do PDF. Emissor, bucket e tabela falsos.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { criarHandler as hCancelar } from "../../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler as hConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as hProdutos } from "../../fiscal-produtos-consultar/consultarProdutos.ts";
import { criarHandler as hEmitirProdutos } from "../../fiscal-produtos-emitir/emitirProdutos.ts";
import { copiasFake } from "../testes/copiasFake.ts";
import { ADMIN, CHAVE_EMPRESA_FALSA, DONO_LIBERADO, type Linha, postJson } from "../testes/fiscalFake.ts";
import { montarDepsNfse, notaEmissor, OS_ID, provedorNfseFake, tabelasNfse } from "../testes/nfseFake.ts";
import { loja5c, OS, spedyFalsa } from "../testes/produtosFake.ts";
import { NOTAS_TITULAR, NOTA_REAL, lojaEmProducao, notaReal } from "../testes/producaoFake.ts";
import { LIMITE_COPIA_BYTES, sha256Hex } from "./copiaNotas.ts";
import { ErroNfse, MSG_NFSE, criarSpedyNfse, LIMITE_DOWNLOAD_BYTES } from "./spedyNfse.ts";

const NOTA = "bbbbbbbb-0000-4000-8000-0000000000e1";
const enc = (t: string) => new TextEncoder().encode(t);
const nota = (extra: Linha = {}): Linha => ({
  id: NOTA, user_id: ADMIN, tipo: "nfse", origem: "os", origem_id: OS_ID, status: "processando", ambiente: "homologacao", tentativa: 1,
  spedy_id: "nf-1", payload_enviado: {}, xml_url: null, pdf_url: null, emitida_em: null, cancelada_em: null, motivo_cancelamento: null,
  created_at: "2026-12-16T14:59:00.000Z", ...extra,
});
const completa = (extra: Linha = {}) => nota({ status: "autorizada", xml_url: `${ADMIN}/${NOTA}.xml`, pdf_url: `${ADMIN}/${NOTA}.pdf`, ...extra });

async function montar(n: Linha, roteiro: Parameters<typeof provedorNfseFake>[0] = {}, op: Parameters<typeof copiasFake>[0] = {}, config: Linha = {}) {
  const tabelas = await tabelasNfse({ notas: [n], config });
  const p = provedorNfseFake(roteiro);
  const c = copiasFake(op);
  const { deps, logs, arquivos } = montarDepsNfse(tabelas, p.provedor, { copias: c.copias });
  const consultar = async () => {
    const r = await hConsultar(deps)(postJson("token-admin", { nota_id: NOTA }));
    return { status: r.status, corpo: await r.json() };
  };
  return { tabelas, p, c, deps, logs, arquivos, consultar, linha: () => tabelas.notas_fiscais[0] };
}

Deno.test("NFS-e autorizada: baixa UMA vez, guarda com tamanho e SHA-256; repetir não baixa nem duplica", async () => {
  const m = await montar(nota());
  const r = await m.consultar();
  assertEquals(r.corpo.copia, { pendentes: [], sem_xml_cancelamento: false });
  assertEquals([m.p.quantas("baixarXml"), m.p.quantas("baixarPdf")], [1, 1]);
  const base = `${ADMIN}/${NOTA}`;
  assertEquals([...m.c.arquivos].map(([k, v]) => [k, v.mime]).sort(), [[`${base}/pdf.pdf`, "application/pdf"], [`${base}/xml.xml`, "application/xml"]]);
  const pdf = m.c.linhas.find((l) => l.tipo === "pdf")!;
  assertEquals([pdf.user_id, pdf.nota_id, pdf.caminho, pdf.tamanho_bytes, pdf.sha256], [ADMIN, NOTA, `${base}/pdf.pdf`, 14, await sha256Hex(enc("%PDF-1.4 teste"))]);
  await m.consultar();
  await m.consultar();
  assertEquals([m.c.linhas.length, m.p.quantas("baixarXml"), m.p.quantas("consultar")], [2, 1, 1]);
});

Deno.test("nota antiga já completa: a próxima consulta guarda a cópia sem emitir nem mudar a nota", async () => {
  const m = await montar(completa());
  const antes = structuredClone(m.linha());
  const r = await m.consultar();
  assertEquals(r.corpo.copia.pendentes, []);
  assertEquals(m.p.chamadas.map((c) => c.metodo).sort(), ["baixarPdf", "baixarXml"]);
  assert(m.p.chamadas.every((c) => c.args[0] === CHAVE_EMPRESA_FALSA));
  assertEquals(m.linha(), antes);
  assertEquals(m.c.linhas.length, 2);
});

Deno.test("titular em produção (notas nº 1 e nº 2): copia com a própria chave; nota e loja vizinha intactas", async () => {
  const l = await lojaEmProducao({ notas: [notaReal()] });
  const c = copiasFake();
  l.deps.copias = c.copias;
  Object.assign(l.deps.producao!, { usuariosLiberados: () => ADMIN });
  const antes = structuredClone(l.tabelas.notas_fiscais);
  for (const id of NOTAS_TITULAR) assertEquals((await hConsultar(l.deps)(postJson("token-admin", { nota_id: id }))).status, 200);
  assertEquals(c.linhas.map((x) => [x.nota_id, x.user_id]).sort(), NOTAS_TITULAR.flatMap((id) => [[id, ADMIN], [id, ADMIN]]));
  // Dono não alcança a nota da titular; a dele vai para a pasta dele.
  assertEquals((await hConsultar(l.deps)(postJson("token-dono", { nota_id: NOTAS_TITULAR[0] }))).status, 404);
  assertEquals((await hConsultar(l.deps)(postJson("token-dono", { nota_id: NOTA_REAL }))).status, 200);
  assert(c.linhas.filter((x) => x.nota_id === NOTA_REAL).every((x) => x.caminho.startsWith(`${DONO_LIBERADO}/${NOTA_REAL}/`)));
  assertEquals(l.tabelas.notas_fiscais, antes);
  assert(!l.prod.chamadas.some((x) => ["emitir", "cancelar"].includes(x.metodo)));
});

Deno.test("falha em baixar, gravar, registrar ou ler: status igual, 200, pendente registrado; a próxima consulta completa", async () => {
  const fora = new ErroNfse("indisponivel", MSG_NFSE.indisponivel, true, 503, "corpo bruto do emissor");
  for (const [roteiro, op, pendentes] of [
    [{ pdf: fora }, {}, ["pdf"]],
    [{ xml: enc("<x/>"), pdf: enc("{\"erro\":1}") }, {}, ["pdf"]],
    [{}, { falharGravar: true }, ["xml", "pdf"]],
    [{}, { falharRegistro: true }, ["xml", "pdf"]],
    [{}, { falharLeitura: true }, ["xml", "pdf"]],
  ] as const) {
    const m = await montar(completa(), roteiro as Parameters<typeof provedorNfseFake>[0], op);
    const antes = structuredClone(m.linha());
    const r = await m.consultar();
    assertEquals([r.status, r.corpo.copia.pendentes], [200, [...pendentes]]);
    assertEquals(m.linha(), antes);
    const ev = m.tabelas.notas_fiscais_eventos.filter((e) => e.tipo === "nfse.copia_pendente");
    assertEquals(ev.length, 1);
    assert(!(JSON.stringify(ev) + m.logs.join()).includes("corpo bruto"));
    // Voltou ao normal: só o que faltava.
    Object.assign(m.c.op, { falharGravar: false, falharLeitura: false, falharRegistro: false });
    const p2 = provedorNfseFake();
    m.deps.nfse = p2.provedor;
    assertEquals((await m.consultar()).corpo.copia.pendentes, []);
    assertEquals(m.c.linhas.length, 2);
    assertEquals(p2.chamadas.length, pendentes.length);
  }
});

Deno.test("limite de tamanho: acima de 10 MB não guarda; o adaptador para de baixar no teto", async () => {
  const grande = new Uint8Array(LIMITE_COPIA_BYTES + 1);
  grande.set(enc("%PDF"));
  const m = await montar(completa(), { pdf: grande });
  assertEquals((await m.consultar()).corpo.copia.pendentes, ["pdf"]);
  assertEquals(m.c.linhas.map((l) => l.tipo), ["xml"]);
  // Sem Content-Length, em pedaços: corta logo depois do teto.
  let mandados = 0;
  const pedaco = new Uint8Array(1024 * 1024);
  const semFim = (() => Promise.resolve(new Response(new ReadableStream({ pull: (c) => (mandados++, c.enqueue(pedaco)) })))) as unknown as typeof fetch;
  await assertRejects(() => criarSpedyNfse({ fetch: semFim }).baixarPdf("k", "nf"), ErroNfse);
  assert(mandados <= LIMITE_DOWNLOAD_BYTES / pedaco.length + 3, String(mandados));
});

Deno.test("tempo limite vale também para o corpo do arquivo", async () => {
  const lento = ((_u: string, init: RequestInit) =>
    Promise.resolve(new Response(new ReadableStream({ start: (c) => init.signal!.addEventListener("abort", () => c.error(new DOMException("x", "AbortError"))) })))) as unknown as typeof fetch;
  const e = await assertRejects(() => criarSpedyNfse({ fetch: lento, tempoLimiteMs: 30 }).baixarXml("k", "nf"), ErroNfse);
  assertEquals(e.motivo, "tempo_esgotado");
});

Deno.test("arquivo que já estava no bucket sem registro: vale o guardado, nunca sobrescreve", async () => {
  const m = await montar(completa());
  const velho = enc("%PDF-1.4 o primeiro");
  m.c.arquivos.set(`${ADMIN}/${NOTA}/pdf.pdf`, { bytes: velho, mime: "application/pdf" });
  await m.consultar();
  assertEquals(m.c.arquivos.get(`${ADMIN}/${NOTA}/pdf.pdf`)!.bytes, velho);
  assertEquals(m.c.linhas.find((l) => l.tipo === "pdf")!.sha256, await sha256Hex(velho));
});

Deno.test("cancelada: guarda o XML do cancelamento quando o emissor tem; sem ele não é falha", async () => {
  const comXml = await montar(completa({ motivo_cancelamento: "motivo de teste" }), { consultar: notaEmissor({ status: "canceled" }) });
  comXml.p.provedor.baixarXmlCancelamento = () => Promise.resolve({ bytes: enc("<procEventoNFe/>") });
  const r = await comXml.consultar();
  assertEquals([r.corpo.nota.status, r.corpo.copia.pendentes], ["cancelada", []]);
  assertEquals(comXml.c.linhas.map((l) => l.tipo).sort(), ["pdf", "xml", "xml_cancelamento"]);

  const sem = await montar(completa({ status: "cancelada" }));
  sem.p.provedor.baixarXmlCancelamento = () => Promise.resolve(null);
  assertEquals((await sem.consultar()).corpo.copia, { pendentes: [], sem_xml_cancelamento: true });
  assertEquals(sem.tabelas.notas_fiscais_eventos.length, 0);

  // Emissor confirma na hora do pedido: fiscal-nfse-cancelar também guarda; se falhar, o cancelamento vale.
  for (const falharGravar of [false, true]) {
    const c = await montar(completa(), { cancelar: notaEmissor({ status: "canceled" }) }, { falharGravar });
    const resp = await hCancelar(c.deps)(postJson("token-admin", { nota_id: NOTA, motivo: "Motivo de teste com tamanho", confirmarCancelamento: true }));
    assertEquals([resp.status, c.linha().status, c.c.linhas.length], [200, "cancelada", falharGravar ? 0 : 2]);
  }
});

Deno.test("rejeitada, erro, processando ou sem id no emissor: nada é copiado; sem `copias`, resposta como antes", async () => {
  for (const n of [nota({ status: "rejeitada" }), nota({ status: "erro" }), completa({ spedy_id: null })]) {
    const m = await montar(n);
    assert(!("copia" in (await m.consultar()).corpo));
    assertEquals([m.c.linhas.length, m.p.chamadas.length], [0, 0]);
  }
  const antigo = await montar(completa());
  delete antigo.deps.copias;
  assertEquals(Object.keys((await antigo.consultar()).corpo), ["nota"]);
});

Deno.test("nota de teste com a loja já em produção: não fala com o emissor errado, fica pendente", async () => {
  const m = await montar(completa(), {}, {}, { ambiente: "producao" });
  const r = await m.consultar();
  assertEquals([r.status, r.corpo.copia.pendentes, m.p.chamadas.length], [200, ["xml", "pdf"], 0]);
});

Deno.test("adaptador: XML do cancelamento vem do evento 'cancellation' com hasXml", async () => {
  const pedir = async (eventos: unknown) => {
    const urls: string[] = [];
    const f = ((u: string) => (urls.push(new URL(u).pathname), Promise.resolve(new Response(u.endsWith("/events") ? JSON.stringify(eventos) : "<evento/>")))) as unknown as typeof fetch;
    return { r: await criarSpedyNfse({ fetch: f }).baixarXmlCancelamento!("k", "nf 1"), urls };
  };
  const ok = await pedir([{ id: "e0", type: "authorization", hasXml: true }, { id: "e9", type: "cancellation", hasXml: true }]);
  assertEquals(ok.urls, ["/v1/service-invoices/nf%201/events", "/v1/service-invoices/nf%201/events/e9/xml"]);
  assertEquals(new TextDecoder().decode(ok.r!.bytes), "<evento/>");
  assertEquals((await pedir([{ id: "e9", type: "cancellation", hasXml: false }])).r, null);
});

Deno.test("nota de produtos: autorizada guarda; cancelada guarda o XML do cancelamento; falha não muda o status", async () => {
  const c = copiasFake();
  const spedy = spedyFalsa({
    falhar: (p) => p.caminho.endsWith("/events") ? new Response(JSON.stringify([{ id: "ev1", type: "cancellation", hasXml: true }])) : p.caminho.endsWith("/events/ev1/xml") ? new Response("<procEventoNFe/>") : null,
  });
  const l = await loja5c({ spedy, deps: { copias: c.copias } });
  await hEmitirProdutos(l.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  const n = l.tabelas.notas_fiscais[0];
  const consultar = async () => (await hProdutos(l.deps)(postJson("token-dono", { nota_id: n.id }))).json();
  l.spedy.autorizar();
  assertEquals((await consultar()).copia.pendentes, []);
  assertEquals(c.linhas.map((x) => [x.tipo, x.user_id]).sort(), [["pdf", DONO_LIBERADO], ["xml", DONO_LIBERADO]]);
  assertEquals(l.spedy.pedidos.filter((p) => /\/(xml|pdf)$/.test(p.caminho)).length, 2);

  Object.assign(n, { status: "cancelada" });
  assertEquals((await consultar()).copia, { pendentes: [], sem_xml_cancelamento: false });
  assertEquals(c.linhas.length, 3);

  const f = await loja5c({ deps: { copias: copiasFake({ falharGravar: true }).copias } });
  await hEmitirProdutos(f.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  f.spedy.autorizar();
  const r = await (await hProdutos(f.deps)(postJson("token-dono", { nota_id: f.tabelas.notas_fiscais[0].id }))).json();
  assertEquals([r.nota.status, r.nota.motivo_erro, r.copia.pendentes], ["autorizada", null, ["xml", "pdf"]]);
});
