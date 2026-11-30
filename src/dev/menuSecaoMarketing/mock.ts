// Dados FICTÍCIOS da página de teste da seção Marketing do menu
// (dev/menu-secao-marketing.html). Nenhuma requisição chega ao Supabase: o
// fetch é trocado por este mock e o CSP da página bloqueia origens externas.
// ?tema=escuro  ?visao=funcionario (sem o módulo marketing) | funcionario-mkt (com)
// ?secao=aberta (seção Marketing expandida)  ?estado=antigo (registro salvo sem a chave "marketing")

const PORTA_DE_TESTE = "8109";
if (location.port !== PORTA_DE_TESTE) {
  // Em outra porta, limpar o localStorage apagaria a sessão real daquela origem.
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const q = new URLSearchParams(location.search);
const UID = "11111111-1111-4111-8111-111111111111";
const DONO = "22222222-2222-4222-8222-222222222222";
const visao = q.get("visao");
const funcionario = visao === "funcionario" || visao === "funcionario-mkt";
const dono = funcionario ? DONO : UID;

type Linha = Record<string, unknown>;
const modulosFuncionario: Record<string, boolean> = {
  dashboard: true, pdv: true, ordem_servico: true, clientes: true, fornecedores: true, configuracoes: false,
  ...(visao === "funcionario-mkt" ? { marketing: true } : {}),
};
const banco: Record<string, Linha[]> = {
  assinaturas: [{ id: "a1", user_id: dono, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T12:00:00Z", data_fim: "2027-03-21T12:00:00Z", created_at: "2026-01-01T12:00:00Z" }],
  profiles: [{ id: UID, user_id: UID, nome: "Adriana Fictícia", email: "adriana@teste.invalid", idioma: "pt-BR", mercado: "BR", moeda: "BRL", pais: "BR", onboarding_concluido: true }],
  configuracoes_loja: [{ id: "cfg", user_id: dono, empresa_id: null, cores_personalizadas: null, nome_loja: "Loja Fictícia" }],
  loja_funcionarios: funcionario
    ? [{ id: "f1", funcionario_user_id: UID, loja_user_id: DONO, dono_id: DONO, ativo: true, nome: "Adriana", cargo: "Atendente", permissoes: { modulos: modulosFuncionario, recursos: {}, dados: {} } }]
    : [],
  user_roles: [],
};

function filtrar(linhas: Linha[], url: URL): Linha[] {
  let saida = linhas;
  for (const [k, v] of url.searchParams.entries()) {
    if (!saida.length || !(k in saida[0])) continue;
    if (v.startsWith("eq.")) saida = saida.filter((x) => String(x[k]) === v.slice(3));
    else if (v === "is.null") saida = saida.filter((x) => x[k] == null);
  }
  return saida;
}

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...cabecalhos } });
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: "adriana@teste.invalid", user_metadata: { full_name: "Adriana Fictícia" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const fetchReal = window.fetch.bind(window);
window.fetch = async (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  if (url.origin === location.origin) return fetchReal(entrada, init);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  if (url.pathname.startsWith("/auth/v1/user")) return json(usuario);
  const rest = url.pathname.match(/^\/rest\/v1\/(.+)$/);
  if (rest && !rest[1].startsWith("rpc/")) {
    // Página só de leitura: qualquer escrita é ignorada.
    if (metodo !== "GET" && metodo !== "HEAD") return new Response(null, { status: 204 });
    const linhas = filtrar(banco[rest[1]] ?? [], url);
    if (metodo === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-0/${linhas.length}` } });
    const aceita = new Headers(init?.headers ?? pedido?.headers).get("accept") ?? "";
    if (aceita.includes("vnd.pgrst.object")) return linhas.length ? json(linhas[0]) : json({ code: "PGRST116", message: "no rows" }, 406);
    return json(linhas, 200, { "content-range": `0-${linhas.length}/${linhas.length}` });
  }
  if (rest || url.pathname.startsWith("/functions/")) return json([]);
  console.warn("[dev menu] requisição externa bloqueada:", url.href);
  throw new TypeError("Rede bloqueada na página de teste");
};

// Realtime do Supabase: WebSocket falso (o CSP barra o wss externo; sem isto o WebKit derruba a tela).
const WebSocketReal = window.WebSocket;
class WebSocketFalso extends EventTarget {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0; url: string; protocol = ""; extensions = ""; binaryType: BinaryType = "blob"; bufferedAmount = 0;
  onopen = null; onclose = null; onerror = null; onmessage = null;
  constructor(url: string | URL) { super(); this.url = String(url); }
  send() {}
  close() { this.readyState = 3; }
}
window.WebSocket = new Proxy(WebSocketReal, {
  construct(alvo, args: [string | URL, (string | string[])?]) {
    const destino = new URL(String(args[0]), location.href);
    if (destino.hostname === "localhost" || destino.hostname === "127.0.0.1") return new alvo(...args);
    return new WebSocketFalso(args[0]);
  },
});

// Sempre começa do zero (um cenário não vaza para o outro).
localStorage.clear();
sessionStorage.clear();
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const EXPIRA = 1900000000;
localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify({
  access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: EXPIRA, role: "authenticated", aud: "authenticated" })}.x`,
  refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: EXPIRA, user: usuario,
}));
localStorage.setItem("theme", q.get("tema") === "escuro" ? "dark" : "light");
localStorage.setItem("mec_tutorial_completed", "true");
// Registro das seções (o mesmo do app): Pessoas aberta para mostrar Clientes/Fornecedores/Equipe.
// ?estado=antigo simula quem salvou antes desta mudança (sem a chave "marketing").
const grupos: Record<string, boolean> = { atendimento: false, pessoas: true };
if (q.get("estado") !== "antigo" && q.get("secao") === "aberta") grupos.marketing = true;
localStorage.setItem("sidebar_grupos_expandidos", JSON.stringify(grupos));

export {};
