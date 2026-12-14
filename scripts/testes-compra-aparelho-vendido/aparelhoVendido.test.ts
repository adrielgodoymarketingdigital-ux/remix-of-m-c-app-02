// deno test --no-check scripts/testes-compra-aparelho-vendido/
// Compra de aparelho JÁ VENDIDO em "Registrar Nova Compra" (Origem de Dispositivos).
// Roda as funções reais de src/lib/origem/aparelhoVendido.ts e
// src/lib/origem/aparelhoVendidoBanco.core.ts contra um banco em memória.
// Dados 100% fictícios (sem nome, telefone, CPF ou e-mail).
import { assert, assertEquals, assertRejects, assertStrictEquals } from "jsr:@std/assert@1";
import {
  avisoAparelhoVendido,
  confirmacaoAntesDeGravar,
  custoDaCopia,
  dataVendaCurta,
  ehAparelhoVendido,
  etiquetaVendido,
  montarCopiaAparelhoVendido,
  opcoesComVendidos,
  trocarVendidosPorCopias,
  ultimaVendaPorAparelho,
} from "../../src/lib/origem/aparelhoVendido.ts";
import {
  AVISO_COPIA_FORA_DO_ESTOQUE,
  buscarAparelhosVendidosCore,
  donoDaConsulta,
  filtroEmpresaAparelhos,
  gravarCompraEVincularCore,
} from "../../src/lib/origem/aparelhoVendidoBanco.core.ts";
import { dispositivosDisponiveisParaCompra, filtrarDispositivos } from "../../src/lib/busca/normalizarBusca.ts";
import { bancoFalso } from "./bancoFalso.ts";

const DONO = "dono-a";
const AGORA = "2026-12-14T12:00:00.000Z";
const OUTRO_DONO = "dono-b";
const MATRIZ = "empresa-matriz-a";
const FILIAL = "empresa-filial-a";

function aparelho(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    user_id: DONO,
    empresa_id: MATRIZ,
    tipo: "celular",
    marca: "MarcaTeste",
    modelo: `Modelo ${id}`,
    cor: "Preto",
    condicao: "usado",
    garantia: true,
    tempo_garantia: 90,
    custo: 1000,
    preco: 1500,
    lucro: 500,
    imei: `35000000000${id.length}`,
    imei2: null,
    numero_serie: null,
    quantidade: 1,
    vendido: false,
    deleted_at: null,
    compra_id: null,
    fotos: [],
    dispositivo_imeis: [],
    ...extra,
  };
}

// ── 1. Lista padrão inalterada / busca de vendidos só com a opção ligada ────────

Deno.test("opção desligada: devolve a MESMA lista padrão (mesma referência, mesmos itens)", () => {
  const padrao = [aparelho("e1"), aparelho("e2")];
  const vendidos = [aparelho("v1", { vendido: true })];
  assertStrictEquals(opcoesComVendidos(padrao, vendidos, false), padrao);
  assertStrictEquals(opcoesComVendidos(padrao, [], false), padrao);
});

Deno.test("opção ligada: acrescenta os vendidos depois do estoque, sem repetir, sem excluídos e sem os já adicionados", () => {
  const padrao = [aparelho("e1")];
  const vendidos = [
    aparelho("v1", { vendido: true }),
    aparelho("e1", { vendido: true }),
    aparelho("v2", { vendido: true, deleted_at: "2026-12-01T00:00:00Z" }),
    aparelho("v3", { vendido: true }),
  ];
  assertEquals(opcoesComVendidos(padrao, vendidos, true, ["v3"]).map((d) => d.id), ["e1", "v1"]);
});

Deno.test("lista padrão continua só com estoque (regra de sempre, vendido fora)", () => {
  const lista = [aparelho("e1"), aparelho("v1", { vendido: true }), aparelho("x1", { deleted_at: "2026-12-01" })];
  assertEquals(dispositivosDisponiveisParaCompra(lista).map((d) => d.id), ["e1"]);
});

