import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { FormatoMoedaProvider, ValorMonetario } from "@/components/ui/valor-monetario";
import { useDevolverFoco } from "@/hooks/useDevolverFoco";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useNomesFormaPagamento } from "@/hooks/useNomesFormaPagamento";
import { useHistoricoVendasItem, useNomesDasVendas, type ItemHistorico } from "@/hooks/useVendasRealizadas";
import { nomeFormaPagamento } from "@/lib/formaPagamento";
import { formatarData, formatarDataHora } from "@/lib/i18n/formatadores";
import { cn } from "@/lib/utils";
import { resumirVendasItem, type VendaRealizada } from "@/lib/vendas/vendasRealizadas.core";

const POR_PAGINA = 50;
const FUSO = "America/Sao_Paulo";

function Indicador({ rotulo, className, children }: { rotulo: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0 rounded-xl border border-border bg-muted/40 p-3", className)}>
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <div className="mt-0.5 break-words text-lg font-bold leading-tight text-foreground">{children}</div>
    </div>
  );
}

function ListaVendas({ vendas, rotulo }: { vendas: VendaRealizada[]; rotulo: string }) {
  const { t } = useTranslation("comum");
  const fmt = useFormatadores();
  const nomesForma = useNomesFormaPagamento();
  const [visiveis, setVisiveis] = useState(POR_PAGINA);

  const paginas = useMemo(() => {
    const total = Math.min(visiveis, vendas.length);
    return Array.from({ length: Math.ceil(total / POR_PAGINA) }, (_, i) => vendas.slice(i * POR_PAGINA, (i + 1) * POR_PAGINA));
  }, [vendas, visiveis]);
  const nomes = useNomesDasVendas(paginas);

  const cliente = (v: VendaRealizada, pagina: number) => {
    if (!v.clienteId) return t("historicoVendas.semCliente");
    if (nomes[pagina].carregando) return "…";
    return nomes[pagina].nomes[v.clienteId] ?? t("historicoVendas.clienteIndisponivel");
  };
  const forma = (v: VendaRealizada) => {
    const primeira = nomeFormaPagamento(v.formaPagamento, v.observacoes, nomesForma);
    const comSegunda = v.segundaForma ? `${primeira} + ${nomeFormaPagamento(v.segundaForma, null, nomesForma)}` : primeira;
    return v.parcelas ? `${comSegunda} (${v.parcelas}x)` : comSegunda;
  };

  return (
    <div>
      <ul aria-label={rotulo} className="divide-y divide-border rounded-xl border border-border">
        {paginas.flatMap((vendasDaPagina, pagina) =>
          vendasDaPagina.map((v) => {
            const funcionario = v.funcionarioId ? nomes[pagina].nomes[v.funcionarioId] : null;
            const detalhes = [
              v.data ? formatarDataHora(v.data, { ...fmt.ctx, fuso: FUSO }) : "—",
              v.numeroOS !== null ? t("historicoVendas.os", { numero: v.numeroOS }) : forma(v),
              funcionario,
            ].filter(Boolean);
            return (
              <li key={v.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="break-words text-sm font-medium text-foreground">{cliente(v, pagina)}</p>
                  <p className="break-words text-xs text-muted-foreground">{detalhes.join(" · ")}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold text-foreground"><ValorMonetario valor={v.valor} /></p>
                  <p className="text-xs text-muted-foreground">{t("historicoVendas.un", { quantidade: fmt.numero(v.quantidade) })}</p>
                </div>
              </li>
            );
          }),
        )}
      </ul>
      {vendas.length > visiveis && (
        <Button variant="outline" className="mt-3 w-full" onClick={() => setVisiveis((n) => n + POR_PAGINA)}>
          {t("historicoVendas.carregarMais", { restantes: fmt.numero(vendas.length - visiveis) })}
        </Button>
      )}
    </div>
  );
}

function Conteudo({ item }: { item: ItemHistorico }) {
  const { t } = useTranslation("comum");
  const fmt = useFormatadores();
  const { podeVerLucros, podeVerTotalVendas } = useFuncionarioPermissoes();
  const { vendas, usosEmOS, carregando, erro, recarregar } = useHistoricoVendasItem(item);
  const resumo = useMemo(() => resumirVendasItem(vendas), [vendas]);
  const dia = (data: string | null) => (data ? formatarData(data, { ...fmt.ctx, fuso: FUSO }) : "—");
  const bloqueado = <Lock className="h-4 w-4 text-muted-foreground" aria-label={t("historicoVendas.semPermissao")} />;

  if (erro) {
    return (
      <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
        <p>{t("historicoVendas.erro")}</p>
        <Button variant="outline" onClick={() => recarregar()}>{t("historicoVendas.tentarDeNovo")}</Button>
      </div>
    );
  }
  if (carregando) {
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <Indicador rotulo={t("historicoVendas.unidades")} className="col-span-2">{fmt.numero(resumo.unidades)}</Indicador>
        <Indicador rotulo={t("historicoVendas.valorTotal")} className="sm:col-span-2">
          {podeVerTotalVendas ? <ValorMonetario valor={resumo.valor} /> : bloqueado}
        </Indicador>
        <Indicador rotulo={t("historicoVendas.lucro")} className="sm:col-span-2">
          {!podeVerLucros ? bloqueado : resumo.lucro === null ? "—" : <ValorMonetario valor={resumo.lucro} />}
        </Indicador>
        <Indicador rotulo={t("historicoVendas.primeira")} className="sm:col-span-3">{dia(resumo.primeira)}</Indicador>
        <Indicador rotulo={t("historicoVendas.ultima")} className="sm:col-span-3">{dia(resumo.ultima)}</Indicador>
      </div>
      {podeVerLucros && resumo.lucro !== null && resumo.vendasSemCusto > 0 && (
        <p className="text-xs text-muted-foreground">{t("historicoVendas.semCusto", { count: resumo.vendasSemCusto })}</p>
      )}

      {vendas.length > 0
        ? <ListaVendas vendas={vendas} rotulo={t("historicoVendas.lista")} />
        : <p className="py-6 text-center text-sm text-muted-foreground">{t("historicoVendas.vazio")}</p>}

      {usosEmOS.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">
            {t("historicoVendas.usadoEmOS", { quantidade: fmt.numero(usosEmOS.reduce((s, v) => s + v.quantidade, 0)) })}
          </h3>
          <p className="text-xs text-muted-foreground">{t("historicoVendas.usadoEmOSAjuda")}</p>
          <ListaVendas vendas={usosEmOS} rotulo={t("historicoVendas.listaOS")} />
        </section>
      )}
    </div>
  );
}

