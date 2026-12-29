import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Info, PiggyBank } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import type { StatusAplicacoes } from "@/hooks/useAplicacoes";
import type { MesAplicacoes, NaturezaMovimento, ResumoAplicacoes } from "@/lib/financeiro/movimentosDono";
import { cn } from "@/lib/utils";

interface PainelAplicacoesProps {
  status: StatusAplicacoes;
  resumo: ResumoAplicacoes;
  onLancar: (natureza: NaturezaMovimento) => void;
  onTentarDeNovo: () => void;
}

const MESES_VISIVEIS = 6;
const COLUNAS = ["aplicado", "resgatado", "rendimento", "saldoFim"] as const;

/** "2026-12-01" → "dez. de 2026" no idioma da conta, sem mudar de mês pelo fuso. */
const nomeDoMes = (iso: string, idioma: string) =>
  new Intl.DateTimeFormat(idioma, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** Painel "Aplicações" do Extrato: saldo aplicado, rendimento e histórico. Só dono e admin. */
export function PainelAplicacoes({ status, resumo, onLancar, onTentarDeNovo }: PainelAplicacoesProps) {
  const { t, i18n } = useTranslation("financeiro");
  const [todos, setTodos] = useState(false);
  const pronto = status === "ok";
  const meses = todos ? resumo.meses : resumo.meses.slice(0, MESES_VISIVEIS);

  const botoes: { natureza: NaturezaMovimento; texto: string; principal?: boolean }[] = [
    { natureza: "aplicacao", texto: t("painel.aplicar"), principal: true },
    { natureza: "resgate", texto: t("painel.resgatar") },
    { natureza: "rendimento", texto: t("painel.lancarRendimento") },
    { natureza: "retirada", texto: t("painel.registrarRetirada") },
  ];
  const valor = (m: MesAplicacoes, c: (typeof COLUNAS)[number]) => (
    <ValorMonetario valor={m[c]} className={cn("tabular-nums", c === "saldoFim" && "font-semibold", m[c] < 0 && "text-destructive")} />
  );

  return (
    <section aria-labelledby="titulo-aplicacoes" data-painel-aplicacoes="" className="rounded-[18px] border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div aria-hidden="true" className="grid h-11 w-11 shrink-0 place-items-center rounded-[13px] bg-primary/10 text-primary">
          <PiggyBank className="h-[22px] w-[22px]" />
        </div>
        <div className="min-w-0">
          <h2 id="titulo-aplicacoes" className="text-base font-bold text-foreground">{t("painel.titulo")}</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t("painel.descricao")}</p>
        </div>
      </div>

      {pronto && (
        <dl className="mt-4 grid grid-cols-2 gap-3">
          {(["saldoAplicado", "rendimentoAcumulado"] as const).map((campo) => (
            <div key={campo} className="min-w-0 rounded-xl bg-muted/50 p-3">
              <dt className="text-xs text-muted-foreground">{t(`painel.${campo}`)}</dt>
              <dd data-valor={campo} className={cn("mt-1 break-words text-lg font-extrabold tabular-nums sm:text-xl", resumo[campo] < 0 && "text-destructive")}>
                <ValorMonetario valor={resumo[campo]} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {status === "indisponivel" && (
        <p role="status" className="mt-4 flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
          <Info className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
          {t("painel.indisponivel")}
        </p>
      )}
      {status === "erro" && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("painel.erro")}</span>
          <Button variant="outline" size="sm" onClick={onTentarDeNovo}>{t("painel.tentarDeNovo")}</Button>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {botoes.map((b) => (
          <Button
            key={b.natureza}
            variant={b.principal ? "default" : "outline"}
            disabled={!pronto}
            onClick={() => onLancar(b.natureza)}
            className="h-auto min-h-11 whitespace-normal rounded-xl px-3 py-2 text-xs font-semibold leading-tight sm:text-sm"
          >
            {b.texto}
          </Button>
        ))}
      </div>

      {pronto && (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-foreground">{t("painel.historico")}</h3>
          {meses.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("painel.vazio")}</p>
          ) : (
            <>
              {/* Computador: tabela */}
              <table className="mt-2 hidden w-full text-sm md:table">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th scope="col" className="py-2 text-left font-medium">{t("painel.colunas.mes")}</th>
                    {COLUNAS.map((c) => <th key={c} scope="col" className="py-2 pl-3 text-right font-medium">{t(`painel.colunas.${c}`)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {meses.map((m) => (
                    <tr key={m.mes} className="border-b border-border last:border-b-0">
                      <th scope="row" className="py-2.5 text-left font-medium">{nomeDoMes(m.mes, i18n.language)}</th>
                      {COLUNAS.map((c) => <td key={c} className="py-2.5 pl-3 text-right">{valor(m, c)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* Celular: um cartão por mês */}
              <ul className="mt-2 space-y-2 md:hidden">
                {meses.map((m) => (
                  <li key={m.mes} data-cartao-mes="" className="rounded-xl border border-border p-3">
                    <p className="text-sm font-semibold">{nomeDoMes(m.mes, i18n.language)}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                      {COLUNAS.map((c) => (
                        <div key={c} className="min-w-0">
                          <dt className="text-[11px] text-muted-foreground">{t(`painel.colunas.${c}`)}</dt>
                          <dd className="break-words text-sm">{valor(m, c)}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
              {resumo.meses.length > MESES_VISIVEIS && (
                <Button variant="ghost" size="sm" className="mt-2" onClick={() => setTodos((v) => !v)}>
                  {todos ? t("painel.verMenos") : t("painel.verTodos")}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
