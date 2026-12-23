// deno test supabase/functions/fiscal-nfse-cancelar/
// Cancelamento da NFS-e com banco, emissor (Spedy) e Storage simulados. Nenhuma
// chamada de rede; valores FALSOS.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { MARCADOR_TITULAR } from "../_shared/fiscal/acesso.ts";
import { AMBIENTE_PRODUCAO, validarMotivoCancelamento } from "../_shared/fiscal/nfse.ts";
import type { AcessoProducaoNfse } from "../_shared/fiscal/nfseAcesso.ts";
import { ErroNfse, MSG_CANCELAMENTO_RECUSADO, MSG_NFSE } from "../_shared/fiscal/spedyNfse.ts";
import { ADMIN, CHAVE_EMPRESA_FALSA, CONFIG_ID, type Linha, postJson } from "../_shared/testes/fiscalFake.ts";
import { montarDepsNfse, notaEmissor, OS_ID, OUTRO_USUARIO, provedorNfseFake, tabelasNfse } from "../_shared/testes/nfseFake.ts";
import { criarHandler as handlerConsultar } from "../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler, MSG_CANCELAR } from "./cancelarNfse.ts";

const NOTA_ID = "bbbbbbbb-0000-4000-8000-0000000000c1";
// Motivo com dado pessoal de propósito: não pode aparecer em log nem em evento.
const MOTIVO = "Cliente Maria CPF 123.456.789-09 desistiu do serviço";
const CHAVE_PROD_FALSA = "chave-prod-falsa-7777";

type Roteiro = Parameters<typeof provedorNfseFake>[0];

const notaAutorizada = (extra: Linha = {}): Linha => ({
  id: NOTA_ID,
  user_id: ADMIN,
  tipo: "nfse",
  origem: "os",
  origem_id: OS_ID,
  referencia: `nfse-os-${OS_ID}-1`,
  status: "autorizada",
  ambiente: "homologacao",
  tentativa: 1,
  spedy_id: "nf-spedy-1",
  spedy_status: "authorized",
  numero: "14",
  protocolo: "prot-1",
  xml_url: `${ADMIN}/${NOTA_ID}.xml`,
  pdf_url: `${ADMIN}/${NOTA_ID}.pdf`,
  emitida_em: "2026-12-16T15:00:00.000Z",
  cancelada_em: null,
  motivo_cancelamento: null,
  created_at: "2026-12-16T14:59:00.000Z",
  ...extra,
});

async function montar(op: { nota?: Linha; roteiro?: Roteiro; config?: Linha; producao?: Partial<AcessoProducaoNfse> | null; prod?: Roteiro } = {}) {
  const tabelas = await tabelasNfse({ notas: [op.nota ?? notaAutorizada()], config: op.config });
  const p = provedorNfseFake(op.roteiro);
  const prod = provedorNfseFake(op.prod ?? { cancelar: notaEmissor({ status: "authorized", ambiente: AMBIENTE_PRODUCAO }) });
  const producao: AcessoProducaoNfse | undefined = op.producao === null ? undefined : {
    nfse: prod.provedor,
    chaveTitular: () => CHAVE_PROD_FALSA,
    titularId: () => "titular-prod-falsa-1",
    usuariosLiberados: () => ADMIN,
    ...op.producao,
  };
  const { deps, logs } = montarDepsNfse(tabelas, p.provedor, { producao });
  return { handler: criarHandler(deps), consultar: handlerConsultar(deps), tabelas, p, prod, logs };
}

const corpoOk = (extra: Record<string, unknown> = {}) => ({ nota_id: NOTA_ID, motivo: MOTIVO, confirmarCancelamento: true, ...extra });
const cancelar = (h: (r: Request) => Promise<Response>, corpo: Record<string, unknown> = corpoOk(), token = "token-admin") => h(postJson(token, corpo));

