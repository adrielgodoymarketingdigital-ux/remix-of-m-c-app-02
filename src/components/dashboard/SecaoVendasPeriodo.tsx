import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { DialogHistoricoVendas } from "@/components/produtos/DialogHistoricoVendas";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useVendasDoPeriodo, type ItemHistorico } from "@/hooks/useVendasRealizadas";
import { cn } from "@/lib/utils";
import { melhorDiaDaSemana, rankingProdutos, vendasPorDiaDaSemana } from "@/lib/vendas/vendasRealizadas.core";

function Cartao({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
      <h2 className="text-base font-bold text-foreground">{titulo}</h2>
      <p className="mb-4 mt-0.5 text-xs text-muted-foreground">{subtitulo}</p>
      {children}
    </section>
  );
}

/**
 * "Vendas por dia da semana" e "Mais vendidos" do mês escolhido no Dashboard
 * (datas AAAA-MM-DD). Consulta própria: não altera nenhum número dos outros cards.
 */
export function SecaoVendasPeriodo({ inicio, fim }: { inicio: string; fim: string }) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const { temAcessoModulo } = useFuncionarioPermissoes();
  const { vendas, nomes, carregando, erro, recarregar } = useVendasDoPeriodo(inicio, fim);
  const [itemAberto, setItemAberto] = useState<ItemHistorico | null>(null);
  const podeAbrirHistorico = temAcessoModulo("vendas");

  const dias = useMemo(() => vendasPorDiaDaSemana(vendas), [vendas]);
  const ranking = useMemo(() => rankingProdutos(vendas), [vendas]);
  const melhorDia = melhorDiaDaSemana(dias);
  const maiorValor = Math.max(0, ...dias.map((d) => d.valor));
  const nomesDias = t("vendasPeriodo.dias", { returnObjects: true }) as readonly string[];
  const nomesCurtos = t("vendasPeriodo.diasCurtos", { returnObjects: true }) as readonly string[];

  const estado = erro ? (
    <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
      <p>{t("vendasPeriodo.erro")}</p>
      <Button variant="outline" size="sm" onClick={() => recarregar()}>{t("vendasPeriodo.tentarDeNovo")}</Button>
    </div>
  ) : carregando ? (
    <Skeleton className="h-52 w-full rounded-xl" />
  ) : null;
  const vazio = <p className="py-10 text-center text-sm text-muted-foreground">{t("vendasPeriodo.semVendas")}</p>;

  return (
    <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Cartao titulo={t("vendasPeriodo.porDia")} subtitulo={t("vendasPeriodo.criterio")}>
        {estado ?? (melhorDia === null ? vazio : (
          <>
            <p className="mb-3 text-sm font-semibold text-foreground">{t("vendasPeriodo.melhorDia", { dia: nomesDias[melhorDia] })}</p>
            <ul className="space-y-2.5">
              {dias.map(({ dia, valor, quantidade }) => (
                <li
                  key={dia}
                  data-dia={dia}
                  data-melhor={dia === melhorDia || undefined}
                  className={cn("grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-2 text-xs sm:text-sm", dia === melhorDia ? "font-bold text-foreground" : "text-muted-foreground")}
                >
                  <span aria-hidden>{nomesCurtos[dia]}</span>
                  <span className="sr-only">{nomesDias[dia]}</span>
                  <span aria-hidden className="h-4">
                    <span
                      className={cn("block h-full rounded-r", dia === melhorDia ? "bg-primary" : "bg-primary/40")}
                      style={{ width: maiorValor > 0 && valor > 0 ? `${Math.max((valor / maiorValor) * 100, 2)}%` : 0 }}
                    />
                  </span>
                  <span className="text-right">
                    <ValorMonetario valor={valor} className="text-foreground" />
                    <span className="ml-1.5 inline-block min-w-[4.5rem] text-xs font-normal text-muted-foreground">
                      {t("vendasPeriodo.vendas", { count: quantidade })}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ))}
      </Cartao>

      <Cartao titulo={t("vendasPeriodo.maisVendidos")} subtitulo={t("vendasPeriodo.maisVendidosCriterio")}>
        {estado ?? (ranking.length === 0 ? vazio : (
          <ol className="divide-y divide-border">
            {ranking.map(({ produtoId, unidades, valor }, i) => {
              const nome = nomes.get(produtoId) ?? t("vendasPeriodo.produtoIndisponivel");
              const linha = (
                <>
                  <span className="w-5 shrink-0 text-sm font-bold text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">{nome}</span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold text-foreground">{t("vendasPeriodo.unidades", { count: unidades })}</span>
                    <ValorMonetario valor={valor} className="text-xs text-muted-foreground" />
                  </span>
                </>
              );
              return (
                <li key={produtoId}>
                  {podeAbrirHistorico ? (
                    <button
                      type="button"
                      onClick={() => setItemAberto({ id: produtoId, tipo: "produto", nome })}
                      className="flex w-full items-center gap-2 rounded-lg px-1 py-2.5 text-left transition-colors hover:bg-accent"
                    >
                      {linha}
                      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 px-1 py-2.5">{linha}</div>
                  )}
                </li>
              );
            })}
          </ol>
        ))}
      </Cartao>

      <DialogHistoricoVendas item={itemAberto} onFechar={() => setItemAberto(null)} />
    </div>
  );
}
