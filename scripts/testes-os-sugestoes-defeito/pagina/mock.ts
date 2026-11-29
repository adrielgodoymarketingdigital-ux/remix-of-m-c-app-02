// Dados fictícios para os dialogs de OS com as sugestões de defeito. Nenhuma requisição chega
// ao Supabase (CSP do app.html + fetch trocado aqui). Gravações só mudam a tabela em memória.
// ?tema=claro|escuro  ?visao=dono|funcionario|gerente  ?tabela=0 (os_defeitos_sugeridos não existe)
// ?proprias=N (sugestões próprias fictícias)  ?ocultas=nao_liga,molhou  ?idioma=es  ?porta=NNNN

const PORTA_DE_TESTE = new URLSearchParams(location.search).get("porta") ?? "8106";
if (location.port !== PORTA_DE_TESTE) {
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const q = new URLSearchParams(location.search);
const UID = "11111111-1111-4111-8111-111111111111";
const DONO = "22222222-2222-4222-8222-222222222222";
const visao = q.get("visao") ?? "dono";
const dono = visao === "dono" ? UID : DONO;
const semTabela = q.get("tabela") === "0";

type Linha = Record<string, unknown>;
const PROPRIAS_FICTICIAS = ["Face ID não funciona", "Vidro traseiro quebrado", "Tampa solta", "Não reconhece chip", "Esquenta muito"];
const nProprias = Number(q.get("proprias") ?? 0);
const sugestoes: Linha[] = [];
for (let i = 0; i < nProprias; i++) {
  sugestoes.push({ id: `s${i}`, user_id: dono, texto: PROPRIAS_FICTICIAS[i % PROPRIAS_FICTICIAS.length] + (i >= PROPRIAS_FICTICIAS.length ? ` ${i}` : ""), padrao_chave: null, created_at: `2026-11-${String(10 + i).padStart(2, "0")}T12:00:00Z` });
}
for (const chave of (q.get("ocultas") ?? "").split(",").filter(Boolean)) {
  sugestoes.push({ id: `o-${chave}`, user_id: dono, texto: null, padrao_chave: chave, created_at: "2026-11-01T12:00:00Z" });
}

const banco: Record<string, Linha[]> = {
  os_defeitos_sugeridos: sugestoes,
  assinaturas: [{ id: "a1", user_id: dono, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T12:00:00Z", data_fim: "2027-03-21T12:00:00Z", created_at: "2026-01-01T12:00:00Z" }],
  profiles: [{ id: UID, user_id: UID, nome: "Adriana Fictícia", email: "adriana@teste.invalid", idioma: q.get("idioma") ?? "pt-BR", mercado: "BR", moeda: "BRL", pais: "BR", fuso_horario: "America/Sao_Paulo", onboarding_concluido: true }],
  configuracoes_loja: [{ id: "cfg-m", user_id: dono, empresa_id: null, nome_loja: "Loja Fictícia" }],
  loja_funcionarios: visao === "funcionario"
    ? [{ id: "f1", funcionario_user_id: UID, loja_user_id: DONO, dono_id: DONO, ativo: true, nome: "Adriana", cargo: "Atendente", permissoes: { modulos: { ordem_servico: true }, recursos: {}, dados: {} } }]
    : [],
  empresa_usuarios: visao === "gerente" ? [{ id: "eu1", empresa_id: "filial-1", proprietario_id: DONO, gerente_id: UID, ativa: true }] : [],
  user_onboarding: [{ user_id: UID, onboarding_completed: true }],
};
const w = window as unknown as { __banco: unknown; __gravacoes: unknown[]; __consultasSugestoes: number; __outrasEscritas: unknown[] };
w.__banco = banco;
w.__gravacoes = [];
w.__outrasEscritas = [];
w.__consultasSugestoes = 0;

function filtrar(linhas: Linha[], url: URL): Linha[] {
  let saida = linhas;
  for (const [k, v] of url.searchParams.entries()) {
    if (["select", "order", "limit", "offset", "or", "and", "columns"].includes(k)) continue;
    if (v.startsWith("eq.")) saida = saida.filter((x) => String(x[k]) === v.slice(3));
    else if (v.startsWith("neq.")) saida = saida.filter((x) => String(x[k]) !== v.slice(4));
    else if (v === "is.null") saida = saida.filter((x) => x[k] == null);
    else if (v === "not.is.null") saida = saida.filter((x) => x[k] != null);
    else if (v.startsWith("in.(")) {
      const lista = v.slice(4, -1).split(",").map((s) => s.replace(/"/g, ""));
      saida = saida.filter((x) => lista.includes(String(x[k])));
    }
  }
  const ordem = url.searchParams.get("order");
  if (ordem?.startsWith("created_at.desc")) saida = [...saida].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const limite = url.searchParams.get("limit");
  return limite ? saida.slice(0, Number(limite)) : saida;
}

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...cabecalhos } });
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: "adriana@teste.invalid", user_metadata: { full_name: "Adriana Fictícia" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const fetchReal = window.fetch.bind(window);
let seq = 0;
window.fetch = async (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  if (url.origin === location.origin) return fetchReal(entrada, init);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  if (url.pathname.startsWith("/auth/v1/user")) return json(usuario);
  const rest = url.pathname.match(/^\/rest\/v1\/(.+)$/);
  if (rest && !rest[1].startsWith("rpc/")) {
    const tabela = rest[1];
    if (tabela === "os_defeitos_sugeridos") {
      if (metodo === "GET") w.__consultasSugestoes++;
      if (semTabela) return json({ code: "PGRST205", details: null, hint: null, message: "Could not find the table 'public.os_defeitos_sugeridos' in the schema cache" }, 404);
      const t = banco.os_defeitos_sugeridos;
      if (metodo === "POST") {
        const corpo = JSON.parse(String(init?.body ?? "{}"));
        for (const l of Array.isArray(corpo) ? corpo : [corpo]) t.unshift({ id: `n${++seq}`, texto: null, padrao_chave: null, created_at: new Date().toISOString(), ...l });
        w.__gravacoes.push({ metodo, corpo });
        return new Response(null, { status: 201 });
      }
      if (metodo === "PATCH") {
        const corpo = JSON.parse(String(init?.body ?? "{}"));
        filtrar(t, url).forEach((l) => Object.assign(l, corpo));
        w.__gravacoes.push({ metodo, busca: url.search, corpo });
        return new Response(null, { status: 204 });
      }
      if (metodo === "DELETE") {
        const sair = new Set(filtrar(t, url));
        banco.os_defeitos_sugeridos = t.filter((l) => !sair.has(l));
        w.__gravacoes.push({ metodo, busca: url.search });
        return new Response(null, { status: 204 });
      }
    }
    if (metodo !== "GET" && metodo !== "HEAD") {
      w.__outrasEscritas.push({ metodo, tabela });
      return new Response(null, { status: 204 });
    }
    const linhas = filtrar(banco[tabela] ?? [], url);
    if (metodo === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-${Math.max(linhas.length - 1, 0)}/${linhas.length}` } });
    const aceita = new Headers(init?.headers ?? pedido?.headers).get("accept") ?? "";
    if (aceita.includes("vnd.pgrst.object")) {
      return linhas.length ? json(linhas[0]) : json({ code: "PGRST116", message: "no rows" }, 406);
    }
    return json(linhas, 200, { "content-range": `0-${linhas.length}/${linhas.length}` });
  }
  if (rest || url.pathname.startsWith("/functions/")) return json([]);
  console.warn("[teste.local] requisição externa bloqueada:", url.href);
  throw new TypeError("Rede bloqueada na página de teste");
};

// WebSocket falso: o realtime do Supabase não conecta (no WebKit o CSP faz o construtor lançar
// erro e a página nem montava). Nada sai de localhost.
class WebSocketFalso extends EventTarget {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  readyState = 0;
  url: string;
  constructor(url: string) { super(); this.url = url; }
  send() {}
  close() { this.readyState = 3; }
}
(window as unknown as { WebSocket: unknown }).WebSocket = WebSocketFalso;

localStorage.clear();
sessionStorage.clear();
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const EXPIRA = 1900000000;
localStorage.setItem("sb-qztuzcchknptrvkdmdph-auth-token", JSON.stringify({
  access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: EXPIRA, role: "authenticated", aud: "authenticated" })}.x`,
  refresh_token: "r",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: EXPIRA,
  user: usuario,
}));
localStorage.setItem("theme", q.get("tema") === "escuro" ? "dark" : "light");
localStorage.setItem("mec_tutorial_completed", "true");
export {};
