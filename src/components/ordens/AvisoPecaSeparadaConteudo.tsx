import { useTranslation } from "react-i18next";
import { Info } from "lucide-react";

/**
 * Caixa azul (informativa) do aviso de peça separada — diferente dos avisos
 * amarelos e vermelhos. Só a parte visual, sem hooks de dados: quem decide se
 * aparece é AvisoPecaSeparadaOS (ou o PainelNfseOS, que já é só do fiscal).
 */
export function AvisoPecaSeparadaConteudo({ className = "" }: { className?: string }) {
  const { t } = useTranslation("servicos");
  return (
    <p
      className={`flex items-start gap-1.5 rounded-lg border border-sky-300 bg-sky-50 p-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-200 ${className}`}
      data-testid="aviso-peca-separada"
      role="note"
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{t("pecaSeparada.aviso")}</span>
    </p>
  );
}