interface DialogHistoricoVendasProps {
  item: ItemHistorico | null;
  onFechar: () => void;
  /** Botão "Voltar" para a tela de baixo (aberto a partir do Dashboard). */
  comVoltar?: boolean;
}

/** Histórico de vendas de um produto ou peça (só leitura). `item` nulo = fechado. */
export function DialogHistoricoVendas({ item, onFechar, comVoltar = false }: DialogHistoricoVendasProps) {
  const { t } = useTranslation("comum");
  const fmt = useFormatadores();
  const foco = useDevolverFoco();
  return (
    <Dialog open={!!item} onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent {...foco} className="content-start sm:max-w-2xl">
        {comVoltar && (
          <Button variant="ghost" size="sm" className="-ml-2 -mt-1 w-fit px-2" onClick={onFechar}>
            <ArrowLeft aria-hidden />
            {t("historicoVendas.voltar")}
          </Button>
        )}
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="break-words leading-snug">{t("historicoVendas.titulo", { nome: item?.nome ?? "" })}</DialogTitle>
          <DialogDescription>{t("historicoVendas.descricao")}</DialogDescription>
        </DialogHeader>
        <FormatoMoedaProvider value={fmt.moeda}>
          {item && <Conteudo key={item.id} item={item} />}
        </FormatoMoedaProvider>
      </DialogContent>
    </Dialog>
  );
}
