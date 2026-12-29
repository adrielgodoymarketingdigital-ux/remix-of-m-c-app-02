// deno test --allow-env --allow-read supabase/functions/_shared/fiscal/acessoDono.test.ts
// Parte D, fase D2: autenticarDonoLiberado em TODAS as funções fiscais.
// DUAS lojas no mesmo banco falso: a do ADMIN (titular, a loja do Adriel) e a de
// um DONO_LIBERADO. Atores: admin, dono liberado, dono sem liberação (LOJISTA),
// funcionário, gerente de filial, e o secret FISCAL_ATIVACAO_DESLIGADA.
// Regras provadas:
//   - recusados: 403 (503 se a liberação não pôde ser lida), NADA chamado no
//     emissor e NADA alterado no banco;
//   - dono liberado: só homologação, só a PRÓPRIA matriz (user_id do token);
//     produção recusada mesmo estando em FISCAL_PRODUCAO_USER_IDS, com
//     confirmarNotaReal e com os secrets;
//   - admin: igual a antes (inclusive com o secret de emergência ligado).
import { criarSpedyProdutos } from "./spedyProdutos.ts";
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  autenticarDonoLiberado,
  ativacaoDesligadaPorSecret,
  decidirAcessoFiscal,
  type DependenciasAcesso,
  type Linha,
  MARCADOR_TITULAR,
  MSG_LIBERACAO,
  RespostaPronta,
} from "./acesso.ts";
import type { UsoNotas } from "./limiteNotas.ts";
import { AMBIENTE_PRODUCAO } from "./nfse.ts";
import type { AcessoProducaoNfse } from "./nfseAcesso.ts";
import { bancoComIndice, clienteCpf, configNfse, montarDepsNfse, notaEmissor, OS_ID, osBase, provedorNfseFake } from "../testes/nfseFake.ts";
import {
  ADMIN,
  CNPJ_TITULAR_FALSO,
  CONFIG_ID,
  DONO_LIBERADO,
  lojaMatriz,
  postJson,
  provedorFake,
  segredoCifrado,
  STATUS_DONO,
  TOKENS,
} from "../testes/fiscalFake.ts";
import { criarHandler as hSalvar } from "../../fiscal-config-salvar/salvarConfig.ts";
import { criarHandler as hCriar } from "../../fiscal-empresa-criar/criarEmpresa.ts";
import { criarHandler as hCertificado } from "../../fiscal-certificado-enviar/enviarCertificado.ts";
import { criarHandler as hStatus } from "../../fiscal-status-sincronizar/sincronizarStatus.ts";
import { criarHandler as hEmitir } from "../../fiscal-nfse-emitir/emitirNfse.ts";
import { criarHandler as hConsultar } from "../../fiscal-nfse-consultar/consultarNfse.ts";
import { criarHandler as hCancelar } from "../../fiscal-nfse-cancelar/cancelarNfse.ts";
import { criarHandler as hInfo } from "../../fiscal-nfse-info/infoNfse.ts";
import { criarHandler as hCsc } from "../../fiscal-csc-salvar/salvarCsc.ts";

// ---------------------------------------------------------------------------
// Regras puras
// ---------------------------------------------------------------------------

Deno.test("decidirAcessoFiscal: admin sempre; dono só 'liberado'; funcionário/gerente/erro/desligado recusam", () => {
  assertEquals(decidirAcessoFiscal({ ehAdmin: true, desligada: true, status: "erro" }), { ok: true, papel: "admin" });
  assertEquals(decidirAcessoFiscal({ ehAdmin: true, desligada: false, status: null }), { ok: true, papel: "admin" });
  assertEquals(decidirAcessoFiscal({ ehAdmin: false, desligada: false, status: "liberado" }), { ok: true, papel: "dono" });
  const nao = decidirAcessoFiscal({ ehAdmin: false, desligada: false, status: "nao_liberado" });
  assertEquals(nao, { ok: false, status: 403, error: "Acesso negado", motivo: "fiscal_nao_liberado" });
  for (const s of ["funcionario", "gerente"] as const) {
    assertEquals(decidirAcessoFiscal({ ehAdmin: false, desligada: false, status: s }),
      { ok: false, status: 403, error: MSG_LIBERACAO.soDono, motivo: `so_dono_${s}` });
  }
  assertEquals(decidirAcessoFiscal({ ehAdmin: false, desligada: true, status: "liberado" }),
    { ok: false, status: 403, error: MSG_LIBERACAO.desligado, motivo: "fiscal_desligado" });
  assertEquals(decidirAcessoFiscal({ ehAdmin: false, desligada: false, status: "erro" }).ok, false);
  assertEquals(decidirAcessoFiscal({ ehAdmin: false, desligada: false, status: null }).ok, false);
});

Deno.test("FISCAL_ATIVACAO_DESLIGADA: só '1' desliga", () => {
  assertEquals(ativacaoDesligadaPorSecret("1"), true);
  assertEquals(ativacaoDesligadaPorSecret(" 1 "), true);
  for (const v of [undefined, null, "", "0", "true", "sim", "11"]) assertEquals(ativacaoDesligadaPorSecret(v), false, String(v));
});

