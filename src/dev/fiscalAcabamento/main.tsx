/**
 * Página de teste do acabamento do fiscal (Fiscal 7) — SÓ desenvolvimento
 * (dev/fiscal-acabamento.html, fora do build). Telas REAIS:
 *   ?tela=termos | fiscal | os   &tema=escuro   &idioma=es
 * O Supabase é simulado pelo Playwright (scripts/testes-fiscal/acabamento-7.playwright.mjs);
 * fora dele, qualquer escrita é recusada aqui.
 */
import i18n, { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { NfseOrdemServico } from "@/components/fiscal/NfseOrdemServico";
import AtivacaoFiscal from "@/pages/AtivacaoFiscal";
import ConfiguracaoFiscal from "@/pages/ConfiguracaoFiscal";

if (location.port !== "8271") {
  document.body.textContent = "Abra esta página pela porta 8271.";
  throw new Error("Página de teste fora da porta própria");
}

const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  const leitura = metodo === "GET" || metodo === "HEAD" || url.pathname.startsWith("/auth/");
  // navigator.webdriver: navegador do Playwright, onde a rede toda é simulada.
  if (url.hostname.endsWith(".supabase.co") && !leitura && !navigator.webdriver) {
    return Promise.reject(new Error("escrita bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);
if (params.get("idioma") === "es") {
  void aplicarIdioma("es");
  // O AppLayout volta ao idioma da conta (espanhol só para admin): aqui o teste mantém o es.
  i18n.on("languageChanged", (l: string) => { if (l !== "es") void aplicarIdioma("es"); });
}

const tela = params.get("tela");
const avarias = { servicos: [{ nome: "Troca de tela", preco: 100 }], produtos_utilizados: [{ id: "i1", nome: "Película", quantidade: 1, preco_unitario: 30, preco_total: 30, tipo: "produto" }] };

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <TooltipProvider>
        <EmpresaProvider>
          <MemoryRouter initialEntries={["/configuracoes/fiscal"]}>
            {tela === "termos" ? <AtivacaoFiscal /> : tela === "fiscal" ? <ConfiguracaoFiscal /> : (
              <main className="mx-auto min-h-screen max-w-2xl bg-background p-3 text-foreground">
                <NfseOrdemServico ordemId="os-1" avarias={avarias} />
              </main>
            )}
          </MemoryRouter>
        </EmpresaProvider>
      </TooltipProvider>
      <Toaster />
    </QueryClientProvider>
  </ThemeProvider>,
);
