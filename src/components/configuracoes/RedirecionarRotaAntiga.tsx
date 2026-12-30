import { Loader2 } from "lucide-react";
import { Navigate, useLocation } from "react-router-dom";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
import { useNotasFiscaisVisivelStatus } from "@/hooks/useNotasFiscaisVisivel";
import { destinoRotaAntiga, ROTAS_ANTIGAS } from "@/lib/configuracoes/abasConfiguracoes";

/**
 * Rotas do Fiscal de antes das abas: levam à seção correspondente de
 * Configurações (a importação de XML, a Notas fiscais › Entrada), com os mesmos
 * parâmetros, âncora e estado de navegação. Quem não
 * vê o destino (o fiscal ou, na importação, Notas fiscais) vai para o Dashboard.
 */
export function RedirecionarRotaAntiga({ rota }: { rota: keyof typeof ROTAS_ANTIGAS }) {
  const { search, hash, state } = useLocation();
  // Quem só vê o aviso do plano ou a consulta também vai para a aba Fiscal, que mostra isso.
  const { modo, carregando: carregandoFiscal } = useModoFiscal();
  const fiscal = { visivel: modo !== "nenhum", carregando: carregandoFiscal };
  const notas = useNotasFiscaisVisivelStatus();
  const secao = ROTAS_ANTIGAS[rota];
  const { visivel, carregando } = secao === "xml-compra" ? notas : fiscal;

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  if (!visivel) return <Navigate to="/dashboard" replace />;
  return <Navigate to={destinoRotaAntiga(secao, search, hash)} state={state} replace />;
}
