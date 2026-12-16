// deno test supabase/functions/consultar-cnpj/
// Sem internet: o fetch é falso. CNPJs de exemplo, inventados, só com os dígitos
// verificadores certos (nenhum CNPJ real).
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { cnpjValido } from "./cnpj.ts";
import { criarHandler, type Dependencias, MSG } from "./consultar.ts";
import { capitalizar, normalizarBrasilApi, normalizarCnpjWs } from "./fontes.ts";

const CNPJ = "11222333000181"; // exemplo clássico, obviamente falso
const CNPJ_MASCARA = "11.222.333/0001-81";
const USUARIO = "11111111-1111-1111-1111-111111111111";

// Resposta no formato do Minha Receita/BrasilAPI, com sócios, CPF mascarado e telefone
// (que NÃO podem sair da função).
const BRASILAPI_OK = {
  cnpj: CNPJ,
  razao_social: "EMPRESA EXEMPLO DE TESTE LTDA",
  nome_fantasia: "LOJA EXEMPLO",
  email: "CONTATO@EXEMPLO.TESTE",
  cep: "01001000",
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS FLORES",
  numero: "100",
  complemento: "SALA 2",
  bairro: "CENTRO",
  municipio: "CIDADE EXEMPLO",
  uf: "sp",
  codigo_municipio: 7107,
  codigo_municipio_ibge: 3550308,
  cnae_fiscal: 9511800,
  opcao_pelo_simples: true,
  opcao_pelo_mei: false,
  ddd_telefone_1: "1199999999",
  qsa: [{ nome_socio: "FULANO DE TAL EXEMPLO", cnpj_cpf_do_socio: "***123456**", qualificacao_socio: "Sócio" }],
};

const CNPJWS_OK = {
  razao_social: "EMPRESA EXEMPLO DE TESTE LTDA",
  socios: [{ nome: "FULANO DE TAL EXEMPLO", cpf_cnpj_socio: "***123456**" }],
  simples: { simples: "Sim", mei: "Não" },
  estabelecimento: {
    nome_fantasia: "LOJA EXEMPLO",
    email: null,
    cep: "01001000",
    tipo_logradouro: "RUA",
    logradouro: "DAS FLORES",
    numero: "100",
    complemento: null,
    bairro: "CENTRO",
    ddd1: "11",
    telefone1: "99999999",
    cidade: { id: 1, nome: "CIDADE EXEMPLO", ibge_id: 3550308, siafi_id: "7107" },
    estado: { id: 1, nome: "Exemplo", sigla: "SP", ibge_id: 35 },
    atividade_principal: { id: "9511800", subclasse: "9511-8/00", descricao: "Reparação" },
  },
};

type Resposta = { status: number; corpo?: unknown } | "falha" | "trava";

/** fetch falso: devolve por host; "trava" só termina quando o sinal aborta. */
function fetchFalso(porHost: Record<string, Resposta>) {
  const chamadas: string[] = [];
  const f = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    chamadas.push(url);
    const host = new URL(url).host;
    const r = porHost[host];
    if (!r || r === "falha") return Promise.reject(new TypeError("falha de rede"));
    if (r === "trava") {
      return new Promise((_, rejeitar) => {
        init?.signal?.addEventListener("abort", () => rejeitar(new DOMException("abortado", "AbortError")));
      });
    }
    return Promise.resolve(new Response(r.corpo === undefined ? null : JSON.stringify(r.corpo), { status: r.status }));
  };
  return { fetch: f as typeof fetch, chamadas };
}

function montar(porHost: Record<string, Resposta>, extra: Partial<Dependencias> = {}) {
  const ff = fetchFalso(porHost);
  const logs: string[] = [];
  const handler = criarHandler({
    usuarioDoToken: (t) => Promise.resolve(t === "token-ok" ? USUARIO : null),
    fetch: ff.fetch,
    agora: () => new Date("2026-12-16T12:00:00Z"),
    log: (p, d) => logs.push(`${p} ${JSON.stringify(d ?? {})}`),
    temposMs: [50, 50],
    ...extra,
  });
  return { handler, chamadas: ff.chamadas, logs };
}