// ---------------------------------------------------------------------------
// autenticarDonoLiberado isolado
// ---------------------------------------------------------------------------

function depsAcesso(over: Partial<DependenciasAcesso> = {}) {
  const perguntas: string[] = [];
  const deps: DependenciasAcesso = {
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => (perguntas.push(id), Promise.resolve(STATUS_DONO[id] ?? "nao_liberado")),
    ativacaoDesligada: () => false,
    ...over,
  };
  return { deps, perguntas };
}

async function autenticar(deps: DependenciasAcesso, req: Request) {
  try {
    return { ok: await autenticarDonoLiberado(req, deps) };
  } catch (err) {
    if (err instanceof RespostaPronta) return { status: err.resposta.status, corpo: await err.resposta.json() };
    throw err;
  }
}

Deno.test("autenticarDonoLiberado: user_id SEMPRE do token (user_id no corpo é ignorado)", async () => {
  const { deps } = depsAcesso();
  const r = await autenticar(deps, postJson("token-dono", { user_id: ADMIN }));
  assertEquals(r.ok, { userId: DONO_LIBERADO, papel: "dono" });
  assertEquals((await autenticar(deps, postJson(undefined, { user_id: ADMIN }))).status, 401);
  assertEquals((await autenticar(deps, postJson("token-falso", { user_id: ADMIN }))).status, 401);
  assertEquals((await autenticar(deps, new Request("http://local/x", { method: "GET", headers: { Authorization: "Bearer token-dono" } }))).status, 405);
});

Deno.test("autenticarDonoLiberado: admin nunca consulta fiscal_acesso_dono (não depende da migration)", async () => {
  const { deps, perguntas } = depsAcesso({ acessoDono: () => Promise.reject(new Error("tabela não existe")) });
  assertEquals((await autenticar(deps, postJson("token-admin"))).ok, { userId: ADMIN, papel: "admin" });
  assertEquals(perguntas, []);
});

Deno.test("autenticarDonoLiberado: secret de emergência é lido ANTES do banco; admin continua", async () => {
  const { deps, perguntas } = depsAcesso({ ativacaoDesligada: () => true });
  const r = await autenticar(deps, postJson("token-dono"));
  assertEquals([r.status, r.corpo.motivo], [403, "fiscal_desligado"]);
  assertEquals(perguntas, []);
  assertEquals((await autenticar(deps, postJson("token-admin"))).ok?.papel, "admin");
});

Deno.test("autenticarDonoLiberado: falha fechada (RPC com erro ou valor estranho -> 503, nunca libera)", async () => {
  for (const acessoDono of [
    () => Promise.reject(new Error("rpc fora")),
    () => Promise.resolve("sim" as unknown as "liberado"),
    () => Promise.resolve(null as unknown as "liberado"),
    () => Promise.resolve("LIBERADO" as unknown as "liberado"),
  ]) {
    const { deps } = depsAcesso({ acessoDono });
    const r = await autenticar(deps, postJson("token-dono"));
    assertEquals([r.status, r.corpo.motivo], [503, "liberacao_indisponivel"]);
  }
});

Deno.test("autenticarDonoLiberado: sem liberação devolve o MESMO corpo de antes; funcionário/gerente com motivo", async () => {
  const { deps } = depsAcesso();
  assertEquals(await autenticar(deps, postJson("token-lojista")), { status: 403, corpo: { error: "Acesso negado" } });
  assertEquals((await autenticar(deps, postJson("token-funcionario"))).corpo, { error: MSG_LIBERACAO.soDono, motivo: "so_dono_funcionario" });
  assertEquals((await autenticar(deps, postJson("token-gerente"))).corpo, { error: MSG_LIBERACAO.soDono, motivo: "so_dono_gerente" });
});

// ---------------------------------------------------------------------------
// Duas lojas no mesmo banco
// ---------------------------------------------------------------------------

const CFG_DONO = "cfg-matriz-dono";
const OS_DONO = "aaaaaaaa-0000-4000-8000-0000000000d1";
const CLIENTE_DONO = "cccccccc-0000-4000-8000-0000000000d1";
const NOTA_ADMIN = "bbbbbbbb-0000-4000-8000-0000000000a1";
const NOTA_DONO = "bbbbbbbb-0000-4000-8000-0000000000d1";
const CHAVE_DONO = "chave-empresa-dono-falsa-1234";
const CNPJ_DONO = "98.765.432/0001-98";
const CHAVE_PROD_FALSA = "chave-prod-falsa-7777";
const PROD_TITULAR_ID = "titular-prod-falsa-1";
const MOTIVO_CANCEL = "Serviço lançado em duplicidade pelo atendente";

const nota = (id: string, dono: string, os: string, extra: Linha = {}): Linha => ({
  id,
  user_id: dono,
  tipo: "nfse",
  origem: "os",
  origem_id: os,
  referencia: `nfse-os-${os}-1`,
  status: "autorizada",
  ambiente: "homologacao",
  tentativa: 1,
  spedy_id: `nf-${id.slice(-2)}`,
  spedy_status: "authorized",
  numero: "14",
  protocolo: "prot-1",
  xml_url: `${dono}/${id}.xml`,
  pdf_url: `${dono}/${id}.pdf`,
  emitida_em: "2026-12-16T15:00:00.000Z",
  cancelada_em: null,
  motivo_cancelamento: null,
  created_at: "2026-12-16T14:59:00.000Z",
  ...extra,
});

