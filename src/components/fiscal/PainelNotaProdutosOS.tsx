import { useTranslation } from "react-i18next";
import { AlertTriangle, CircleAlert, Clock, FilePen, Loader2, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ItemNotaProdutosOS, SituacaoNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import { formatCurrency } from "@/lib/formatters";

export interface PainelNotaProdutosOSProps {
  /** null enquanto carrega ou com erro. */
  situacao: SituacaoNotaProdutos | null;
  carregando: boolean;
  erroCarregar: boolean;
  /** 5B: abre "Informar dados fiscais" de um item avulso pendente. Ausente = sem botão. */
  onInformarDadosFiscais?: (item: ItemNotaProdutosOS) => void;
}

/**
 * Aba "Venda de produtos" da OS (fases 5A/5B): valor, itens e "O que falta". Parte
 * visual, sem banco. 5B: item avulso pendente ganha "Informar dados fiscais".
 * O botão Emitir fica SEMPRE desabilitado: nesta fase nada é emitido.
 */
export function PainelNotaProdutosOS({ situacao, carregando, erroCarregar, onInformarDadosFiscais }: PainelNotaProdutosOSProps) {
  const { t } = useTranslation("configuracoes");
  const s = situacao;
  const modeloNome = s?.modelo === "nfe" ? "NF-e" : "NFC-e";
  return (
    <div className="mt-3 rounded-xl border p-3 space-y-3" data-testid="nota-produtos-os" data-modelo={s?.modelo ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <ShoppingBag className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="text-sm font-semibold">{t("nfse.os.produtos.titulo", { modelo: modeloNome })}</span>
        {carregando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {erroCarregar && <p className="text-xs text-destructive">{t("nfse.os.produtos.erroCarregar")}</p>}

      {s && (
        <>
          <p className="text-sm text-muted-foreground">
            {s.modelo === "nfe" ? t("nfse.os.produtos.explicacaoNfe") : t("nfse.os.produtos.explicacaoNfce")}
          </p>

          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
            <span className="text-sm text-muted-foreground">{t("nfse.os.produtos.valor")}</span>
            <span className="text-base font-semibold" data-testid="nota-produtos-valor">{formatCurrency(s.valor)}</span>
          </div>

          {s.itens.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("nfse.os.produtos.itens")}</p>
              <ul className="divide-y rounded-lg border text-sm" data-testid="nota-produtos-itens">
                {s.itens.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-words">
                      {item.nome}
                      <span className="block text-xs text-muted-foreground">
                        {t("nfse.os.produtos.quantidade", { n: item.quantidade })}
                        {item.origem === "peca_separada" && ` · ${t("nfse.os.produtos.pecaSeparada")}`}
                      </span>
                      {onInformarDadosFiscais && s.avulsosPendentes.includes(item.id) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-1.5 h-8"
                          onClick={() => onInformarDadosFiscais(item)}
                          data-testid="nota-produtos-informar-dados"
                        >
                          <FilePen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("nfse.os.produtos.informarDadosFiscais")}
                        </Button>
                      )}
                    </span>
                    <span className="shrink-0 font-medium">{formatCurrency(item.valor)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("nfse.os.produtos.oQueFalta")}</p>
            {s.pendencias.length === 0
              ? <p className="text-sm text-muted-foreground" data-testid="nota-produtos-nada-falta">{t("nfse.os.produtos.nadaFalta")}</p>
              : (
                <ul className="space-y-2" data-testid="nota-produtos-pendencias">
                  {s.pendencias.map((p) => (
                    <li
                      key={p.codigo}
                      className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                      data-codigo={p.codigo}
                    >
                      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">
                        <span className="block font-medium">{t(`nfse.os.produtos.pendencias.${p.codigo}.motivo`)}</span>
                        {p.itens && p.itens.length > 0 && <span className="block">{p.itens.join(", ")}</span>}
                        <span className="block">{t(`nfse.os.produtos.pendencias.${p.codigo}.acao`, { modelo: modeloNome })}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
          </div>

          {s.avisoSemNotaEntrada.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg border p-2 text-sm text-muted-foreground" data-testid="nota-produtos-aviso-entrada">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{t("nfse.os.produtos.avisoNotaEntrada", { itens: s.avisoSemNotaEntrada.join(", ") })}</span>
            </p>
          )}
        </>
      )}

      <Button type="button" size="sm" disabled data-testid="nota-produtos-emitir">
        <Clock className="mr-2 h-4 w-4" />
        {t("nfse.os.produtos.emitirEmBreve")}
      </Button>
    </div>
  );
}