const post = (corpo: unknown, token: string | null = "token-ok") =>
  new Request("http://local/consultar-cnpj", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(corpo),
  });

const BRASIL = "brasilapi.com.br";
const WS = "publica.cnpj.ws";

Deno.test("cnpjValido: dígitos verificadores, máscara e sequências repetidas", () => {
  assert(cnpjValido(CNPJ));
  assert(cnpjValido(CNPJ_MASCARA));
  assertFalse(cnpjValido("11222333000182"));
  assertFalse(cnpjValido("11111111111111"));
  assertFalse(cnpjValido("1122233300018"));
  assertFalse(cnpjValido(""));
  assertFalse(cnpjValido(null));
});

Deno.test("sem token ou token inválido: 401 e nenhuma consulta", async () => {
  const { handler, chamadas } = montar({ [BRASIL]: { status: 200, corpo: BRASILAPI_OK } });
  assertEquals((await handler(post({ cnpj: CNPJ }, null))).status, 401);
  assertEquals((await handler(post({ cnpj: CNPJ }, "token-ruim"))).status, 401);
  assertEquals(chamadas.length, 0);
});

Deno.test("CNPJ inválido: 400 em português e nenhuma consulta à fonte", async () => {
  const { handler, chamadas } = montar({ [BRASIL]: { status: 200, corpo: BRASILAPI_OK } });
  for (const cnpj of ["11222333000182", "00000000000000", "123", "", 12, null]) {
    const r = await handler(post({ cnpj }));
    assertEquals(r.status, 400, String(cnpj));
    assertEquals((await r.json()).error, MSG.invalido);
  }
  assertEquals(chamadas.length, 0);
});

Deno.test("aceita CNPJ com máscara e consulta só com os dígitos", async () => {
  const { handler, chamadas } = montar({ [BRASIL]: { status: 200, corpo: BRASILAPI_OK } });
  const r = await handler(post({ cnpj: CNPJ_MASCARA }));
  assertEquals(r.status, 200);
  assertEquals(chamadas, [`https://brasilapi.com.br/api/cnpj/v1/${CNPJ}`]);
});

Deno.test("principal OK: só os campos permitidos, normalizados, sem sócios, CPF nem telefone", async () => {
  const { handler, chamadas, logs } = montar({ [BRASIL]: { status: 200, corpo: BRASILAPI_OK } });
  const r = await handler(post({ cnpj: CNPJ }));
  assertEquals(r.status, 200);
  const texto = await r.clone().text();
  const { dados } = await r.json();
  assertEquals(dados, {
    razaoSocial: "EMPRESA EXEMPLO DE TESTE LTDA",
    nomeFantasia: "LOJA EXEMPLO",
    email: "contato@exemplo.teste",
    cep: "01001000",
    logradouro: "Rua das Flores",
    numero: "100",
    complemento: "Sala 2",
    bairro: "Centro",
    cidade: "Cidade Exemplo",
    uf: "SP",
    codigoIbge: "3550308",
    cnaePrincipal: "9511800",
    regimeSugerido: "simples_nacional",
    fonte: "brasilapi",
    consultadoEm: "2026-12-16T12:00:00.000Z",
  });
  for (const proibido of ["qsa", "socio", "FULANO", "123456", "telefone", "9999", "7107", "codigo_municipio"]) {
    assertFalse(texto.includes(proibido), proibido);
  }
  assertEquals(chamadas.length, 1, "não chama a reserva quando a principal responde");
  // Log sem CNPJ e sem nada da resposta.
  for (const l of logs) {
    assertFalse(l.includes(CNPJ) || l.includes("EXEMPLO") || l.includes("FULANO"), l);
  }
});