interface OpLojas {
  /** Ambiente da config do dono (a do admin fica em homologação, como nos testes de sempre). */
  ambienteDono?: "homologacao" | "producao";
  /** Config do dono sem empresa no emissor (para "Conectar"). */
  donoSemEmpresa?: boolean;
  cnpjDono?: string;
  notaDono?: Linha;
  desligada?: boolean;
  /** Lista FISCAL_PRODUCAO_USER_IDS (padrão: admin E dono, para provar que o dono continua barrado). */
  liberadosProducao?: string;
  /** Uso/limite do mês devolvido por fiscal_uso_e_limite (padrão: 0 de 50); Error = leitura falhou. */
  uso?: UsoNotas | Error;
  /** Resposta da consulta leve fiscal_loja_sem_limite (padrão: false); Error = falhou. */
  semLimite?: boolean | Error;
}

async function lojas(op: OpLojas = {}) {
  const ambienteDono = op.ambienteDono ?? "homologacao";
  const tabelas: Record<string, Linha[]> = {
    fiscal_config: [
      configNfse(),
      configNfse({
        id: CFG_DONO,
        user_id: DONO_LIBERADO,
        ambiente: ambienteDono,
        spedy_company_id: op.donoSemEmpresa ? null : ambienteDono === "producao" ? PROD_TITULAR_ID : "emp-dono-1",
        certificado_status: op.donoSemEmpresa ? null : "valido",
        codigo_ibge_municipio: "3550308",
      }),
    ],
    fiscal_segredos: [
      { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: await segredoCifrado() },
      ...(op.donoSemEmpresa ? [] : [{
        id: "seg-dono",
        config_id: CFG_DONO,
        // Em produção só o modo titular passaria: o pior caso para o teste (marcador presente).
        api_key_cifrada: ambienteDono === "producao" ? MARCADOR_TITULAR : await segredoCifrado(CHAVE_DONO, CFG_DONO),
      }]),
    ],
    ordens_servico: [osBase(), osBase({ id: OS_DONO, user_id: DONO_LIBERADO, numero_os: "77", cliente_id: CLIENTE_DONO })],
    clientes: [clienteCpf(), clienteCpf({ id: CLIENTE_DONO, user_id: DONO_LIBERADO, nome: "Cliente Dono" })],
    configuracoes_loja: [
      lojaMatriz({ cidade: "Araras" }),
      lojaMatriz({ id: "loja-dono", user_id: DONO_LIBERADO, nome_loja: "Loja Dono", razao_social: "Loja Dono Ltda", cnpj: op.cnpjDono ?? CNPJ_DONO, cidade: "São Paulo" }),
    ],
    notas_fiscais: [nota(NOTA_ADMIN, ADMIN, OS_ID), ...(op.notaDono ? [op.notaDono] : [])],
    notas_fiscais_eventos: [],
    empresas: [
      { id: "eeeeeeee-0000-4000-8000-0000000000a1", proprietario_id: ADMIN, tipo: "matriz", ativa: true },
      { id: "eeeeeeee-0000-4000-8000-0000000000d1", proprietario_id: DONO_LIBERADO, tipo: "matriz", ativa: true },
    ],
  };
  const empresa = provedorFake({ ler: { certificado: { validade: "2027-05-01", ativo: true, documentoTitular: "98765432000198" } } });
  const sandbox = provedorNfseFake();
  const prod = provedorNfseFake({
    config: { ambiente: AMBIENTE_PRODUCAO, metodoEmissao: "annfs", serie: "1", proximoNumero: 1 },
    emitir: notaEmissor({ ambiente: AMBIENTE_PRODUCAO }),
    consultar: notaEmissor({ ambiente: AMBIENTE_PRODUCAO, status: "authorized", numero: "1", protocolo: "p" }),
    cancelar: notaEmissor({ ambiente: AMBIENTE_PRODUCAO, status: "authorized" }),
  });
  const leituraProd = provedorFake();
  const producao: AcessoProducaoNfse = {
    nfse: prod.provedor,
    chaveTitular: () => CHAVE_PROD_FALSA,
    titularId: () => PROD_TITULAR_ID,
    usuariosLiberados: () => op.liberadosProducao ?? `${ADMIN},${DONO_LIBERADO}`,
    empresa: leituraProd.provedor,
  };
  const { deps, logs } = montarDepsNfse(tabelas, sandbox.provedor, {
    producao,
    provedor: empresa.provedor,
    ativacaoDesligada: () => op.desligada === true,
  });
  deps.db = bancoComIndice(tabelas);
  const consultasUso: string[] = [];
  deps.usoNotasMes = (id) => {
    consultasUso.push(id);
    return op.uso instanceof Error ? Promise.reject(op.uso) : Promise.resolve(op.uso ?? { usadas: 0, limite: 50 });
  };
  const consultasSemLimite: string[] = [];
  deps.lojaSemLimite = (id) => {
    consultasSemLimite.push(id);
    return op.semLimite instanceof Error ? Promise.reject(op.semLimite) : Promise.resolve(op.semLimite ?? false);
  };
  let n = 0;
  const depsSalvar = { ...deps, novoId: () => `cfg-novo-${++n}` };
  const foto = () => JSON.stringify(tabelas);
  const chamadasEmissor = () => empresa.chamadas.length + sandbox.chamadas.length + prod.chamadas.length + leituraProd.chamadas.length;
  return { tabelas, deps, depsSalvar, logs, empresa, sandbox, prod, leituraProd, foto, chamadasEmissor, consultasUso, consultasSemLimite };
}