Deno.test("busca acha vendido por marca, modelo e IMEI (inclusive o IMEI vendido da lista de IMEIs)", () => {
  const v = { ...aparelho("v1", { vendido: true, imei: "351111111111111" }), imeis: ["352222222222222"] };
  assertEquals(filtrarDispositivos([v], "marcateste").length, 1);
  assertEquals(filtrarDispositivos([v], "modelo v1").length, 1);
  assertEquals(filtrarDispositivos([v], "351111").length, 1);
  assertEquals(filtrarDispositivos([v], "352222").length, 1);
  assertEquals(filtrarDispositivos([v], "999999").length, 0);
});

Deno.test("useAparelhosVendidosCompra só consulta com a opção ligada (enabled = open && incluir && sem modo inline/pré-seleção)", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/origem/DialogCadastroCompra.tsx", import.meta.url));
  assert(fonte.includes("useAparelhosVendidosCompra(open && incluirVendidos && !modoInline && !dispositivoId)"));
  const hook = await Deno.readTextFile(new URL("../../src/hooks/useAparelhosVendidosCompra.ts", import.meta.url));
  assert(hook.includes("enabled: ativo"));
});

// ── 2. Filtro por usuário e empresa ─────────────────────────────────────────────

Deno.test("dono da consulta: mesma regra de useDispositivos", () => {
  const base = { sessaoUserId: "func-1", isFuncionario: false, podeSincronizarDispositivos: false, lojaUserId: null };
  assertEquals(donoDaConsulta({ ...base, resolvidoNoContexto: DONO }), DONO);
  assertEquals(donoDaConsulta({ ...base, resolvidoNoContexto: null }), "func-1");
  assertEquals(donoDaConsulta({ ...base, resolvidoNoContexto: null, isFuncionario: true, lojaUserId: DONO }), "func-1");
  assertEquals(donoDaConsulta({ ...base, resolvidoNoContexto: null, isFuncionario: true, podeSincronizarDispositivos: true, lojaUserId: DONO }), DONO);
  assertEquals(filtroEmpresaAparelhos(null), null);
  assertEquals(filtroEmpresaAparelhos(FILIAL), `empresa_id.eq.${FILIAL},empresa_id.is.null`);
});

function bancoComVendidos() {
  return bancoFalso({
    dispositivos: [
      aparelho("v-matriz", { vendido: true, quantidade: 0, empresa_id: MATRIZ }),
      aparelho("v-filial", { vendido: true, quantidade: 0, empresa_id: FILIAL }),
      aparelho("v-sem-empresa", { vendido: true, quantidade: 0, empresa_id: null }),
      aparelho("v-excluido", { vendido: true, quantidade: 0, deleted_at: "2026-12-01T10:00:00Z" }),
      aparelho("v-outro-dono", { vendido: true, quantidade: 0, user_id: OUTRO_DONO }),
      aparelho("estoque", { vendido: false }),
    ],
    vendas: [
      { id: "venda-1", user_id: DONO, dispositivo_id: "v-matriz", data: "2026-12-05T14:00:00Z", imei_dispositivo: "359999999999999", cancelada: false, deleted_at: null },
      { id: "venda-0", user_id: DONO, dispositivo_id: "v-matriz", data: "2026-11-01T14:00:00Z", imei_dispositivo: null, cancelada: true, deleted_at: null },
      { id: "venda-x", user_id: OUTRO_DONO, dispositivo_id: "v-matriz", data: "2026-12-10T14:00:00Z", imei_dispositivo: "350000000000000", cancelada: false, deleted_at: null },
    ],
  });
}

Deno.test("busca de vendidos: só do dono, só vendidos, sem excluídos e no filtro da loja", async () => {
  const { client, chamadas } = bancoComVendidos();
  const semLoja = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: null });
  assertEquals(semLoja.map((d) => d.id).sort(), ["v-filial", "v-matriz", "v-sem-empresa"]);

  const naFilial = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: FILIAL });
  assertEquals(naFilial.map((d) => d.id).sort(), ["v-filial", "v-sem-empresa"]);

  const outro = await buscarAparelhosVendidosCore(client, { userId: OUTRO_DONO, empresaFiltro: null });
  assertEquals(outro.map((d) => d.id), ["v-outro-dono"]);

  // As vendas também são lidas só do dono.
  assert(chamadas.filter((c) => c.tabela === "vendas").every((c) => c.filtros.includes(`user_id=${DONO}`) || c.filtros.includes(`user_id=${OUTRO_DONO}`)));
});

