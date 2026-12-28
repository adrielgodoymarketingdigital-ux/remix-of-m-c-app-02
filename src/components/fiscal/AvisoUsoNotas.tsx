import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { useUsoNotasFiscais } from "@/hooks/useUsoNotasFiscais";
import { nivelUso, textoAvisoUso } from "@/lib/fiscal/usoNotas";
import { cn } from "@/lib/utils";

/**
 * Aviso do limite de notas do mês: amarelo a partir de 80%, vermelho a 100%.
 * Só para quem vê o fiscal; abaixo de 80% não mostra nada.
 */
export function AvisoUsoNotas({ className }: { className?: string }) {
  const visivel = useFiscalVisivel();
  const { data: isAdmin } = useIsAdminMecApp();
  const { data: uso } = useUsoNotasFiscais(visivel);
  if (!visivel) return null;
  const aviso = textoAvisoUso(uso, isAdmin === true);
  if (!aviso) return null;
  const limite = nivelUso(uso) === "limite";
  return (
    <Alert
      variant={limite ? "destructive" : "default"}
      className={cn(!limite && "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100", className)}
      data-testid={limite ? "aviso-uso-notas-limite" : "aviso-uso-notas-atencao"}
    >
      {limite ? <ShieldAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
      <AlertTitle>{aviso.titulo}</AlertTitle>
      <AlertDescription>{aviso.texto}</AlertDescription>
    </Alert>
  );
}
