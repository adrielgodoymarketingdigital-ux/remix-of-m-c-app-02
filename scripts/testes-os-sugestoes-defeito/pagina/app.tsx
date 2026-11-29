// Página de teste local: os DOIS dialogs REAIS de OS (assistente em modo edição e OS simplificada),
// sem login; mock.ts responde tudo com dados fictícios. ?dialog=assistente|simplificada  ?defeito=...
// mock.ts precisa ser o primeiro import: troca fetch antes de o cliente do Supabase existir.
import "./mock";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { MemoryRouter } from "react-router-dom";
import "@/index.css";
import "@/fontes.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { DialogOrdemServico } from "@/components/ordens/DialogOrdemServico";
import { DialogOrdemServicoSimplificada } from "@/components/ordens/DialogOrdemServicoSimplificada";
import type { OrdemServico } from "@/hooks/useOrdensServico";

const q = new URLSearchParams(location.search);
if (q.get("idioma") === "es") void aplicarIdioma("es");
const qual = q.get("dialog") ?? "assistente";

// OS fictícia (modo edição): campos obrigatórios das etapas 1-3 preenchidos para o "Próximo" passar.
const ordemFicticia = {
  id: "os-ficticia",
  numero_os: "1234",
  created_at: "2026-11-20T12:00:00Z",
  data_saida: null,
  defeito_relatado: q.get("defeito") ?? "",
  total: 0,
  status: "em_andamento",
  dispositivo_modelo: "iPhone 13",
  dispositivo_imei: null,
  dispositivo_tipo: "Celular",
  dispositivo_marca: "Apple",
  dispositivo_cor: "Azul",
  dispositivo_numero_serie: null,
  avarias: {},
  cliente_id: "cl1",
  funcionario_id: null,
  tipo_servico_id: null,
  tempo_garantia: 90,
  cliente: { id: "cl1", nome: "Cliente Fictício", telefone: "11999990000", cpf: null },
} as unknown as OrdemServico;

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300000, refetchOnWindowFocus: false, retry: 0 } } });

function Pagina() {
  const [aberto, setAberto] = useState(true);
  return (
    <div className="p-4">
      <button type="button" id="reabrir" onClick={() => setAberto(true)}>reabrir</button>
      {qual === "simplificada" ? (
        <DialogOrdemServicoSimplificada open={aberto} onOpenChange={setAberto} onSuccess={() => {}} />
      ) : (
        <DialogOrdemServico open={aberto} onOpenChange={setAberto} ordem={ordemFicticia} onSuccess={() => {}} />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <TooltipProvider>
        <EmpresaProvider>
          <OSStatusConfigProvider>
            <Toaster />
            <Sonner />
            <MemoryRouter initialEntries={["/os"]}>
              <Pagina />
            </MemoryRouter>
          </OSStatusConfigProvider>
        </EmpresaProvider>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);
