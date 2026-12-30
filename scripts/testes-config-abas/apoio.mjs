// App DE VERDADE (build de produção) com o Supabase simulado, para os testes das abas de
// Configurações. Dados fictícios; a rede externa é bloqueada.
//   npx vite build && npx vite preview --port 8275 --strictPort --host 127.0.0.1
import { createRequire } from "node:module";
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");

export const navegador = await pw.chromium.launch({ channel: "chrome", headless: true });
const EU = "00000000-0000-4000-8000-0000000000aa", DONO = "00000000-0000-4000-8000-0000000000bb";
const MATRIZ = "00000000-0000-4000-8000-0000000000e1", FILIAL = "00000000-0000-4000-8000-0000000000e2";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400 * 30;
const user = { id: EU, email: "loja.teste@exemplo.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-10T12:00:00Z" };
const SESSAO = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: EU, exp, role: "authenticated", aud: "authenticated" })}.x`, token_type: "bearer", expires_in: 86400 * 30, expires_at: exp, refresh_token: "x", user };

const func = (...modulos) => ({ funcionario: Object.fromEntries(modulos.map((m) => [m, true])) });
export const PAPEIS = {
  admin: { admin: true },
  "admin com a nota de produtos conectada": { admin: true, nota: true },
  dono: {},
  "dono com fiscal": { fiscal: true },
  "dono plano Free": { plano: "free" },
  "dono na filial, com fiscal": { fiscal: true, filial: true },
  "gerente de filial": { gerente: true },
  "funcionário só configurações": func("configuracoes"),
  "funcionário configurações + PDV": func("configuracoes", "pdv"),
  "funcionário configurações + Vendas": func("configuracoes", "vendas"),
  "funcionário configurações + OS": func("configuracoes", "ordem_servico"),
  "funcionário configurações + Produtos": func("configuracoes", "produtos_pecas"),
  "funcionário só PDV": func("pdv"),
  "funcionário com todos os módulos": func("configuracoes", "pdv", "vendas", "ordem_servico", "produtos_pecas"),
};

/** Fora da lista dos papéis comparados (papeis.playwright.mjs percorre PAPEIS). */
const PAPEIS_EXTRAS = { "admin na filial": { admin: true, filial: true }, "funcionário configurações, loja com fiscal": { ...func("configuracoes"), fiscal: true } };

function tabelas(p, idioma) {
  const criado = "2026-06-10T12:00:00Z";
  const loja = (id, user_id, empresa_id, nome_loja) => ({ id, user_id, empresa_id, nome_loja, razao_social: "Loja Teste Ltda", cnpj: "11222333000181", telefone: "11999990000", email: user.email, cep: "01001000", logradouro: "Rua A", numero: "1", bairro: "Centro", cidade: "São Paulo", estado: "SP", endereco: "Rua A, 1", logo_url: null, created_at: criado });
  return {
    user_roles: p.admin ? [{ user_id: EU, role: "admin" }] : [],
    profiles: [{ id: EU, user_id: EU, nome: "Loja Teste", email: user.email, celular: "11999990000", created_at: criado, idioma, mercado: "BR", pais: "BR", moeda: "BRL", fuso_horario: "America/Sao_Paulo", preferencias_os: null }],
    assinaturas: [EU, DONO].map((user_id, i) => ({ id: `a${i}`, user_id, plano_tipo: p.plano ?? "profissional_mensal", status: "active", data_inicio: criado, data_fim: "2030-12-10T12:00:00Z", data_proxima_cobranca: "2030-11-10T12:00:00Z", payment_provider: "pagarme", created_at: criado, updated_at: criado, onboarding_completo: true })),
    loja_funcionarios: p.funcionario ? [{ id: "f1", loja_user_id: DONO, funcionario_user_id: EU, ativo: true, nome: "Funcionário", empresa_id: null, permissoes: { modulos: { ...p.funcionario } } }] : [],
    empresa_usuarios: p.gerente ? [{ id: "eu1", proprietario_id: DONO, empresa_id: FILIAL, gerente_id: EU }] : [],
    empresas: p.filial ? [{ id: MATRIZ, nome: "Matriz", proprietario_id: EU, tipo: "matriz", ativa: true, created_at: criado }, { id: FILIAL, nome: "Filial Sul", proprietario_id: EU, tipo: "filial", ativa: true, created_at: criado }] : [],
    configuracoes_loja: [loja("c1", EU, null, "Loja Teste"), loja("c2", DONO, null, "Loja do Dono"), ...(p.filial ? [loja("c3", EU, FILIAL, "Filial Sul")] : [])],
    fiscal_config: [{ id: "fc", user_id: EU, empresa_id: null, ambiente: "homologacao", ativo: false, spedy_company_id: null, regime_tributario: "simples_nacional", cnae: "9511800", codigo_ibge_municipio: "3550308", ...(p.nota ? { ativo: true, spedy_company_id: "sp1", certificado_status: "valido", certificado_validade: "2030-12-31", pdv_ao_fechar: "perguntar" } : {}) }],
    configuracao_estoque: [],
    user_onboarding: [{ user_id: EU, completed: true, onboarding_completed: true, step: 99 }],
    produtos: [{ id: "p1", nome: "Película 3D", user_id: EU, sku: "S1", quantidade: 10, custo: 5, preco: 40, lucro: 35, fotos: [], empresa_id: null, deleted_at: null, created_at: criado }],
    taxas_cartao: [{ id: "t1", user_id: EU, empresa_id: null, bandeira: "Visa", taxa_debito: 1, taxa_credito: 3, taxas_parcelado: {}, ativo: true, created_at: criado }],
  };
}

const filtrar = (linhas, params) => linhas.filter((l) => [...params].every(([col, c]) => {
  if (["select", "order", "limit", "offset", "on_conflict", "columns", "or"].includes(col)) return true;
  if (c.startsWith("eq.")) return String(l[col]) === c.slice(3);
  if (c === "is.null") return l[col] == null;
  if (c.startsWith("in.(")) return c.slice(4, -1).split(",").map((s) => s.replace(/"/g, "")).includes(String(l[col]));
  return true;
}));

export async function abrir(papel, { largura = 1280, altura = 800, idioma = "pt-BR", tema = "light" } = {}) {
  const p = PAPEIS[papel] ?? PAPEIS_EXTRAS[papel], t = tabelas(p, idioma), celular = largura < 600;
  const ctx = await navegador.newContext({ viewport: { width: largura, height: altura }, isMobile: celular, hasTouch: celular, locale: "pt-BR", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
  await ctx.addInitScript(([s, filial, tema]) => {
    localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify(s));
    localStorage.setItem("theme", tema);
    if (filial && !sessionStorage.getItem("iniciado")) localStorage.setItem("empresa_ativa", filial);
    sessionStorage.setItem("iniciado", "1");
  }, [SESSAO, p.filial ? FILIAL : null, tema]);
  await ctx.routeWebSocket(/supabase\.co/, () => {});
  const gravacoes = [];
  await ctx.route("**/*", (r) => {
    const req = r.request(), url = new URL(req.url()), metodo = req.method();
    if (url.hostname === "127.0.0.1" || ["data:", "blob:"].includes(url.protocol)) return r.continue();
    if (!url.hostname.endsWith(".supabase.co")) return r.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
    if (metodo === "OPTIONS") return r.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/auth/v1/user")) return r.fulfill({ json: user, headers });
    if (url.pathname.startsWith("/auth/v1/")) return r.fulfill({ json: SESSAO, headers });
    const nome = url.pathname.split("/").pop();
    if (url.pathname.includes("/rpc/")) return r.fulfill({ json: nome === "fiscal_meu_acesso" ? !!p.fiscal : nome === "get_next_os_number" ? 101 : null, headers });
    if (url.pathname.startsWith("/functions/v1/")) gravacoes.push({ metodo, nome, corpo: req.postDataJSON(), busca: "" });
    if (!url.pathname.startsWith("/rest/v1/")) return r.fulfill({ json: {}, headers });
    if (metodo !== "GET" && metodo !== "HEAD") { gravacoes.push({ metodo, nome, corpo: req.postDataJSON(), busca: url.search }); return r.fulfill({ status: metodo === "PATCH" ? 204 : 201, json: [], headers }); }
    const linhas = filtrar(t[nome] ?? [], url.searchParams);
    if ((req.headers().accept ?? "").includes("vnd.pgrst.object")) return linhas.length === 1 ? r.fulfill({ json: linhas[0], headers }) : r.fulfill({ status: 406, json: { code: "PGRST116", details: "0 rows", message: "0 rows" }, headers });
    return r.fulfill({ json: linhas, headers: { ...headers, "content-range": `0-${Math.max(0, linhas.length - 1)}/${linhas.length}` } });
  });
  const pg = await ctx.newPage(), erros = [];
  pg.on("pageerror", (e) => erros.push(e.message));
  return { ctx, pg, erros, gravacoes, tabelas: t };
}

/** Espera a tela parar de mudar (rede quieta e texto igual em duas leituras seguidas). */
export async function assentar(pg) {
  await pg.waitForLoadState("networkidle").catch(() => {});
  let antes = "";
  for (let i = 0; i < 30; i++) {
    const agora = pg.url() + await pg.locator("body").innerText().catch(() => "");
    if (agora === antes && !/Carregando|Cargando/.test(agora)) return;
    antes = agora; await pg.waitForTimeout(200);
  }
}
export const abasNaTela = (pg, n) => pg.getByRole("tablist").nth(n).getByRole("tab").allInnerTexts().then((x) => x.map((s) => s.trim()));
