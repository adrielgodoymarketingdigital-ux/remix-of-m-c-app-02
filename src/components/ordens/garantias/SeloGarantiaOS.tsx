import { AlertTriangle, CalendarX2, Clock, HelpCircle, ShieldCheck, ShieldOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { diaParaTela, textoContador, type FaixaGarantia, type GarantiaCalculada } from "@/lib/ordemServico/garantiaOS";

/** Cor + ícone por faixa. O texto sempre acompanha: a cor nunca é a única pista. */
const ESTILO: Record<FaixaGarantia, { classe: string; Icone: typeof ShieldCheck }> = {
  verde: { classe: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-200", Icone: ShieldCheck },
  amarelo: { classe: "border-amber-500/40 bg-amber-400/15 text-amber-900 dark:border-amber-300/30 dark:text-amber-100", Icone: Clock },
  laranja: { classe: "border-orange-500/40 bg-orange-500/15 text-orange-900 dark:border-orange-300/40 dark:text-orange-100", Icone: AlertTriangle },
  vermelho: { classe: "border-red-600/40 bg-red-500/10 text-red-800 dark:border-red-400/40 dark:text-red-200", Icone: CalendarX2 },
  cinza: { classe: "border-border bg-muted/60 text-muted-foreground", Icone: ShieldOff },
  neutra: { classe: "border-dashed border-border bg-transparent text-muted-foreground", Icone: HelpCircle },
};

export function SeloGarantiaOS({ garantia, className }: { garantia: GarantiaCalculada; className?: string }) {
  const { t } = useTranslation("servicos");
  const { classe, Icone } = ESTILO[garantia.faixa];
  const tx = textoContador(garantia);
  const texto =
    tx.chave === "faltam"
      ? t("garantiasOS.contador.faltam", { count: tx.count })
      : tx.chave === "venceu"
        ? t("garantiasOS.contador.venceu", { count: tx.count })
        : tx.chave === "encerrada"
          ? t("garantiasOS.contador.encerrada", { data: diaParaTela(tx.data) })
          : t(`garantiasOS.contador.${tx.chave}`);
  return (
    <span
      data-selo-garantia={garantia.faixa}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold leading-none",
        classe,
        className,
      )}
    >
      <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{texto}</span>
    </span>
  );
}
