/**
 * Página de teste do histórico de vendas — SÓ desenvolvimento
 * (dev/historico-vendas.html, fora do build). Telas REAIS:
 *   ?tela=dashboard | produtos   &tema=escuro
 * O Supabase é simulado pelo Playwright (scripts/testes-historico-item/
 * tela.playwright.mjs); aqui, por garantia, qualquer escrita é recusada.
 * Roda também numa cópia da origin/main, para comparar os números do Dashboard.
 */
import "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import Dashboard from "@/pages/Dashboard";
import Produtos from "@/pages/Produtos";

if (!["8260", "8261"].includes(location.port)) {
  document.body.textContent = "Abra esta página pela porta 8260 ou 8261.";
  throw new Error("Página de teste fora da porta própria");
}

const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  const leitura = metodo === "GET" || metodo === "HEAD" || url.pathname.startsWith("/auth/") || url.pathname.includes("/rpc/");
  if (url.hostname.endsWith(".supabase.co") && !leitura) {
    return Promise.reject(new Error("escrita bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { staleTime: 300_000, retry: 0, refetchOnWindowFocus: false } } })}>
      <EmpresaProvider>
        <TooltipProvider>
          <MemoryRouter>{params.get("tela") === "produtos" ? <Produtos /> : <Dashboard />}</MemoryRouter>
        </TooltipProvider>
      </EmpresaProvider>
    </QueryClientProvider>
  </ThemeProvider>,
);
