// deno test supabase/functions/_shared/fiscal/
// Adaptador da Spedy com fetch falso (sem rede): URL de sandbox, header de chave,
// payload só com campos documentados, tradução de erros sem vazar corpo nem chave,
// tempo limite. Todos os valores são FALSOS.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ErroProvedor, statusDoCertificado } from "./provedor.ts";
import { CHAVE_PARA_CONFIGURACOES, criarSpedy, dataBrasilia, payloadEmpresa, SPEDY_SANDBOX_URL } from "./spedy.ts";

const TITULAR = "chave-titular-falsa";
const DA_EMPRESA = "chave-empresa-falsa";

type Chamada = { url: string; method?: string; headers: Record<string, string>; body?: BodyInit | null };

function fetchRoteiro(respostas: (Response | Error | "trava")[]) {
  const chamadas: Chamada[] = [];
  const fn = ((url: string, init?: RequestInit) => {
    chamadas.push({ url, method: init?.method, headers: init?.headers as Record<string, string>, body: init?.body });
    const r = respostas.shift();
    if (r === "trava") {
      return new Promise((_ok, falha) => init?.signal?.addEventListener("abort", () => falha(new DOMException("abortado", "AbortError"))));
    }
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(r ?? new Response("{}"));
  }) as typeof fetch;
  return { fn, chamadas };
}

const jsonResp = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

const DADOS = {
  nomeFantasia: "Loja Teste",
  razaoSocial: "Loja Teste Ltda",
  cnpj: "12345678000190",
  regime: "simples_nacional" as const,
  inscricaoEstadual: null,
  inscricaoMunicipal: "123",
  email: "",
  cnae: "9511800",
  endereco: { codigoIbge: "3550308", uf: "SP", logradouro: "Rua Exemplo", numero: "1", bairro: "Centro", cep: "01000000" },
};

Deno.test("payload: só campos documentados; regime traduzido; IBGE em address.city.code; vazios de fora", () => {
  const p = payloadEmpresa(DADOS);
  assertEquals(p, {
    name: "Loja Teste",
    legalName: "Loja Teste Ltda",
    federalTaxNumber: "12345678000190",
    taxRegime: "simplesNacional",
    simplesNacionalIbsCbsRegime: "simplesNacional",
    economicActivities: [{ code: "9511800", type: "main" }],
    address: { city: { code: "3550308", state: "sp" }, street: "Rua Exemplo", number: "1", district: "Centro", postalCode: "01000000" },
  });
  assertEquals(payloadEmpresa({ ...DADOS, regime: "mei" }).taxRegime, "simplesNacionalMEI");
  assertEquals(payloadEmpresa({ ...DADOS, regime: "lucro_real" }).taxRegime, "regimeNormal");
  assertEquals((payloadEmpresa({ ...DADOS, razaoSocial: "x".repeat(200) }).legalName as string).length, 80);
});

Deno.test("payload: inscrição municipal NUNCA vai (Emissor Nacional recusa com E0120), mesmo preenchida", () => {
  for (const regime of ["mei", "simples_nacional", "lucro_presumido", "lucro_real"] as const) {
    const p = payloadEmpresa({ ...DADOS, regime, inscricaoMunicipal: "987654" });
    assertEquals("cityTaxNumber" in p, false, regime);
    assertEquals(JSON.stringify(p).includes("987654"), false, regime);
  }
});

Deno.test("payload: simplesNacionalIbsCbsRegime = simplesNacional só para ME/EPP; MEI e lucro sem o campo", () => {
  assertEquals(payloadEmpresa({ ...DADOS, regime: "simples_nacional" }).simplesNacionalIbsCbsRegime, "simplesNacional");
  for (const regime of ["mei", "lucro_presumido", "lucro_real"] as const) {
    assertEquals("simplesNacionalIbsCbsRegime" in payloadEmpresa({ ...DADOS, regime }), false, regime);
  }
});

Deno.test("criarEmpresa: corpo enviado ao emissor leva a apuração (ME/EPP) e não leva a inscrição municipal", async () => {
  const f = fetchRoteiro([jsonResp({ id: "emp-1", apiCredentials: { apiKey: "k-1" } })]);
  await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).criarEmpresa(DADOS);
  const enviado = JSON.parse(String(f.chamadas[0].body));
  assertEquals(enviado.simplesNacionalIbsCbsRegime, "simplesNacional");
  assertEquals("cityTaxNumber" in enviado, false);
});

Deno.test("criarEmpresa: POST no sandbox com a chave da TITULAR; aceita resposta com ou sem envelope result", async () => {
  for (const corpo of [{ id: "emp-1", apiCredentials: { apiKey: "k-1" } }, { result: { id: "emp-1", apiCredentials: { apiKey: "k-1" } } }]) {
    const f = fetchRoteiro([jsonResp(corpo)]);
    const r = await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).criarEmpresa(DADOS);
    assertEquals(r, { id: "emp-1", apiKey: "k-1" });
    assertEquals(f.chamadas[0].url, `${SPEDY_SANDBOX_URL}/companies`);
    assertEquals(f.chamadas[0].method, "POST");
    assertEquals(f.chamadas[0].headers["X-Api-Key"], TITULAR);
  }
  assert(SPEDY_SANDBOX_URL.startsWith("https://sandbox-api."));
});

