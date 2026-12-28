// deno test --allow-read supabase/functions/_shared/fiscal/titularRegressao.test.ts
// REGRESSÃO DA TITULAR (D3): cada chamada que sai para a Spedy, a resposta à tela,
// o banco e o log, comparados com a "foto" tirada do código ANTERIOR à D3
// (commit e53c954), em titularRegressao.golden.json.
//
// A foto guarda método, URL, QUAL chave foi usada (rótulo) e só o SHA-256 do corpo,
// da resposta, do banco e do log: nenhum corpo de requisição fica no repositório.
// Mudou um byte, o resumo muda e o teste falha.
//
// Refazer a foto (só a partir do código antigo, nunca para "consertar" o teste):
//   git archive e53c954 supabase | tar -x -C /tmp/base, copiar este arquivo para lá
//   e rodar com GRAVAR_FOTO=1 deno test --allow-all --no-check.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { type DependenciasFiscais, MARCADOR_TITULAR } from "./acesso.ts";
import type { AcessoProducaoNfse, DependenciasNfse } from "./nfseAcesso.ts";
import { criarSpedy } from "./spedy.ts";
import { criarSpedyLeituraEmpresa, criarSpedyNfse } from "./spedyNfse.ts";
import { ADMIN, CHAVE_TITULAR_FALSA, CONFIG_ID, type Linha, lojaMatriz, postJson, TITULAR_ID_FALSO } from "../testes/fiscalFake.ts";
import { clienteCpf, configNfse, montarDepsNfse, OS_ID, osBase, provedorNfseFake } from "../testes/nfseFake.ts";
import { criarHandler as hCertificado } from "../../fiscal-certificado-enviar/enviarCertificado.ts";
import { criarHandler as hCriar } from "../../fiscal-empresa-criar/criarEmpresa.ts";
import { criarHandler as hStatus } from "../../fiscal-status-sincronizar/sincronizarStatus.ts";
import { criarHandler as hEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as hConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as hCancelar } from "../../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler as hInfo } from "../../fiscal-nfse-info/infoNfse.ts";

