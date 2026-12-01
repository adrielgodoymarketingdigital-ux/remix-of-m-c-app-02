// Dados FICTÍCIOS da página de teste da lixeira de Dispositivos (dev/limite-dispositivos-apagados.html).
// Nenhuma requisição chega ao Supabase: o fetch é trocado por este mock e o CSP
// da página bloqueia qualquer origem fora de localhost. Nada é gravado.
//   ?tema=escuro  ?falha=1 (a conferência do histórico falha)  ?vazio=1 (lixeira vazia)

const PORTA_DE_TESTE = "8243";
if (location.port !== PORTA_DE_TESTE) {
  // Em outra porta, limpar o localStorage apagaria a sessão real daquela origem.
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const q = new URLSearchParams(location.search);
const UID = "11111111-1111-4111-8111-111111111111";
const falha = q.get("falha") === "1";
const vazio = q.get("vazio") === "1";
const AGORA = Date.now();
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

type Linha = Record<string, unknown>;
function aparelho(id: string, marca: string, modelo: string, criadoHaMin: number, excluidoHaMin: number | null, extra: Linha = {}): Linha {
  return {
    id, user_id: UID, marca, modelo, tipo: "Celular", cor: "Preto", condicao: "semi_novo", preco: 2499.9, custo: 1800,
    quantidade: 1, vendido: false, empresa_id: null, fornecedor_id: null, fornecedores: null, dispositivo_imeis: [],
    created_at: ha(criadoHaMin), deleted_at: excluidoHaMin === null ? null : ha(excluidoHaMin), fotos: [], foto_url: null,
    ...extra,
  };
}

// Lixeira: um de cada caso.
export const IDS = {
  comVenda: "d0000000-0000-4000-8000-000000000001",
  comTroca: "d0000000-0000-4000-8000-000000000002",
  livreAntigo: "d0000000-0000-4000-8000-000000000003",
  livreRecente: "d0000000-0000-4000-8000-000000000004",
  comImeiVendido: "d0000000-0000-4000-8000-000000000005",
};
const LIXEIRA: Linha[] = vazio ? [] : [
  aparelho(IDS.comVenda, "Apple", "iPhone 12 128GB", 60 * 24 * 90, 60 * 2),
  aparelho(IDS.comTroca, "Samsung", "Galaxy A54 5G", 60 * 24 * 40, 60 * 5, { condicao: "usado" }),
  aparelho(IDS.livreAntigo, "Motorola", "Moto G84", 60 * 24 * 60, 60 * 24),
  aparelho(IDS.livreRecente, "Xiaomi", "Redmi Note 13 Pro+ 5G 512GB Edição Especial", 10, 3, { condicao: "novo" }),
  aparelho(IDS.comImeiVendido, "Apple", "iPhone 11", 60 * 24 * 200, 60 * 24 * 3),
];
const ESTOQUE: Linha[] = [aparelho("d0000000-0000-4000-8000-000000000010", "Apple", "iPhone 13", 60 * 24 * 10, null)];
// Contagens que a lixeira confere antes de oferecer a exclusão permanente.
const VINCULOS: Record<string, Record<string, number>> = {
  vendas: { [IDS.comVenda]: 2 },
  vendas_trocas: { [IDS.comTroca]: 1 },
  dispositivo_imeis: { [IDS.comImeiVendido]: 1 },
};

const registro = { consultas: [] as string[], gravacoes: [] as string[] };
(window as unknown as { __lixeira: typeof registro }).__lixeira = registro;

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...cabecalhos } });
const contagem = (n: number) => new Response(null, { status: 200, headers: { "content-range": n ? `0-${n - 1}/${n}` : `*/${n}` } });
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: "loja@teste.invalid", user_metadata: { full_name: "Loja Fictícia" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const TABELAS: Record<string, Linha[]> = {
  assinaturas: [{ id: "a1", user_id: UID, plano_tipo: "basico_mensal", status: "active", data_inicio: "2026-01-01T12:00:00Z", data_fim: "2027-03-21T12:00:00Z", created_at: "2026-01-01T12:00:00Z" }],
  profiles: [{ id: UID, user_id: UID, nome: "Loja Fictícia", email: "loja@teste.invalid", idioma: "pt-BR", mercado: "BR", moeda: "BRL", pais: "BR", fuso_horario: "America/Sao_Paulo", onboarding_concluido: true }],
  configuracoes_loja: [{ id: "cfg-m", user_id: UID, empresa_id: null, nome_loja: "Loja Fictícia" }],
  user_onboarding: [{ user_id: UID, onboarding_completed: true }],
  user_roles: [],
};

function respostaDispositivos(url: URL, metodo: string): Response {
  const deleted = url.searchParams.get("deleted_at") ?? "";
  const linhas = deleted.startsWith("not.is.null") ? LIXEIRA : deleted === "is.null" ? ESTOQUE : [...ESTOQUE, ...LIXEIRA];
  if (metodo === "HEAD") return contagem(linhas.length);
  return json(linhas, 200, { "content-range": `0-${linhas.length}/${linhas.length}` });
}

const fetchReal = window.fetch.bind(window);
window.fetch = async (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  if (url.origin === location.origin) return fetchReal(entrada, init);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  const aceita = new Headers(init?.headers ?? pedido?.headers).get("accept") ?? "";

  if (url.hostname === "economia.awesomeapi.com.br") return json({ USDBRL: { ask: "5.4383", bid: "5.43", pctChange: "-0.05" } });
  if (url.pathname.startsWith("/auth/v1/user")) return json(usuario);
  if (url.pathname.startsWith("/auth/v1/")) return json({});

  const rest = url.pathname.match(/^\/rest\/v1\/(.+)$/);
  if (rest && !rest[1].startsWith("rpc/")) {
    const tabela = rest[1];
    if (metodo !== "GET" && metodo !== "HEAD") {
      registro.gravacoes.push(`${metodo} ${tabela} ${decodeURIComponent(url.search)}`);
      return json({ message: "bloqueado na página de teste" }, 403);
    }
    if (tabela === "dispositivos") return respostaDispositivos(url, metodo);
    if (tabela in VINCULOS && metodo === "HEAD") {
      registro.consultas.push(`HEAD ${tabela} ${decodeURIComponent(url.search)}`);
      if (falha) return json({ code: "42501", message: "falha simulada" }, 403);
      const coluna = tabela === "vendas_trocas" ? "dispositivo_entrada_id" : "dispositivo_id";
      const id = (url.searchParams.get(coluna) ?? "").replace(/^eq\./, "");
      return contagem(VINCULOS[tabela][id] ?? 0);
    }
    const linhas = TABELAS[tabela] ?? [];
    if (metodo === "HEAD") return contagem(linhas.length);
    if (aceita.includes("vnd.pgrst.object")) return linhas.length ? json(linhas[0]) : json({ code: "PGRST116", message: "no rows" }, 406);
    return json(linhas, 200, { "content-range": `0-${linhas.length}/${linhas.length}` });
  }
  if (rest || url.pathname.startsWith("/functions/")) return json(rest ? null : {});

  console.warn("[dev lixeira] requisição externa bloqueada:", url.href);
  throw new TypeError("Rede bloqueada na página de teste");
};

// Realtime: WebSocket falso para origens externas (o CSP barraria o wss e o WebKit derruba a tela).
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
localStorage.setItem("banner_nfe_fechado_ate", String(1900000000000));
