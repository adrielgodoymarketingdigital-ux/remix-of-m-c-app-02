/**
 * Página de teste de "Perfis fiscais" — SÓ desenvolvimento (dev/perfis-fiscais.html,
 * fora do build). Componentes REAIS:   ?tema=escuro   &idioma=es   &st=1 (ICMS-ST do item)
 * O Supabase é simulado pelo Playwright (scripts/testes-fiscal/perfis-loja-6.playwright.mjs);
 * fora dele, qualquer escrita é recusada aqui.
 */
import { aplicarIdioma } from "@/lib/i18n/instancia";
import "@/index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { DialogIcmsStItem } from "@/components/fiscal/DialogIcmsStItem";
import { SecaoPerfisFiscais } from "@/components/fiscal/SecaoPerfisFiscais";
import type { ItemNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";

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

const item = { id: "avulso-1", nome: "Tela frontal", icmsSt: null } as unknown as ItemNotaProdutosOS;

createRoot(document.getElementById("root")!).render(
  <ThemeProvider attribute="class" forcedTheme={params.get("tema") === "escuro" ? "dark" : "light"}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: 0, refetchOnWindowFocus: false } } })}>
      <main className="mx-auto min-h-screen max-w-3xl bg-background p-3 text-foreground">
        {params.get("st") ? <DialogIcmsStItem ordemId="os-1" item={item} onFechar={() => {}} /> : <SecaoPerfisFiscais habilitado />}
      </main>
      <Toaster />
    </QueryClientProvider>
  </ThemeProvider>,
);