type L = Awaited<ReturnType<typeof lojas>>;

function pedidoCertificado(token: string) {
  const form = new FormData();
  form.append("certificado", new Blob([new TextEncoder().encode("pfx-falso")]), "loja.pfx");
  form.append("senha", "senha-falsa-123");
  return new Request("http://local/fiscal-certificado-enviar", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
}

const naoUsado = () => Promise.reject(new Error("não era para chamar"));
/** Fiscal 8: nota de produtos em produção NÃO liberada para ninguém. */
const SEM_PRODUTOS = {
  produtos: criarSpedyProdutos({ fetch: naoUsado, ambiente: "producao" }),
  decisaoProdutos: () => Promise.resolve("nao_decidida"),
  numeracao: { iniciar: naoUsado, encerrar: naoUsado },
};

/** Cada função fiscal, chamada por `token` sobre a OS/nota da loja `alvo`. */
const FUNCOES: Record<string, (l: L, token: string, alvo?: "admin" | "dono") => Promise<Response>> = {
  "fiscal-config-salvar": (l, t) => hSalvar(l.depsSalvar)(postJson(t, { regime_tributario: "mei", cnae: "9511-8/00", codigo_ibge_municipio: "3550308" })),
  "fiscal-empresa-criar": (l, t) => hCriar({ ...l.deps, agora: () => new Date("2026-12-16T15:00:00Z") })(postJson(t)),
  "fiscal-certificado-enviar": (l, t) => hCertificado(l.deps)(pedidoCertificado(t)),
  "fiscal-status-sincronizar": (l, t) => hStatus(l.deps)(postJson(t)),
  "fiscal-nfse-info": (l, t) => hInfo(l.deps)(postJson(t)),
  "fiscal-nfse-emitir": (l, t, alvo = "dono") =>
    hEmitir(l.deps)(postJson(t, { ordem_servico_id: alvo === "dono" ? OS_DONO : OS_ID, confirmarNotaReal: true })),
  "fiscal-nfse-consultar": (l, t, alvo = "dono") => hConsultar(l.deps)(postJson(t, { nota_id: alvo === "dono" ? NOTA_DONO : NOTA_ADMIN })),
  "fiscal-csc-salvar": (l, t) =>
    hCsc({ ...l.deps, produtos: criarSpedyProdutos({ fetch: () => Promise.reject(new Error("não era para chamar o emissor")) }), producao: { ...l.deps.producao!, ...SEM_PRODUTOS }, agora: () => "2026-12-27T12:00:00Z" })(
      postJson(t, { csc_id: "1", csc_token: "CSC-FALSO-0123456789ABCDEF" }),
    ),
  "fiscal-nfse-cancelar": (l, t, alvo = "dono") =>
    hCancelar(l.deps)(postJson(t, { nota_id: alvo === "dono" ? NOTA_DONO : NOTA_ADMIN, motivo: MOTIVO_CANCEL, confirmarCancelamento: true })),
};

Deno.test("recusados em TODAS as funções: dono sem liberação, funcionário, gerente e dono com o secret de emergência -> 403, nada chamado, nada gravado", async () => {
  const casos: { token: string; desligada?: boolean; corpo: Record<string, unknown> }[] = [
    { token: "token-lojista", corpo: { error: "Acesso negado" } },
    { token: "token-funcionario", corpo: { error: MSG_LIBERACAO.soDono, motivo: "so_dono_funcionario" } },
    { token: "token-gerente", corpo: { error: MSG_LIBERACAO.soDono, motivo: "so_dono_gerente" } },
    { token: "token-dono", desligada: true, corpo: { error: MSG_LIBERACAO.desligado, motivo: "fiscal_desligado" } },
  ];
  for (const [nome, chamar] of Object.entries(FUNCOES)) {
    for (const c of casos) {
      const l = await lojas({ desligada: c.desligada, notaDono: nota(NOTA_DONO, DONO_LIBERADO, OS_DONO) });
      const antes = l.foto();
      const r = await chamar(l, c.token);
      assertEquals(r.status, 403, `${nome} ${c.token}`);
      assertEquals(await r.json(), c.corpo, `${nome} ${c.token}`);
      assertEquals(l.chamadasEmissor(), 0, `${nome} ${c.token}: chamou o emissor`);
      assertEquals(l.foto(), antes, `${nome} ${c.token}: alterou o banco`);
    }
  }
});

Deno.test("admin com o secret de emergência ligado: passa em todas as funções como antes", async () => {
  for (const [nome, chamar] of Object.entries(FUNCOES)) {
    const l = await lojas({ desligada: true });
    const r = await chamar(l, "token-admin", "admin");
    assert(r.status !== 403 && r.status !== 401 && r.status !== 503, `${nome}: ${r.status} ${await r.text()}`);
  }
});

Deno.test("dono liberado salva a config: só a própria linha (user_id do token); a do admin intacta", async () => {
  const l = await lojas();
  const adminAntes = JSON.stringify(l.tabelas.fiscal_config[0]);
  const r = await FUNCOES["fiscal-config-salvar"](l, "token-dono");
  assertEquals(r.status, 200);
  const dono = l.tabelas.fiscal_config.find((c) => c.id === CFG_DONO)!;
  assertEquals([dono.user_id, dono.regime_tributario, dono.ambiente], [DONO_LIBERADO, "mei", "homologacao"]);
  assertEquals(JSON.stringify(l.tabelas.fiscal_config[0]), adminAntes);
});

Deno.test("dono liberado sem config: a nova nasce dele, em homologação e desativada", async () => {
  const l = await lojas();
  l.tabelas.fiscal_config.splice(1, 1);
  const r = await FUNCOES["fiscal-config-salvar"](l, "token-dono");
  assertEquals(r.status, 200);
  const nova = l.tabelas.fiscal_config.find((c) => c.user_id === DONO_LIBERADO)!;
  assertEquals([nova.empresa_id, nova.ambiente, nova.ativo], [null, "homologacao", false]);
});

Deno.test("dono liberado conecta ao emissor (homologação): empresa com os dados DELE, chave cifrada na config DELE", async () => {
  const l = await lojas({ donoSemEmpresa: true });
  const segAdmin = JSON.stringify(l.tabelas.fiscal_segredos[0]);
  const r = await FUNCOES["fiscal-empresa-criar"](l, "token-dono");
  assertEquals(r.status, 200, await r.clone().text());
  const criar = l.empresa.chamadas.filter((c) => c.metodo === "criarEmpresa");
  assertEquals(criar.length, 1);
  assertEquals((criar[0].args[0] as { cnpj: string }).cnpj, "98765432000198");
  const seg = l.tabelas.fiscal_segredos.find((s) => s.config_id === CFG_DONO)!;
  assert(String(seg.api_key_cifrada).length > 20 && !String(seg.api_key_cifrada).includes("chave"));
  assertEquals(l.tabelas.fiscal_config.find((c) => c.id === CFG_DONO)!.spedy_company_id, "emp-falsa-1");
  assertEquals(JSON.stringify(l.tabelas.fiscal_segredos[0]), segAdmin);
  assertEquals(l.tabelas.fiscal_config[0].spedy_company_id, "emp-falsa-1"); // a do admin já era essa (configNfse), intacta
});

Deno.test("dono liberado com o CNPJ da TITULAR: nunca vira titular (403), nada criado nem vinculado", async () => {
  const l = await lojas({ donoSemEmpresa: true, cnpjDono: CNPJ_TITULAR_FALSO });
  const antes = l.foto();
  const r = await FUNCOES["fiscal-empresa-criar"](l, "token-dono");
  assertEquals(r.status, 403);
  assertEquals(l.empresa.chamadas.filter((c) => c.metodo !== "lerEmpresaTitular").length, 0);
  assertEquals(l.foto(), antes);
});

Deno.test("dono liberado envia certificado e sincroniza status: empresa e chave DELE; config do admin intacta", async () => {
  const l = await lojas();
  const adminAntes = JSON.stringify(l.tabelas.fiscal_config[0]);
  assertEquals((await FUNCOES["fiscal-certificado-enviar"](l, "token-dono")).status, 200);
  const env = l.empresa.chamadas.find((c) => c.metodo === "enviarCertificado")!;
  assertEquals(env.args.slice(0, 2), ["emp-dono-1", CHAVE_DONO]);
  assertEquals((await FUNCOES["fiscal-status-sincronizar"](l, "token-dono")).status, 200);
  for (const c of l.empresa.chamadas.filter((x) => x.metodo === "lerEmpresa")) assertEquals(c.args, ["emp-dono-1", CHAVE_DONO]);
  assertEquals(l.tabelas.fiscal_config.find((c) => c.id === CFG_DONO)!.certificado_validade, "2027-05-01");
  assertEquals(JSON.stringify(l.tabelas.fiscal_config[0]), adminAntes);
  assertEquals(l.leituraProd.chamadas.length, 0);
});

Deno.test("dono liberado emite NFS-e de teste da PRÓPRIA OS: sandbox, chave dele, nota dele em homologação", async () => {
  const l = await lojas();
  const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(l.sandbox.quantas("emitir"), 1);
  assertEquals(l.sandbox.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_DONO);
  assertEquals(l.prod.chamadas.length, 0);
  const nova = l.tabelas.notas_fiscais.find((n) => n.origem_id === OS_DONO)!;
  assertEquals([nova.user_id, nova.ambiente, nova.emitida_por], [DONO_LIBERADO, "homologacao", DONO_LIBERADO]);
});

Deno.test("isolamento: dono liberado NÃO alcança OS nem nota da loja do admin (404, nada chamado nem gravado)", async () => {
  for (const nome of ["fiscal-nfse-emitir", "fiscal-nfse-consultar", "fiscal-nfse-cancelar"]) {
    const l = await lojas();
    const antes = l.foto();
    const r = await FUNCOES[nome](l, "token-dono", "admin");
    assertEquals(r.status, 404, `${nome}: ${await r.clone().text()}`);
    assertEquals(l.chamadasEmissor(), 0, nome);
    assertEquals(l.foto(), antes, nome);
  }
});

Deno.test("dono liberado consulta e cancela a PRÓPRIA nota de teste (sandbox, chave dele)", async () => {
  const l = await lojas({ notaDono: nota(NOTA_DONO, DONO_LIBERADO, OS_DONO) });
  assertEquals((await FUNCOES["fiscal-nfse-consultar"](l, "token-dono", "dono")).status, 200);
  assertEquals((await FUNCOES["fiscal-nfse-cancelar"](l, "token-dono", "dono")).status, 200);
  for (const c of l.sandbox.chamadas.filter((x) => x.metodo === "consultar" || x.metodo === "cancelar")) assertEquals(c.args[0], CHAVE_DONO);
  assertEquals(l.prod.chamadas.length, 0);
  assertEquals((await FUNCOES["fiscal-nfse-info"](l, "token-dono")).status, 200);
});

Deno.test("dono liberado salva o CSC da NFC-e (homologação): só na linha DELE; token cifrado; a do admin intacta", async () => {
  const l = await lojas();
  const segAdmin = JSON.stringify(l.tabelas.fiscal_segredos[0]);
  const r = await FUNCOES["fiscal-csc-salvar"](l, "token-dono");
  assertEquals([r.status, await r.json()], [200, { csc_configurado: true, emissor: "pendente" }]);
  const seg = l.tabelas.fiscal_segredos.find((x) => x.config_id === CFG_DONO)!;
  assertEquals(seg.csc_id, "1");
  assert(!JSON.stringify(l.tabelas).includes("CSC-FALSO-0123456789ABCDEF"));
  assertEquals(JSON.stringify(l.tabelas.fiscal_segredos[0]), segAdmin);
});

// ---------------------------------------------------------------------------
// Limite de notas do mês (D6)
// ---------------------------------------------------------------------------

Deno.test("LIMITE: dono liberado a 100% (50 de 50 e acima) -> 429 em português, nada chamado no emissor, nenhuma nota gravada", async () => {
  for (const uso of [{ usadas: 50, limite: 50 }, { usadas: 73, limite: 50 }, { usadas: 0, limite: 0 }]) {
    const l = await lojas({ uso });
    const notasAntes = l.tabelas.notas_fiscais.length;
    const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
    const corpo = await r.json();
    assertEquals(r.status, 429, JSON.stringify(uso));
    assertEquals(corpo, { error: `Sua loja atingiu o limite de ${uso.limite} notas deste mês. Fale com o suporte.`, motivo: "limite_notas" });
    assertEquals(l.chamadasEmissor(), 0);
    assertEquals(l.tabelas.notas_fiscais.length, notasAntes);
    assertEquals(l.consultasUso, [DONO_LIBERADO]);
    assert(l.tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "limite_notas"));
  }
});

