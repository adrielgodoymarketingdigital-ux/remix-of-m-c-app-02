// Dados FICTÍCIOS da página de teste da aba Garantias da OS (dev/os-garantias.html).
// Nenhuma requisição chega ao Supabase: o fetch é trocado por este mock e o CSP
// da página bloqueia qualquer origem fora de localhost. Nada é gravado.
//   ?tema=escuro  ?idioma=es  ?cenario=vazio  ?carregando=1  ?muitas=1
//   ?agora=2026-12-01T22:30:00-03:00 (relógio; padrão 01/12/2026 14:00 de Brasília)

const PORTA_DE_TESTE = "8241";
if (location.port !== PORTA_DE_TESTE) {
  // Em outra porta, limpar o localStorage apagaria a sessão real daquela origem.
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const q = new URLSearchParams(location.search);
const AGORA = Date.parse(q.get("agora") ?? "2026-12-01T14:00:00-03:00");
const UID = "11111111-1111-4111-8111-111111111111";
const vazio = q.get("cenario") === "vazio";
const carregando = q.get("carregando") === "1";
const idioma = q.get("idioma") === "es" ? "es" : "pt-BR";

const DataReal = Date;
const desvio = AGORA - DataReal.now();
class DataFicticia extends DataReal {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(DataReal.now() + desvio);
    else super(...(args as [number]));
  }
  static now() {
    return DataReal.now() + desvio;
  }
}
window.Date = DataFicticia as DateConstructor;

type Linha = Record<string, unknown>;
const NOMES = ["Cliente Exemplo Um", "Maria Fictícia", "Carlos Teste", "Ana Demonstração", "João Modelo", "Bea Amostra", "Rui Simulado", "Lia Provisória"];
const APARELHOS: Array<[string, string]> = [["Apple", "iPhone 13 Pro"], ["Samsung", "Galaxy S23"], ["Motorola", "Moto G84"], ["Xiaomi", "Redmi Note 13"], ["Apple", "iPhone 11"]];
const SERVICOS = ["Troca de tela", "Troca de bateria", "Conector de carga", "Reparo na placa", "Troca de câmera traseira"];

let seq = 0;
function os(tempo: number | null, dataSaida: string | null, extra: Linha = {}): Linha {
  const n = seq++;
  const [marca, modelo] = APARELHOS[n % APARELHOS.length];
  return {
    id: `os-g-${n}`, numero_os: String(4100 + n), user_id: UID, is_teste: false, deleted_at: null,
    created_at: "2026-08-01T12:00:00Z", status: "entregue", tempo_garantia: tempo, data_saida: dataSaida, data_caixa: null,
    defeito_relatado: `${SERVICOS[n % SERVICOS.length]} — cliente relata falha intermitente`,
    tipo_servico_nome_snapshot: n % 3 === 0 ? null : SERVICOS[n % SERVICOS.length],
    dispositivo_marca: marca, dispositivo_modelo: modelo, dispositivo_tipo: "Celular",
    dispositivo_imei: n % 2 === 0 ? `35${String(1000000000000 + n * 7919).slice(0, 13)}` : null,
    dispositivo_numero_serie: null, dispositivo_cor: "Preto", empresa_id: null, funcionario_id: null, total: 250 + n * 10,
    avarias: {}, forma_pagamento: "pix", cliente_id: `cl-${n}`,
    cliente: { id: `cl-${n}`, nome: NOMES[n % NOMES.length], telefone: `(11) 9${String(80000000 + n * 1111).slice(0, 4)}-${String(1000 + n).slice(-4)}`, cpf: null },
    ...extra,
  };
}

// Casos (hoje = 01/12/2026): vence hoje, falta 1, 3, 12, 20, 89, 365 dias, estimadas e sem data.
const VIGENTES: Linha[] = vazio ? [] : [
  os(30, "2026-11-01T17:00:00+00:00", { data_caixa: "2026-11-01" }), // vence hoje
  os(90, "2026-09-03T15:20:00+00:00"), // falta 1 dia
  os(7, "2026-11-27T19:10:00+00:00"), // faltam 3
  os(15, "2026-11-28T13:00:00+00:00"), // faltam 12
  os(30, "2026-11-21T18:45:00+00:00"), // faltam 20
  os(90, "2026-11-30T16:00:00+00:00"), // faltam 89
  os(365, "2026-12-01T12:30:00+00:00"), // faltam 365
  os(90, null, { data_caixa: "2026-10-10" }), // estimada (data no caixa)
  os(90, null), // estimada pelo histórico (os_audit_log)
  os(60, null), // sem data nenhuma
  // Fronteira: 31/10 22:30 em Brasília pelo wizard (ISO real) = 01/11 01:30Z, depois do corte
  // de 30 dias (01/11 00:00Z) → vem na consulta das vigentes, mas a tela calcula "venceu há 1 dia".
  os(30, "2026-11-01T01:30:00+00:00"),
];
const ID_HISTORICO = VIGENTES[8]?.id;
const HISTORICO: Linha[] = ID_HISTORICO
  ? [
      { os_id: ID_HISTORICO, acao: "UPDATE", created_at: "2026-10-15T20:00:00Z", status_antes: "finalizado" },
      { os_id: ID_HISTORICO, acao: "UPDATE", created_at: "2026-10-20T20:00:00Z", status_antes: "entregue" },
    ]
  : [];

