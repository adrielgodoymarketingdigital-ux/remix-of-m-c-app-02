/**
 * Página de teste do Marketing → Avaliações no Google — SÓ desenvolvimento
 * (dev/marketing-avaliacoes.html, fora do build). Renderiza a página real
 * (AppLayout + Marketing) sem login: mock.ts responde tudo com dados fictícios.
 * Abrir com `npx vite --port 8108` em /dev/marketing-avaliacoes.html
 * (?tema=escuro, ?semlink=1).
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
import Marketing from "@/pages/Marketing";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, gcTime: 1800000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 0 } } });

const raiz = document.getElementById("root");
if (raiz) {
  createRoot(raiz).render(
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
        <TooltipProvider>
          <EmpresaProvider>
            <OSStatusConfigProvider>
              <Toaster />
              <Sonner />
              <MemoryRouter initialEntries={["/marketing"]}>
                <Routes>
                  <Route path="/marketing" element={<Marketing />} />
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