Deno.test("busca de vendidos traz a data e o IMEI da última venda ATIVA do próprio dono", async () => {
  const { client } = bancoComVendidos();
  const lista = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: null });
  const v = lista.find((d) => d.id === "v-matriz")!;
  assertEquals(v.ultima_venda_data, "2026-12-05T14:00:00Z");
  assertEquals(v.ultima_venda_imei, "359999999999999");
  assertEquals(lista.find((d) => d.id === "v-filial")!.ultima_venda_data, null);
});

Deno.test("última venda ignora cancelada e excluída", () => {
  const m = ultimaVendaPorAparelho([
    { dispositivo_id: "a", data: "2026-12-09T00:00:00Z", cancelada: true },
    { dispositivo_id: "a", data: "2026-12-08T00:00:00Z", deleted_at: "2026-12-09" },
    { dispositivo_id: "a", data: "2026-12-01T00:00:00Z", imei_dispositivo: "351" },
  ]);
  assertEquals(m.get("a"), { data: "2026-12-01T00:00:00Z", imei: "351" });
});

// ── 3. Etiqueta e aviso ─────────────────────────────────────────────────────────

Deno.test("etiqueta e aviso com a data da venda em Brasília", () => {
  assertEquals(dataVendaCurta("2026-12-05T14:00:00Z"), "05/12");
  // 01:30 UTC de 06/12 ainda é 05/12 em Brasília.
  assertEquals(dataVendaCurta("2026-12-06T01:30:00Z"), "05/12");
  assertEquals(etiquetaVendido("2026-12-05T14:00:00Z"), "vendido 05/12");
  assertEquals(etiquetaVendido(null), "vendido");
  assert(avisoAparelhoVendido("2026-12-05T14:00:00Z").startsWith("Este aparelho já foi vendido em 05/12. Ao registrar a compra ele voltará ao estoque"));
  assert(avisoAparelhoVendido(null).startsWith("Este aparelho já foi vendido. Ao registrar"));
});

// ── 4. Confirmação antes de gravar ──────────────────────────────────────────────

Deno.test("confirmação: vendido pede confirmação; já tem compra também; estoque comum não", () => {
  const mapa: Record<string, ReturnType<typeof aparelho>> = {
    comum: aparelho("comum"),
    vendido: aparelho("vendido", { vendido: true, compra_id: "compra-antiga" }),
    comCompra: aparelho("comCompra", { compra_id: "compra-antiga" }),
  };
  const buscar = (id: string) => mapa[id];
  const rotulo = (id: string) => `R-${id}`;
  assertEquals(confirmacaoAntesDeGravar(["comum"], buscar, rotulo), null);
  // Vendido com compra antiga: só a pergunta de vendido (a compra nova vai para a cópia).
  assertEquals(confirmacaoAntesDeGravar(["vendido"], buscar, rotulo), { comCompra: [], vendidos: ["R-vendido"] });
  assertEquals(confirmacaoAntesDeGravar(["vendido", "comCompra"], buscar, rotulo), { comCompra: ["R-comCompra"], vendidos: ["R-vendido"] });
  assert(ehAparelhoVendido(mapa.vendido));
  assert(!ehAparelhoVendido(mapa.comum));
});

Deno.test("diálogo: confirmação acontece ANTES de criar a cópia ou gravar (ordem no handleSubmit)", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/origem/DialogCadastroCompra.tsx", import.meta.url));
  const iConfirma = fonte.indexOf("confirmacaoAntesDeGravar(idsEscolhidos");
  const iCopia = fonte.indexOf("await trocarVendidosPorCopias(");
  const iEnvio = fonte.indexOf("await onSubmit(dadosCompra");
  assert(iConfirma > 0 && iCopia > iConfirma && iEnvio > iCopia);
});