const FOTO = new URL("./titularRegressao.golden.json", import.meta.url);
const CHAVE_PROD = "chave-prod-falsa-7777";
const TITULAR_PROD = "titular-prod-falsa-1";
const NOTA_1 = "bbbbbbbb-0000-4000-8000-000000000001";
const NOTA_2 = "bbbbbbbb-0000-4000-8000-000000000002";
const NOTA_3 = "bbbbbbbb-0000-4000-8000-000000000003";
const OS = (n: number) => `aaaaaaaa-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const ROTULO: Record<string, string> = { [CHAVE_PROD]: "titular-producao", [CHAVE_TITULAR_FALSA]: "titular-sandbox" };

const sha = async (t: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))).map((b) => b.toString(16).padStart(2, "0")).join("");

type Amb = "homologacao" | "producao";
const notaReal = (id: string, n: number, amb: Amb, extra: Linha = {}): Linha => ({
  id, user_id: ADMIN, empresa_id: null, tipo: "nfse", origem: "os", origem_id: OS(n), referencia: `nfse-os-${OS(n)}-1`,
  status: "autorizada", ambiente: amb, tentativa: 1, spedy_id: `nf-${n}`, spedy_status: "authorized",
  ambiente_emissor: amb === "producao" ? "production" : "development", numero: String(n), protocolo: `p-${n}`,
  xml_url: `${ADMIN}/${id}.xml`, pdf_url: `${ADMIN}/${id}.pdf`, emitida_em: "2026-12-10T12:00:00.000Z", cancelada_em: null,
  motivo_cancelamento: null, motivo_erro: null, incerto: false, retorno: null, created_at: "2026-12-10T11:59:00.000Z", ...extra,
});

/** Emissor falso na camada de rede: os adaptadores REAIS montam URL, chave e corpo. */
function rede(amb: Amb) {
  const envType = amb === "producao" ? "production" : "development";
  const chamadas: { metodo: string; url: string; chave: string; corpo: string }[] = [];
  const fn = (async (url: string, init: RequestInit = {}) => {
    const chave = new Headers(init.headers).get("X-Api-Key");
    let corpo = "";
    if (typeof init.body === "string") corpo = init.body;
    else if (init.body instanceof FormData) {
      for (const [k, v] of init.body.entries()) corpo += `${k}=${v instanceof File ? `${v.name}:${await v.text()}` : v};`;
    }
    chamadas.push({ metodo: init.method ?? "GET", url, chave: chave === null ? "(sem chave)" : ROTULO[chave] ?? "DESCONHECIDA", corpo: corpo ? await sha(corpo) : "" });
    const r = (o: unknown) => new Response(typeof o === "string" ? o : JSON.stringify(o), { status: 200 });
    const caminho = new URL(url).pathname;
    if (caminho.endsWith("/settings") && caminho.includes("/companies/")) {
      return r({ serviceInvoice: { environmentType: envType, issueType: "annfs", series: "1", nextNumber: 3 } });
    }
    if (caminho.endsWith("/settings")) return r({ code: "3503307", name: "Cidade Teste", state: "SP", providers: [] });
    if (caminho.endsWith("/certificates")) return r([{ kind: "own", isDefault: true, isActive: true, expirationAt: "2027-05-01T12:00:00Z", holderFederalTaxNumber: "11222333000181" }]);
    if (caminho.includes("/companies/")) return r({ id: TITULAR_ID_FALSO, federalTaxNumber: "12345678000190" });
    if (caminho.endsWith("/xml")) return r("<?xml version=\"1.0\"?><NFSe/>");
    if (caminho.endsWith("/pdf")) return r("%PDF-1.4 teste");
    return r({ id: "nf-3", status: init.method === "POST" ? "enqueued" : "authorized", environmentType: envType, number: 3, authorization: { protocol: "p-3" } });
  }) as unknown as typeof fetch;
  return { fn, chamadas };
}

function montar(amb: Amb, notas: Linha[], o: { lista?: string; semEmpresa?: boolean } = {}) {
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [configNfse({ ambiente: amb, spedy_company_id: o.semEmpresa ? null : amb === "producao" ? TITULAR_PROD : TITULAR_ID_FALSO })],
    fiscal_segredos: o.semEmpresa ? [] : [{ id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR }],
    ordens_servico: [osBase(), osBase({ id: OS(1) }), osBase({ id: OS(2) }), osBase({ id: OS(3) })],
    clientes: [clienteCpf()],
    configuracoes_loja: [lojaMatriz({ cidade: "Araras" })],
    notas_fiscais: notas,
    notas_fiscais_eventos: [],
    empresas: [],
  };
  const r = rede(amb);
  // Sempre dois pares de adaptadores, como em nfseDependenciasReais: se um for trocado pelo outro, a URL denuncia.
  const producao = {
    nfse: criarSpedyNfse({ fetch: r.fn, ambiente: "producao" }),
    chaveTitular: () => CHAVE_PROD,
    titularId: () => TITULAR_PROD,
    usuariosLiberados: () => o.lista ?? ADMIN,
    empresa: criarSpedyLeituraEmpresa({ fetch: r.fn, ambiente: "producao" }),
  } as AcessoProducaoNfse;
  // D3: as travas do dono existem, mas o caminho da titular não pode encostar nelas.
  const toques: string[] = [];
  const armadilha = (nome: string) => () => {
    toques.push(nome);
    throw new Error(`a titular passou pela trava do dono: ${nome}`);
  };
  Object.assign(producao, { loja: { freioLigado: armadilha("freio"), situacao: armadilha("situacao") } });
  const { deps, logs } = montarDepsNfse(tabelas, provedorNfseFake().provedor, {
    nfse: criarSpedyNfse({ fetch: r.fn, ambiente: "homologacao" }),
    producao,
    provedor: criarSpedy({ fetch: r.fn, chaveTitular: CHAVE_TITULAR_FALSA }),
    acessoDono: armadilha("acessoDono"),
    usoNotasMes: armadilha("limite"),
    lojaSemLimite: armadilha("semLimite"),
  });
  Object.assign(deps, {
    tentativasSenha: { registrar: armadilha("tentativas"), concluir: armadilha("tentativas") },
    configurarNfse: armadilha("configurarNfse"),
  });
  return { tabelas, deps, logs, rede: r, toques };
}

type M = ReturnType<typeof montar>;
const pfx = () => {
  const form = new FormData();
  form.append("certificado", new Blob([new TextEncoder().encode("pfx-falso")]), "loja.pfx");
  form.append("senha", "senha-falsa-123");
  return new Request("http://local/x", { method: "POST", headers: { Authorization: "Bearer token-admin" }, body: form });
};
const NOTAS = (amb: Amb) => [notaReal(NOTA_1, 1, amb), notaReal(NOTA_2, 2, amb)];
const emitir = (m: M, corpo: Linha) => hEmitir(m.deps as DependenciasNfse)(postJson("token-admin", corpo));
const cancelar = (m: M, id: string) =>
  hCancelar(m.deps as DependenciasNfse)(postJson("token-admin", { nota_id: id, motivo: "Serviço lançado em duplicidade", confirmarCancelamento: true }));

const CENARIOS: Record<string, { m: () => M; chamar: (m: M) => Promise<Response>; mexeNaNota?: string }> = {};
for (const amb of ["producao", "homologacao"] as const) {
  Object.assign(CENARIOS, {
    [`${amb}: emitir nota nova`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => emitir(m, { ordem_servico_id: OS_ID, confirmarNotaReal: true }) },
    [`${amb}: emitir sem confirmar`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => emitir(m, { ordem_servico_id: OS_ID }) },
    [`${amb}: emitir de novo a OS da nota nº 1`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => emitir(m, { ordem_servico_id: OS(1), confirmarNotaReal: true }) },
    [`${amb}: consultar a nota nº 2 (completa)`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => hConsultar(m.deps)(postJson("token-admin", { nota_id: NOTA_2 })) },
    [`${amb}: consultar nota em processamento`]: {
      m: () => montar(amb, [...NOTAS(amb), notaReal(NOTA_3, 3, amb, { status: "processando", numero: null, protocolo: null, xml_url: null, pdf_url: null, emitida_em: null })]),
      chamar: (m: M) => hConsultar(m.deps)(postJson("token-admin", { nota_id: NOTA_3 })),
    },
    [`${amb}: cancelar uma terceira nota`]: { m: () => montar(amb, [...NOTAS(amb), notaReal(NOTA_3, 3, amb)]), chamar: (m: M) => cancelar(m, NOTA_3) },
    [`${amb}: info`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => hInfo(m.deps)(postJson("token-admin")) },
    [`${amb}: atualizar status do certificado`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => hStatus(m.deps)(postJson("token-admin")) },
    [`${amb}: enviar certificado`]: { m: () => montar(amb, NOTAS(amb)), chamar: (m: M) => hCertificado(m.deps as DependenciasFiscais)(pfx()) },
    [`${amb}: conectar empresa`]: {
      m: () => montar(amb, NOTAS(amb), { semEmpresa: true }),
      chamar: (m: M) => hCriar({ ...m.deps, agora: () => new Date("2026-12-16T15:00:00Z") })(postJson("token-admin")),
    },
  });
}
CENARIOS["producao: emitir fora da lista FISCAL_PRODUCAO_USER_IDS"] = {
  m: () => montar("producao", NOTAS("producao"), { lista: "" }),
  chamar: (m) => emitir(m, { ordem_servico_id: OS_ID, confirmarNotaReal: true }),
};
CENARIOS["producao: consultar nota de teste (outro ambiente)"] = {
  m: () => montar("producao", [...NOTAS("producao"), notaReal(NOTA_3, 3, "homologacao", { status: "processando" })]),
  chamar: (m) => hConsultar(m.deps)(postJson("token-admin", { nota_id: NOTA_3 })),
};

async function rodar() {
  const foto: Record<string, unknown> = {};
  const original = crypto.randomUUID;
  try {
    for (const [nome, c] of Object.entries(CENARIOS)) {
      let n = 0;
      crypto.randomUUID = () => `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}` as ReturnType<typeof original>;
      const m = c.m();
      const notas12 = JSON.stringify(m.tabelas.notas_fiscais.filter((x) => x.id === NOTA_1 || x.id === NOTA_2));
      const resp = await c.chamar(m);
      const corpo = await resp.text();
      assertEquals(m.toques, [], `${nome}: encostou numa trava do dono`);
      assertEquals(JSON.stringify(m.tabelas.notas_fiscais.filter((x) => x.id === NOTA_1 || x.id === NOTA_2)), notas12, `${nome}: mexeu na nota nº 1 ou nº 2`);
      assert(m.rede.chamadas.every((x) => x.chave !== "DESCONHECIDA"), nome);
      foto[nome] = {
        status: resp.status,
        chamadas: m.rede.chamadas,
        resposta: await sha(corpo),
        banco: await sha(JSON.stringify(m.tabelas)),
        log: await sha(m.logs.join("\n")),
      };
    }
  } finally {
    crypto.randomUUID = original;
  }
  return foto;
}

Deno.test({
  name: "titular: chamadas à Spedy, respostas, banco e log IDÊNTICOS aos do código anterior à D3; notas nº 1 e nº 2 intactas",
  ignore: (await Deno.permissions.query({ name: "read" })).state !== "granted",
  fn: async () => {
    const agora = await rodar();
    if (Deno.permissions.querySync({ name: "env" }).state === "granted" && Deno.env.get("GRAVAR_FOTO") === "1") {
      await Deno.writeTextFile(FOTO, JSON.stringify(agora, null, 2) + "\n");
      return;
    }
    assertEquals(agora, JSON.parse(await Deno.readTextFile(FOTO)));
  },
});

Deno.test("a foto não é vazia: em produção a titular fala só com api.spedy e em teste só com o sandbox", async () => {
  const f = await rodar() as Record<string, { status: number; chamadas: { metodo: string; url: string; chave: string }[] }>;
  assertEquals(f["producao: emitir nota nova"].status, 200);
  assertEquals(f["producao: emitir nota nova"].chamadas.filter((c) => c.metodo === "POST").length, 1);
  for (const [nome, c] of Object.entries(f)) {
    const [host, chave] = nome.startsWith("producao") ? ["https://api.spedy.com.br/", "titular-producao"] : ["https://sandbox-api.spedy.com.br/", "titular-sandbox"];
    for (const x of c.chamadas) {
      assert(x.url.startsWith(host), `${nome}: ${x.url}`);
      assert(x.chave === chave || x.chave === "(sem chave)", `${nome}: ${x.chave}`);
    }
  }
});
