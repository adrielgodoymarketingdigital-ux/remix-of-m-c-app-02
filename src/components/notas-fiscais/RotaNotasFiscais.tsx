import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useNotasFiscaisVisivelStatus } from "@/hooks/useNotasFiscaisVisivel";

/**
 * Trava da rota /notas-fiscais: quem não vê a tela vai para o Dashboard, como nas outras rotas
 * fiscais. Fica por fora das verificações de funcionário e de plano, para ninguém receber
 * "Acesso Restrito" ou convite de plano de uma tela que ainda não existe para ele.
 */
export function RotaNotasFiscais({ children }: { children: ReactNode }) {
  const { visivel, carregando } = useNotasFiscaisVisivelStatus();
  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }
  return visivel ? <>{children}</> : <Navigate to="/dashboard" replace />;
}