Deno.test("regime: MEI -> mei, Simples -> simples_nacional, outros -> vazio (não adivinha)", () => {
  const base = { razao_social: "EXEMPLO" };
  assertEquals(normalizarBrasilApi({ ...base, opcao_pelo_mei: true, opcao_pelo_simples: true })?.regimeSugerido, "mei");
  assertEquals(normalizarBrasilApi({ ...base, opcao_pelo_mei: false, opcao_pelo_simples: true })?.regimeSugerido, "simples_nacional");
  assertEquals(normalizarBrasilApi({ ...base, opcao_pelo_mei: false, opcao_pelo_simples: false })?.regimeSugerido, null);
  assertEquals(normalizarBrasilApi({ ...base, opcao_pelo_mei: null, opcao_pelo_simples: null })?.regimeSugerido, null);
  assertEquals(normalizarBrasilApi({ ...base, opcao_pelo_simples: "S" })?.regimeSugerido, null, "só boolean true conta");

  const ws = (simples: unknown) => normalizarCnpjWs({ ...base, simples })?.regimeSugerido;
  assertEquals(ws({ simples: "Sim", mei: "Sim" }), "mei");
  assertEquals(ws({ simples: "Sim", mei: "Não" }), "simples_nacional");
  assertEquals(ws({ simples: "S", mei: "N" }), "simples_nacional");
  assertEquals(ws({ simples: "Não", mei: "Não" }), null);
  assertEquals(ws(null), null);
});

Deno.test("IBGE: só 7 dígitos (nunca o código da Receita); CNAE: 7 dígitos com zero à esquerda", () => {
  const base = { razao_social: "EXEMPLO" };
  assertEquals(normalizarBrasilApi({ ...base, codigo_municipio_ibge: "3550308" })?.codigoIbge, "3550308");
  assertEquals(normalizarBrasilApi({ ...base, codigo_municipio_ibge: 3550308 })?.codigoIbge, "3550308");
  assertEquals(normalizarBrasilApi({ ...base, codigo_municipio: 7107 })?.codigoIbge, null, "não usa o código da Receita");
  assertEquals(normalizarBrasilApi({ ...base, codigo_municipio_ibge: 355030 })?.codigoIbge, null);
  assertEquals(normalizarBrasilApi({ ...base, cnae_fiscal: 9511800 })?.cnaePrincipal, "9511800");
  assertEquals(normalizarBrasilApi({ ...base, cnae_fiscal: "9511-8/00" })?.cnaePrincipal, "9511800");
  assertEquals(normalizarBrasilApi({ ...base, cnae_fiscal: 111301 })?.cnaePrincipal, "0111301", "CNAE de 6 dígitos ganha o zero");
  assertEquals(normalizarBrasilApi({ ...base, cnae_fiscal: null })?.cnaePrincipal, null);
  assertEquals(normalizarBrasilApi({ ...base, cep: 1001000 })?.cep, "01001000");
  assertEquals(normalizarCnpjWs({ ...base, estabelecimento: { cidade: { ibge_id: 3550308, siafi_id: "7107" } } })?.codigoIbge, "3550308");
  assertEquals(normalizarCnpjWs({ ...base, estabelecimento: { atividade_principal: { id: "9511800", subclasse: "9511-8/00" } } })?.cnaePrincipal, "9511800");
});

Deno.test("normalização: endereço capitalizado, e-mail inválido some, logradouro sem tipo repetido", () => {
  assertEquals(capitalizar("JARDIM DAS ACACIAS E DO SOL"), "Jardim das Acacias e do Sol");
  const d = normalizarBrasilApi({ razao_social: "EXEMPLO", email: "sem-arroba", descricao_tipo_de_logradouro: "RUA", logradouro: "RUA DAS FLORES" });
  assertEquals(d?.email, null);
  assertEquals(d?.logradouro, "Rua das Flores");
  assertEquals(normalizarBrasilApi({ razao_social: "  " }), null, "sem razão social não serve");
  // MEI: a razão social pode ter o nome e dígitos de CPF; fica como veio, sem tratamento extra.
  assertEquals(normalizarBrasilApi({ razao_social: "FULANO EXEMPLO 12345678900" })?.razaoSocial, "FULANO EXEMPLO 12345678900");
});

Deno.test("não encontrado nas duas fontes: 404 em português", async () => {
  const { handler, chamadas } = montar({ [BRASIL]: { status: 404, corpo: { message: "x" } }, [WS]: { status: 404, corpo: {} } });
  const r = await handler(post({ cnpj: CNPJ }));
  assertEquals(r.status, 404);
  assertEquals((await r.json()).error, MSG.naoEncontrado);
  assertEquals(chamadas.length, 2);
});

