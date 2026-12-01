/**
 * Página de teste da lixeira de Dispositivos (exclusão permanente) — SÓ
 * desenvolvimento (dev/limite-dispositivos-apagados.html, fora do build).
 * Renderiza a página REAL de Dispositivos (AppLayout + Dispositivos) sem login:
 * mock.ts responde tudo com dados fictícios e recusa gravações.
 * Abrir com `npx vite --port 8243 --strictPort --host 127.0.0.1` em
 * /dev/limite-dispositivos-apagados.html (?tema=escuro, ?falha=1, ?vazio=1).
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
import DispositivosPage from "@/pages/Dispositivos";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, gcTime: 1800000, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: 0 } } });
const tema = new URLSearchParams(location.search).get("tema") === "escuro" ? "dark" : "light";

const raiz = document.getElementById("root");
if (raiz) {
  createRoot(raiz).render(
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme={tema} enableSystem={false}>
        <TooltipProvider>
          <EmpresaProvider>
            <Toaster />
            <Sonner />
            <MemoryRouter initialEntries={["/dispositivos"]}>
              <Routes>
                <Route path="/dispositivos" element={<DispositivosPage />} />
                <Route path="*" element={<div id="destino">fora</div>} />
              </Routes>
            </MemoryRouter>
          </EmpresaProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
