/**
 * Página de teste da retirada prevista da OS — SÓ desenvolvimento
 * (dev/os-aviso-retirada.html, fora do build). Componentes REAIS, Supabase
 * simulado pelo Playwright (scripts/testes-os-aviso-retirada/tela.playwright.mjs),
 * relógio simulado (page.clock). Dados 100% fictícios; nada é gravado.
 *   ?cena=wizard        → DialogOrdemServico (nova OS; ?editar=1 abre uma OS fictícia)
 *   ?cena=simplificada  → DialogOrdemServicoSimplificada
 *   ?cena=popup         → AvisosRetiradaOS (o mesmo do AppLayout) sobre uma tela qualquer
 *   &tema=escuro  &idioma=es
 */
import "@/index.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DialogOrdemServico } from "@/components/ordens/DialogOrdemServico";
import { DialogOrdemServicoSimplificada } from "@/components/ordens/DialogOrdemServicoSimplificada";
import { AvisosRetiradaOS } from "@/components/ordens/retirada/AvisosRetiradaOS";
import type { OrdemServico } from "@/hooks/useOrdensServico";

const params = new URLSearchParams(location.search);
const cena = params.get("cena") ?? "wizard";
if (params.get("tema") === "escuro") document.documentElement.classList.add("dark");
if (params.get("idioma") === "es") void aplicarIdioma("es");

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

const ORDEM_FICTICIA = {
  id: "os-ficticia-1", numero_os: "1234", created_at: "2026-11-29T12:00:00.000Z", data_saida: null,
  defeito_relatado: "Tela trincada", total: 350, status: "em_andamento",
  dispositivo_modelo: "Modelo X", dispositivo_imei: "", dispositivo_tipo: "Celular", dispositivo_marca: "Marca Y",
  dispositivo_cor: "Preto", dispositivo_numero_serie: "", cliente_id: "cli-1", funcionario_id: null, tipo_servico_id: null,
  tempo_garantia: 90, avarias: {}, empresa_id: null,
  retirada_prevista_em: params.get("retirada") ?? null,
  retirada_avisos_min: params.get("retirada") ? [15, 5] : null,
  cliente: { id: "cli-1", nome: "Cliente Exemplo", telefone: "(11) 90000-0000", cpf: null },
} as unknown as OrdemServico;

function Destino() {
  const loc = useLocation();
  return <p className="p-4 text-sm" data-destino>{loc.pathname + loc.search}</p>;
}

function Pagina() {
  const [aberto, setAberto] = useState(true);
  const [pdv, setPdv] = useState(params.get("pdv") === "1");
  if (cena === "popup") {
    return (
      <div className="min-h-screen bg-background p-4 text-foreground">
        <h1 className="text-lg font-semibold">Tela qualquer da loja</h1>
        <p className="text-sm text-muted-foreground">O aviso aparece por cima, sem travar.</p>
        <Button className="mt-4" onClick={() => setPdv(true)} data-abrir-pdv>Abrir diálogo (simula venda no PDV)</Button>
        <Dialog open={pdv} onOpenChange={setPdv}>
          <DialogContent data-dialogo-pdv>
            <DialogTitle>Venda em andamento</DialogTitle>
            <p className="text-sm">Diálogo aberto: clicar no aviso não pode fechá-lo.</p>
          </DialogContent>
        </Dialog>
        <Routes>
          <Route path="*" element={<Destino />} />
        </Routes>
        <AvisosRetiradaOS ativo />
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-background p-4 text-foreground">
      <Button onClick={() => setAberto(true)}>Abrir</Button>
      {cena === "simplificada" ? (
        <DialogOrdemServicoSimplificada open={aberto} onOpenChange={setAberto} onSuccess={() => undefined} />
      ) : (
        <DialogOrdemServico open={aberto} onOpenChange={setAberto} ordem={params.get("editar") === "1" ? ORDEM_FICTICIA : null} onSuccess={() => undefined} />
      )}
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/dashboard"]}>
          <EmpresaProvider>
            <OSStatusConfigProvider>
              <Pagina />
              <Toaster />
            </OSStatusConfigProvider>
          </EmpresaProvider>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
);
