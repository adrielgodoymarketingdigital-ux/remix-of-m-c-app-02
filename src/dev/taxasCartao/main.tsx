/**
 * Página de teste de "Taxas de Cartão" — SÓ desenvolvimento
 * (dev/taxas-cartao.html, fora do build). Componente REAL no mesmo Dialog do
 * PDV e da Ordem de Serviço:   ?tema=escuro   &idioma=es
 * O Supabase é simulado pelo Playwright (scripts/testes-taxas-cartao-tela/
 * tela.playwright.mjs); fora dele, qualquer escrita é recusada aqui.
 */
import { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { ConfiguracaoTaxasCartao } from "@/components/configuracoes/ConfiguracaoTaxasCartao";

if (location.port !== "8262") {
  document.body.textContent = "Abra esta página pela porta 8262.";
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
if (params.get("idioma") === "es") void aplicarIdioma("es");

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <EmpresaProvider>
        <MemoryRouter>
          <Dialog open>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <ConfiguracaoTaxasCartao />
            </DialogContent>
          </Dialog>
        </MemoryRouter>
      </EmpresaProvider>
    </QueryClientProvider>
  </ThemeProvider>,
);
