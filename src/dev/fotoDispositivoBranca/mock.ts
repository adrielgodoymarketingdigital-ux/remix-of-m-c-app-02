// Storage FICTÍCIO da página de teste de fotos de dispositivo (dev/foto-dispositivo-branca.html).
// Nenhuma requisição chega ao Supabase: o fetch é trocado por este mock (uploads e
// remoções ficam num Map em memória) e o CSP da página bloqueia qualquer origem
// fora de localhost. As URLs públicas do bucket, quando vão para um <img>, são
// trocadas por blob: do arquivo guardado; arquivo inexistente vira erro de carga.

const PORTA_DE_TESTE = "8251";
if (location.port !== PORTA_DE_TESTE) {
  // Em outra porta, limpar o localStorage apagaria a sessão real daquela origem.
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

const BASE_SUPABASE = String(import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, "");
const PREFIXO_UPLOAD = "/storage/v1/object/dispositivos-fotos/";
const PREFIXO_PUBLICO = `${BASE_SUPABASE}/storage/v1/object/public/dispositivos-fotos/`;

export interface EnvioRegistrado {
  caminho: string;
  contentType: string;
  bytes: number;
}

const arquivos = new Map<string, Blob>();
const urlsBlob = new Map<string, string>();
const registro = {
  envios: [] as EnvioRegistrado[],
  remocoes: [] as string[],
  bloqueadas: [] as string[],
  arquivos,
};
(window as unknown as { __fotos: typeof registro }).__fotos = registro;

/** Guarda um arquivo no storage simulado (usado também para as fotos já existentes). */
export function guardar(caminho: string, blob: Blob): string {
  arquivos.set(caminho, blob);
  return PREFIXO_PUBLICO + caminho;
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });

const fetchReal = window.fetch.bind(window);
window.fetch = async (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  if (url.origin === location.origin) return fetchReal(entrada, init);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();

  if (url.pathname.startsWith(PREFIXO_UPLOAD) && metodo === "POST") {
    const caminho = decodeURIComponent(url.pathname.slice(PREFIXO_UPLOAD.length));
    const corpo = init?.body;
    let blob: Blob | null = null;
    if (corpo instanceof FormData) {
      for (const [, valor] of corpo.entries()) if (valor instanceof Blob) blob = valor;
    } else if (corpo instanceof Blob) {
      blob = corpo;
    }
    if (!blob) return json({ message: "corpo inválido" }, 400);
    // content-type como o storage grava: o do multipart (tipo do Blob) ou octet-stream
    const contentType = blob.type || "application/octet-stream";
    arquivos.set(caminho, new Blob([blob], { type: contentType }));
    registro.envios.push({ caminho, contentType, bytes: blob.size });
    return json({ Key: `dispositivos-fotos/${caminho}`, Id: caminho });
  }
  if (url.pathname === "/storage/v1/object/dispositivos-fotos" && metodo === "DELETE") {
    const corpo = JSON.parse(String(init?.body ?? "{}")) as { prefixes?: string[] };
    for (const p of corpo.prefixes ?? []) { registro.remocoes.push(p); arquivos.delete(p); }
    return json([]);
  }
  if (url.pathname.startsWith("/auth/v1/")) return json({});

  registro.bloqueadas.push(`${metodo} ${url.pathname}`);
  console.warn("[dev fotos] requisição externa bloqueada:", url.pathname);
  throw new TypeError("Rede bloqueada na página de teste");
};

/** URL pública do bucket → blob: do arquivo guardado (ou um blob: inexistente, que falha). */
function trocarSrc(valor: string): string {
  if (!valor.startsWith(PREFIXO_PUBLICO)) return valor;
  const caminho = decodeURIComponent(valor.slice(PREFIXO_PUBLICO.length).split(/[?#]/)[0]);
  const blob = arquivos.get(caminho);
  if (!blob) return `blob:${location.origin}/inexistente-${encodeURIComponent(caminho)}`;
  let u = urlsBlob.get(caminho);
  if (!u) { u = URL.createObjectURL(blob); urlsBlob.set(caminho, u); }
  return u;
}
const setAttributeReal = Element.prototype.setAttribute;
Element.prototype.setAttribute = function (nome: string, valor: string) {
  if (this instanceof HTMLImageElement && nome.toLowerCase() === "src") {
    this.dataset.srcOriginal = String(valor);
    return setAttributeReal.call(this, nome, trocarSrc(String(valor)));
  }
  return setAttributeReal.call(this, nome, valor);
};
const descritorSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
if (descritorSrc?.set && descritorSrc.get) {
  const { get, set } = descritorSrc;
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    configurable: true,
    get() { return get.call(this); },
    set(valor: string) {
      // carregarImagem/abrirImagem usam blob: do arquivo local: passam direto
      if (String(valor).startsWith(PREFIXO_PUBLICO)) this.dataset.srcOriginal = String(valor);
      set.call(this, trocarSrc(String(valor)));
    },
  });
}

localStorage.clear();
sessionStorage.clear();