// ── 5. Cópia do aparelho ────────────────────────────────────────────────────────

Deno.test("cópia: nasce fora do estoque, sem lucro (coluna gerada), sem compra, com o IMEI da venda", () => {
  const original = aparelho("v1", { vendido: true, quantidade: 0, imei2: "352", numero_serie: "SN1", compra_id: "compra-antiga", checklist: { entrada: { tela: true } } });
  const c = montarCopiaAparelhoVendido(original, { valorPago: 800, unicoNaCompra: true, imeiDaVenda: "359", agoraISO: AGORA }) as Record<string, unknown>;
  assertEquals(c.vendido, true);
  assertEquals(c.quantidade, 0);
  assertEquals(c.deleted_at, AGORA); // nasce na lixeira
  assertEquals(c.custo, 800);
  assertEquals(c.preco, 1500);
  assertEquals(c.imei, "359");
  assertEquals(c.imei2, "352");
  assertEquals(c.numero_serie, "SN1");
  assertEquals(c.empresa_id, MATRIZ);
  for (const campo of ["id", "lucro", "compra_id", "checklist", "user_id", "fornecedor_id", "origem_tipo", "dispositivo_imeis", "imeis"]) {
    assert(!(campo in c), `não pode levar ${campo}`);
  }
});

Deno.test("cópia: cadastro com vários IMEIs não leva IMEI 2/série; vários aparelhos na compra mantêm o custo antigo", () => {
  const original = aparelho("v1", { vendido: true, imei2: "352", numero_serie: "SN1", dispositivo_imeis: [{ imei: "1" }, { imei: "2" }] });
  const c = montarCopiaAparelhoVendido(original, { valorPago: 3000, unicoNaCompra: false, agoraISO: AGORA });
  assertEquals(c.imei2, null);
  assertEquals(c.numero_serie, null);
  assertEquals(c.custo, 1000);
  assertEquals(custoDaCopia(1000, { valorPago: 0, unicoNaCompra: true }), 0);
  assertEquals(custoDaCopia(null, { valorPago: Number.NaN, unicoNaCompra: true }), null);
});

// ── 6. Gravação: vendido vira estoque sem mexer na venda antiga ─────────────────

function cenarioRecompra(falhar?: Parameters<typeof bancoFalso>[1]) {
  const original = aparelho("v1", { vendido: true, quantidade: 0, custo: 1000, preco: 1500, lucro: 500, compra_id: "compra-antiga", dispositivo_imeis: [{ imei: "359", vendido: true, venda_id: "venda-1" }] });
  return bancoFalso({
    dispositivos: [original],
    dispositivo_imeis: [{ id: "imei-1", dispositivo_id: "v1", imei: "359", vendido: true, venda_id: "venda-1" }],
    vendas: [{ id: "venda-1", user_id: DONO, tipo: "dispositivo", dispositivo_id: "v1", total: 1500, custo_unitario: 1000, quantidade: 1, imei_dispositivo: "359", data: "2026-12-05T14:00:00Z", cancelada: false }],
    compras_dispositivos: [{ id: "compra-antiga", user_id: DONO, dispositivo_id: "v1", valor_pago: 1000 }],
    caixas: [{ id: "caixa-1", user_id: DONO, total_vendas: 1500 }],
  }, falhar);
}

