/**
 * Página de teste do Dispositivo de Entrada (troca) — SÓ desenvolvimento
 * (dev/entrada-troca.html, fora do build). Diálogo REAL, dados 100% fictícios,
 * nada é gravado: "Usar na venda" só mostra o que o PDV receberia.
 * Usada por scripts/testes-troca-pdv-tela/tela.playwright.mjs.
 *   ?lugar=pdv     → como no PDV (lista de clientes + "Usar cliente da venda")
 *   ?lugar=cartao  → como no cartão de Dispositivos (sem clientes)
 *   &tema=escuro   &lang=es (idioma pela URL, mercado Brasil)   &mercado=ES_LATAM
 */
import "@/index.css";
import { aplicarIdioma } from "@/lib/i18n/instancia";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { DialogDispositivoEntrada } from "@/components/pdv/DialogDispositivoEntrada";
import type { DadosEntradaTroca } from "@/lib/vendas/trocaPDV";
import type { Cliente } from "@/types/cliente";

const params = new URLSearchParams(location.search);
const lugar = params.get("lugar") ?? "pdv";
if (params.get("tema") === "escuro") document.documentElement.classList.add("dark");
const mercado = params.get("mercado") ?? "BR";
const idiomaUrl = params.get("lang");
if (idiomaUrl === "es" || mercado === "ES_LATAM") void aplicarIdioma("es");

// Caches que o AppLayout preenche: admin (libera o idioma da conta) e perfil
// regional (idioma null → vale o ?lang= da URL, como no app).
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } } });
queryClient.setQueryData(["is-admin-mecapp"], true);
queryClient.setQueryData(["perfil-regional"], {
  idioma: mercado === "ES_LATAM" ? "es" : null,
  mercado,
  pais: mercado === "ES_LATAM" ? "MX" : "BR",
  moeda: mercado === "ES_LATAM" ? "MXN" : "BRL",
  fuso_horario: "America/Sao_Paulo",
});

const cliente = (c: Partial<Cliente> & { id: string; nome: string }): Cliente => ({ created_at: "2026-01-01T00:00:00Z", ...c }) as Cliente;
const CLIENTES: Cliente[] = [
  cliente({
    id: "cli-1", nome: "Cliente Exemplo Com Endereço", cpf: "123.456.789-09", telefone: "(11) 90000-0001",
    endereco: "Rua das Flores", numero: "120", bairro: "Jardim Exemplo", complemento: "Casa 2",
    cidade: "Campinas", estado: "SP", cep: "13010-000", data_nascimento: "1988-07-15",
  }),
  cliente({ id: "cli-2", nome: "Cliente Exemplo Sem Endereço", cpf: "987.654.321-00", telefone: "(11) 90000-0002" }),
];

function Pagina() {
  const [aberto, setAberto] = useState(true);
  const [resultado, setResultado] = useState<DadosEntradaTroca | null>(null);
  const noPdv = lugar === "pdv";
  return (
    <div className="min-h-screen bg-background p-4 text-foreground">
      <h1 className="text-lg font-semibold">Dispositivo de Entrada — {noPdv ? "PDV" : "cartão de Dispositivos"} (teste)</h1>
      <Button className="mt-3" onClick={() => setAberto(true)} data-abrir>Abrir diálogo</Button>
      {resultado && <pre className="mt-3 whitespace-pre-wrap break-all text-xs" data-resultado>{JSON.stringify(resultado)}</pre>}
      <DialogDispositivoEntrada
        open={aberto}
        onOpenChange={setAberto}
        onConfirmar={(dados) => { setResultado(dados); setAberto(false); }}
        {...(noPdv ? { clientes: CLIENTES, clienteVenda: CLIENTES[0] } : {})}
      />
      <Toaster />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Pagina />
    </QueryClientProvider>
  </StrictMode>,
);
