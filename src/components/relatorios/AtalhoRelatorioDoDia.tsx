import { Link } from "react-router-dom";
import { ChevronRight, ClipboardCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { usePodeVerRelatorioDoDia } from "@/hooks/usePodeVerRelatorioDoDia";
import { cn } from "@/lib/utils";

/** Faixa que abre o Relatório do dia (Dashboard e topo de Relatórios). Some para quem não pode ver. */
export function AtalhoRelatorioDoDia({ className }: { className?: string }) {
  const { t } = useTranslation("relatorioDoDia");
  if (!usePodeVerRelatorioDoDia()) return null;
  return (
    <Link
      to="/relatorio-do-dia"
      data-testid="atalho-relatorio-do-dia"
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-emerald-600/30 bg-emerald-500/10 p-3 transition-colors hover:bg-emerald-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4",
        className,
      )}
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white">
        <ClipboardCheck className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold leading-tight text-foreground">{t("atalho")}</span>
        <span className="block text-xs text-muted-foreground sm:text-sm">{t("atalhoDescricao")}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