/** Simula o handleSubmit do diálogo: troca vendido pela cópia (criada como o criarDispositivo faria) e grava. */
async function registrar(banco: ReturnType<typeof bancoFalso>, copias: Record<string, string>, valorPago = 800) {
  const original = banco.tabelas.dispositivos.find((d) => d.id === "v1")!;
  const trocados = await trocarVendidosPorCopias(["v1"], {
    ehVendido: (id) => ehAparelhoVendido(banco.tabelas.dispositivos.find((d) => d.id === id) as { vendido: boolean }),
    copias,
    criarCopia: async () => {
      const dados = montarCopiaAparelhoVendido(original as never, { valorPago, unicoNaCompra: true, imeiDaVenda: "359", agoraISO: AGORA });
      const { data, error } = await banco.client.from("dispositivos").insert([{ ...dados, user_id: DONO }]).select().single();
      if (error) return null;
      return (data as { id: string }).id;
    },
  });
  return gravarCompraEVincularCore<{ id: string }>(banco.client, {
    dadosInsercao: { user_id: DONO, dispositivo_id: trocados.ids[0], valor_pago: valorPago },
    idsVinculo: trocados.ids,
    copiasDeVendidos: trocados.copias,
  });
}

const estoque = (banco: ReturnType<typeof bancoFalso>) =>
  banco.tabelas.dispositivos.filter((d) => d.vendido === false && !d.deleted_at).map((d) => d.id);

Deno.test("recompra: cópia entra no estoque ligada à nova compra; venda, aparelho antigo, IMEI vendido e caixa intocados", async () => {
  const banco = cenarioRecompra();
  const antes = structuredClone({
    original: banco.tabelas.dispositivos[0],
    vendas: banco.tabelas.vendas,
    imeis: banco.tabelas.dispositivo_imeis,
    compraAntiga: banco.tabelas.compras_dispositivos[0],
    caixas: banco.tabelas.caixas,
  });
  const r = await registrar(banco, {});
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(r.avisoEstoque, null);

  const copia = banco.tabelas.dispositivos.find((d) => d.id !== "v1")!;
  assertEquals(copia.compra_id, r.compra.id);
  assertEquals(copia.vendido, false);
  assertEquals(copia.quantidade, 1);
  assertEquals(copia.deleted_at, null); // saiu da lixeira junto com o compra_id
  assertEquals(copia.custo, 800);
  assertEquals(estoque(banco), [copia.id]);
  const nova = banco.tabelas.compras_dispositivos.find((c) => c.id === r.compra.id)!;
  assertEquals(nova.dispositivo_id, copia.id);

  // Nada do histórico mudou: o lucro da venda antiga (que os relatórios leem do cadastro v1) continua 1500 - 1000.
  assertEquals(banco.tabelas.dispositivos[0], antes.original);
  assertEquals(banco.tabelas.vendas, antes.vendas);
  assertEquals(banco.tabelas.dispositivo_imeis, antes.imeis);
  assertEquals(banco.tabelas.compras_dispositivos[0], antes.compraAntiga);
  assertEquals(banco.tabelas.caixas, antes.caixas);
  const venda = banco.tabelas.vendas[0];
  const custoDoCadastro = banco.tabelas.dispositivos.find((d) => d.id === venda.dispositivo_id)!.custo as number;
  assertEquals((venda.total as number) - custoDoCadastro, 500);
  // Nenhuma escrita tocou vendas, IMEIs ou o registro antigo.
  const escritas = banco.chamadas.filter((c) => c.op !== "select");
  assert(escritas.every((c) => c.tabela === "dispositivos" || c.tabela === "compras_dispositivos"));
  assert(banco.chamadas.every((c) => !(c.op === "update" && c.tabela === "dispositivos" && c.filtros.some((f) => f.includes("v1")))));
});

Deno.test("falha no meio (insert da compra): cópia fica FORA do estoque, sem compra; nova tentativa reaproveita a cópia", async () => {
  let falharCompra = true;
  const banco = cenarioRecompra((tabela, op) => (tabela === "compras_dispositivos" && op === "insert" && falharCompra ? "Failed to fetch" : null));
  const copias: Record<string, string> = {};
  const r1 = await registrar(banco, copias);
  assertEquals(r1.ok, false);
  assertEquals(banco.tabelas.compras_dispositivos.length, 1); // só a antiga
  assertEquals(estoque(banco), []); // nada voltou ao estoque
  const copiaId = copias.v1;
  assert(copiaId);
  const copia = banco.tabelas.dispositivos.find((d) => d.id === copiaId)!;
  assertEquals([copia.vendido, copia.quantidade, copia.compra_id ?? null, copia.deleted_at], [true, 0, null, AGORA]);
  assertEquals(banco.tabelas.dispositivos[0].vendido, true); // antigo continua vendido

  falharCompra = false;
  const r2 = await registrar(banco, copias);
  assert(r2.ok);
  assertEquals(banco.tabelas.dispositivos.length, 2); // não criou outra cópia
  assertEquals(estoque(banco), [copiaId]);
});