/** O motivo (com CPF/nome) nunca vai para log nem para evento. */
function semMotivoVazado(tabelas: Record<string, Linha[]>, logs: string[]) {
  const tudo = JSON.stringify(tabelas.notas_fiscais_eventos) + logs.join("\n");
  for (const s of [MOTIVO, "Maria", "123.456.789-09", CHAVE_EMPRESA_FALSA, CHAVE_PROD_FALSA]) assert(!tudo.includes(s), `vazou: ${s}`);
}

Deno.test("cancelar ok: pede ao emissor, grava o motivo e segue autorizada até o emissor confirmar", async () => {
  const { handler, tabelas, p, logs } = await montar();
  const r = await cancelar(handler);
  const corpo = await r.json();
  assertEquals(r.status, 200);
  assertEquals(corpo.cancelamento, "aguardando");
  assertEquals(p.chamadas.find((c) => c.metodo === "cancelar")!.args, [CHAVE_EMPRESA_FALSA, "nf-spedy-1", MOTIVO]);
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.motivo_cancelamento, nota.cancelada_em], ["autorizada", MOTIVO, null]);
  assertEquals(corpo.nota.motivo_cancelamento, MOTIVO);
  // Hora do pedido (para o aviso de 24 horas da tela), só essa chave em retorno.
  assertEquals(nota.retorno, { cancelamento_solicitado_em: "2026-12-16T15:00:00.000Z" });
  const ev = tabelas.notas_fiscais_eventos.find((e) => e.tipo === "nfse.cancelamento_solicitado");
  assert(ev, "evento de solicitação");
  semMotivoVazado(tabelas, logs);
});

Deno.test("motivo com espaços nas pontas é gravado sem eles", async () => {
  const { handler, tabelas, p } = await montar();
  await cancelar(handler, corpoOk({ motivo: `   ${MOTIVO}  ` }));
  assertEquals(tabelas.notas_fiscais[0].motivo_cancelamento, MOTIVO);
  assertEquals(p.chamadas.find((c) => c.metodo === "cancelar")!.args[2], MOTIVO);
});

Deno.test("emissor já responde canceled: 'cancelada' + cancelada_em; arquivos e travas ficam", async () => {
  const { handler, tabelas, logs } = await montar({ roteiro: { cancelar: notaEmissor({ status: "canceled" }) } });
  const r = await cancelar(handler);
  assertEquals(r.status, 200);
  assertEquals((await r.json()).cancelamento, "cancelada");
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.cancelada_em, nota.motivo_cancelamento], ["cancelada", "2026-12-16T15:00:00.000Z", MOTIVO]);
  assertEquals([nota.xml_url, nota.pdf_url, nota.numero], [`${ADMIN}/${NOTA_ID}.xml`, `${ADMIN}/${NOTA_ID}.pdf`, "14"]);
  assert(tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.cancelada"));
  semMotivoVazado(tabelas, logs);
});

Deno.test("nota já cancelada: 409 'já cancelada', sem chamar o emissor", async () => {
  const { handler, p } = await montar({ nota: notaAutorizada({ status: "cancelada", cancelada_em: "2026-12-17T10:00:00.000Z" }) });
  const r = await cancelar(handler);
  assertEquals([r.status, (await r.json()).error], [409, MSG_CANCELAR.jaCancelada]);
  assertEquals(p.chamadas.length, 0);
});

Deno.test("status errado: processando pede para aguardar; rejeitada/erro não têm o que cancelar", async () => {
  const casos: [string, string][] = [["processando", MSG_CANCELAR.processando], ["rejeitada", MSG_CANCELAR.nadaACancelar], ["erro", MSG_CANCELAR.nadaACancelar]];
  for (const [status, msg] of casos) {
    const { handler, p, tabelas } = await montar({ nota: notaAutorizada({ status }) });
    const r = await cancelar(handler);
    assertEquals([r.status, (await r.json()).error], [409, msg], status);
    assertEquals(p.chamadas.length, 0, status);
    assertEquals(tabelas.notas_fiscais[0].motivo_cancelamento, null, status);
  }
});

