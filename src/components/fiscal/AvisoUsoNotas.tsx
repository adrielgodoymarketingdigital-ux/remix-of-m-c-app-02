import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useIsAdminMecApp } from "@/hooks/useCompatibilidadePelicula";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { useMeuPainelFiscal } from "@/hooks/useMeuPainelFiscal";
import { useUsoNotasFiscais } from "@/hooks/useUsoNotasFiscais";
import { nivelUso, textoAvisoUso } from "@/lib/fiscal/usoNotas";
import { cn } from "@/lib/utils";

/**
 * Aviso do limite de notas do mês: amarelo a partir de 80%, vermelho a 100%.
 * Só para quem vê o fiscal; abaixo de 80% não mostra nada. Loja sem limite: só
 * "Notas deste mês: N" (`semContagem` esconde, onde o número já aparece).
 */
export function AvisoUsoNotas({ className, semContagem = false }: { className?: string; semContagem?: boolean }) {
  const { t } = useTranslation("configuracoes");
  const visivel = useFiscalVisivel();
  const { data: isAdmin } = useIsAdminMecApp();
  const { data: uso } = useUsoNotasFiscais(visivel);
  const { data: painel } = useMeuPainelFiscal(visivel);
  const podeSubir = painel?.por_plano === true && painel.plano === "profissional";
  if (!visivel) return null;
  if (uso?.semLimite) {
    return semContagem ? null : (
      <p className={cn("text-sm text-muted-foreground", className)} data-testid="uso-notas-sem-limite">
        {t("usoNotas.semLimite", { usadas: uso.usadas })}
      </p>
    );
  }
  const aviso = textoAvisoUso(uso, isAdmin === true, podeSubir);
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
      <AlertDescription>
        {aviso.texto}
        {podeSubir && (
          <Link to="/plano" className="flex min-h-[44px] items-center font-medium underline" data-testid="uso-notas-ver-ultra">{t("usoNotas.verUltra")}</Link>
        )}
      </AlertDescription>
    </Alert>
  );
}
