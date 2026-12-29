/**
 * Página de teste da comissão dos avulsos — SÓ desenvolvimento
 * (dev/comissao-avulsos.html, fora do build). Telas REAIS:
 *   ?tela=pdv|vendas|os|equipe   &tema=escuro   &idioma=es
 * O Supabase é simulado pelo Playwright (scripts/testes-comissao-avulsos/
 * tela.playwright.mjs); fora dele, qualquer escrita é recusada aqui.
 */
import { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { EmpresaProvider } from "@/contexts/EmpresaContext";
import { OSStatusConfigProvider } from "@/contexts/OSStatusConfigContext";
import { useFuncionarios } from "@/hooks/useFuncionarios";
import { DashboardEquipe } from "@/components/equipe/DashboardEquipe";
import { DialogVendaAvulsa } from "@/components/pdv/DialogVendaAvulsa";
import Vendas from "@/pages/Vendas";
import OrdemServico from "@/pages/OrdemServico";

if (location.port !== "8263") {
  document.body.textContent = "Abra esta página pela porta 8263.";
  throw new Error("Página de teste fora da porta própria");
}

const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  const metodo = (init?.method ?? pedido?.method ?? "GET").toUpperCase();
  const leitura = metodo === "GET" || metodo === "HEAD" || url.pathname.startsWith("/auth/");
  // navigator.webdriver: navegador do Playwright, onde a rede toda é simulada.
  if (url.hostname.endsWith(".supabase.co") && !leitura && !navigator.webdriver) {
    return Promise.reject(new Error("escrita bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);
if (params.get("idioma") === "es") void aplicarIdioma("es");

function TelaPDV() {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="p-4">
      <Button onClick={() => setAberto(true)}>abrir venda avulsa</Button>
      <DialogVendaAvulsa open={aberto} onOpenChange={setAberto} />
    </div>
  );
}

function TelaEquipe() {
  const { funcionarios } = useFuncionarios();
  return <div className="p-3">{funcionarios.length > 0 && <DashboardEquipe funcionarios={funcionarios} />}</div>;
}

const TELAS: Record<string, () => JSX.Element> = { pdv: TelaPDV, equipe: TelaEquipe, vendas: () => <Vendas />, os: () => <OrdemServico /> };
const Tela = TELAS[params.get("tela") ?? "pdv"] ?? TelaPDV;

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <EmpresaProvider>
        <OSStatusConfigProvider>
          <TooltipProvider>
            <MemoryRouter><Tela /></MemoryRouter>
            <Toaster />
          </TooltipProvider>
        </OSStatusConfigProvider>
      </EmpresaProvider>
    </QueryClientProvider>
  </ThemeProvider>,
);
