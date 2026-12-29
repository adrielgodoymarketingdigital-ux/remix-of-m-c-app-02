/**
 * Página de teste da abertura do caixa separada: SÓ desenvolvimento (fora do build).
 * Usa os diálogos e o useCaixa reais; o Playwright simula o Supabase.
 *   ?tela=abertura|status|fechamento|historico&lang=pt-BR|es
 * O caixa mostrado vem da tabela simulada (via useCaixa), como no PDV.
 */
import "@/index.css";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { DialogAberturaCaixa } from "@/components/pdv/DialogAberturaCaixa";
import { DialogFechamentoCaixa } from "@/components/pdv/DialogFechamentoCaixa";
import { DialogHistoricoCaixas } from "@/components/pdv/DialogHistoricoCaixas";
import { DialogStatusCaixa } from "@/components/pdv/DialogStatusCaixa";
import { useCaixa } from "@/hooks/useCaixa";
import { aplicarIdioma } from "@/lib/i18n/instancia";

const params = new URLSearchParams(window.location.search);
const tela = params.get("tela");
const nada = () => undefined;
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

function Pagina() {
  const { caixaAtual, caixaEstaAberto, abrirCaixa, fecharCaixa, estimarDinheiroNaGaveta } = useCaixa();
  if (tela === "abertura") {
    return <DialogAberturaCaixa open onOpenChange={nada} abrirCaixa={abrirCaixa} onCaixaAberto={(c) => { document.title = `aberto ${c.saldo_inicial}`; }} />;
  }
  if (tela === "historico") return <DialogHistoricoCaixas open onOpenChange={nada} />;
  if (!caixaAtual) return null;
  if (tela === "status") {
    return <DialogStatusCaixa open onOpenChange={nada} caixaAtual={caixaAtual} caixaEstaAberto={caixaEstaAberto} onAbrirCaixa={nada} onFecharCaixa={nada} />;
  }
  void estimarDinheiroNaGaveta(caixaAtual.id).then((v) => { document.title = `gaveta ${v}`; });
  return <DialogFechamentoCaixa open onOpenChange={nada} caixa={caixaAtual} onCaixaFechado={nada} fecharCaixa={fecharCaixa} />;
}

void aplicarIdioma(params.get("lang") === "es" ? "es" : "pt-BR").then(() => {
  createRoot(document.getElementById("root") as HTMLElement).render(
    <QueryClientProvider client={queryClient}>
      <Pagina />
      <Toaster />
    </QueryClientProvider>,
  );
});
