import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import type { AvulsoComComissao } from "@/lib/comissao/comissaoAvulsos";
import { formatDate } from "@/lib/formatters";

/** Avulsos do funcionário no Perfil de Desempenho, com a origem de cada um. */
export function ListaAvulsosPerfil({ avulsos }: { avulsos: AvulsoComComissao[] }) {
  const { t } = useTranslation("comum");
  if (avulsos.length === 0) return null;

  return (
    <div data-lista-avulsos="" className="border-b">
      <h4 className="bg-muted/30 px-3 py-1.5 text-xs font-semibold text-muted-foreground">
        {t("avulsos.tituloPerfil")} ({avulsos.length})
      </h4>
      <ul className="divide-y">
        {avulsos.map((a) => (
          <li key={`${a.origem}-${a.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium [overflow-wrap:anywhere]">{a.descricao}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <Badge variant="outline" className="px-1.5 py-0 text-[11px] font-normal">
                  {t(a.origem === "venda" ? "avulsos.vendaAvulsa" : "avulsos.servicoAvulso")}
                </Badge>
                {formatDate(a.created_at)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 tabular-nums">
              <span className="whitespace-nowrap">
                <span className="text-xs text-muted-foreground">{t("avulsos.valor")} </span>
                <ValorMonetario valor={a.valor} />
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span className="text-xs text-muted-foreground">{t("avulsos.comissao")} </span>
                <span className="font-medium text-primary"><ValorMonetario valor={a.comissao} /></span>
                {a.aviso && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex h-6 w-6 items-center justify-center text-amber-500 hover:text-amber-600"
                        aria-label={t(a.aviso === "ambiguo" ? "avulsos.ambiguo" : "avulsos.semTipo")}
                      >
                        <AlertTriangle className="h-4 w-4" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-72 whitespace-normal text-sm" align="end">
                      {t(a.aviso === "ambiguo" ? "avulsos.ambiguo" : "avulsos.semTipo")}
                    </PopoverContent>
                  </Popover>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
