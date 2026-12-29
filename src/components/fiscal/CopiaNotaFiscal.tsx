import { Archive, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

interface Props {
  /** Falta guardar o XML ou o PDF. */
  pendente: boolean;
  guardando: boolean;
  desabilitado: boolean;
  /** Só consulta a nota no emissor (não emite nada). */
  onGuardar: () => void;
}

/** Abaixo dos botões de baixar, em nota autorizada ou cancelada: cópia pendente e a ajuda de uma linha. */
export function CopiaNotaFiscal({ pendente, guardando, desabilitado, onGuardar }: Props) {
  const { t } = useTranslation("configuracoes");
  return (
    <div className="space-y-2" data-testid="copia-nota">
      {pendente && (
        <div className="flex flex-wrap items-center gap-2" data-testid="copia-nota-pendente">
          <span className="text-sm text-amber-700 dark:text-amber-400">{t("nfse.os.copia.pendente")}</span>
          <Button type="button" size="sm" variant="outline" disabled={desabilitado} onClick={onGuardar} data-testid="copia-nota-guardar">
            {guardando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}
            {guardando ? t("nfse.os.copia.guardando") : t("nfse.os.copia.guardar")}
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground" data-testid="copia-nota-ajuda">{t("nfse.os.copia.ajuda")}</p>
    </div>
  );
}
