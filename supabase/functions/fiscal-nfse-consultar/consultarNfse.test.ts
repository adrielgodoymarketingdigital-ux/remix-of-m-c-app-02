// deno test supabase/functions/fiscal-nfse-consultar/
// Consulta (polling) da NFS-e com banco, emissor e Storage simulados.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ADMIN, CHAVE_EMPRESA_FALSA, type Linha, postJson } from "../_shared/testes/fiscalFake.ts";
import { montarDepsNfse, notaEmissor, OS_ID, OUTRO_USUARIO, provedorNfseFake, tabelasNfse } from "../_shared/testes/nfseFake.ts";
import { MSG_NFSE_FLUXO as MSG } from "../_shared/fiscal/nfseAcesso.ts";
import { MOTIVO_DOCUMENTO_TOMADOR, MOTIVO_GENERICO } from "../_shared/fiscal/nfseRegras.ts";
import { ErroNfse, MSG_NFSE } from "../_shared/fiscal/spedyNfse.ts";
import { criarHandler, MSG_SEM_RASTRO } from "./consultarNfse.ts";
import { integrationIdNfse } from "../_shared/fiscal/nfse.ts";

const NOTA_ID = "bbbbbbbb-0000-4000-8000-000000000001";

const notaProcessando = (extra: Linha = {}): Linha => ({
  id: NOTA_ID,
  user_id: ADMIN,
  tipo: "nfse",
  origem: "os",
  origem_id: OS_ID,
  status: "processando",
  tentativa: 1,
  spedy_id: "nf-spedy-1",
  payload_enviado: { receiver: { tipoDocumento: "cpf" } },
  xml_url: null,
  pdf_url: null,
  emitida_em: null,
  created_at: "2026-12-16T14:59:00.000Z",
  ...extra,
});

async function montar(nota: Linha | Linha[], roteiro: Parameters<typeof provedorNfseFake>[0] = {}, config: Linha = {}) {
  const tabelas = await tabelasNfse({ notas: Array.isArray(nota) ? nota : [nota], config });
  const p = provedorNfseFake(roteiro);
  const { deps, logs, arquivos } = montarDepsNfse(tabelas, p.provedor);
  return { handler: criarHandler(deps), tabelas, p, logs, arquivos };
}

const consultar = (h: (r: Request) => Promise<Response>, id = NOTA_ID, token = "token-admin") => h(postJson(token, { nota_id: id }));

Deno.test("autorizada: número/protocolo gravados e XML e PDF guardados no bucket privado", async () => {
  const { handler, tabelas, arquivos, p, logs } = await montar(notaProcessando());
  const r = await consultar(handler);
  assertEquals(r.status, 200);
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.numero, nota.protocolo, nota.emitida_em], ["autorizada", "14", "prot-1", "2026-12-16T15:00:00.000Z"]);
  assertEquals([nota.xml_url, nota.pdf_url], [`${ADMIN}/${NOTA_ID}.xml`, `${ADMIN}/${NOTA_ID}.pdf`]);
  assertEquals(arquivos.get(`${ADMIN}/${NOTA_ID}.pdf`)?.tipo, "application/pdf");
  assert(new TextDecoder().decode(arquivos.get(`${ADMIN}/${NOTA_ID}.xml`)!.bytes).startsWith("<?xml"));
  assertEquals(p.chamadas.find((c) => c.metodo === "consultar")!.args, [CHAVE_EMPRESA_FALSA, "nf-spedy-1"]);
  assert(!logs.join("\n").includes(CHAVE_EMPRESA_FALSA));
  // Já completa: não consulta de novo.
  await consultar(handler);
  assertEquals(p.quantas("consultar"), 1);
});

Deno.test("PDF em base64 é decodificado; arquivo irreconhecível não é gravado e fica pendente", async () => {
  const b64 = new TextEncoder().encode(`"${btoa("%PDF-1.7 base64")}"`);
  const ok = await montar(notaProcessando(), { pdf: b64 });
  await consultar(ok.handler);
  assertEquals(new TextDecoder().decode(ok.arquivos.get(`${ADMIN}/${NOTA_ID}.pdf`)!.bytes), "%PDF-1.7 base64");

  const ruim = await montar(notaProcessando(), { pdf: new TextEncoder().encode("{\"erro\":\"x\"}") });
  await consultar(ruim.handler);
  const nota = ruim.tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.pdf_url, nota.motivo_erro], ["autorizada", null, MSG.arquivosPendentes]);
  assert(nota.xml_url);
  // Atualizar de novo baixa só o que falta.
  const segunda = provedorNfseFake();
  const { deps } = montarDepsNfse(ruim.tabelas, segunda.provedor);
  await consultar(criarHandler(deps));
  assertEquals([segunda.quantas("baixarXml"), segunda.quantas("baixarPdf")], [0, 1]);
  assertEquals(ruim.tabelas.notas_fiscais[0].pdf_url, `${ADMIN}/${NOTA_ID}.pdf`);
});

Deno.test("rejeitada: motivo em português na nota; texto bruto só no evento", async () => {
  const bruto = "Rejeicao 999: falha qualquer do municipio";
  const { handler, tabelas } = await montar(notaProcessando(), { consultar: notaEmissor({ status: "rejected", codigoProcessamento: "999", mensagemProcessamento: bruto }) });
  await consultar(handler);
  const nota = tabelas.notas_fiscais[0];
  assertEquals([nota.status, nota.motivo_erro], ["rejeitada", MOTIVO_GENERICO]);
  assert(!JSON.stringify(nota).includes("Rejeicao 999"));
  assert(tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo_bruto === bruto));
});

