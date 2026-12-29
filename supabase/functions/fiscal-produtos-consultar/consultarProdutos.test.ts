// deno test supabase/functions/fiscal-produtos-consultar/
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ADMIN, DONO_LIBERADO, postJson } from "../_shared/testes/fiscalFake.ts";
import { clienteCnpj, loja5c, OS, spedyFalsa } from "../_shared/testes/produtosFake.ts";
import { criarHandler as emitir } from "../fiscal-produtos-emitir/emitirProdutos.ts";
import { criarHandler, MSG_SEM_RASTRO } from "./consultarProdutos.ts";

const consultar = (l: Awaited<ReturnType<typeof loja5c>>, token = "token-dono", id = String(l.tabelas.notas_fiscais[0].id)) =>
  criarHandler(l.deps)(postJson(token, { nota_id: id }));
// O bancoFake gera ids aleatórios com crypto.randomUUID (uuid válido).
async function comNota(op: Parameters<typeof loja5c>[0] = {}) {
  const l = await loja5c(op);
  await emitir(l.deps)(postJson("token-dono", { ordem_servico_id: OS }));
  return l;
}

Deno.test("autorizada: número, série, chave, protocolo, XML e PDF no bucket do dono (NFC-e e NF-e)", async () => {
  for (const cliente of [undefined, clienteCnpj()]) {
    const l = await comNota({ cliente });
    l.spedy.autorizar();
    const r = await (await consultar(l)).json();
    const n = l.tabelas.notas_fiscais[0];
    assertEquals([r.nota.status, r.nota.numero, n.serie, n.chave, n.protocolo], ["autorizada", "41", "1", "3".repeat(44), "prot-5c"]);
    assertEquals([...l.arquivos.keys()], [`${DONO_LIBERADO}/${n.id}.xml`, `${DONO_LIBERADO}/${n.id}.pdf`]);
    assertEquals([n.xml_url, n.pdf_url], [...l.arquivos.keys()]);
    const antes = l.spedy.pedidos.length;
    await consultar(l);
    assertEquals(l.spedy.pedidos.length, antes, "completa: não consulta de novo");
  }
});

Deno.test("em fila: continua processando; rejeitada: motivo em português, evento sem documento; cancelada", async () => {
  const l = await comNota();
  assertEquals((await (await consultar(l)).json()).nota.status, "processando");
  Object.assign(l.spedy.notas[0], { status: "rejected", processingDetail: { code: "778", message: "Rejeição: NCM inexistente. dest 529.982.247-25" } });
  const r = await (await consultar(l)).json();
  assertEquals(r.nota.status, "rejeitada");
  assert(/NCM/.test(r.nota.motivo_erro) && !/Rejeição/.test(r.nota.motivo_erro));
  const eventos = JSON.stringify(l.tabelas.notas_fiscais_eventos);
  assert(eventos.includes("NCM inexistente") && eventos.includes("[documento]") && !eventos.includes("529.982"));
  const c = await comNota();
  c.spedy.notas[0].status = "canceled";
  assertEquals((await (await consultar(c)).json()).nota.status, "cancelada");
});

Deno.test("envio incerto: acha pela chave de integração; sem rastro só vira erro depois de 2 minutos", async () => {
  let cair = true;
  const l = await comNota({ spedy: spedyFalsa({ falhar: (p) => (p.metodo === "POST" && cair ? new Response("", { status: 500 }) : null) }) });
  const nota = l.tabelas.notas_fiscais[0];
  nota.created_at = "2027-01-04T14:59:30.000Z";
  assertEquals((await (await consultar(l)).json()).nota.status, "processando");
  nota.created_at = "2027-01-04T14:57:00.000Z";
  const r = await (await consultar(l)).json();
  assertEquals([r.nota.status, r.nota.motivo_erro], ["erro", MSG_SEM_RASTRO]);
  cair = false;

  const chegou = await comNota();
  const n = chegou.tabelas.notas_fiscais[0];
  Object.assign(n, { spedy_id: null, incerto: true });
  chegou.spedy.autorizar();
  assertEquals((await (await consultar(chegou)).json()).nota.status, "autorizada");
  assertEquals(n.incerto, false);
});

Deno.test("emissor fora do ar: 502 e nada muda; ambiente de produção na resposta: erro, nunca autorizada", async () => {
  let cair = false;
  const l = await comNota({ spedy: spedyFalsa({ falhar: () => (cair ? new Response("", { status: 503 }) : null) }) });
  cair = true;
  assertEquals([(await consultar(l)).status, l.tabelas.notas_fiscais[0].status], [502, "processando"]);
  cair = false;
  l.spedy.autorizar({ environmentType: "production" });
  assertEquals((await (await consultar(l)).json()).nota.status, "erro");
});

Deno.test("PDF ainda não pronto: autorizada com aviso; a próxima consulta completa", async () => {
  let semPdf = true;
  const l = await comNota({ spedy: spedyFalsa({ falhar: (p) => (semPdf && p.caminho.endsWith("/pdf") ? new Response("", { status: 404 }) : null) }) });
  l.spedy.autorizar();
  const r = await (await consultar(l)).json();
  assertEquals([r.nota.status, !!r.nota.xml_url, r.nota.pdf_url], ["autorizada", true, null]);
  semPdf = false;
  const r2 = await (await consultar(l)).json();
  assertEquals([!!r2.nota.pdf_url, r2.nota.motivo_erro], [true, null]);
});

Deno.test("isolamento: nota de outro usuário, NFS-e e nota de produção não são consultadas", async () => {
  const l = await comNota();
  const n = l.tabelas.notas_fiscais[0];
  const antes = l.spedy.pedidos.length;
  assertEquals((await consultar(l, "token-lojista")).status, 403);
  n.user_id = ADMIN;
  assertEquals((await consultar(l)).status, 404);
  Object.assign(n, { user_id: DONO_LIBERADO, tipo: "nfse" });
  assertEquals((await consultar(l)).status, 404);
  Object.assign(n, { tipo: "nfce", ambiente: "producao" });
  assertEquals((await consultar(l)).status, 409);
  assertEquals(l.spedy.pedidos.length, antes);
  // Loja já em produção: a nota de TESTE dela continua consultável, no sandbox.
  n.ambiente = "homologacao";
  l.tabelas.fiscal_config[0].ambiente = "producao";
  assertEquals([(await consultar(l)).status, l.spedy.pedidos.length], [200, antes + 1]);
});
