// deno test supabase/functions/fiscal-cidade-verificar/
// Verificação de cidade atendida (só leitura, produção da Spedy) com fakes:
// nenhuma chamada de rede, chave FALSA.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { MunicipioNfse, ProvedorMunicipio } from "../_shared/fiscal/nfse.ts";
import { ErroNfse, MSG_NFSE } from "../_shared/fiscal/spedyNfse.ts";
import { bancoFake } from "../_shared/testes/bancoFake.ts";
import { ADMIN, postJson, STATUS_DONO, TOKENS } from "../_shared/testes/fiscalFake.ts";
import {
  classificarMunicipio,
  criarHandler,
  type Dependencias,
  JANELA_LIMITE_MS,
  LIMITE_CONSULTAS,
  MSG_CIDADE,
} from "./verificarCidade.ts";

const CHAVE_PROD_FALSA = "chave-producao-falsa-7777";
const IBGE = "3503307";

const prov = (extra: Partial<ProvedorMunicipio> = {}): ProvedorMunicipio => ({
  codigo: "nacional",
  nome: "Emissor Nacional",
  regimes: ["simplesNacional", "simplesNacionalMEI"],
  metodoEmissao: "annfs",
  autenticacao: "certificate",
  ...extra,
});

const mun = (provedores: ProvedorMunicipio[]): MunicipioNfse => ({ codigoIbge: IBGE, nome: "Araras", uf: "SP", provedores });

type Roteiro = MunicipioNfse | null | Error;

function montar(o: {
  municipio?: Roteiro | (() => Roteiro);
  chave?: string;
  config?: Record<string, unknown>[];
  falharBanco?: boolean;
  relogio?: { t: number };
  desligada?: boolean;
} = {}) {
  const chamadas: unknown[][] = [];
  const logs: string[] = [];
  const tabelas = { fiscal_config: o.config ?? [{ id: "cfg", user_id: ADMIN, empresa_id: null, regime_tributario: "simples_nacional" }] };
  const deps: Dependencias = {
    usuarioDoToken: (t) => Promise.resolve(TOKENS[t] ?? null),
    ehAdmin: (id) => Promise.resolve(id === ADMIN),
    acessoDono: (id) => Promise.resolve(STATUS_DONO[id] ?? "nao_liberado"),
    ativacaoDesligada: () => o.desligada === true,
    db: bancoFake(tabelas, o.falharBanco ? () => "banco fora" : undefined),
    nfseProducao: {
      lerMunicipio: (ibge, chave) => {
        chamadas.push([ibge, chave]);
        const r = typeof o.municipio === "function" ? o.municipio() : o.municipio === undefined ? mun([prov()]) : o.municipio;
        return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
      },
    },
    chaveProducao: () => o.chave ?? CHAVE_PROD_FALSA,
    agoraMs: o.relogio ? () => o.relogio!.t : undefined,
    log: (passo, d) => logs.push(`${passo} ${JSON.stringify(d ?? {})}`),
  };
  return { handler: criarHandler(deps), chamadas, logs };
}

const pedir = async (handler: (r: Request) => Promise<Response>, corpo: unknown = { codigo_ibge: IBGE }, token = "token-admin") => {
  const r = await handler(postJson(token, corpo));
  const texto = await r.text();
  return { status: r.status, texto, corpo: JSON.parse(texto) };
};

const semChave = (textos: string[]) => textos.every((t) => !t.includes(CHAVE_PROD_FALSA));

Deno.test("código IBGE inválido: 400 sem chamar a Spedy", async () => {
  const { handler, chamadas } = montar();
  for (const corpo of [{}, { codigo_ibge: "" }, { codigo_ibge: "123456" }, { codigo_ibge: "35033070" }, { codigo_ibge: "35a3307" },
    { codigo_ibge: 3503307 }, { codigo_ibge: "0503307" }, { codigo_ibge: "9503307" }, { codigo_ibge: "../3503" }, null, []]) {
    const r = await pedir(handler, corpo);
    assertEquals([r.status, r.corpo.error], [400, MSG_CIDADE.codigo], JSON.stringify(corpo));
  }
  const r = await pedir(handler, { codigo_ibge: IBGE, regime: "lucro_real" });
  assertEquals([r.status, r.corpo.error], [400, MSG_CIDADE.regimeInvalido]);
  assertEquals(chamadas.length, 0);
});

Deno.test("não autenticado: 401 sem chamar a Spedy; GET: 405", async () => {
  const { handler, chamadas } = montar();
  assertEquals((await handler(postJson(undefined, { codigo_ibge: IBGE }))).status, 401);
  assertEquals((await handler(postJson("token-que-nao-existe", { codigo_ibge: IBGE }))).status, 401);
  assertEquals((await handler(new Request("http://local/x", { method: "GET" }))).status, 405);
  assertEquals(chamadas.length, 0);
});