Deno.test("nota alheia ou de outro tipo: 404; lojista: 403; nada chamado", async () => {
  const alheia = await montar({ nota: notaAutorizada({ user_id: OUTRO_USUARIO }) });
  assertEquals((await cancelar(alheia.handler)).status, 404);
  assertEquals(alheia.p.chamadas.length, 0);
  const nfe = await montar({ nota: notaAutorizada({ tipo: "nfe" }) });
  assertEquals((await cancelar(nfe.handler)).status, 404);
  const lojista = await montar();
  assertEquals((await cancelar(lojista.handler, corpoOk(), "token-lojista")).status, 403);
  assertEquals(lojista.p.chamadas.length, 0);
});

Deno.test("sem confirmarCancelamento === true: 400, nada lido nem chamado", async () => {
  for (const confirmar of [undefined, false, "true", 1]) {
    const { handler, p, tabelas } = await montar();
    const r = await cancelar(handler, corpoOk({ confirmarCancelamento: confirmar }));
    const corpo = await r.json();
    assertEquals([r.status, corpo.motivo], [400, "confirmacao_cancelamento"], String(confirmar));
    assertEquals(p.chamadas.length, 0);
    assertEquals(tabelas.notas_fiscais[0].motivo_cancelamento, null);
  }
});

Deno.test("motivo inválido (vazio, curto, longo, quebra de linha, não texto) e nota_id inválido: 400 sem chamar", async () => {
  const casos: [unknown, string][] = [
    [undefined, MSG_CANCELAR.motivo.vazio],
    ["   ", MSG_CANCELAR.motivo.vazio],
    ["curto demais", MSG_CANCELAR.motivo.curto],
    ["x".repeat(256), MSG_CANCELAR.motivo.longo],
    ["Primeira linha do motivo\nsegunda linha", MSG_CANCELAR.motivo.quebra_linha],
    ["Motivo com retorno de carro\rno meio", MSG_CANCELAR.motivo.quebra_linha],
    [12345678901234567, MSG_CANCELAR.motivo.vazio],
  ];
  for (const [motivo, msg] of casos) {
    const { handler, p } = await montar();
    const r = await cancelar(handler, corpoOk({ motivo }));
    assertEquals([r.status, (await r.json()).error], [400, msg], String(motivo));
    assertEquals(p.chamadas.length, 0);
  }
  const { handler } = await montar();
  assertEquals((await cancelar(handler, corpoOk({ nota_id: "nao-e-uuid" }))).status, 400);
  // Limites exatos: 15 e 255 passam.
  assert(validarMotivoCancelamento("x".repeat(15)).ok);
  assert(validarMotivoCancelamento("x".repeat(255)).ok);
  assert(!validarMotivoCancelamento("x".repeat(14)).ok);
});

Deno.test("idempotente: cancelamento já pedido não chama DELETE de novo; consulta e devolve o estado", async () => {
  const m = await montar();
  assertEquals((await cancelar(m.handler)).status, 200);
  assertEquals(m.p.quantas("cancelar"), 1);
  // Segundo pedido (duplo clique, outra aba): só consulta.
  const r2 = await cancelar(m.handler, corpoOk({ motivo: "Outro motivo qualquer, bem longo" }));
  assertEquals([r2.status, (await r2.json()).cancelamento], [200, "aguardando"]);
  assertEquals([m.p.quantas("cancelar"), m.p.quantas("consultar")], [1, 1]);
  assertEquals(m.tabelas.notas_fiscais[0].motivo_cancelamento, MOTIVO, "motivo original fica");
  assertEquals((m.tabelas.notas_fiscais[0].retorno as Linha).cancelamento_solicitado_em, "2026-12-16T15:00:00.000Z", "hora do 1º pedido fica");
  assertEquals(m.tabelas.notas_fiscais_eventos.filter((e) => e.tipo === "nfse.cancelamento_solicitado").length, 1);
});

