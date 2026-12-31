// As Edge Functions inteiras (index.ts) contra um Supabase simulado no fetch.
// Nada sai da máquina; dados fictícios.
//   deno test -A --no-check --import-map scripts/dados-de-acesso/import_map.json scripts/dados-de-acesso/funcoes.test.ts
import assert from "node:assert/strict";

Deno.env.set("SUPABASE_URL", "https://falso.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "chave-servidor");
Deno.env.set("SUPABASE_ANON_KEY", "chave-publica");

type Json = Record<string, unknown>;
const DONO = "dono", OUTRO_DONO = "outro-dono", GERENTE = "00000000-0000-4000-8000-000000000004"; // este SDK exige UUID
const contas: Record<string, Json> = {};
let base: Record<string, Json[]> = {};
let escritas: string[] = [];
let consultasAuth = 0;
let foraDoAr = "";

const dias = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const conta = (id: string, meta: Json = {}) => {
  contas[id] = { id, aud: "authenticated", email: `${id}@ex.test`, user_metadata: meta };
  // a linha padrão que todo usuário recebe
  base.assinaturas.push({ user_id: id, plano_tipo: "free", payment_provider: "stripe", status: "active", data_fim: null, updated_at: dias(-400) });
};
const daLoja = (id: string, loja = DONO) => conta(id, { tipo: "funcionario", loja_user_id: loja });

function preparar() {
  escritas = []; consultasAuth = 0; foraDoAr = "";
  for (const k of Object.keys(contas)) delete contas[k];
  base = { assinaturas: [], loja_funcionarios: [], empresa_usuarios: [], empresas: [], configuracoes_loja: [], user_roles: [] };
  conta(DONO); conta(OUTRO_DONO); daLoja("func");
  conta(GERENTE, { tipo_usuario: "gerente_filial" });
  Object.assign(base.assinaturas.find((a) => a.user_id === GERENTE)!, { plano_tipo: "profissional_ultra_mensal", payment_provider: "multi_empresa" });
  Object.assign(base.assinaturas.find((a) => a.user_id === DONO)!, { plano_tipo: "profissional_ultra_mensal", status: "active" });
  base.loja_funcionarios.push({ id: "v-func", funcionario_user_id: "func", loja_user_id: DONO, email: "func@ex.test", ativo: true, eh_dono: false });
  // a linha padrão que o app cria sozinho não conta como loja própria
  base.configuracoes_loja.push({ user_id: "func", nome_loja: "Minha Loja", cnpj: "" });
  base.empresa_usuarios.push({ empresa_id: "filial", gerente_id: GERENTE, proprietario_id: DONO });
}

/** Filtros eq/neq do PostgREST. */
const filtrar = (linhas: Json[], q: URLSearchParams) => linhas.filter((l) => [...q].every(([c, v]) => {
  if (v.startsWith("eq.")) return String(l[c]) === v.slice(3);
  if (v.startsWith("neq.")) return String(l[c]) !== v.slice(4);
  return true;
}));

globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const req = new Request(entrada, init);
  const url = new URL(req.url);
  assert.equal(url.hostname, "falso.test", "rede externa: " + url.href);
  const r = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  if (url.pathname === "/auth/v1/user") {
    const u = contas[(req.headers.get("authorization") ?? "").replace("Bearer token-", "")];
    return u ? r(u) : r({ code: 401, msg: "invalido" }, 401);
  }
  if (url.pathname === "/auth/v1/admin/users" && req.method === "POST") {
    return r({ code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" }, 422);
  }
  if (url.pathname === "/auth/v1/admin/users" && !url.searchParams.get("filter")) return r({ users: Object.values(contas) });
  if (url.pathname === "/auth/v1/admin/users") {
    consultasAuth++;
    // Igual ao servidor: LIKE %filtro% (com curingas), mais novo primeiro.
    const re = new RegExp(url.searchParams.get("filter")!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("%", ".*").replaceAll("_", "."));
    const por = Number(url.searchParams.get("per_page")), pag = Number(url.searchParams.get("page"));
    return r({ users: Object.values(contas).reverse().filter((c) => re.test(String(c.email))).slice((pag - 1) * por, pag * por) });
  }
  if (url.pathname.startsWith("/auth/v1/admin/users/")) {
    const id = url.pathname.split("/").pop()!;
    if (req.method === "PUT") { escritas.push("auth:" + id); Object.assign(contas[id], await req.json()); return r(contas[id]); }
    return foraDoAr === "conta" ? r({ msg: "fora do ar" }, 500) : r(contas[id]);
  }
  const tabela = url.pathname.replace("/rest/v1/", "");
  if (req.method === "PATCH") { escritas.push(tabela); return new Response(null, { status: 204 }); }
  if (foraDoAr === tabela) return r({ message: "fora do ar" }, 500);
  const linhas = filtrar(base[tabela], url.searchParams);
  const umSo = (req.headers.get("accept") ?? "").includes("pgrst.object");
  if (req.method === "HEAD") return new Response(null, { headers: { "content-range": `*/${linhas.length}` } });
  return r(umSo ? linhas[0] : linhas);
}) as typeof fetch;

type Handler = (r: Request) => Promise<Response>;
const carregar = async (f: string): Promise<Handler> => {
  await import(`../../supabase/functions/${f}/index.ts`);
  return (globalThis as unknown as { handler: Handler }).handler;
};
const atualizar = await carregar("atualizar-funcionario");
const gerenteFilial = await carregar("gerente-filial");
const criarFuncionario = await carregar("criar-funcionario");
const buscarAssinatura = await carregar("buscar-assinatura-email");

const chamar = async (h: Handler, corpo: Json, quem?: string) => {
  const res = await h(new Request("https://falso.test/f", { method: "POST", headers: quem ? { authorization: "Bearer token-" + quem } : {}, body: JSON.stringify(corpo) }));
  return { status: res.status, corpo: await res.json() as Json };
};
const trocar = (funcionario_id: string, quem = DONO) => chamar(atualizar, { funcionario_id, email: " Novo@Ex.test " }, quem);
const teste = (nome: string, fn: () => Promise<void>) => Deno.test({ name: nome, sanitizeOps: false, sanitizeResources: false, fn: async () => { preparar(); await fn(); } });

const trocarGerente = (corpo: Json = { email: "Novo@ex.test", senha: "abc12345" }) => chamar(gerenteFilial, { empresa_id: "filial", acao: "atualizar", ...corpo }, DONO);
const redefinirSenha = () => {
  // o cadastro acha a conta existente pelo e-mail do login
  base.loja_funcionarios[0].email = "outro@ex.test";
  return chamar(criarFuncionario, { nome: "F", email: "func@ex.test", senha: "abc12345", permissoes: {} }, DONO);
};

teste("funcionário da loja: dono e gerente trocam o e-mail", async () => {
  assert.deepEqual(await trocar("v-func"), { status: 200, corpo: { sucesso: true } });
  assert.deepEqual(escritas, ["auth:func", "loja_funcionarios", "profiles"]);
  assert.equal(contas.func.email, "novo@ex.test");
  assert.equal((await trocar("v-func", GERENTE)).status, 200);
});

const marca = (id: string, m: Json) => { contas[id].user_metadata = m; };
const plano = (id: string, p: Json) => Object.assign(base.assinaturas.find((a) => a.user_id === id)!, p);
const BORDAS: [string, () => void][] = [
  ["sem marca de origem", () => marca("func", {})],
  ["de outra loja, que ainda guarda o vínculo inativo", () => {
    marca("func", { tipo: "funcionario", loja_user_id: OUTRO_DONO });
    base.loja_funcionarios.push({ id: "x", funcionario_user_id: "func", loja_user_id: OUTRO_DONO, ativo: false });
  }],
  ["ativa em outra loja", () => base.loja_funcionarios.push({ id: "x", funcionario_user_id: "func", loja_user_id: OUTRO_DONO, ativo: true })],
  ["gerente de outra loja", () => base.empresa_usuarios.push({ empresa_id: "y", gerente_id: "func", proprietario_id: OUTRO_DONO })],
  ["virou dono: plano próprio", () => plano("func", { plano_tipo: "basico_mensal", payment_provider: "pagarme" })],
  ["virou dono: tem funcionários", () => base.loja_funcionarios.push({ id: "z", funcionario_user_id: null, loja_user_id: "func", ativo: true })],
  ["virou dono: tem filial", () => base.empresas.push({ id: "e", proprietario_id: "func" })],
  ["virou dono: loja configurada", () => base.configuracoes_loja.push({ user_id: "func", nome_loja: "Assistência", cnpj: null })],
  ["admin", () => base.user_roles.push({ user_id: "func", role: "admin" })],
  ...["conta", "assinaturas", "configuracoes_loja", "user_roles", "empresas"].map((t): [string, () => void] => ["falha ao ler " + t, () => { foraDoAr = t; }]),
];
for (const p of ["basico", "intermediario", "profissional", "profissional_ultra"]) for (const c of ["mensal", "anual"]) {
  BORDAS.push([`plano pago ${p}_${c}`, () => plano("func", { plano_tipo: `${p}_${c}` })]);
}
BORDAS.push(
  ["plano pago no prazo", () => plano("func", { plano_tipo: "profissional_mensal", data_fim: dias(10) })],
  ["plano pago vencido há 2 dias (carência)", () => plano("func", { plano_tipo: "profissional_mensal", data_fim: dias(-2) })],
  ["past_due em carência", () => plano("func", { plano_tipo: "basico_mensal", status: "past_due", data_fim: dias(-1), updated_at: dias(-1) })],
  ["unpaid em carência", () => plano("func", { plano_tipo: "basico_anual", status: "unpaid", data_fim: dias(-1), updated_at: dias(-1) })],
  ["plano admin", () => plano("func", { plano_tipo: "admin" })],
  ["plano que ainda não existe", () => plano("func", { plano_tipo: "plano_novo" })],
);
for (const [nome, mudar] of BORDAS) {
  teste(`funcionário, ${nome}: recusa, registra sem e-mail e não grava`, async () => {
    mudar();
    const avisos: string[] = [];
    const original = console.warn;
    console.warn = (...a: unknown[]) => { avisos.push(a.join(" ")); };
    try { assert.equal((await trocar("v-func")).status, 403); } finally { console.warn = original; }
    assert.deepEqual(escritas, []);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /^\[acesso-recusado\] .*"motivo":"/);
    assert.ok(!avisos[0].includes("@"));
  });
}
for (const [nome, p] of [
  ["free/stripe/active (linha padrão)", {}],
  ["free, sem provedor", { payment_provider: null }],
  ["free, já pagou e voltou ao grátis", { payment_provider: "pagarme" }],
  ["trial", { plano_tipo: "trial", status: "trialing", data_fim: dias(3) }],
  ["demonstracao", { plano_tipo: "demonstracao" }],
  ["plano pago cancelado", { plano_tipo: "basico_mensal", status: "canceled", data_fim: dias(-30) }],
  ["plano pago vencido, fora da carência", { plano_tipo: "basico_mensal", data_fim: dias(-4) }],
  ["past_due fora da carência", { plano_tipo: "basico_mensal", status: "past_due", data_fim: dias(20), updated_at: dias(-6) }],
  ["unpaid sem data", { plano_tipo: "basico_mensal", status: "unpaid" }],
] as [string, Json][]) {
  teste(`funcionário com assinatura ${nome}: permite`, async () => {
    plano("func", p);
    assert.equal((await trocar("v-func")).status, 200);
  });
}
teste("funcionário aproveitado de outra loja, sem vínculo lá: permite", async () => {
  marca("func", { tipo: "funcionario", loja_user_id: OUTRO_DONO });
  assert.equal((await trocar("v-func")).status, 200);
});
teste("criada aqui, com vínculo antigo e inativo em outra loja: permite", async () => {
  base.loja_funcionarios.push({ id: "x", funcionario_user_id: "func", loja_user_id: OUTRO_DONO, ativo: false });
  assert.equal((await trocar("v-func")).status, 200);
});
teste("ex-funcionário sem sinal de loja própria: permite (limite conhecido do critério)", async () => {
  base.loja_funcionarios[0].ativo = false;
  assert.equal((await trocar("v-func")).status, 200);
});
teste("atualizar-funcionario: as recusas de antes continuam", async () => {
  base.loja_funcionarios.push({ id: "v-convite", funcionario_user_id: null, loja_user_id: DONO, ativo: true });
  assert.equal((await trocar("v-func", OUTRO_DONO)).status, 403);
  assert.equal((await trocar("nao-existe")).status, 404);
  assert.equal((await trocar("v-convite")).status, 400);
  assert.equal((await trocar("v-func", "sem-conta")).status, 401);
  assert.deepEqual(escritas, []);
});

teste("gerente: o dono troca e-mail e senha (marca antiga e nova)", async () => {
  assert.equal((await trocarGerente()).status, 200);
  assert.deepEqual(escritas, ["auth:" + GERENTE, "profiles"]);
  marca(GERENTE, { tipo_usuario: "gerente_filial", loja_user_id: DONO });
  assert.equal((await trocarGerente({ senha: "abc12345" })).status, 200);
});
for (const [nome, mudar] of [
  ["sem marca de origem", () => marca(GERENTE, {})],
  ["criado por outra loja", () => marca(GERENTE, { tipo_usuario: "gerente_filial", loja_user_id: OUTRO_DONO })],
  ["ligado a dois donos", () => base.empresa_usuarios.push({ empresa_id: "y", gerente_id: GERENTE, proprietario_id: OUTRO_DONO })],
  ["com plano próprio", () => plano(GERENTE, { payment_provider: "pagarme" })],
  ["herda o plano e também tem um próprio", () => base.assinaturas.push({ user_id: GERENTE, plano_tipo: "basico_anual", payment_provider: "pagarme", status: "active", data_fim: null, updated_at: dias(0) })],
  ["falha de leitura", () => { foraDoAr = "assinaturas"; }],
] as [string, () => void][]) {
  teste(`gerente, ${nome}: recusa e não grava`, async () => {
    mudar();
    assert.equal((await trocarGerente()).status, 403);
    assert.deepEqual(escritas, []);
  });
}

teste("criar-funcionario: redefine a senha de quem é da loja", async () => {
  await redefinirSenha();
  assert.ok(escritas.includes("auth:func"));
});
teste("criar-funcionario: não redefine a senha de quem é de outra loja", async () => {
  marca("func", { tipo: "funcionario", loja_user_id: OUTRO_DONO });
  base.loja_funcionarios.push({ id: "x", funcionario_user_id: "func", loja_user_id: OUTRO_DONO, email: "f@ex.test", ativo: false });
  assert.equal((await redefinirSenha()).status, 403);
  assert.deepEqual(escritas, []);
});

const comAssinantes = (...emails: string[]) => emails.forEach((email, i) => {
  contas["c" + i] = { id: "c" + i, email };
  base.assinaturas.push({ user_id: "c" + i, plano_tipo: "basico_mensal", status: "active", data_fim: null, data_proxima_cobranca: null });
});
teste("/renovar: ana@x.com não devolve mariana@x.com", async () => {
  comAssinantes("ana@x.com", "mariana@x.com");
  assert.equal((await chamar(buscarAssinatura, { email: " Ana@X.com " })).corpo.userId, "c0");
  assert.equal((await chamar(buscarAssinatura, { email: "mariana@x.com" })).corpo.userId, "c1");
});
teste("/renovar: pedaço de e-mail e curingas não acham ninguém", async () => {
  comAssinantes("mariana@x.com");
  for (const email of ["ana@x.com", "mariana", "%", "%@%", "marian_@x.com", "@x.com"]) {
    const { status, corpo } = await chamar(buscarAssinatura, { email });
    assert.equal(status, 404, email);
    assert.equal(corpo.userId, undefined);
  }
});
teste("/renovar: acha a conta mesmo depois da primeira página", async () => {
  comAssinantes("a@x.com", ...Array.from({ length: 250 }, (_, i) => `z${i}a@x.com`));
  assert.equal((await chamar(buscarAssinatura, { email: "a@x.com" })).corpo.userId, "c0");
  assert.equal(consultasAuth, 2);
});
teste("/renovar: mesma resposta de antes", async () => {
  comAssinantes("ana@x.com");
  assert.deepEqual((await chamar(buscarAssinatura, { email: "ana@x.com" })).corpo, { userId: "c0", planoTipo: "basico_mensal", status: "active", dataFim: null, dataProximaCobranca: null });
  assert.equal((await chamar(buscarAssinatura, { email: "" })).status, 400);
});