Deno.test("LIMITE: dono liberado a 99% (49 de 50) emite normalmente", async () => {
  const l = await lojas({ uso: { usadas: 49, limite: 50 } });
  const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(l.sandbox.quantas("emitir"), 1);
});

Deno.test("LIMITE: uso ilegível (RPC fora ou valor estranho) -> 503 para o dono, nada chamado (falha fechada)", async () => {
  for (const uso of [new Error("rpc fora"), { usadas: Number.NaN, limite: 50 }, { usadas: 1, limite: -1 }, { usadas: 1.5, limite: 50 }]) {
    const l = await lojas({ uso });
    const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
    assertEquals([r.status, (await r.json()).motivo], [503, "limite_indisponivel"]);
    assertEquals(l.chamadasEmissor(), 0);
  }
});

Deno.test("SEM LIMITE: dono emite com qualquer uso, sem 429 e sem a consulta leve", async () => {
  for (const usadas of [0, 50, 5000]) {
    const l = await lojas({ uso: { usadas, limite: null, semLimite: true } });
    const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
    assertEquals(r.status, 200, await r.clone().text());
    assertEquals([l.consultasUso, l.consultasSemLimite], [[DONO_LIBERADO], []]);
  }
});

Deno.test("SEM LIMITE com o uso ilegível: emite SÓ se a consulta leve confirmar; senão 503 e nada chamado", async () => {
  const uso = new Error("rpc fora");
  const ok = await lojas({ uso, semLimite: true });
  assertEquals((await FUNCOES["fiscal-nfse-emitir"](ok, "token-dono", "dono")).status, 200);
  assertEquals(ok.consultasSemLimite, [DONO_LIBERADO]);
  assert(ok.tabelas.notas_fiscais.some((n) => n.origem_id === OS_DONO), "a nota fica gravada e entra na contagem");
  for (const semLimite of [false, new Error("fora"), "true" as unknown as boolean, null as unknown as boolean]) {
    const l = await lojas({ uso, semLimite });
    const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
    assertEquals([r.status, (await r.json()).motivo, l.chamadasEmissor()], [503, "limite_indisponivel", 0]);
  }
});