Deno.test("idempotente: já pedido e o emissor já cancelou -> vira 'cancelada' sem novo DELETE", async () => {
  const { handler, p, tabelas } = await montar({
    nota: notaAutorizada({ motivo_cancelamento: MOTIVO }),
    roteiro: { consultar: notaEmissor({ status: "canceled" }) },
  });
  const r = await cancelar(handler);
  assertEquals([r.status, (await r.json()).cancelamento], [200, "cancelada"]);
  assertEquals(p.quantas("cancelar"), 0);
  assertEquals([tabelas.notas_fiscais[0].status, tabelas.notas_fiscais[0].cancelada_em], ["cancelada", "2026-12-16T15:00:00.000Z"]);
});

Deno.test("SPD002 (cancelamento em processamento): trata como pedido, sem erro para a loja", async () => {
  const err = new ErroNfse("validacao", MSG_CANCELAMENTO_RECUSADO, false, 400, "SPD002 | Cancelamento em processamento.");
  const { handler, tabelas } = await montar({ roteiro: { cancelar: err } });
  const r = await cancelar(handler);
  assertEquals([r.status, (await r.json()).cancelamento], [200, "aguardando"]);
  assertEquals([tabelas.notas_fiscais[0].status, tabelas.notas_fiscais[0].motivo_cancelamento], ["autorizada", MOTIVO]);
});

Deno.test("emissor recusa (400): mensagem em português; texto bruto só no evento; nada gravado na nota", async () => {
  const bruto = "Prazo de cancelamento expirado para o municipio";
  const err = new ErroNfse("validacao", MSG_CANCELAMENTO_RECUSADO, false, 400, bruto);
  const { handler, tabelas, logs } = await montar({ roteiro: { cancelar: err, consultar: notaEmissor({ status: "authorized" }) } });
  const r = await cancelar(handler);
  const texto = await r.text();
  assertEquals([r.status, JSON.parse(texto).error], [422, MSG_CANCELAMENTO_RECUSADO]);
  assert(!texto.includes(bruto));
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.motivo_cancelamento], ["autorizada", null]);
  assert(!JSON.stringify(nota).includes(bruto));
  assert(tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.cancelamento_recusado" && (e.payload as Linha).motivo_bruto === bruto));
  semMotivoVazado(tabelas, logs);
});

Deno.test("emissor recusa (400) porque a nota já estava cancelada lá: confere e marca 'cancelada'", async () => {
  const err = new ErroNfse("validacao", MSG_CANCELAMENTO_RECUSADO, false, 400, "Nota ja cancelada");
  const { handler, tabelas } = await montar({ roteiro: { cancelar: err, consultar: notaEmissor({ status: "canceled" }) } });
  const r = await cancelar(handler);
  assertEquals([r.status, (await r.json()).cancelamento], [200, "cancelada"]);
  assertEquals(tabelas.notas_fiscais[0].status, "cancelada");
});

