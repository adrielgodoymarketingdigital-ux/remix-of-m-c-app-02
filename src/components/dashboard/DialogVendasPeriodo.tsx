import { useContext, useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Search } from "lucide-react";
import { BarrasDiaSemana, ErroVendas, NumerosDoPeriodo, PermissaoValoresContext, SemVendas, useNomesDosDias, ValorProtegido } from "@/components/dashboard/vendasPeriodoPartes";
import { DialogHistoricoVendas } from "@/components/produtos/DialogHistoricoVendas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDevolverFoco } from "@/hooks/useDevolverFoco";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useVendasDoPeriodo, type ItemHistorico } from "@/hooks/useVendasRealizadas";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { formatarData } from "@/lib/i18n/formatadores";
import { OPCOES_PERIODO, periodoDaOpcao, type OpcaoPeriodo, type Periodo } from "@/lib/vendas/periodosVendas";
import {
  melhorDiaDaSemana, rankingItens, resumoDoPeriodo, vendasPorDiaDaSemana,
  type OrdemRanking, type TipoItem, type VendaRealizada,
} from "@/lib/vendas/vendasRealizadas.core";

const POR_PAGINA = 30;
const FUSO = "America/Sao_Paulo";
const TIPOS = ["todos", "produto", "peca"] as const;