Deno.test("Parte D: dono liberado (sem fiscal_config) consulta; produção com a chave de produção", async () => {
  const { handler, chamadas } = montar({ config: [] });
  const r = await pedir(handler, { codigo_ibge: IBGE }, "token-dono");
  assertEquals(r.status, 200);
  assertEquals(r.corpo.status, "atendida");
  assertEquals(chamadas, [[IBGE, CHAVE_PROD_FALSA]]);
});

Deno.test("Parte D: dono sem liberação, funcionário e gerente: 403 sem chamar a Spedy (antes: qualquer autenticado)", async () => {
  const { handler, chamadas } = montar({ config: [] });
  const lojista = await pedir(handler, { codigo_ibge: IBGE }, "token-lojista");
  assertEquals(lojista.status, 403);
  assertEquals(lojista.corpo, { error: "Acesso negado" });
  for (const t of ["token-funcionario", "token-gerente"]) {
    const r = await pedir(handler, { codigo_ibge: IBGE }, t);
    assertEquals(r.status, 403, t);
    assert(String(r.corpo.motivo).startsWith("so_dono_"), t);
  }
  assertEquals(chamadas.length, 0);
});

Deno.test("Parte D: FISCAL_ATIVACAO_DESLIGADA recusa o dono liberado; o admin continua", async () => {
  const { handler, chamadas } = montar({ desligada: true });
  const dono = await pedir(handler, { codigo_ibge: IBGE }, "token-dono");
  assertEquals(dono.status, 403);
  assertEquals(dono.corpo.motivo, "fiscal_desligado");
  assertEquals(chamadas.length, 0);
  assertEquals((await pedir(handler, { codigo_ibge: IBGE }, "token-admin")).status, 200);
});

Deno.test("cidade com annfs para o regime: atendida, com nome e UF e sem a chave", async () => {
  const { handler, logs } = montar();
  const r = await pedir(handler);
  assertEquals(r.corpo, { status: "atendida", mensagem: MSG_CIDADE.atendida, municipio: { nome: "Araras", uf: "SP" }, regime: "simples_nacional" });
  assert(semChave([r.texto, ...logs]));
});

Deno.test("regime: o do corpo vence o da configuração; MEI precisa de annfs com simplesNacionalMEI", async () => {
  const soSimples = mun([prov({ regimes: ["simplesNacional"] })]);
  const a = montar({ municipio: soSimples });
  assertEquals((await pedir(a.handler)).corpo.status, "atendida");
  assertEquals((await pedir(a.handler, { codigo_ibge: IBGE, regime: "mei" })).corpo.status, "nao_atendida");

  const b = montar({ municipio: soSimples, config: [{ id: "c", user_id: ADMIN, empresa_id: null, regime_tributario: "mei" }] });
  const r = await pedir(b.handler);
  assertEquals([r.corpo.status, r.corpo.motivo, r.corpo.regime], ["nao_atendida", "sem_emissor_nacional", "mei"]);
});

Deno.test("sem regime (corpo e configuração): atendida se annfs cobre Simples Nacional ou MEI", async () => {
  const { handler } = montar({ config: [], municipio: mun([prov({ regimes: ["simplesNacionalMEI"] })]) });
  const r = await pedir(handler);
  assertEquals([r.corpo.status, r.corpo.regime], ["atendida", null]);
  // Leitura da configuração falhou: segue como "sem regime", não derruba.
  const f = montar({ falharBanco: true });
  assertEquals((await pedir(f.handler)).corpo.status, "atendida");
});

Deno.test("regime da configuração fora do suportado: nao_atendida por regime, sem chamar a Spedy", async () => {
  const { handler, chamadas } = montar({ config: [{ id: "c", user_id: ADMIN, empresa_id: null, regime_tributario: "lucro_presumido" }] });
  const r = await pedir(handler);
  assertEquals([r.corpo.status, r.corpo.motivo, r.corpo.mensagem], ["nao_atendida", "regime_nao_suportado", MSG_CIDADE.regime]);
  assertEquals(chamadas.length, 0);
});

Deno.test("cidade sem annfs ou só com outro método: nao_atendida", async () => {
  const casos: MunicipioNfse[] = [
    mun([prov({ codigo: "sigiss", metodoEmissao: "normal", autenticacao: "userName" })]),
    mun([prov({ codigo: "portal", metodoEmissao: "alt", autenticacao: "token" })]),
    mun([prov({ regimes: ["regimeNormal"] })]), // annfs, mas não para Simples/MEI
  ];
  for (const m of casos) {
    const { handler } = montar({ municipio: m });
    const r = await pedir(handler);
    assertEquals([r.status, r.corpo.status, r.corpo.motivo, r.corpo.mensagem], [200, "nao_atendida", "sem_emissor_nacional", MSG_CIDADE.semEmissorNacional]);
  }
  for (const m of [null, mun([])]) {
    const { handler } = montar({ municipio: m });
    const r = await pedir(handler);
    assertEquals([r.corpo.status, r.corpo.motivo, r.corpo.mensagem], ["nao_atendida", "cidade_nao_integrada", MSG_CIDADE.naoIntegrada]);
  }
});

