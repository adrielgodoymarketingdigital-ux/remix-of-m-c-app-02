/**
 * Página de teste da nota de produtos em PRODUÇÃO (Fiscal 8) — SÓ desenvolvimento
 * (dev/produtos-producao.html, fora do build). Componentes REAIS:
 *   ?tela=os | fiscal | admin | termos   &tema=escuro   &idioma=es
 * O Supabase e as Edge Functions são simulados pelo Playwright
 * (scripts/testes-fiscal/produtos-producao-8.playwright.mjs); fora dele, qualquer escrita é
 * recusada aqui. Nada chega ao emissor.
 */
import { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { PainelProducaoFiscal } from "@/components/admin/PainelProducaoFiscal";
import { AvisoTermosFiscais } from "@/components/fiscal/AvisoTermosFiscais";
import { NfseOrdemServico } from "@/components/fiscal/NfseOrdemServico";
import { SecaoCscNfce } from "@/components/fiscal/SecaoCscNfce";
import { SecaoNumeracaoProdutos } from "@/components/fiscal/SecaoNumeracaoProdutos";
import { Toaster } from "@/components/ui/sonner";
import { useAdminFiscalLiberacao } from "@/hooks/useAdminFiscalLiberacao";

if (location.port !== "8263") {
  document.body.textContent = "Abra esta página pela porta 8263.";
  throw new Error("Página de teste fora da porta própria");
}

const fetchReal = window.fetch.bind(window);
window.fetch = (entrada, init) => {
  const pedido = entrada instanceof Request ? entrada : null;
  const url = new URL(pedido ? pedido.url : String(entrada), location.href);
  // navigator.webdriver: navegador do Playwright, onde a rede toda é simulada.
  if (url.hostname.endsWith(".supabase.co") && !navigator.webdriver) {
    return Promise.reject(new Error("rede bloqueada na página de teste"));
  }
  return fetchReal(entrada, init);
};

const params = new URLSearchParams(location.search);
if (params.get("idioma") === "es") void aplicarIdioma("es");

function Admin() {
  return <PainelProducaoFiscal painel={useAdminFiscalLiberacao(true)} />;
}

const TELAS: Record<string, JSX.Element> = {
  os: <NfseOrdemServico ordemId="os-1" />,
  fiscal: <><SecaoCscNfce habilitado producao /><SecaoNumeracaoProdutos habilitado /></>,
  admin: <Admin />,
  termos: <AvisoTermosFiscais emProducao />,
};

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <main className="mx-auto min-h-screen max-w-3xl space-y-4 bg-background p-3 text-foreground">{TELAS[params.get("tela") ?? "os"]}</main>
      <Toaster />
    </QueryClientProvider>
  </ThemeProvider>,
);
