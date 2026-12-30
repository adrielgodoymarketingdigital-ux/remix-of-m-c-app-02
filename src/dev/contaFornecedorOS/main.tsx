/**
 * Página de teste da conta a pagar do fornecedor na OS — SÓ desenvolvimento
 * (dev/conta-fornecedor-os.html, fora do build). Componentes REAIS, Supabase
 * simulado pelo Playwright (scripts/testes-conta-fornecedor-os/tela.playwright.mjs).
 * Dados 100% fictícios.
 */
import "@/index.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { DialogOrdemServico } from "@/components/ordens/DialogOrdemServico";
import { DialogOrdemServicoSimplificada } from "@/components/ordens/DialogOrdemServicoSimplificada";
import { DialogFichaFornecedor } from "@/components/fornecedores/DialogFichaFornecedor";
import { supabase } from "@/integrations/supabase/client";
import type { OrdemServico } from "@/hooks/useOrdensServico";
import type { Fornecedor } from "@/types/fornecedor";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
const FORNECEDOR = { id: "f1", nome: "Parceira", ativo: true } as unknown as Fornecedor;

function Pagina() {
  const [tela, setTela] = useState<"wizard" | "simplificada" | "ficha" | null>(null);
  const [ordem, setOrdem] = useState<OrdemServico | null>(null);
  const editar = async () => {
    const { data } = await supabase.from("ordens_servico").select("*").eq("id", "os-10");
    setOrdem((data?.[0] ?? null) as unknown as OrdemServico);
    setTela("wizard");
  };
  const fechar = (aberto: boolean) => { if (!aberto) setTela(null); };
  return (
    <div className="min-h-screen space-x-2 bg-background p-4 text-foreground">
      <Button data-abrir="editar" onClick={() => void editar()}>Editar OS 10</Button>
      <Button data-abrir="nova" onClick={() => { setOrdem(null); setTela("wizard"); }}>Nova OS</Button>
      <Button data-abrir="simplificada" onClick={() => setTela("simplificada")}>Simplificada</Button>
      <Button data-abrir="ficha" onClick={() => setTela("ficha")}>Ficha</Button>
      <DialogOrdemServico open={tela === "wizard"} onOpenChange={fechar} ordem={ordem} onSuccess={() => undefined} />
      <DialogOrdemServicoSimplificada open={tela === "simplificada"} onOpenChange={fechar} onSuccess={() => undefined} />
      <DialogFichaFornecedor fornecedor={tela === "ficha" ? FORNECEDOR : null} onOpenChange={fechar} />
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <MemoryRouter initialEntries={["/os"]}>
        <EmpresaProvider>
          <OSStatusConfigProvider>
            <Pagina />
            <Toaster />
          </OSStatusConfigProvider>
        </EmpresaProvider>
      </MemoryRouter>
    </TooltipProvider>
  </QueryClientProvider>,
);
