import { useTranslation } from "react-i18next";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { SeloNota } from "@/lib/fiscal/pdvNota";
import { cn } from "@/lib/utils";

const COR: Record<SeloNota, string> = {
  sem_nota: "border-border bg-muted text-muted-foreground",
  processando: "border-transparent bg-[#FFF1DA] text-[#8A5800] dark:bg-amber-500/15 dark:text-amber-400",
  autorizada: "border-transparent bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400",
  rejeitada: "border-transparent bg-[#FEECEC] text-[#B42318] dark:bg-red-500/15 dark:text-red-400",
  cancelada: "border-border bg-background text-muted-foreground line-through",
};

/** Situação fiscal da venda na lista. */
export function SeloNotaVenda({ selo, className }: { selo: SeloNota; className?: string }) {
  const { t } = useTranslation("vendas");
  return (
    <Badge variant="outline" className={cn("max-w-full rounded-[7px] px-1.5 py-[3px] text-[10px] font-semibold", COR[selo], className)} data-testid="venda-selo-nota" data-selo={selo}>
      <FileText className="mr-1 h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{t(`nota.selo.${selo}`)}</span>
    </Badge>
  );
}
