import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Info } from "lucide-react";
import { DialogVendasPeriodo } from "@/components/dashboard/DialogVendasPeriodo";
import { BarrasDiaSemana, ErroVendas, NumerosDoPeriodo, PermissaoValoresContext, SemVendas, ValorProtegido } from "@/components/dashboard/vendasPeriodoPartes";
import { DialogHistoricoVendas } from "@/components/produtos/DialogHistoricoVendas";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useRenovarPeriodosAoEntrar, useVendasDoPeriodo, type ItemHistorico } from "@/hooks/useVendasRealizadas";
import { cn } from "@/lib/utils";
import { melhorDiaDaSemana, rankingItens, resumoDoPeriodo, vendasPorDiaDaSemana } from "@/lib/vendas/vendasRealizadas.core";

/**
 * "Vendas do período": o mês escolhido no Dashboard (datas AAAA-MM-DD). Consulta
 * própria: não altera nenhum número dos outros cards.
 *
 * O cartão inteiro abre o diálogo: é a área de "Ver todos os itens" (um botão de
 * verdade) esticada por cima do cartão; os outros botões ficam acima dela (z-10).
 */
export function SecaoVendasPeriodo({ inicio, fim }: { inicio: string; fim: string }) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const { temAcessoModulo, podeVerTotalVendas, podeVerLucros } = useFuncionarioPermissoes();
  const { vendas, carregando, erro, recarregar } = useVendasDoPeriodo({ inicio, fim });
  useRenovarPeriodosAoEntrar();
  const [itemAberto, setItemAberto] = useState<ItemHistorico | null>(null);
  const [dialogoAberto, setDialogoAberto] = useState(false);
  const podeAbrir = temAcessoModulo("vendas");

  const podeVer = useMemo(() => ({ total: podeVerTotalVendas, lucro: podeVerLucros }), [podeVerTotalVendas, podeVerLucros]);

  const resumo = useMemo(() => resumoDoPeriodo(vendas), [vendas]);
  const dias = useMemo(() => vendasPorDiaDaSemana(vendas), [vendas]);
  const ranking = useMemo(() => rankingItens(vendas, { limite: 5 }), [vendas]);
  const melhorDia = melhorDiaDaSemana(dias);

  const conteudo = erro ? <ErroVendas aoTentar={() => recarregar()} />
    : carregando ? (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    ) : vendas.length === 0 ? <SemVendas /> : (
      <>
        <NumerosDoPeriodo resumo={resumo} melhorDia={melhorDia} />
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="mb-3 text-sm font-semibold text-foreground lg:text-sm">{t("vendasPeriodo.porDia")}</h3>
            <BarrasDiaSemana dias={dias} melhorDia={melhorDia} />
          </div>
          <div className="min-w-0">
            <h3 className="mb-1 text-sm font-semibold text-foreground lg:text-sm">{t("vendasPeriodo.maisVendidos")}</h3>
            {ranking.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{t("vendasPeriodo.semItens")}</p>
            ) : (
              <ol>
                {ranking.map((item, i) => {
                  const nome = item.nome ?? t("vendasPeriodo.itemIndisponivel");
                  const linha = (
                    <>
                      <span className="w-4 shrink-0 text-sm font-bold text-muted-foreground">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-medium text-foreground">{nome}</span>
                        <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
                          <span
                            className="block h-full rounded-full bg-primary"
                            style={{ width: `${ranking[0].unidades > 0 ? (item.unidades / ranking[0].unidades) * 100 : 0}%` }}
                          />
                        </span>
                      </span>
                      <span className="min-w-[5.5rem] shrink-0 text-right">
                        <span className="block text-sm font-semibold text-foreground">{t("vendasPeriodo.unidades", { count: item.unidades })}</span>
                        <ValorProtegido tipo="total" valor={item.valor} className="text-xs text-muted-foreground" />
                      </span>
                    </>
                  );
                  const classe = "flex w-full items-center gap-3 rounded-lg px-1.5 py-2 text-left";
                  return (
                    <li key={`${item.tipo}-${item.id}`}>
                      {podeAbrir ? (
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => setItemAberto({ id: item.id, tipo: item.tipo, nome })}
                          className={cn(classe, "relative z-10 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
                        >
                          {linha}
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        </button>
                      ) : <div className={classe}>{linha}</div>}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </>
    );

  return (
    <PermissaoValoresContext.Provider value={podeVer}>
      <section
        aria-labelledby="vendas-periodo-titulo"
        data-vendas-periodo
        className={cn("relative mb-6 min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5", podeAbrir && "transition-colors hover:border-primary/50")}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id="vendas-periodo-titulo" className="text-base font-bold text-foreground lg:text-lg">{t("vendasPeriodo.titulo")}</h2>
            <p className="text-xs text-muted-foreground">{t("vendasPeriodo.intervalo", { inicio: fmt.data(inicio), fim: fmt.data(fim) })}</p>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="relative z-10 -mr-2 -mt-2 shrink-0 text-muted-foreground" aria-label={t("vendasPeriodo.comoCalcula")}>
                <Info aria-hidden />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="text-sm">{t("vendasPeriodo.criterio")}</PopoverContent>
          </Popover>
        </div>
        {conteudo}
        {podeAbrir && (
          <Button
            variant="ghost"
            aria-haspopup="dialog"
            onClick={() => setDialogoAberto(true)}
            className="mt-3 w-full text-primary after:absolute after:inset-0 after:rounded-2xl after:content-[''] hover:text-primary"
          >
            {t("vendasPeriodo.verTodos")}
            <ChevronRight aria-hidden />
          </Button>
        )}
      </section>

      <DialogVendasPeriodo aberto={dialogoAberto} onFechar={() => setDialogoAberto(false)} mes={{ inicio, fim }} />
      <DialogHistoricoVendas item={itemAberto} onFechar={() => setItemAberto(null)} comVoltar />
    </PermissaoValoresContext.Provider>
  );
}
