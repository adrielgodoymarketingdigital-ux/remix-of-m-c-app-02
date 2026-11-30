/**
 * Página de teste da seção Marketing do menu — SÓ desenvolvimento
 * (dev/menu-secao-marketing.html, fora do build). Renderiza a barra lateral
 * real (AppSidebar) ou o menu do celular real (MobileMenuDrawer) sem login:
 * mock.ts responde tudo com dados fictícios.
 * `npx vite --port 8109` → /dev/menu-secao-marketing.html
 * ?tela=celular  ?recolhida=1 (barra só em ícones)  ?idioma=es  + parâmetros do mock.ts
 */
import "./mock";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { MemoryRouter } from "react-router-dom";
import "@/index.css";
import "@/fontes.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { MobileMenuDrawer } from "@/components/layout/MobileMenuDrawer";

const q = new URLSearchParams(location.search);
const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, retry: 0, refetchOnWindowFocus: false } } });

async function iniciar() {
  if (q.get("idioma") === "es") await aplicarIdioma("es");
  const raiz = document.getElementById("root");
  if (!raiz) return;
  const celular = q.get("tela") === "celular";
  createRoot(raiz).render(
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
        <TooltipProvider>
          <EmpresaProvider>
            <MemoryRouter initialEntries={[q.get("rota") ?? "/dashboard"]}>
              {celular ? (
                <div className="min-h-screen bg-background">
                  <MobileMenuDrawer open onOpenChange={() => {}} onPersonalizarMenu={() => {}} />
                </div>
              ) : (
                <SidebarProvider defaultOpen={q.get("recolhida") !== "1"}>
                  <AppSidebar />
                  <main className="flex-1 bg-background p-6 text-sm text-muted-foreground">Página de teste do menu (dados fictícios)</main>
                </SidebarProvider>
              )}
            </MemoryRouter>
          </EmpresaProvider>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
void iniciar();