Deno.test("falha ao criar a cópia (ex.: limite do plano): nada gravado, nada no estoque", async () => {
  const banco = cenarioRecompra((tabela, op) => (tabela === "dispositivos" && op === "insert" ? "limite" : null));
  await assertRejects(() => registrar(banco, {}), Error, "novo cadastro do aparelho vendido");
  assertEquals(banco.tabelas.compras_dispositivos.length, 1);
  assertEquals(banco.tabelas.dispositivos.length, 1);
  assertEquals(estoque(banco), []);
});

Deno.test("compra gravada mas a ativação falha 2x: devolve ok com aviso (não repete a compra) e tenta de novo uma vez", async () => {
  const banco = cenarioRecompra((tabela, op, payload) => (tabela === "dispositivos" && op === "update" && payload.vendido === false ? "timeout" : null));
  const r = await registrar(banco, {});
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(r.avisoEstoque, AVISO_COPIA_FORA_DO_ESTOQUE);
  assertEquals(banco.chamadas.filter((c) => c.op === "update" && c.payload.vendido === false).length, 2);
  assertEquals(banco.tabelas.compras_dispositivos.length, 2);
});

Deno.test("compra sem vendido: um update só com compra_id, como antes", async () => {
  const banco = bancoFalso({ dispositivos: [aparelho("e1"), aparelho("e2")], compras_dispositivos: [] });
  const r = await gravarCompraEVincularCore<{ id: string }>(banco.client, {
    dadosInsercao: { user_id: DONO, dispositivo_id: "e1" },
    idsVinculo: ["e1", "e2"],
    copiasDeVendidos: [],
  });
  assert(r.ok);
  const updates = banco.chamadas.filter((c) => c.op === "update");
  assertEquals(updates.length, 1);
  assertEquals(Object.keys(updates[0].payload), ["compra_id"]);
  assertEquals(banco.tabelas.dispositivos.map((d) => [d.compra_id, d.vendido]), [[r.ok && r.compra.id, false], [r.ok && r.compra.id, false]]);
});

Deno.test("reaproveitar cópia chama aoReaproveitar (custo acompanha o valor corrigido) e não cria outra", async () => {
  let criadas = 0;
  const reaproveitadas: string[] = [];
  const copias: Record<string, string> = { v1: "copia-1" };
  const r = await trocarVendidosPorCopias(["v1", "e1"], {
    ehVendido: (id) => id === "v1",
    copias,
    criarCopia: () => { criadas++; return Promise.resolve("nunca"); },
    aoReaproveitar: (orig, copia) => { reaproveitadas.push(`${orig}->${copia}`); return Promise.resolve(); },
  });
  assertEquals(r, { ids: ["copia-1", "e1"], copias: ["copia-1"] });
  assertEquals(criadas, 0);
  assertEquals(reaproveitadas, ["v1->copia-1"]);
});

// ── 7. Cópia órfã fora da busca de vendidos (revisão de 2026-12-14) ─────────────

/**
 * Cenário: aparelho vendido de verdade (venda ativa), vendido com venda só
 * cancelada sem devolver ao estoque, vendido cujas vendas foram apagadas em
 * "Começar do zero" (sem linha em vendas) e uma cópia órfã criada como o
 * diálogo cria (compra falhou e a pessoa saiu).
 */