Deno.test("LIMITE atingido: a consulta leve não é usada para furar o 429", async () => {
  const l = await lojas({ uso: { usadas: 50, limite: 50, semLimite: false }, semLimite: true });
  assertEquals((await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono")).status, 429);
  assertEquals(l.consultasSemLimite, []);
});

Deno.test("LIMITE (regressão da loja titular): admin ACIMA do limite emite como antes e nem consulta o uso — homologação e produção", async () => {
  const l = await lojas({ uso: { usadas: 999, limite: 50 } });
  l.tabelas.notas_fiscais = [];
  const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-admin", "admin");
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(l.sandbox.quantas("emitir"), 1);
  assertEquals(l.consultasUso, []);
  const p = await lojas({ uso: new Error("nem deveria ser chamado") });
  p.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  p.tabelas.fiscal_segredos[0] = { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR };
  p.tabelas.notas_fiscais = [];
  const rp = await FUNCOES["fiscal-nfse-emitir"](p, "token-admin", "admin");
  assertEquals(rp.status, 200, await rp.clone().text());
  assertEquals(p.prod.quantas("emitir"), 1);
  assertEquals(p.consultasUso, []);
});

Deno.test("LIMITE: dono com config em produção continua 409 producao_nao_liberada (a trava de produção vem antes do limite)", async () => {
  const l = await lojas({ ambienteDono: "producao", uso: { usadas: 50, limite: 50 } });
  const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-dono", "dono");
  assertEquals([r.status, (await r.json()).motivo], [409, "producao_nao_liberada"]);
  assertEquals(l.consultasUso, []);
});

// ---------------------------------------------------------------------------
// Produção: o dono liberado NUNCA chega; o admin, como antes
// ---------------------------------------------------------------------------

Deno.test("PRODUÇÃO: dono liberado com config em produção, na lista FISCAL_PRODUCAO_USER_IDS, confirmarNotaReal e secrets -> recusado em todas as funções, nada chamado", async () => {
  const notaProdDono = nota(NOTA_DONO, DONO_LIBERADO, OS_DONO, { ambiente: "producao", status: "processando", spedy_id: "nf-prod-d1" });
  const esperado: Record<string, [number, string]> = {
    "fiscal-config-salvar": [403, "producao_manual"],
    "fiscal-empresa-criar": [403, "producao_manual"],
    "fiscal-certificado-enviar": [403, "producao_manual"],
    "fiscal-status-sincronizar": [409, "producao_nao_liberada"],
    "fiscal-nfse-info": [409, "producao_nao_liberada"],
    "fiscal-nfse-emitir": [409, "producao_nao_liberada"],
    "fiscal-nfse-consultar": [409, "producao_nao_liberada"],
    "fiscal-nfse-cancelar": [409, "producao_nao_liberada"],
    "fiscal-csc-salvar": [409, "producao_nao_liberada"],
  };
  for (const [nome, chamar] of Object.entries(FUNCOES)) {
    const l = await lojas({ ambienteDono: "producao", notaDono: nome === "fiscal-nfse-cancelar" ? { ...notaProdDono, status: "autorizada" } : notaProdDono });
    const configsAntes = JSON.stringify([l.tabelas.fiscal_config, l.tabelas.fiscal_segredos, l.tabelas.notas_fiscais]);
    const r = await chamar(l, "token-dono", "dono");
    const corpo = await r.json();
    assertEquals([r.status, corpo.motivo], esperado[nome], `${nome}: ${JSON.stringify(corpo)}`);
    assertEquals(l.chamadasEmissor(), 0, `${nome}: chamou o emissor`);
    assertEquals(JSON.stringify([l.tabelas.fiscal_config, l.tabelas.fiscal_segredos, l.tabelas.notas_fiscais]), configsAntes, nome);
    if (esperado[nome][0] === 409) { // trava comum
      // Fiscal 8: o CSC de produção passa pelas travas de emissão.
      // D3: o dono agora tem trava própria. Continua recusado com o MESMO status e motivo; só o
      // evento ficou mais preciso: emitir = loja não liberada; ler/cancelar = sem empresa real ativa.
      const evento = nome === "fiscal-nfse-emitir" || nome === "fiscal-csc-salvar" ? "producao_nao_liberada" : "producao_sem_empresa";
      assertEquals(l.tabelas.notas_fiscais_eventos.map((e) => (e.payload as Linha).motivo), [evento], nome);
    }
  }
});

Deno.test("PRODUÇÃO (regressão da loja titular): admin emite e consulta como antes — URL/chave de produção, nota 'producao'", async () => {
  const l = await lojas();
  l.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  l.tabelas.fiscal_segredos[0] = { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR };
  l.tabelas.notas_fiscais = [];
  const r = await FUNCOES["fiscal-nfse-emitir"](l, "token-admin", "admin");
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals(l.prod.quantas("emitir"), 1);
  assertEquals(l.prod.chamadas.find((c) => c.metodo === "emitir")!.args[0], CHAVE_PROD_FALSA);
  assertEquals(l.sandbox.chamadas.length, 0);
  const n = l.tabelas.notas_fiscais.find((x) => x.origem_id === OS_ID)!;
  assertEquals([n.ambiente, n.user_id], ["producao", ADMIN]);
  // Sem confirmarNotaReal: 409 como antes.
  const l2 = await lojas();
  l2.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  l2.tabelas.fiscal_segredos[0] = { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR };
  const r2 = await hEmitir(l2.deps)(postJson("token-admin", { ordem_servico_id: OS_ID }));
  assertEquals([r2.status, (await r2.json()).motivo], [409, "confirmacao_nota_real"]);
  // Admin fora da lista FISCAL_PRODUCAO_USER_IDS: 409 producao_nao_liberada como antes (evento com o motivo antigo).
  const l3 = await lojas({ liberadosProducao: DONO_LIBERADO });
  l3.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  l3.tabelas.fiscal_segredos[0] = { id: "seg-1", config_id: CONFIG_ID, api_key_cifrada: MARCADOR_TITULAR };
  const r3 = await FUNCOES["fiscal-nfse-emitir"](l3, "token-admin", "admin");
  assertEquals([r3.status, (await r3.json()).motivo], [409, "producao_nao_liberada"]);
  assert(l3.tabelas.notas_fiscais_eventos.some((e) => (e.payload as Linha).motivo === "producao_nao_liberada"));
  assertEquals(l3.chamadasEmissor(), 0);
});

Deno.test("PRODUÇÃO (regressão): admin com config em produção continua recusado em criar empresa/certificado (configurado à mão)", async () => {
  for (const nome of ["fiscal-empresa-criar", "fiscal-certificado-enviar"]) {
    const l = await lojas();
    l.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
    const r = await FUNCOES[nome](l, "token-admin", "admin");
    assertEquals([r.status, (await r.json()).motivo], [403, "producao_manual"], nome);
    assertEquals(l.chamadasEmissor(), 0, nome);
  }
});

Deno.test("PRODUÇÃO (regressão): sem conseguir ler o freio, nem o admin da lista salva o CSC de produção (Fiscal 8)", async () => {
  const l = await lojas();
  l.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  const antes = JSON.stringify(l.tabelas.fiscal_segredos);
  const r1 = await FUNCOES["fiscal-csc-salvar"](l, "token-admin");
  assertEquals([r1.status, (await r1.json()).motivo, JSON.stringify(l.tabelas.fiscal_segredos)], [503, "producao_desligada", antes]);
  const l2 = await lojas({ liberadosProducao: DONO_LIBERADO });
  l2.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", spedy_company_id: PROD_TITULAR_ID });
  const r2 = await FUNCOES["fiscal-csc-salvar"](l2, "token-admin");
  assertEquals([r2.status, (await r2.json()).motivo], [503, "producao_desligada"]);
});

Deno.test("PRODUÇÃO (regressão): admin salva a config da loja em produção como antes (ambiente não muda)", async () => {
  const l = await lojas();
  l.tabelas.fiscal_config[0] = configNfse({ ambiente: "producao", ativo: false, spedy_company_id: PROD_TITULAR_ID });
  const r = await FUNCOES["fiscal-config-salvar"](l, "token-admin");
  assertEquals(r.status, 200);
  assertEquals([l.tabelas.fiscal_config[0].ambiente, l.tabelas.fiscal_config[0].regime_tributario], ["producao", "mei"]);
});

Deno.test("nenhuma função fiscal ainda usa autenticarAdmin, e todas chamam autenticarDonoLiberado", async () => {
  const raiz = new URL("../../", import.meta.url);
  const arquivos = [
    "fiscal-config-salvar/salvarConfig.ts",
    "fiscal-empresa-criar/criarEmpresa.ts",
    "fiscal-certificado-enviar/enviarCertificado.ts",
    "fiscal-status-sincronizar/sincronizarStatus.ts",
    "fiscal-nfse-emitir/emitirNfse.ts",
    "fiscal-nfse-consultar/consultarNfse.ts",
    "fiscal-nfse-cancelar/cancelarNfse.ts",
    "fiscal-nfse-info/infoNfse.ts",
    "fiscal-cidade-verificar/verificarCidade.ts",
    "fiscal-csc-salvar/salvarCsc.ts",
    "fiscal-termos-aceitar/aceitarTermos.ts",
    "fiscal-producao-ativar/ativar.ts",
    "fiscal-produtos-emitir/emitirProdutos.ts",
    "fiscal-produtos-consultar/consultarProdutos.ts",
    "fiscal-produtos-numeracao/gravarNumeracao.ts",
    "fiscal-produtos-cancelar/cancelarProdutos.ts",
  ];
  for (const a of arquivos) {
    const fonte = await Deno.readTextFile(new URL(a, raiz));
    assert(fonte.includes("autenticarDonoLiberado("), `${a} sem autenticarDonoLiberado`);
    assert(!fonte.includes("autenticarAdmin"), `${a} ainda cita autenticarAdmin`);
  }
  // Toda pasta fiscal-* tem de estar na lista acima (função nova não escapa da trava).
  const pastas: string[] = [];
  for await (const e of Deno.readDir(raiz)) if (e.isDirectory && e.name.startsWith("fiscal-")) pastas.push(e.name);
  for (const p of pastas) assert(arquivos.some((a) => a.startsWith(`${p}/`)), `função ${p} fora da lista de autenticarDonoLiberado`);
});
