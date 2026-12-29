import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { useMovimentosDoPeriodo, type MovimentosDoPeriodo } from "@/hooks/useMovimentosDoPeriodo";

/**
 * Rendimento, aplicação, resgate e retirada do período, separados dos cards de
 * lucro. Sem movimento no período não mostra nada.
 */
export function BlocoMovimentosFinanceiros({ dataInicio, dataFim }: { dataInicio: string; dataFim: string }) {
  const { t } = useTranslation("financeiro");
  const buscar = useMovimentosDoPeriodo();
  const [dados, setDados] = useState<MovimentosDoPeriodo | null>(null);

  useEffect(() => {
    let vale = true;
    setDados(null);
    void buscar({ dataInicio, dataFim }).then((r) => { if (vale) setDados(r); });
    return () => { vale = false; };
  }, [buscar, dataInicio, dataFim]);

  if (dados?.falhou) return <p role="alert" className="text-sm text-destructive">{t("relatorio.erro")}</p>;
  if (!dados?.totais) return null;
  const { totais } = dados;

  return (
    <section aria-labelledby="titulo-movimentos-financeiros" data-movimentos-financeiros="" className="rounded-2xl border bg-card p-4">
      <h3 id="titulo-movimentos-financeiros" className="text-sm font-semibold">{t("relatorio.titulo")}</h3>
      <p className="text-xs text-muted-foreground">{t("relatorio.subtitulo")}</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(["rendimento", "aplicado", "resgatado", "retirado"] as const).map((campo) => (
          <div key={campo} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{t(`relatorio.${campo}`)}</dt>
            <dd className="mt-0.5 break-words text-base font-bold tabular-nums"><ValorMonetario valor={totais[campo]} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