Deno.test("rejeitada por falta de tomador numa nota sem receiver: mensagem do CPF/CNPJ", async () => {
  const { handler, tabelas } = await montar(notaProcessando({ payload_enviado: { receiver: null } }), {
    consultar: notaEmissor({ status: "rejected", mensagemProcessamento: "CPF/CNPJ do tomador nao informado" }),
  });
  await consultar(handler);
  assertEquals(tabelas.notas_fiscais[0].motivo_erro, MOTIVO_DOCUMENTO_TOMADOR);
});

Deno.test("ainda processando: continua processando, sem arquivos", async () => {
  const { handler, tabelas, p } = await montar(notaProcessando(), { consultar: notaEmissor({ status: "received" }) });
  await consultar(handler);
  assertEquals([tabelas.notas_fiscais[0].status, tabelas.notas_fiscais[0].spedy_status], ["processando", "received"]);
  assertEquals(p.quantas("baixarXml"), 0);
});

Deno.test("ambiente inesperado na consulta: nota marcada, nada guardado", async () => {
  const { handler, tabelas, arquivos } = await montar(notaProcessando(), { consultar: notaEmissor({ status: "authorized", ambiente: "production" }) });
  await consultar(handler);
  assertEquals([tabelas.notas_fiscais[0].status, tabelas.notas_fiscais[0].motivo_erro], ["erro", MSG.ambienteInesperado]);
  assertEquals(arquivos.size, 0);
});

Deno.test("envio incerto (sem spedy_id): acha pelo integrationId; sem rastro depois do prazo vira erro", async () => {
  const achou = await montar(notaProcessando({ spedy_id: null, incerto: true }), { buscar: notaEmissor({ id: "nf-achada", status: "enqueued" }) });
  await consultar(achou.handler);
  const n = achou.tabelas.notas_fiscais[0];
  assertEquals([n.spedy_id, n.incerto, n.status], ["nf-achada", false, "processando"]);
  assertEquals(achou.p.chamadas.find((c) => c.metodo === "buscarPorIntegracao")!.args[1], OS_ID);

  // Criada há 1 min: ainda espera.
  const cedo = await montar(notaProcessando({ spedy_id: null, incerto: true }));
  await consultar(cedo.handler);
  assertEquals(cedo.tabelas.notas_fiscais[0].status, "processando");

  // Criada há 10 min e o emissor não conhece: erro, liberando o "Tentar de novo".
  const tarde = await montar(notaProcessando({ spedy_id: null, incerto: true, created_at: "2026-12-16T14:50:00.000Z" }));
  await consultar(tarde.handler);
  assertEquals([tarde.tabelas.notas_fiscais[0].status, tarde.tabelas.notas_fiscais[0].motivo_erro], ["erro", MSG_SEM_RASTRO]);
});

Deno.test("emissor fora do ar na consulta: 502 sem alterar a nota", async () => {
  const { handler, tabelas } = await montar(notaProcessando(), { consultar: new ErroNfse("indisponivel", MSG_NFSE.indisponivel, true, 503) });
  const r = await consultar(handler);
  assertEquals(r.status, 502);
  assertEquals(tabelas.notas_fiscais[0].status, "processando");
});

Deno.test("isolamento, não admin e produção: recusados sem consultar o emissor", async () => {
  const alheia = await montar(notaProcessando({ user_id: OUTRO_USUARIO }));
  assertEquals((await consultar(alheia.handler)).status, 404);
  assertEquals(alheia.p.chamadas.length, 0);
  const lojista = await montar(notaProcessando());
  assertEquals((await consultar(lojista.handler, NOTA_ID, "token-lojista")).status, 403);
  // Loja em produção e nota de homologação: não mistura ambientes (409, sem emissor).
  const prod = await montar(notaProcessando(), {}, { ambiente: "producao" });
  assertEquals((await consultar(prod.handler)).status, 409);
  assertEquals(prod.p.chamadas.length, 0);
  assertEquals((await consultar(lojista.handler, "nao-e-uuid")).status, 400);
});

Deno.test("nota final (rejeitada/erro) não consulta de novo", async () => {
  for (const status of ["rejeitada", "erro", "cancelada"]) {
    const { handler, p } = await montar(notaProcessando({ status }));
    assertEquals((await consultar(handler)).status, 200);
    assertEquals(p.chamadas.length, 0);
  }
});

Deno.test("envio incerto de uma reemissão: busca pelo integrationId DESSA tentativa (gravado; senão pela tentativa)", async () => {
  const id2 = await integrationIdNfse(OS_ID, 2);
  const gravado = await montar(notaProcessando({ spedy_id: null, incerto: true, tentativa: 2, payload_enviado: { integrationId: id2, receiver: null } }), {
    buscar: notaEmissor({ id: "nf-2", status: "enqueued" }),
  });
  await consultar(gravado.handler);
  assertEquals(gravado.p.chamadas.find((c) => c.metodo === "buscarPorIntegracao")!.args[1], id2);
  assertEquals(gravado.tabelas.notas_fiscais[0].spedy_id, "nf-2");

  const semGravado = await montar(notaProcessando({ spedy_id: null, incerto: true, tentativa: 3, payload_enviado: { receiver: null } }));
  await consultar(semGravado.handler);
  assertEquals(semGravado.p.chamadas.find((c) => c.metodo === "buscarPorIntegracao")!.args[1], await integrationIdNfse(OS_ID, 3));
});
