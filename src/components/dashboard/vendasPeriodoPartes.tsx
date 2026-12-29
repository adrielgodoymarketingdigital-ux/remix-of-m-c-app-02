import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormatoMoedaProvider, ValorMonetario } from "@/components/ui/valor-monetario";
import { useFormatadores } from "@/hooks/useFormatadores";
import { cn } from "@/lib/utils";
import type { PontoDiaSemana, ResumoPeriodo } from "@/lib/vendas/vendasRealizadas.core";

/**
 * O que a pessoa pode ver, lido UMA vez em SecaoVendasPeriodo: cada chamada de
 * useFuncionarioPermissoes busca a sessão de novo, e a lista piscaria cadeados.
 */
export const PermissaoValoresContext = createContext({ total: false, lucro: false });

/** Valor vendido ou lucro, com os mesmos cadeados do histórico do item. `null` = "—". */
export function ValorProtegido({ valor, tipo, className }: { valor: number | null; tipo: "total" | "lucro"; className?: string }) {
  const { t } = useTranslation("comum");
  const podeVer = useContext(PermissaoValoresContext);
  if (!podeVer[tipo]) {
    return <Lock role="img" className="inline-block h-3.5 w-3.5 text-muted-foreground" aria-label={t("historicoVendas.semPermissao")} />;
  }
  return valor === null ? <span className={className}>—</span> : <ValorMonetario valor={valor} className={className} />;
}

/** Nomes por extenso e curtos, de segunda a domingo. */
export function useNomesDosDias() {
  const { t } = useTranslation("dashboard");
  return {
    nomes: t("vendasPeriodo.dias", { returnObjects: true }) as readonly string[],
    curtos: t("vendasPeriodo.diasCurtos", { returnObjects: true }) as readonly string[],
  };
}

function Numero({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/50 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-0.5 break-words text-base font-bold leading-tight text-foreground first-letter:uppercase sm:text-lg">{children}</dd>
    </div>
  );
}

/** Total vendido, nº de vendas, ticket médio e melhor dia. */
export function NumerosDoPeriodo({ resumo, melhorDia }: { resumo: ResumoPeriodo; melhorDia: number | null }) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const { nomes } = useNomesDosDias();
  return (
    <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Numero rotulo={t("vendasPeriodo.totalVendido")}><ValorProtegido tipo="total" valor={resumo.total} /></Numero>
      <Numero rotulo={t("vendasPeriodo.numeroVendas")}>{fmt.numero(resumo.vendas)}</Numero>
      <Numero rotulo={t("vendasPeriodo.ticketMedio")}><ValorProtegido tipo="total" valor={resumo.ticketMedio} /></Numero>
      <Numero rotulo={t("vendasPeriodo.melhorDia")}>{melhorDia === null ? "—" : nomes[melhorDia]}</Numero>
    </dl>
  );
}

interface BarrasProps {
  dias: readonly PontoDiaSemana[];
  melhorDia: number | null;
  /** Com `aoSelecionar`, cada dia vira um botão. */
  selecionado?: number | null;
  aoSelecionar?: (dia: number) => void;
}

/** Barras de segunda a domingo. O valor sai resumido ("1,2 mil") para caber em 360px. */
export function BarrasDiaSemana({ dias, melhorDia, selecionado, aoSelecionar }: BarrasProps) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const { nomes, curtos } = useNomesDosDias();
  const maior = Math.max(0, ...dias.map((d) => d.valor));
  const resumido = (valor: number | null | undefined) => fmt.numero(valor ?? 0, { notation: "compact", maximumFractionDigits: valor && valor >= 1000 ? 1 : 0 });

  return (
    <FormatoMoedaProvider value={resumido}>
      <ul className="grid grid-cols-7 gap-1 sm:gap-2" aria-label={t("vendasPeriodo.porDia")}>
        {dias.map(({ dia, valor, quantidade }) => {
          const destaque = dia === melhorDia;
          const coluna = (
            <>
              <span className="block w-full whitespace-nowrap text-center text-[11px] font-semibold text-foreground sm:text-xs">
                <ValorProtegido tipo="total" valor={valor} />
              </span>
              <span aria-hidden className="flex h-28 w-full items-end lg:h-44 justify-center border-b border-border">
                <span
                  className={cn("w-full max-w-9 rounded-t-md", destaque ? "bg-primary" : "bg-primary/35")}
                  style={{ height: maior > 0 && valor > 0 ? `${Math.max((valor / maior) * 100, 3)}%` : 0 }}
                />
              </span>
              <span className={cn("block text-xs", destaque ? "font-bold text-foreground" : "text-muted-foreground")}>
                <span aria-hidden>{curtos[dia]}</span>
                <span className="sr-only">{nomes[dia]}</span>
              </span>
              <span className="block text-center text-[11px] leading-tight text-muted-foreground">{t("vendasPeriodo.vendas", { count: quantidade })}</span>
            </>
          );
          const classe = "flex w-full min-w-0 flex-col items-center gap-1 rounded-lg py-1.5";
          return (
            <li key={dia} data-dia={dia} data-melhor={destaque || undefined} className="min-w-0">
              {aoSelecionar ? (
                <button
                  type="button"
                  aria-pressed={dia === selecionado}
                  onClick={() => aoSelecionar(dia)}
                  className={cn(classe, "transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", dia === selecionado && "bg-accent ring-1 ring-border")}
                >
                  {coluna}
                </button>
              ) : <div className={classe}>{coluna}</div>}
            </li>
          );
        })}
      </ul>
    </FormatoMoedaProvider>
  );
}

export function ErroVendas({ aoTentar }: { aoTentar: () => void }) {
  const { t } = useTranslation("dashboard");
  return (
    <div role="alert" className="space-y-3 py-10 text-center text-sm text-muted-foreground">
      <p>{t("vendasPeriodo.erro")}</p>
      <Button variant="outline" size="sm" className="relative z-10" onClick={aoTentar}>{t("vendasPeriodo.tentarDeNovo")}</Button>
    </div>
  );
}

export function SemVendas() {
  const { t } = useTranslation("dashboard");
  return (
    <div className="space-y-1 py-10 text-center text-sm text-muted-foreground">
      <p className="font-medium text-foreground">{t("vendasPeriodo.semVendas")}</p>
      <p>{t("vendasPeriodo.semVendasDica")}</p>
    </div>
  );
}