Deno.test("emissor sem resposta (tempo esgotado): 502, nada gravado, pedir de novo continua possível", async () => {
  const err = new ErroNfse("tempo_esgotado", MSG_NFSE.tempo_esgotado, true);
  const m = await montar({ roteiro: { cancelar: err } });
  const r = await cancelar(m.handler);
  assertEquals([r.status, (await r.json()).error], [502, MSG_CANCELAR.incerto]);
  assertEquals(m.tabelas.notas_fiscais[0].motivo_cancelamento, null);
  assert(m.tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.cancelamento_incerto"));
  semMotivoVazado(m.tabelas, m.logs);
});

Deno.test("produção sem liberação (fora da lista, lista vazia ou sem acesso de produção) -> 409, nada chamado", async () => {
  const nota = notaAutorizada({ ambiente: "producao", spedy_id: "nf-prod-1" });
  for (const producao of [{ usuariosLiberados: () => "outro-user" }, { usuariosLiberados: () => "" }, null]) {
    const m = await montar({ nota, config: { ambiente: "producao" }, producao });
    const r = await cancelar(m.handler);
    assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
    assertEquals(m.p.chamadas.length + m.prod.chamadas.length, 0);
    assertEquals(m.tabelas.notas_fiscais[0].motivo_cancelamento, null);
  }
});

Deno.test("produção liberada: DELETE na produção com a chave de produção; o sandbox nunca é chamado", async () => {
  const tabelasExtra = { ambiente: "producao", spedy_company_id: "titular-prod-falsa-1" };
  const m = await montar({ nota: notaAutorizada({ ambiente: "producao", spedy_id: "nf-prod-1" }), config: tabelasExtra });
  m.tabelas.fiscal_segredos = [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR }];
  const r = await cancelar(m.handler);
  assertEquals(r.status, 200);
  assertEquals(m.p.chamadas.length, 0);
  assertEquals(m.prod.chamadas.find((c) => c.metodo === "cancelar")!.args, [CHAVE_PROD_FALSA, "nf-prod-1", MOTIVO]);
  semMotivoVazado(m.tabelas, m.logs);
});

Deno.test("nota de homologação com a loja em produção: 409, nada chamado", async () => {
  const m = await montar({ config: { ambiente: "producao" } });
  assertEquals((await cancelar(m.handler)).status, 409);
  assertEquals(m.p.chamadas.length + m.prod.chamadas.length, 0);
});

// ---------------------------------------------------------------------------
// fiscal-nfse-consultar depois do pedido
// ---------------------------------------------------------------------------

Deno.test("consultar: cancelamento pedido e emissor ainda autorizada -> continua autorizada (aguardando), sem baixar de novo", async () => {
  const m = await montar({ nota: notaAutorizada({ motivo_cancelamento: MOTIVO }) });
  const r = await m.consultar(postJson("token-admin", { nota_id: NOTA_ID }));
  const corpo = await r.json();
  assertEquals([r.status, corpo.cancelamento, corpo.nota.status], [200, "aguardando", "autorizada"]);
  assertEquals([m.p.quantas("consultar"), m.p.quantas("baixarXml"), m.p.quantas("baixarPdf")], [1, 0, 0]);
  assertEquals(m.tabelas.notas_fiscais_eventos.length, 0);
});

Deno.test("consultar: emissor devolve canceled -> 'cancelada' + cancelada_em; motivo e arquivos mantidos", async () => {
  const m = await montar({ nota: notaAutorizada({ motivo_cancelamento: MOTIVO }), roteiro: { consultar: notaEmissor({ status: "canceled" }) } });
  const r = await m.consultar(postJson("token-admin", { nota_id: NOTA_ID }));
  assertEquals(r.status, 200);
  const nota = m.tabelas.notas_fiscais[0];
  assertEquals(
    [nota.status, nota.cancelada_em, nota.motivo_cancelamento, nota.motivo_erro, nota.xml_url],
    ["cancelada", "2026-12-16T15:00:00.000Z", MOTIVO, null, `${ADMIN}/${NOTA_ID}.xml`],
  );
  assert(m.tabelas.notas_fiscais_eventos.some((e) => e.tipo === "nfse.cancelada"));
  semMotivoVazado(m.tabelas, m.logs);
  // Final: não consulta mais.
  await m.consultar(postJson("token-admin", { nota_id: NOTA_ID }));
  assertEquals(m.p.quantas("consultar"), 1);
});

Deno.test("consultar: nota autorizada com arquivos e SEM cancelamento pedido continua sem ir ao emissor", async () => {
  const m = await montar();
  await m.consultar(postJson("token-admin", { nota_id: NOTA_ID }));
  assertEquals(m.p.chamadas.length, 0);
});
