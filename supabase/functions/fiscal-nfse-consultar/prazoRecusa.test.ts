// deno test supabase/functions/fiscal-nfse-consultar/prazoRecusa.test.ts
// NFS-e: hora real da autorização e recusa do município no cancelamento, com tudo simulado.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { ADMIN, type Linha, postJson } from "../_shared/testes/fiscalFake.ts";
import { montarDepsNfse, notaEmissor, OS_ID, provedorNfseFake, tabelasNfse } from "../_shared/testes/nfseFake.ts";
import { MSG_PRAZO_ENCERRADO_MUNICIPIO } from "../_shared/fiscal/spedyNfse.ts";
import { criarHandler as handlerCancelar } from "../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler } from "./consultarNfse.ts";

const ID = "bbbbbbbb-0000-4000-8000-0000000000d1";
const MOTIVO = "Cliente Maria CPF 123.456.789-09 desistiu do serviço";
const REAL = "2026-12-16T14:30:00.000Z";
const AGORA = "2026-12-16T15:00:00.000Z";
const RECUSA = notaEmissor({ status: "authorized", mensagemProcessamento: `Cancelamento rejeitado: prazo expirado. Motivo: ${MOTIVO}` });

async function montar(nota: Linha, roteiro: Parameters<typeof provedorNfseFake>[0] = {}) {
  const tabelas = await tabelasNfse({
    notas: [{
      id: ID, user_id: ADMIN, tipo: "nfse", origem: "os", origem_id: OS_ID, status: "autorizada", ambiente: "homologacao", tentativa: 1, spedy_id: "nf-spedy-1",
      xml_url: "x.xml", pdf_url: "x.pdf", emitida_em: AGORA, motivo_cancelamento: null, motivo_erro: null, created_at: "2026-12-16T14:59:00.000Z", ...nota,
    }],
  });
  const p = provedorNfseFake(roteiro);
  const { deps, logs } = montarDepsNfse(tabelas, p.provedor);
  const chamar = async (h: (r: Request) => Promise<Response>, corpo: Linha) => (await h(postJson("token-admin", corpo))).json();
  return {
    tabelas, p, logs, nota: tabelas.notas_fiscais[0],
    consultar: () => chamar(criarHandler(deps), { nota_id: ID }),
    cancelar: () => chamar(handlerCancelar(deps), { nota_id: ID, motivo: "Outro motivo, agora detalhado", confirmarCancelamento: true }),
  };
}
const processando = { status: "processando", xml_url: null, pdf_url: null, emitida_em: null };

Deno.test("autorizada: autorizada_em com a hora do emissor; emitida_em segue sendo a hora da consulta", async () => {
  const consultar = notaEmissor({ status: "authorized", autorizadaEm: REAL });
  const m = await montar({ ...processando, autorizada_em: null }, { consultar });
  await m.consultar();
  assertEquals([m.nota.status, m.nota.autorizada_em, m.nota.emitida_em], ["autorizada", REAL, AGORA]);
  // Sem a coluna (SQL ainda não aplicado): igual a antes, sem tentar gravar nela.
  const antes = await montar(processando, { consultar });
  await antes.consultar();
  assert(antes.nota.status === "autorizada" && !("autorizada_em" in antes.nota));
  // Emissor sem fuso: fica NULL.
  const semFuso = await montar({ ...processando, autorizada_em: null });
  await semFuso.consultar();
  assertEquals([semFuso.nota.status, semFuso.nota.autorizada_em], ["autorizada", null]);
});

Deno.test("município recusa depois do pedido: sai do aguardando, mostra o motivo e não vaza texto bruto", async () => {
  const m = await montar({ motivo_cancelamento: MOTIVO, retorno: { cancelamento_solicitado_em: "2026-12-16T14:00:00.000Z" } }, { consultar: RECUSA });
  const r = await m.consultar();
  assertEquals([r.cancelamento, m.nota.status, m.nota.motivo_erro], ["recusado", "autorizada", MSG_PRAZO_ENCERRADO_MUNICIPIO]);
  assertEquals(m.nota.retorno, { cancelamento_solicitado_em: "2026-12-16T14:00:00.000Z", cancelamento_recusado_em: AGORA });
  await m.consultar();
  const eventos = m.tabelas.notas_fiscais_eventos.filter((e) => e.tipo === "nfse.cancelamento_recusado");
  assertEquals([eventos.length, m.p.quantas("consultar")], [1, 2]);
  assert(!/Maria|123\.456/.test(JSON.stringify(eventos) + m.logs.join("")));
});

Deno.test("recusa também é vista quando o XML/PDF ainda não foi guardado", async () => {
  const m = await montar({ motivo_cancelamento: MOTIVO, xml_url: null }, { consultar: RECUSA });
  assertEquals([(await m.consultar()).cancelamento, m.nota.motivo_erro], ["recusado", MSG_PRAZO_ENCERRADO_MUNICIPIO]);
});

Deno.test("depois da recusa dá para pedir de novo: a recusa antiga sai e volta a aguardar", async () => {
  const m = await montar(
    { motivo_cancelamento: MOTIVO, motivo_erro: MSG_PRAZO_ENCERRADO_MUNICIPIO, retorno: { cancelamento_solicitado_em: "x", cancelamento_recusado_em: "y" } },
    { consultar: notaEmissor({ status: "authorized" }), cancelar: notaEmissor({ status: "authorized" }) },
  );
  assertEquals((await m.cancelar()).cancelamento, "aguardando");
  assertEquals([m.p.quantas("cancelar"), m.nota.motivo_erro, m.nota.motivo_cancelamento], [1, null, "Outro motivo, agora detalhado"]);
  assertEquals(m.nota.retorno, { cancelamento_solicitado_em: AGORA });
  // Sem recusa: não repete.
  await m.cancelar();
  assertEquals(m.p.quantas("cancelar"), 1);
});

Deno.test("recusada antes e cancelada depois no emissor: vira cancelada e a recusa some da tela", async () => {
  const m = await montar({ motivo_cancelamento: MOTIVO, motivo_erro: "x", retorno: { cancelamento_recusado_em: "y" } }, { consultar: notaEmissor({ status: "canceled" }) });
  await m.consultar();
  assertEquals([m.nota.status, m.nota.motivo_erro], ["cancelada", null]);
});