Deno.test("criarEmpresa: 2xx sem id/chave é resultado INCERTO; sem chave titular nem chama", async () => {
  const f = fetchRoteiro([jsonResp({ id: "emp-1", apiCredentials: { apiKey: "" } })]);
  const e = await assertRejects(() => criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).criarEmpresa(DADOS), ErroProvedor);
  assertEquals([e.motivo, e.resultadoIncerto], ["resposta_invalida", true]);

  const g = fetchRoteiro([]);
  const e2 = await assertRejects(() => criarSpedy({ fetch: g.fn, chaveTitular: "" }).criarEmpresa(DADOS), ErroProvedor);
  assertEquals(e2.motivo, "nao_configurado");
  assertEquals(g.chamadas.length, 0);
});

Deno.test("erros traduzidos, sem corpo bruto nem chave na mensagem; certeza x incerteza", async () => {
  const casos: [Response | Error | "trava", string, boolean][] = [
    [jsonResp({ message: "detalhe interno 12345678000190 " + TITULAR }, 400), "validacao", false],
    [jsonResp({}, 401), "chave_invalida", false],
    [jsonResp({}, 403), "chave_invalida", false],
    [jsonResp({}, 429), "limite", false],
    [new Response("<html>erro</html>", { status: 503 }), "indisponivel", true],
    [new TypeError("falha de rede"), "rede", true],
    ["trava", "tempo_esgotado", true],
  ];
  for (const [resp, motivo, incerto] of casos) {
    const f = fetchRoteiro([resp]);
    const e = await assertRejects(() => criarSpedy({ fetch: f.fn, chaveTitular: TITULAR, tempoLimiteMs: 10 }).criarEmpresa(DADOS), ErroProvedor);
    assertEquals([e.motivo, e.resultadoIncerto], [motivo, incerto], motivo);
    assert(!e.message.includes(TITULAR) && !e.message.includes("12345678000190") && !e.message.includes("detalhe interno"));
  }
});

Deno.test("enviarCertificado: multipart com certificateFile/password/kind=own e a chave DA EMPRESA", async () => {
  const f = fetchRoteiro([jsonResp({ id: "c1" })]);
  await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).enviarCertificado("emp-1", DA_EMPRESA, { nome: "x.pfx", bytes: new Uint8Array([1, 2, 3]) }, "senha-falsa");
  const c = f.chamadas[0];
  assertEquals([c.url, c.method, c.headers["X-Api-Key"]], [`${SPEDY_SANDBOX_URL}/companies/emp-1/certificates`, "POST", DA_EMPRESA]);
  assertEquals(c.headers["Content-Type"], undefined); // boundary montado pelo fetch
  const form = c.body as FormData;
  assertEquals(form.get("password"), "senha-falsa");
  assertEquals(form.get("kind"), "own");
  assertEquals((form.get("certificateFile") as File).size, 3);
});

Deno.test("enviarCertificado: mensagens documentadas da Spedy viram motivos amigáveis (qualquer formato de corpo)", async () => {
  const casos: [unknown, string][] = [
    [{ message: "Senha do certificado inválida." }, "senha_certificado"],
    [{ errors: ["Certificado digital vencido."] }, "certificado_vencido"],
    [{ errors: { certificateFile: ["Certificado digital não pertence ao CNPJ 00.000.000/0000-00"] } }, "certificado_outro_cnpj"],
    ["Esse certificado já está cadastrado.", "certificado_ja_cadastrado"],
    [{ title: "Certificado digital não é um e-CNPJ ou e-CPF ICP-Brasil." }, "certificado_invalido"],
    [{ message: "outra coisa" }, "validacao"],
  ];
  for (const [corpo, motivo] of casos) {
    const f = fetchRoteiro([jsonResp(corpo, 400)]);
    const e = await assertRejects(
      () => criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).enviarCertificado("emp-1", DA_EMPRESA, { nome: "x.pfx", bytes: new Uint8Array([1]) }, "s"),
      ErroProvedor,
    );
    assertEquals(e.motivo, motivo);
    assert(!e.message.includes("00.000.000"));
  }
});

