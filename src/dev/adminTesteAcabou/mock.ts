// Dados FICTÍCIOS da página de teste da aba "Teste acabou" do admin
// (dev/admin-teste-acabou.html). Nenhuma requisição chega ao Supabase: o fetch
// é trocado por este mock e o CSP da página bloqueia origens externas.
// ?tema=escuro  ?vazio=1 (ninguém na aba)  ?limite=1 (1000+ contas: aviso do limite)

const PORTA_DE_TESTE = "8117";
if (location.port !== PORTA_DE_TESTE) {
  // Em outra porta, limpar o localStorage apagaria a sessão real daquela origem.
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const q = new URLSearchParams(location.search);
const UID = "11111111-1111-4111-8111-111111111111";
const H = 60 * 60 * 1000;
const D = 24 * H;
const AGORA = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

type Linha = Record<string, unknown>;
let n = 0;
const conta = (nome: string, extra: Linha): Linha => {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id, user_id: id, nome, email: `${nome.split(" ")[0].toLowerCase()}@teste.invalid`,
    celular: null, last_login_at: iso(AGORA - 5 * D), login_count: 3, created_at: iso(AGORA - 30 * D),
    plano_tipo: "free", status: "active", data_inicio: null, data_fim: null,
    trial_with_card: false, trial_end_at: null, trial_canceled: false, free_trial_ends_at: null,
    bloqueado_admin: false, bloqueado_admin_motivo: null, bloqueado_admin_em: null, bloqueado_tipo: null,
    payment_method: null, payment_provider: null, cancelado_em: null,
    ...extra,
  };
};

const foraDaAba: Linha[] = [
  conta("Elisa Ainda Testando", { celular: "11900000005", free_trial_ends_at: iso(AGORA + 5 * D), created_at: iso(AGORA - 9 * D) }),
  conta("Fábio Pagante", {
    celular: "11900000006", plano_tipo: "profissional_mensal", status: "active", payment_provider: "pagarme",
    data_inicio: iso(AGORA - 40 * D), data_fim: iso(AGORA + 20 * D), free_trial_ends_at: iso(AGORA - 50 * D),
  }),
  conta("Íris Free Antiga", { celular: "11900000009", free_trial_ends_at: null, created_at: iso(AGORA - 400 * D) }),
];
const naAba: Linha[] = [
  conta("Diego Modelo", { celular: "(11) 90000-0004", free_trial_ends_at: iso(AGORA - 90 * D), login_count: 4, created_at: iso(AGORA - 104 * D) }),
  conta("Ana Fictícia", { celular: "11900000001", free_trial_ends_at: iso(AGORA - 2 * H), login_count: 5, last_login_at: iso(AGORA - 1 * D), created_at: iso(AGORA - 14 * D) }),
  conta("Carla Sem Celular", { celular: null, free_trial_ends_at: iso(AGORA - 20 * D), login_count: 3, created_at: iso(AGORA - 34 * D) }),
  conta("Bruno Teste", { celular: "5511900000002", free_trial_ends_at: iso(AGORA - 3 * D), login_count: 1, created_at: iso(AGORA - 17 * D) }),
  conta("Gabi Bloqueada", {
    celular: "11900000007", free_trial_ends_at: iso(AGORA - 10 * D), login_count: 2, created_at: iso(AGORA - 24 * D),
    bloqueado_admin: true, bloqueado_tipo: "ate_assinar", bloqueado_admin_em: iso(AGORA - 9 * D),
  }),
];
const enchimento: Linha[] = q.get("limite") === "1"
  ? Array.from({ length: 1000 }, (_, i) => conta(`Conta Antiga ${i + 1}`, { created_at: iso(AGORA - (500 + i) * D) }))
  : [];
const usuariosFicticios = [...(q.get("vazio") === "1" ? [] : naAba), ...foraDaAba, ...enchimento];

const banco: Record<string, Linha[]> = {
  assinaturas: [{ id: "a0", user_id: UID, plano_tipo: "admin", status: "active", data_inicio: "2026-01-01T12:00:00Z", data_fim: null, created_at: "2026-01-01T12:00:00Z" }],
  profiles: [{ id: UID, user_id: UID, nome: "Admin Fictício", email: "admin@teste.invalid", idioma: "pt-BR", mercado: "BR", moeda: "BRL", pais: "BR", onboarding_concluido: true }],
  user_roles: [{ user_id: UID, role: "admin" }],
  // Sem template salvo: vale o texto padrão (MENSAGENS_PADRAO_ADMIN).
  admin_whatsapp_templates: [],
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
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: "admin@teste.invalid", user_metadata: { full_name: "Admin Fictício" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const fetchReal = window.fetch.bind(window);
window.fetch = async (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  if (url.origin === location.origin) return fetchReal(entrada, init);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  if (url.pathname.startsWith("/auth/v1/user")) return json(usuario);
  if (url.pathname.endsWith("/functions/v1/admin-list-users")) return json({ usuarios: usuariosFicticios });
  if (url.pathname.startsWith("/functions/")) return json({});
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
  if (rest) return json([]);
  console.warn("[dev admin] requisição externa bloqueada:", url.href);
  throw new TypeError("Rede bloqueada na página de teste");
};

// Realtime do Supabase: WebSocket falso (o CSP barra o wss externo).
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

// O clique no WhatsApp não abre nada: a URL gerada aparece numa faixa no rodapé.
window.open = ((alvo?: string | URL) => {
  const href = String(alvo ?? "");
  let faixa = document.getElementById("dev-url-whatsapp");
  if (!faixa) {
    faixa = document.createElement("div");
    faixa.id = "dev-url-whatsapp";
    faixa.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;padding:10px 12px;border-radius:8px;background:#111827;color:#fff;font:12px/1.4 ui-monospace,monospace;word-break:break-all;box-shadow:0 4px 16px rgba(0,0,0,.3)";
    document.body.appendChild(faixa);
  }
  faixa.textContent = `window.open → ${href}\n\nnúmero: ${new URL(href).pathname.slice(1)}\nmensagem: ${new URL(href).searchParams.get("text")}`;
  faixa.style.whiteSpace = "pre-wrap";
  return null;
}) as typeof window.open;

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

export {};
