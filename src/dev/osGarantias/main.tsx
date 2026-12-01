/**
 * Página de teste da aba Garantias da OS — SÓ desenvolvimento
 * (dev/os-garantias.html, fora do build). Renderiza a página REAL de OS
 * (AppLayout + OrdemServico, aba ?tab=garantias) sem login: mock.ts responde
 * tudo com dados fictícios e bloqueia gravações.
 * Abrir com `npx vite --port 8241 --strictPort --host 127.0.0.1` em
 * /dev/os-garantias.html (?tema=escuro, ?idioma=es, ?cenario=vazio, ?carregando=1, ?muitas=1).
 */
import "./mock";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import "@/index.css";
import "@/fontes.css";
import "@/lib/i18n/instancia";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import OrdemServicoPage from "@/pages/OrdemServico";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, gcTime: 1800000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 0 } } });
const tema = new URLSearchParams(location.search).get("tema") === "escuro" ? "dark" : "light";

const raiz = document.getElementById("root");
if (raiz) {
  createRoot(raiz).render(
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme={tema} enableSystem={false}>
        <TooltipProvider>
          <EmpresaProvider>
            <OSStatusConfigProvider>
              <Toaster />
              <Sonner />
              <MemoryRouter initialEntries={["/os?tab=garantias"]}>
                <Routes>
                  <Route path="/os" element={<OrdemServicoPage />} />
                  <Route path="*" element={<div id="destino">fora</div>} />
                </Routes>
              </MemoryRouter>
            </OSStatusConfigProvider>
          </EmpresaProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