function bancoComOrfa() {
  const orfa = {
    ...montarCopiaAparelhoVendido(aparelho("v-real", { vendido: true, quantidade: 0 }) as never, { valorPago: 800, unicoNaCompra: true, agoraISO: AGORA }),
    id: "copia-orfa",
    user_id: DONO,
    compra_id: null,
    created_at: "2026-12-14T12:00:00Z",
  };
  return bancoFalso({
    // A órfã vem primeiro (é a mais recente): sem o corte no banco ela tomaria uma vaga do limite.
    dispositivos: [
      orfa,
      aparelho("v-real", { vendido: true, quantidade: 0 }),
      aparelho("v-cancelada", { vendido: true, quantidade: 0 }),
      aparelho("v-zerado", { vendido: true, quantidade: 0 }),
    ],
    vendas: [
      { id: "venda-real", user_id: DONO, dispositivo_id: "v-real", data: "2026-12-05T14:00:00Z", cancelada: false, deleted_at: null },
      { id: "venda-canc", user_id: DONO, dispositivo_id: "v-cancelada", data: "2026-12-06T14:00:00Z", cancelada: true, deleted_at: null },
    ],
  });
}

Deno.test("cópia órfã NÃO aparece na busca de vendidos (cortada no banco)", async () => {
  const { client, chamadas } = bancoComOrfa();
  const lista = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: null });
  assert(!lista.some((d) => d.id === "copia-orfa"));
  // O corte é no próprio select de dispositivos (antes do limite), não depois.
  const sel = chamadas.find((c) => c.tabela === "dispositivos" && c.op === "select")!;
  assert(sel.filtros.includes("deleted_at is null") && sel.filtros.includes("vendido=true"));
});

Deno.test("órfã não gasta o limite de 1000: com limite 3 vêm os 3 vendidos de verdade", async () => {
  const { client } = bancoComOrfa();
  const lista = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: null, limite: 3 });
  assertEquals(lista.map((d) => d.id).sort(), ["v-cancelada", "v-real", "v-zerado"]);
});

Deno.test("vendido de verdade continua: com venda ativa, com venda cancelada sem estorno e sem linha em vendas", async () => {
  const { client } = bancoComOrfa();
  const lista = await buscarAparelhosVendidosCore(client, { userId: DONO, empresaFiltro: null });
  const porId = new Map(lista.map((d) => [d.id, d]));
  assertEquals(porId.get("v-real")?.ultima_venda_data, "2026-12-05T14:00:00Z");
  // Venda cancelada não conta como "última venda", mas o aparelho segue vendido e aparece.
  assertEquals(porId.get("v-cancelada")?.ultima_venda_data, null);
  // "Começar do zero" apagou as vendas: aparece com a etiqueta sem data.
  assertEquals(porId.get("v-zerado")?.ultima_venda_data, null);
  assertEquals(etiquetaVendido(porId.get("v-zerado")?.ultima_venda_data), "vendido");
});

Deno.test("cópia apagada da lixeira no meio da sessão: a nova tentativa cria outra em vez de gravar compra com id inexistente", async () => {
  const copias: Record<string, string> = { v1: "copia-apagada" };
  let criadas = 0;
  const r = await trocarVendidosPorCopias(["v1"], {
    ehVendido: () => true,
    copias,
    criarCopia: () => { criadas++; return Promise.resolve("copia-nova"); },
    aoReaproveitar: () => Promise.resolve(false),
  });
  assertEquals(r.ids, ["copia-nova"]);
  assertEquals(criadas, 1);
  assertEquals(copias, { v1: "copia-nova" });
});

Deno.test("diálogo: aoReaproveitar só mexe na própria cópia ainda sem compra e devolve se ela existe", async () => {
  const fonte = await Deno.readTextFile(new URL("../../src/components/origem/DialogCadastroCompra.tsx", import.meta.url));
  const trecho = fonte.slice(fonte.indexOf("aoReaproveitar: async"), fonte.indexOf("return (data ?? []).length > 0;"));
  assert(trecho.includes('.eq("id", idCopia)') && trecho.includes('.eq("vendido", true)') && trecho.includes('.is("compra_id", null)'));
  assert(!trecho.includes("delete"));
});