function encerradas(): Linha[] {
  if (vazio) return [];
  const r: Linha[] = [
    os(30, "2026-10-29T15:00:00+00:00"), // venceu há 3 dias
    os(7, "2026-11-20T15:00:00+00:00"), // venceu há 4 dias
    os(90, "2026-05-02T15:00:00+00:00"), // encerrada há muito
    os(180, "2026-03-10T15:00:00+00:00"),
  ];
  const extra = q.get("muitas") === "1" ? 70 : 0;
  for (let i = 0; i < extra; i++) r.push(os(30, new DataReal(Date.parse("2026-10-01T15:00:00Z") - i * 86400e3).toISOString()));
  return r;
}
const ENCERRADAS = encerradas();
const TODAS = [...VIGENTES, ...ENCERRADAS];

const registro = { consultas: [] as string[], gravacoes: [] as string[] };
(window as unknown as { __garantias: typeof registro }).__garantias = registro;

const json = (corpo: unknown, status = 200, cabecalhos: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json", ...cabecalhos } });
const usuario = { id: UID, aud: "authenticated", role: "authenticated", email: "loja@teste.invalid", user_metadata: { full_name: "Loja Fictícia" }, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const TABELAS: Record<string, Linha[]> = {
  assinaturas: [{ id: "a1", user_id: UID, plano_tipo: "profissional_mensal", status: "active", data_inicio: "2026-01-01T12:00:00Z", data_fim: "2027-03-21T12:00:00Z", created_at: "2026-01-01T12:00:00Z" }],
  profiles: [{ id: UID, user_id: UID, nome: "Loja Fictícia", email: "loja@teste.invalid", idioma, mercado: idioma === "es" ? "ES_LATAM" : "BR", moeda: idioma === "es" ? "USD" : "BRL", pais: idioma === "es" ? "MX" : "BR", fuso_horario: "America/Sao_Paulo", onboarding_concluido: true }],
  configuracoes_loja: [{ id: "cfg-m", user_id: UID, empresa_id: null, nome_loja: "Loja Fictícia" }],
  os_status_config: [
    { id: "st-1", user_id: UID, slug: "em_andamento", nome: "Serviço em Andamento", cor: "#3b82f6", ordem: 1, ativo: true, is_sistema: true },
    { id: "st-2", user_id: UID, slug: "entregue", nome: "Entregue", cor: "#16a34a", ordem: 2, ativo: true, is_sistema: true },
  ],
  user_onboarding: [{ user_id: UID, onboarding_completed: true }],
  // Idioma da conta hoje só vale para admin (visibilidadeI18n): ?idioma=es simula um admin em espanhol.
  user_roles: idioma === "es" ? [{ user_id: UID, role: "admin" }] : [],
};

function respostaOrdens(url: URL, metodo: string, aceita: string): Response | Promise<Response> {
  const or = url.searchParams.get("or") ?? "";
  const garantias = url.searchParams.get("tempo_garantia") === "gt.0";
  if (garantias) {
    registro.consultas.push(`${metodo} ${decodeURIComponent(url.search)}`);
    if (carregando) return new Promise<Response>(() => {});
    if (or.includes("data_saida.is.null")) return json(VIGENTES, 200, { "content-range": `0-${VIGENTES.length}/${VIGENTES.length}` });
    if (or.includes("data_saida.lt.")) {
      if (metodo === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-0/${ENCERRADAS.length}` } });
      const ini = Number(url.searchParams.get("offset") ?? 0);
      const lim = Number(url.searchParams.get("limit") ?? 1000);
      const pagina = ENCERRADAS.slice(ini, ini + lim);
      return json(pagina, 200, { "content-range": `${ini}-${ini + pagina.length}/${ENCERRADAS.length}` });
    }
  }
  // Abrir a OS (buscarOrdemCompleta): .eq("id", ...).single()
  const id = url.searchParams.get("id")?.replace(/^eq\./, "");
  if (id && aceita.includes("vnd.pgrst.object")) {
    const linha = TODAS.find((o) => o.id === id);
    return linha ? json(linha) : json({ code: "PGRST116", message: "no rows" }, 406);
  }
  if (metodo === "HEAD") return new Response(null, { status: 200, headers: { "content-range": "*/0" } });
  if (aceita.includes("vnd.pgrst.object")) return json({ code: "PGRST116", message: "no rows" }, 406);
  return json([], 200, { "content-range": "*/0" });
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
      registro.gravacoes.push(`${metodo} ${tabela}`);
      return json({ message: "bloqueado na página de teste" }, 403);
    }
    if (tabela === "ordens_servico") return respostaOrdens(url, metodo, aceita);
    if (tabela === "os_audit_log" && url.searchParams.has("dados_depois->>status")) {
      registro.consultas.push(`GET os_audit_log ${decodeURIComponent(url.search)}`);
      const ids = (url.searchParams.get("os_id") ?? "").replace(/^in\.\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, ""));
      return json(HISTORICO.filter((h) => ids.includes(String(h.os_id))));
    }
    const linhas = TABELAS[tabela] ?? [];
    if (metodo === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-0/${linhas.length}` } });
    if (aceita.includes("vnd.pgrst.object")) return linhas.length ? json(linhas[0]) : json({ code: "PGRST116", message: "no rows" }, 406);
    return json(linhas, 200, { "content-range": `0-${linhas.length}/${linhas.length}` });
  }
  if (rest || url.pathname.startsWith("/functions/")) return json(rest ? null : {});

  console.warn("[dev garantias] requisição externa bloqueada:", url.href);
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

export {};
