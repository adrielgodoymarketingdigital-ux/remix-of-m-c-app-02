/**
 * Página de teste da aba "Teste acabou" do admin — SÓ desenvolvimento
 * (dev/admin-teste-acabou.html, fora do build). Renderiza a página real
 * AdminUsuarios sem login: mock.ts responde tudo com contas fictícias.
 * `npx vite --port 8117` → /dev/admin-teste-acabou.html
 * ?tema=escuro  ?vazio=1  ?limite=1
 */
import "./mock";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { MemoryRouter } from "react-router-dom";
import "@/index.css";
import "@/fontes.css";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import AdminUsuarios from "@/pages/AdminUsuarios";

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, retry: 0, refetchOnWindowFocus: false } } });

const raiz = document.getElementById("root");
if (raiz) {
  createRoot(raiz).render(
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
        <TooltipProvider>
          <EmpresaProvider>
            <MemoryRouter initialEntries={["/admin/usuarios"]}>
              <AdminUsuarios />
            </MemoryRouter>
          </EmpresaProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
