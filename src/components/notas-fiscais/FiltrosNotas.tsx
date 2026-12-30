import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PeriodoNotas, TipoPeriodo } from "@/lib/fiscal/listaNotas";

export interface OpcaoFiltro {
  valor: string;
  rotulo: string;
}
interface Selecao {
  id: string;
  rotulo: string;
  valor: string;
  opcoes: OpcaoFiltro[];
  onMudar: (valor: string) => void;
}
interface Props {
  periodo: PeriodoNotas;
  onPeriodo: (p: PeriodoNotas) => void;
  selecoes: Selecao[];
  busca: string;
  onBusca: (v: string) => void;
  dicaBusca: string;
}

const PERIODOS: TipoPeriodo[] = ["este_mes", "mes_passado", "personalizado"];

/** Período, seleções (tipo, status) e busca: os mesmos nas duas abas. */
export function FiltrosNotas({ periodo, onPeriodo, selecoes, busca, onBusca, dicaBusca }: Props) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.filtros" });
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-4" data-testid="notas-filtros">
      <div role="group" aria-label={t("periodo")} className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        {PERIODOS.map((tipo) => (
          <Button
            key={tipo}
            type="button"
            size="sm"
            variant={periodo.tipo === tipo ? "default" : "outline"}
            aria-pressed={periodo.tipo === tipo}
            className="h-10 px-2 text-xs sm:px-4 sm:text-sm"
            onClick={() => onPeriodo({ ...periodo, tipo })}
            data-testid={`notas-periodo-${tipo}`}
          >
            {t(tipo)}
          </Button>
        ))}
      </div>
      {periodo.tipo === "personalizado" && (
        <div className="grid grid-cols-2 gap-2 sm:max-w-md">
          {(["inicio", "fim"] as const).map((campo) => (
            <div key={campo} className="min-w-0">
              <Label htmlFor={`notas-${campo}`} className="text-xs">{t(campo)}</Label>
              <Input
                id={`notas-${campo}`}
                type="date"
                className="mt-1 min-w-0 px-2"
                value={periodo[campo]}
                onChange={(e) => onPeriodo({ ...periodo, [campo]: e.target.value })}
              />
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        {selecoes.map((s) => (
          <div key={s.id} className={selecoes.length === 1 ? "col-span-2 min-w-0 sm:w-48" : "min-w-0 sm:w-48"}>
            <Label htmlFor={`notas-filtro-${s.id}`} className="text-xs">{s.rotulo}</Label>
            <Select value={s.valor} onValueChange={s.onMudar}>
              <SelectTrigger id={`notas-filtro-${s.id}`} className="mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                {s.opcoes.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.rotulo}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        ))}
        <div className="relative col-span-2 min-w-0 sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={busca}
            onChange={(e) => onBusca(e.target.value)}
            placeholder={dicaBusca}
            aria-label={dicaBusca}
            className="pl-9"
            data-testid="notas-busca"
          />
        </div>
      </div>
    </div>
  );
}