Deno.test("principal não achou, reserva achou (CNPJ novo): usa a reserva", async () => {
  const { handler } = montar({ [BRASIL]: { status: 404 }, [WS]: { status: 200, corpo: CNPJWS_OK } });
  const r = await handler(post({ cnpj: CNPJ }));
  assertEquals(r.status, 200);
  const { dados } = await r.json();
  assertEquals(dados.fonte, "cnpjws");
  assertEquals(dados.regimeSugerido, "simples_nacional");
  assertEquals(dados.codigoIbge, "3550308");
});

Deno.test("principal fora do ar, com reserva: usa a reserva e não vaza sócios", async () => {
  for (const principal of [{ status: 500 }, { status: 429 }, "falha" as const, { status: 200, corpo: "não é objeto" }]) {
    const { handler } = montar({ [BRASIL]: principal, [WS]: { status: 200, corpo: CNPJWS_OK } });
    const r = await handler(post({ cnpj: CNPJ }));
    assertEquals(r.status, 200, JSON.stringify(principal));
    const texto = await r.text();
    assert(texto.includes('"fonte":"cnpjws"'));
    assertFalse(texto.includes("FULANO") || texto.includes("socios") || texto.includes("telefone"));
  }
});

Deno.test("principal e reserva fora do ar: 503 'preencha manualmente'", async () => {
  // Reserva sem rota no fetch falso: cai por erro de rede.
  const { handler } = montar({ [BRASIL]: { status: 502 } });
  const r = await handler(post({ cnpj: CNPJ }));
  assertEquals(r.status, 503);
  assertEquals((await r.json()).error, MSG.indisponivel);
  assert(MSG.indisponivel.includes("manualmente"));
});

Deno.test("só a fonte principal configurada e ela cai: 503", async () => {
  const { BRASILAPI } = await import("./fontes.ts");
  const { handler, chamadas } = montar({ [BRASIL]: "falha" }, { fontes: [BRASILAPI], temposMs: [50] });
  assertEquals((await handler(post({ cnpj: CNPJ }))).status, 503);
  assertEquals(chamadas.length, 1);
});

Deno.test("timeout: fonte que trava é abortada e a reserva é usada; as duas travando dá 503", async () => {
  const um = montar({ [BRASIL]: "trava", [WS]: { status: 200, corpo: CNPJWS_OK } });
  const inicio = Date.now();
  const r1 = await um.handler(post({ cnpj: CNPJ }));
  assertEquals(r1.status, 200);
  assertEquals((await r1.json()).dados.fonte, "cnpjws");
  assert(um.logs.some((l) => l.includes('"motivo":"timeout"')));

  const dois = montar({ [BRASIL]: "trava", [WS]: "trava" });
  const r2 = await dois.handler(post({ cnpj: CNPJ }));
  assertEquals(r2.status, 503);
  await r2.body?.cancel();
  assert(Date.now() - inicio < 2000, "respeita o tempo limite");
});

Deno.test("rajada: acima do limite por minuto dá 429 sem chamar a fonte", async () => {
  const { handler, chamadas } = montar({ [BRASIL]: { status: 200, corpo: BRASILAPI_OK } }, { limitePorMinuto: 2 });
  assertEquals((await handler(post({ cnpj: CNPJ }))).status, 200);
  assertEquals((await handler(post({ cnpj: CNPJ }))).status, 200);
  const r = await handler(post({ cnpj: CNPJ }));
  assertEquals(r.status, 429);
  assertEquals((await r.json()).error, MSG.muitas);
  assertEquals(chamadas.length, 2);
});

Deno.test("método e corpo: GET 405, OPTIONS ok, JSON quebrado 400", async () => {
  const { handler } = montar({});
  assertEquals((await handler(new Request("http://local/x", { method: "GET" }))).status, 405);
  assertEquals((await handler(new Request("http://local/x", { method: "OPTIONS" }))).status, 200);
  const quebrado = new Request("http://local/x", { method: "POST", headers: { Authorization: "Bearer token-ok" }, body: "{" });
  assertEquals((await handler(quebrado)).status, 400);
});