Deno.test("lerEmpresa: GET certificados com a chave da empresa; escolhe o próprio padrão; validade em Brasília", async () => {
  const f = fetchRoteiro([jsonResp([
    { kind: "proxy", isDefault: false, isActive: true, expirationAt: "2030-01-01T00:00:00Z" },
    { kind: "own", isDefault: true, isActive: true, expirationAt: "2027-03-10T02:00:00Z", holderFederalTaxNumber: "12.345.678/0001-90" },
  ])]);
  const r = await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).lerEmpresa("emp-1", DA_EMPRESA);
  // 02:00 UTC de 10/03 = 23:00 de 09/03 em Brasília.
  assertEquals(r.certificado, { validade: "2027-03-09", ativo: true, documentoTitular: "12345678000190" });
  assertEquals([f.chamadas[0].url, f.chamadas[0].method, f.chamadas[0].headers["X-Api-Key"]], [`${SPEDY_SANDBOX_URL}/companies/emp-1/certificates`, "GET", DA_EMPRESA]);

  const vazio = await criarSpedy({ fetch: fetchRoteiro([jsonResp({ result: [] })]).fn, chaveTitular: TITULAR }).lerEmpresa("emp-1", DA_EMPRESA);
  assertEquals(vazio.certificado, null);
});

Deno.test("statusDoCertificado e dataBrasilia", () => {
  assertEquals(statusDoCertificado(null, "2026-12-16"), "nao_enviado");
  assertEquals(statusDoCertificado({ validade: "2026-12-15", ativo: true, documentoTitular: null }, "2026-12-16"), "vencido");
  assertEquals(statusDoCertificado({ validade: "2026-12-16", ativo: true, documentoTitular: null }, "2026-12-16"), "valido");
  assertEquals(statusDoCertificado({ validade: "2027-01-01", ativo: false, documentoTitular: null }, "2026-12-16"), "inativo");
  assertEquals(dataBrasilia("lixo"), null);
});

Deno.test("PUT /settings: chave escolhida pela constante (padrão: a da própria empresa)", async () => {
  const f = fetchRoteiro([jsonResp({})]);
  await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).atualizarConfiguracoes("emp-1", DA_EMPRESA, { general: {} });
  assertEquals(f.chamadas[0].method, "PUT");
  assertEquals(f.chamadas[0].url, `${SPEDY_SANDBOX_URL}/companies/emp-1/settings`);
  assertEquals(f.chamadas[0].headers["X-Api-Key"], CHAVE_PARA_CONFIGURACOES === "titular" ? TITULAR : DA_EMPRESA);
  assertEquals(CHAVE_PARA_CONFIGURACOES, "empresa");
});

Deno.test("lerEmpresaTitular: GET /companies/{id} com a chave da TITULAR; CNPJ só dígitos; com ou sem envelope", async () => {
  const f = fetchRoteiro([jsonResp({ id: "tit-1", name: "X", federalTaxNumber: "11.222.333/0001-81", apiCredentials: { apiKey: "ofus****" } })]);
  const r = await criarSpedy({ fetch: f.fn, chaveTitular: TITULAR }).lerEmpresaTitular("tit-1");
  assertEquals(r, { id: "tit-1", cnpj: "11222333000181" });
  assertEquals([f.chamadas[0].url, f.chamadas[0].method, f.chamadas[0].headers["X-Api-Key"]], [`${SPEDY_SANDBOX_URL}/companies/tit-1`, "GET", TITULAR]);
  const env = await criarSpedy({ fetch: fetchRoteiro([jsonResp({ result: { id: "tit-1", federalTaxNumber: "11222333000181" } })]).fn, chaveTitular: TITULAR })
    .lerEmpresaTitular("tit-1");
  assertEquals(env.cnpj, "11222333000181");
});

Deno.test("lerEmpresaTitular: id vazio, chave vazia, CNPJ ausente/curto, id diferente e erros HTTP viram ErroProvedor", async () => {
  const semRede = fetchRoteiro([]);
  assertEquals((await assertRejects(() => criarSpedy({ fetch: semRede.fn, chaveTitular: TITULAR }).lerEmpresaTitular("  "), ErroProvedor)).motivo, "nao_configurado");
  assertEquals((await assertRejects(() => criarSpedy({ fetch: semRede.fn, chaveTitular: "" }).lerEmpresaTitular("tit-1"), ErroProvedor)).motivo, "nao_configurado");
  assertEquals(semRede.chamadas.length, 0);
  const casos: [Response, string][] = [
    [jsonResp({ id: "tit-1" }), "resposta_invalida"],
    [jsonResp({ id: "tit-1", federalTaxNumber: "123" }), "resposta_invalida"],
    [jsonResp({ id: "outra", federalTaxNumber: "11222333000181" }), "resposta_invalida"],
    [jsonResp({ message: "nao achou 11222333000181" }, 404), "validacao"],
    [jsonResp({}, 401), "chave_invalida"],
    [new Response("x", { status: 503 }), "indisponivel"],
  ];
  for (const [resp, motivo] of casos) {
    const e = await assertRejects(() => criarSpedy({ fetch: fetchRoteiro([resp]).fn, chaveTitular: TITULAR }).lerEmpresaTitular("tit-1"), ErroProvedor);
    assertEquals(e.motivo, motivo);
    assert(!e.message.includes("11222333000181") && !e.message.includes(TITULAR));
  }
});
