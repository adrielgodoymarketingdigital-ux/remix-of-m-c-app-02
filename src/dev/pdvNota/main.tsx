/**
 * Página de teste da nota de produtos no PDV e em Vendas (Fiscal 9) — SÓ desenvolvimento
 * (dev/pdv-nota.html, fora do build). Telas REAIS:
 *   ?tela=pdv | vendas   &tema=escuro   &idioma=es
 * O Supabase e as Edge Functions são simulados pelo Playwright
 * (scripts/testes-fiscal/pdv-nota-9.playwright.mjs); fora dele a rede é recusada aqui.
 * Roda também numa cópia da origin/main (8274), para provar que a loja sem fiscal não muda.
 */
import { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster as Avisos } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import PDV from "@/pages/PDV";
import Vendas from "@/pages/Vendas";

if (!["8273", "8274"].includes(location.port)) {
  document.body.textContent = "Abra esta página pela porta 8273 ou 8274.";
  throw new Error("Página de teste fora da porta própria");
}

const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  // navigator.webdriver: navegador do Playwright, onde a rede toda é simulada.
  if (url.hostname.endsWith(".supabase.co") && !navigator.webdriver) {
    return Promise.reject(new Error("rede bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);
if (params.get("idioma") === "es") void aplicarIdioma("es");

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <EmpresaProvider>
        <TooltipProvider>
          <MemoryRouter>{params.get("tela") === "vendas" ? <Vendas /> : <PDV />}</MemoryRouter>
          <Toaster />
          <Avisos />
        </TooltipProvider>
      </EmpresaProvider>
    </QueryClientProvider>
  </ThemeProvider>,
);