Deno.test("erro da Spedy ou da rede: indisponivel (nunca nao_atendida), sem vazar chave nem detalhe", async () => {
  const erros: Error[] = [
    new ErroNfse("rede", MSG_NFSE.rede, true),
    new ErroNfse("tempo_esgotado", MSG_NFSE.tempo_esgotado, true),
    new ErroNfse("indisponivel", MSG_NFSE.indisponivel, true, 503, `detalhe com ${CHAVE_PROD_FALSA}`),
    new ErroNfse("chave_invalida", MSG_NFSE.chave_invalida, false, 401),
    new ErroNfse("limite", MSG_NFSE.limite, false, 429),
    new ErroNfse("validacao", MSG_NFSE.validacao, false, 400, "detalhe"),
    new ErroNfse("resposta_invalida", MSG_NFSE.resposta_invalida, false),
    new TypeError(`algo quebrou ${CHAVE_PROD_FALSA}`),
  ];
  for (const e of erros) {
    const { handler, logs } = montar({ municipio: e });
    const r = await pedir(handler);
    assertEquals([r.status, r.corpo.status, r.corpo.mensagem], [200, "indisponivel", MSG_CIDADE.indisponivel], e.message);
    assert(semChave([r.texto, ...logs]), e.message);
    assert(!logs.join("").includes("detalhe"));
  }
});

Deno.test("sem o secret de produção: indisponivel, sem chamar a Spedy e sem citar secret na resposta", async () => {
  for (const vazio of ["", "   "]) {
    const { handler, chamadas, logs } = montar({ chave: vazio });
    const r = await pedir(handler);
    assertEquals(r.status, 200);
    assertEquals(r.corpo, { status: "indisponivel", mensagem: MSG_CIDADE.indisponivel, municipio: null, regime: "simples_nacional" });
    assert(!/SPEDY|secret|chave/i.test(r.texto));
    assertEquals(chamadas.length, 0);
    assert(logs.some((l) => l.includes("sem secret")));
  }
});

Deno.test("cache por código IBGE: repete sem chamar a Spedy até expirar; erro não entra no cache", async () => {
  const relogio = { t: 1_000_000 };
  const { handler, chamadas } = montar({ relogio });
  await pedir(handler);
  await pedir(handler, { codigo_ibge: IBGE }, "token-lojista");
  assertEquals(chamadas.length, 1);
  relogio.t += 11 * 60_000;
  await pedir(handler);
  assertEquals(chamadas.length, 2);

  let falha = true;
  const comErro = montar({ municipio: () => (falha ? new ErroNfse("rede", MSG_NFSE.rede, true) : mun([prov()])) });
  assertEquals((await pedir(comErro.handler)).corpo.status, "indisponivel");
  falha = false;
  assertEquals((await pedir(comErro.handler)).corpo.status, "atendida");
  assertEquals(comErro.chamadas.length, 2);
});

Deno.test("limite por usuário: passou do limite de consultas à Spedy, 429 indisponivel; outro usuário segue; janela libera", async () => {
  const relogio = { t: 5_000_000 };
  const { handler, chamadas } = montar({ relogio });
  const ibges = Array.from({ length: LIMITE_CONSULTAS + 1 }, (_, i) => String(3500001 + i));
  for (const ibge of ibges.slice(0, LIMITE_CONSULTAS)) assertEquals((await pedir(handler, { codigo_ibge: ibge })).status, 200);
  const r = await pedir(handler, { codigo_ibge: ibges.at(-1) });
  assertEquals([r.status, r.corpo.status, r.corpo.motivo], [429, "indisponivel", "limite"]);
  assertEquals(chamadas.length, LIMITE_CONSULTAS);
  // O que já está no cache continua respondendo.
  assertEquals((await pedir(handler, { codigo_ibge: ibges[0] })).status, 200);
  assertEquals((await pedir(handler, { codigo_ibge: ibges.at(-1) }, "token-dono")).status, 200);
  relogio.t += JANELA_LIMITE_MS;
  assertEquals((await pedir(handler, { codigo_ibge: "3509999" })).status, 200);
});

Deno.test("OPTIONS responde CORS", async () => {
  const { handler } = montar();
  assertEquals((await handler(new Request("http://local/x", { method: "OPTIONS" }))).status, 200);
});

Deno.test("classificarMunicipio: regra pura", () => {
  assertEquals(classificarMunicipio(null, ["simplesNacional"]), { status: "nao_atendida", motivo: "cidade_nao_integrada" });
  assertEquals(classificarMunicipio(mun([prov()]), ["simplesNacional"]), { status: "atendida" });
  assertEquals(classificarMunicipio(mun([prov({ metodoEmissao: "normal" }), prov({ regimes: ["simplesNacional"] })]), ["simplesNacional"]), { status: "atendida" });
  assertEquals(classificarMunicipio(mun([prov({ metodoEmissao: null })]), ["simplesNacional"]), { status: "nao_atendida", motivo: "sem_emissor_nacional" });
});