function AbaMaisVendidos({ vendas, aoAbrirItem }: { vendas: readonly VendaRealizada[]; aoAbrirItem: (item: ItemHistorico) => void }) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const podeVer = useContext(PermissaoValoresContext);
  const [tipo, setTipo] = useState<TipoItem | "todos">("todos");
  const [ordenarPor, setOrdenarPor] = useState<OrdemRanking>("unidades");
  const [busca, setBusca] = useState("");
  const [visiveis, setVisiveis] = useState(POR_PAGINA);
  const buscaAplicada = useDeferredValue(busca);
  const itens = useMemo(() => rankingItens(vendas, { tipo, ordenarPor, busca: buscaAplicada }), [vendas, tipo, ordenarPor, buscaAplicada]);

  // Sem permissão para o valor, a ordem por ele também entregaria a informação.
  const ordens: OrdemRanking[] = ["unidades", ...(podeVer.total ? ["valor" as const] : []), ...(podeVer.lucro ? ["lucro" as const] : [])];
  /** Filtro novo = lista nova: volta para os primeiros itens. */
  const filtrar = (aplicar: () => void) => { aplicar(); setVisiveis(POR_PAGINA); };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_12rem]">
        <div className="relative col-span-2 sm:col-span-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={busca}
            onChange={(e) => filtrar(() => setBusca(e.target.value))}
            placeholder={t("vendasPeriodo.buscar")}
            aria-label={t("vendasPeriodo.buscar")}
            className="pl-9"
          />
        </div>
        <Select value={tipo} onValueChange={(v) => filtrar(() => setTipo(v as TipoItem | "todos"))}>
          <SelectTrigger aria-label={t("vendasPeriodo.filtroTipo")}><SelectValue /></SelectTrigger>
          <SelectContent>{TIPOS.map((v) => <SelectItem key={v} value={v}>{t(`vendasPeriodo.tipos.${v}`)}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={ordenarPor} onValueChange={(v) => filtrar(() => setOrdenarPor(v as OrdemRanking))}>
          <SelectTrigger aria-label={t("vendasPeriodo.ordenar")}><SelectValue /></SelectTrigger>
          <SelectContent>{ordens.map((v) => <SelectItem key={v} value={v}>{t(`vendasPeriodo.ordens.${v}`)}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {itens.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t(busca || tipo !== "todos" ? "vendasPeriodo.nadaEncontrado" : "vendasPeriodo.semItens")}</p>
      ) : (
        <ol aria-label={t("vendasPeriodo.maisVendidos")} className="divide-y divide-border rounded-xl border border-border">
          {itens.slice(0, visiveis).map((item, i) => {
            const nome = item.nome ?? t("vendasPeriodo.itemIndisponivel");
            return (
              <li key={`${item.tipo}-${item.id}`}>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => aoAbrirItem({ id: item.id, tipo: item.tipo, nome })}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-3"
                >
                  <span className="min-w-5 shrink-0 text-sm font-bold text-muted-foreground">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-medium text-foreground">{nome}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <Badge variant="outline" className="px-1.5 py-0 text-[11px] font-medium">{t(`vendasPeriodo.tipo.${item.tipo}`)}</Badge>
                      {t("vendasPeriodo.ultimaVenda", { data: item.ultima ? formatarData(item.ultima, { ...fmt.ctx, fuso: FUSO }) : "—" })}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5 text-right text-sm sm:grid sm:grid-cols-[6rem_7rem_8.5rem] sm:items-center">
                    <span className="font-semibold text-foreground">{t("vendasPeriodo.unidades", { count: item.unidades })}</span>
                    <span><ValorProtegido tipo="total" valor={item.valor} className="text-foreground" /></span>
                    <span className="text-xs text-muted-foreground">{t("vendasPeriodo.lucro")} <ValorProtegido tipo="lucro" valor={item.lucro} className="font-medium text-foreground" /></span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {itens.length > visiveis && (
        <Button variant="outline" className="w-full" onClick={() => setVisiveis((n) => n + POR_PAGINA)}>
          {t("vendasPeriodo.mostrarMais", { restantes: fmt.numero(itens.length - visiveis) })}
        </Button>
      )}
    </div>
  );
}

function AbaPorDia({ vendas }: { vendas: readonly VendaRealizada[] }) {
  const { t } = useTranslation("dashboard");
  const { nomes } = useNomesDosDias();
  const dias = useMemo(() => vendasPorDiaDaSemana(vendas), [vendas]);
  const melhorDia = melhorDiaDaSemana(dias);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const dia = escolhido ?? melhorDia ?? 0;

  return (
    <div className="space-y-4">
      <BarrasDiaSemana dias={dias} melhorDia={melhorDia} selecionado={dia} aoSelecionar={setEscolhido} />
      <div aria-live="polite" data-resumo-dia className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-3">
        <p className="text-sm font-semibold text-foreground first-letter:uppercase">
          {dia === melhorDia ? t("vendasPeriodo.diaMelhor", { dia: nomes[dia] }) : nomes[dia]}
        </p>
        <p className="text-sm text-muted-foreground">
          <ValorProtegido tipo="total" valor={dias[dia].valor} className="text-base font-bold text-foreground" />
          {" · "}{t("vendasPeriodo.vendas", { count: dias[dia].quantidade })}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">{t("vendasPeriodo.toqueNoDia")}</p>
    </div>
  );
}

function Conteudo({ mes }: { mes: Periodo }) {
  const { t } = useTranslation("dashboard");
  const fmt = useFormatadores();
  const [opcao, setOpcao] = useState<OpcaoPeriodo>("mesSelecionado");
  const [aba, setAba] = useState("itens");
  const [itemAberto, setItemAberto] = useState<ItemHistorico | null>(null);
  const periodo = periodoDaOpcao(opcao, mes, dataBrasiliaISO());
  const { vendas, carregando, erro, recarregar } = useVendasDoPeriodo(periodo, { reaproveitar: true });
  const resumo = useMemo(() => resumoDoPeriodo(vendas), [vendas]);
  const melhorDia = useMemo(() => melhorDiaDaSemana(vendasPorDiaDaSemana(vendas)), [vendas]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Select value={opcao} onValueChange={(v) => setOpcao(v as OpcaoPeriodo)}>
          <SelectTrigger className="w-full sm:w-56" aria-label={t("vendasPeriodo.periodo")}><SelectValue /></SelectTrigger>
          <SelectContent>{OPCOES_PERIODO.map((v) => <SelectItem key={v} value={v}>{t(`vendasPeriodo.periodos.${v}`)}</SelectItem>)}</SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{t("vendasPeriodo.intervalo", { inicio: fmt.data(periodo.inicio), fim: fmt.data(periodo.fim) })}</p>
      </div>

      <div data-rolagem className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:-mx-6 sm:px-6 sm:pb-1">
        {erro ? <ErroVendas aoTentar={() => recarregar()} /> : carregando ? (
          <div className="space-y-4" aria-busy="true">
            <span className="sr-only" role="status">{t("vendasPeriodo.carregando")}</span>
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-72 w-full rounded-xl" />
          </div>
        ) : vendas.length === 0 ? <SemVendas /> : (
          <div className="space-y-4">
            <NumerosDoPeriodo resumo={resumo} melhorDia={melhorDia} />
            <Tabs value={aba} onValueChange={setAba}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="itens" className="h-8">{t("vendasPeriodo.maisVendidos")}</TabsTrigger>
                <TabsTrigger value="dias" className="h-8">{t("vendasPeriodo.abaDias")}</TabsTrigger>
              </TabsList>
              {/* Montada mesmo fora de vista: trocar de aba não perde filtro, busca nem quantos itens estão à mostra. */}
              <TabsContent value="itens" forceMount className="mt-3 data-[state=inactive]:hidden"><AbaMaisVendidos vendas={vendas} aoAbrirItem={setItemAberto} /></TabsContent>
              <TabsContent value="dias" className="mt-3"><AbaPorDia key={opcao} vendas={vendas} /></TabsContent>
            </Tabs>
            <p className="text-xs text-muted-foreground">{t("vendasPeriodo.ajudaAparelhos")}</p>
          </div>
        )}
      </div>

      <DialogHistoricoVendas item={itemAberto} onFechar={() => setItemAberto(null)} comVoltar />
    </>
  );
}

/** Todos os itens vendidos e o dia da semana, no mês do Dashboard ou em outro período. Só leitura. */
export function DialogVendasPeriodo({ aberto, onFechar, mes }: { aberto: boolean; onFechar: () => void; mes: Periodo }) {
  const { t } = useTranslation("dashboard");
  const foco = useDevolverFoco();
  return (
    <Dialog open={aberto} onOpenChange={(a) => !a && onFechar()}>
      <DialogContent {...foco} className="flex flex-col gap-3 overflow-hidden pb-0 sm:h-[85vh] sm:max-w-3xl sm:pb-6">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>{t("vendasPeriodo.titulo")}</DialogTitle>
          <DialogDescription>{t("vendasPeriodo.criterio")}</DialogDescription>
        </DialogHeader>
        <Conteudo mes={mes} />
      </DialogContent>
    </Dialog>
  );
}
