/**
 * Página de teste do "Ver fotos" do cartão de Dispositivos — SÓ desenvolvimento
 * (dev/dispositivo-ver-fotos.html, fora do build). Componentes REAIS:
 *   ?cena=cartoes        → CardDispositivo com 0, 1 e 5 fotos (uma quebrada) e um legado (foto_url)
 *   ?cena=catalogo       → CardCatalogo com 3 fotos (o visualizador abre ao tocar na foto)
 *   ?cena=acompanhamento → CardStatusOS com 3 fotos ("Ver fotos" → ampliar)
 *   &tema=escuro
 * Fotos fictícias desenhadas em canvas (blob:). O Supabase é simulado pelo
 * Playwright (scripts/testes-dispositivo-ver-fotos/tela.playwright.mjs); aqui,
 * por garantia, qualquer escrita ao Supabase é recusada antes de sair da página.
 * Roda também numa cópia da origin/main para comparar catálogo e acompanhamento.
 */
import "@/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CardDispositivo } from "@/components/dispositivos/CardDispositivo";
import { CardCatalogo } from "@/components/catalogo/CardCatalogo";
import { CardStatusOS } from "@/components/tracking/CardStatusOS";
import { TRACKING_CONFIG_PADRAO } from "@/types/configuracao-loja";
import type { Dispositivo } from "@/types/dispositivo";
import type { ItemCatalogo } from "@/types/catalogo-item";

const PORTA_DE_TESTE = "8252";
if (location.port !== PORTA_DE_TESTE) {
  document.body.textContent = `Abra esta página pela porta ${PORTA_DE_TESTE}.`;
  throw new Error("Página de teste fora da porta própria");
}

// Trava extra: nenhuma escrita ao Supabase sai desta página.
const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  if (url.hostname.endsWith(".supabase.co") && metodo !== "GET" && !url.pathname.startsWith("/auth/")) {
    return Promise.reject(new Error("escrita bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "cartoes";
const escuro = params.get("tema") === "escuro";

const CORES = ["#1e3a8a", "#065f46", "#7c2d12", "#581c87", "#0f766e", "#9f1239"];

/** Foto fictícia: gradiente + "aparelho" + número grande (sem aleatoriedade: capturas comparáveis). */
function fotoFicticia(n: number, largura = 900, altura = 1200): Promise<string> {
  const c = document.createElement("canvas");
  c.width = largura;
  c.height = altura;
  const x = c.getContext("2d");
  if (!x) return Promise.reject(new Error("sem canvas"));
  const g = x.createLinearGradient(0, 0, largura, altura);
  g.addColorStop(0, CORES[n % CORES.length]);
  g.addColorStop(1, "#e2e8f0");
  x.fillStyle = g;
  x.fillRect(0, 0, largura, altura);
  x.fillStyle = "rgba(15,23,42,.85)";
  x.fillRect(largura * 0.28, altura * 0.12, largura * 0.44, altura * 0.76);
  x.fillStyle = "#fff";
  x.font = `bold ${Math.round(largura * 0.22)}px sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(String(n), largura / 2, altura / 2);
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(URL.createObjectURL(b)) : rej(new Error("toBlob"))), "image/jpeg", 0.9),
  );
}

/** "HEIC": bytes que nenhum navegador de computador abre. */
const fotoQuebrada = () =>
  URL.createObjectURL(new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 1, 2, 3, 4])], { type: "image/heic" }));

const base = (id: string, marca: string, modelo: string): Dispositivo => ({
  id, marca, modelo, tipo: "Celular", condicao: "semi_novo", quantidade: 1, custo: 2000, preco: 3000, lucro: 1000,
  garantia: true, tempo_garantia: 3, capacidade_gb: 128, created_at: "2026-11-01T10:00:00Z", exibir_no_catalogo: true,
  origem_tipo: "estoque_proprio",
} as Dispositivo);

async function iniciar() {
  const f = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => fotoFicticia(n)));
  const quebrada = fotoQuebrada();

  let conteudo: JSX.Element;
  if (cena === "catalogo") {
    const item: ItemCatalogo = {
      id: "cat-1", tipo_item: "dispositivo", nome: "Aparelho Catálogo", fotos: [f[0], f[1], f[2]], quantidade: 1,
      created_at: "2026-11-01T10:00:00Z", preco: 3000, marca: "Marca", modelo: "Modelo C", condicao: "semi_novo",
    };
    conteudo = <div className="w-48" data-cena="catalogo"><CardCatalogo item={item} /></div>;
  } else if (cena === "acompanhamento") {
    conteudo = (
      <div className="max-w-md" data-cena="acompanhamento">
        <CardStatusOS
          os={{ numero_os: "1001", status: "em_andamento", defeito_relatado: "Tela quebrada", total: 350, created_at: "2026-11-20T10:00:00Z", data_saida: null, dispositivo_marca: "Marca", dispositivo_modelo: "Modelo T", fotos: [f[3], f[4], f[5]] }}
          tc={TRACKING_CONFIG_PADRAO}
          nomeLoja="Loja Exemplo"
          clienteNome="Cliente Exemplo"
        />
      </div>
    );
  } else {
    const cartoes: Dispositivo[] = [
      { ...base("d0", "Marca", "Sem Fotos"), fotos: [], foto_url: undefined },
      { ...base("d1", "Marca", "Uma Foto"), fotos: [f[0]], foto_url: f[0] },
      // 5 fotos, a 3ª quebrada; itens vazios no meio são ignorados
      { ...base("d5", "Marca", "Cinco Fotos"), fotos: [f[1], f[2], "", quebrada, f[3], f[4]], foto_url: f[1] },
      { ...base("dl", "Marca", "Legado"), fotos: undefined, foto_url: f[5] },
    ];
    conteudo = (
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-4" data-cena="cartoes">
        {cartoes.map((d) => (
          <div key={d.id} data-cartao={d.id} className="min-w-0">
            <CardDispositivo dispositivo={d} onEditar={() => {}} onExcluir={() => {}} />
          </div>
        ))}
      </div>
    );
  }

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <ThemeProvider attribute="class" defaultTheme={escuro ? "dark" : "light"} enableSystem={false}>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <MemoryRouter>
              <main className="min-h-screen bg-background text-foreground p-3 sm:p-6">{conteudo}</main>
            </MemoryRouter>
          </TooltipProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </StrictMode>,
  );
  document.documentElement.dataset.pronto = "1";
}

void iniciar();
