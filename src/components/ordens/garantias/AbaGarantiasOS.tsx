import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Loader2, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsDesktop } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { filtrarOSPorBusca } from "@/lib/ordemServico/buscaListaOS";
import {
  contarPorFiltro,
  diaParaTela,
  ordenarGarantias,
  passaNoFiltro,
  type FiltroGarantia,
  type OrdemGarantia,
} from "@/lib/ordemServico/garantiaOS";
import { LIMITE_VIGENTES, useOSGarantias, type ItemGarantiaOS, type OSGarantiaLinha } from "@/hooks/useOSGarantias";
import { SeloGarantiaOS } from "./SeloGarantiaOS";

const FILTROS: FiltroGarantia[] = ["ativas", "ate7", "ate30", "encerradas"];
const POR_TELA = 50;

interface Props {
  /** Mesmo valor que a aba "Minhas OS" usa (config da loja). */
  mostrarOsFiliais: boolean;
  /** Abre a OS (mesmo diálogo de visualização das outras abas). */
  onAbrirOS: (id: string) => void;
}

function aparelhoDe(os: OSGarantiaLinha): string {
  const nome = [os.dispositivo_marca, os.dispositivo_modelo].filter((p) => p && p.trim()).join(" ");
  return nome || os.dispositivo_tipo || "—";
}

function servicoDe(os: OSGarantiaLinha): string {
  return (os.tipo_servico_nome_snapshot || os.defeito_relatado || "").trim() || "—";
}

function DataEntrega({ item, compacto }: { item: ItemGarantiaOS; compacto?: boolean }) {
  const { t } = useTranslation("servicos");
  const e = item.garantia.entrega;
  if (!e) {
    // No cartão o selo "Sem data de entrega" já diz tudo.
    if (compacto) return null;
    return (
      <span className="text-muted-foreground" title={t("garantiasOS.semDataDica")}>
        —
      </span>
    );
  }
  const dica = e.fonte === "data_caixa" ? t("garantiasOS.estimadaCaixa") : t("garantiasOS.estimadaHistorico");
  return (
    <span className={compacto ? "whitespace-nowrap" : "flex flex-col items-start gap-0.5"}>
      <span className="whitespace-nowrap">
        {compacto ? t("garantiasOS.entregueEmCartao", { data: diaParaTela(e.dia) }) : diaParaTela(e.dia)}
      </span>
      {e.estimada && (
        <span
          data-estimada
          title={dica}
          className={cn(compacto && "ml-1.5", "whitespace-nowrap rounded border border-dashed border-amber-500/60 px-1 py-px text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-200")}
        >
          {t("garantiasOS.estimada")}
          <span className="sr-only">: {dica}</span>
        </span>
      )}
    </span>
  );
}

export function AbaGarantiasOS({ mostrarOsFiliais, onAbrirOS }: Props) {
  const { t } = useTranslation("servicos");
  const isDesktop = useIsDesktop();
  const [filtro, setFiltro] = useState<FiltroGarantia>("ativas");
  const [ordem, setOrdem] = useState<OrdemGarantia>("vencimento");
  const [busca, setBusca] = useState("");
  const [quantos, setQuantos] = useState(POR_TELA);

  const g = useOSGarantias(mostrarOsFiliais, filtro === "encerradas");

  const contagem = useMemo(() => {
    const c = contarPorFiltro(g.itensVigentes);
    return { ...c, encerradas: c.encerradas + g.totalEncerradasServidor };
  }, [g.itensVigentes, g.totalEncerradasServidor]);

  const lista = useMemo(() => {
    let base: ItemGarantiaOS[];
    if (filtro === "encerradas") {
      const vistos = new Set<string>();
      base = [];
      for (const it of [...g.itensVigentes.filter((i) => passaNoFiltro(i.garantia, "encerradas")), ...g.itensEncerradasServidor]) {
        if (vistos.has(it.os.id)) continue;
        vistos.add(it.os.id);
        base.push(it);
      }
    } else {
      base = g.itensVigentes.filter((i) => passaNoFiltro(i.garantia, filtro));
    }
    const termo = busca.trim();
    if (termo) {
      const casam = new Set(filtrarOSPorBusca(base.map((i) => i.os), termo, g.adicionaisPorOs).map((o) => o.id));
      base = base.filter((i) => casam.has(i.os.id));
    }
    return ordenarGarantias(base, ordem);
  }, [filtro, busca, ordem, g.itensVigentes, g.itensEncerradasServidor, g.adicionaisPorOs]);

  const visiveis = lista.slice(0, quantos);
  const carregandoLista = g.carregando || (filtro === "encerradas" && g.encerradasCarregando);
  const erro = g.erro ?? (filtro === "encerradas" ? g.encerradasErro : null);

  const mudarFiltro = (f: FiltroGarantia) => {
    setFiltro(f);
    setQuantos(POR_TELA);
  };

  const abrir = (os: OSGarantiaLinha) => onAbrirOS(os.id);
  const rotuloAbrir = (os: OSGarantiaLinha) => t("garantiasOS.abrirOS", { numero: os.numero_os ?? "" });

  return (
    <Card data-aba-garantias className="min-w-0 overflow-hidden border-border/40 bg-muted/20 shadow-sm">
      <CardHeader className="border-b border-border/30 bg-muted/10 p-4 sm:p-5">
        <div className="flex items-start gap-2">
          <div className="mt-1 h-3.5 w-0.5 shrink-0 rounded-full bg-primary/60" />
          <div className="min-w-0">
            <CardTitle className="text-sm font-semibold tracking-tight text-foreground/90">{t("garantiasOS.titulo")}</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">{t("garantiasOS.subtitulo")}</p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="min-w-0 space-y-4 p-4 sm:p-5">
        {/* Filtros com contadores */}
        <div role="group" aria-label={t("garantiasOS.filtrosRotulo")} className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap">
          {FILTROS.map((f) => {
            const ativo = filtro === f;
            return (
              <button
                key={f}
                type="button"
                data-filtro-garantia={f}
                aria-pressed={ativo}
                onClick={() => mudarFiltro(f)}
                className={cn(
                  "flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  "min-h-11 lg:min-h-9 lg:rounded-full lg:px-4 lg:py-1.5",
                  ativo
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-background text-foreground hover:bg-muted",
                )}
              >
                <span className="min-w-0 break-words">{t(`garantiasOS.filtros.${f}`)}</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums",
                    ativo ? "bg-primary-foreground/20" : "bg-muted text-muted-foreground",
                  )}
                >
                  {g.carregando ? "…" : contagem[f]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Busca + ordenação */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setQuantos(POR_TELA);
              }}
              placeholder={t("garantiasOS.busca")}
              aria-label={t("garantiasOS.buscaRotulo")}
              className="h-11 pl-9 pr-11 lg:h-9"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca("")}
                aria-label={t("garantiasOS.limparBusca")}
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-9 lg:w-9"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Select value={ordem} onValueChange={(v) => setOrdem(v as OrdemGarantia)}>
            <SelectTrigger aria-label={t("garantiasOS.ordenarRotulo")} className="h-11 w-full sm:w-[230px] lg:h-9" data-ordem-garantia>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="vencimento">{t("garantiasOS.ordem.vencimento")}</SelectItem>
              <SelectItem value="entregue_recente">{t("garantiasOS.ordem.entregue_recente")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {g.limiteAtingido && filtro !== "encerradas" && (
          <p className="rounded-lg border border-amber-500/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
            {t("garantiasOS.limite", { max: LIMITE_VIGENTES })}
          </p>
        )}
        {filtro === "encerradas" && busca.trim() && g.temMaisEncerradas && (
          <p className="text-xs text-muted-foreground">{t("garantiasOS.buscaEncerradas")}</p>
        )}

        {/* Lista */}
        {erro ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-8 text-center text-sm">
            <p>{t("garantiasOS.erro")}</p>
            <Button variant="outline" size="sm" onClick={g.recarregar} className="h-11 gap-1.5 sm:h-9">
              <RefreshCw className="h-3.5 w-3.5" />
              {t("garantiasOS.tentarNovamente")}
            </Button>
          </div>
        ) : carregandoLista ? (
          <div data-garantias-carregando aria-busy="true" className="space-y-2">
            <span className="sr-only">{t("garantiasOS.carregando")}</span>
            {Array.from({ length: isDesktop ? 6 : 4 }, (_, i) => (
              <Skeleton key={i} className={isDesktop ? "h-12 w-full rounded-lg" : "h-[104px] w-full rounded-xl"} />
            ))}
          </div>
        ) : lista.length === 0 ? (
          <div data-garantias-vazio className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
            <ShieldCheck className="h-8 w-8 text-muted-foreground/60" aria-hidden="true" />
            <p className="text-sm font-medium">
              {busca.trim() ? t("garantiasOS.vazio.busca", { termo: busca.trim() }) : t(`garantiasOS.vazio.${filtro}`)}
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">{t("garantiasOS.vazioDica")}</p>
          </div>
        ) : isDesktop ? (
          <div className="overflow-hidden rounded-xl border border-border/60 bg-background">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[76px] px-3">{t("garantiasOS.colunas.os")}</TableHead>
                  <TableHead className="px-3">{t("garantiasOS.colunas.cliente")}</TableHead>
                  <TableHead className="px-3">{t("garantiasOS.colunas.aparelho")}</TableHead>
                  <TableHead className="px-3">{t("garantiasOS.colunas.servico")}</TableHead>
                  <TableHead className="w-[108px] px-3">{t("garantiasOS.colunas.entregueEm")}</TableHead>
                  <TableHead className="w-[112px] px-3">{t("garantiasOS.colunas.venceEm")}</TableHead>
                  <TableHead className="w-[236px] px-3">{t("garantiasOS.colunas.garantia")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visiveis.map((it) => (
                  <TableRow key={it.os.id} data-linha-garantia={it.os.id} className="cursor-pointer" onClick={() => abrir(it.os)}>
                    <TableCell className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          abrir(it.os);
                        }}
                        aria-label={rotuloAbrir(it.os)}
                        className="rounded font-mono text-xs font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        #{it.os.numero_os}
                      </button>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="truncate text-sm font-medium" title={it.os.cliente?.nome ?? undefined}>
                        {it.os.cliente?.nome || t("garantiasOS.clienteSemNome")}
                      </div>
                      {it.os.cliente?.telefone && <div className="truncate text-xs text-muted-foreground">{it.os.cliente.telefone}</div>}
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="truncate text-sm" title={aparelhoDe(it.os)}>{aparelhoDe(it.os)}</div>
                      {it.os.dispositivo_imei && <div className="truncate font-mono text-[11px] text-muted-foreground">{it.os.dispositivo_imei}</div>}
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <div className="truncate text-sm text-muted-foreground" title={servicoDe(it.os)}>{servicoDe(it.os)}</div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-sm tabular-nums">
                      <DataEntrega item={it} />
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-sm tabular-nums">
                      <div>{diaParaTela(it.garantia.vencimento)}</div>
                      <div className="text-[11px] text-muted-foreground">{t("garantiasOS.prazo", { count: it.garantia.prazo })}</div>
                    </TableCell>
                    <TableCell className="px-3 py-2.5">
                      <SeloGarantiaOS garantia={it.garantia} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <ul className="space-y-2">
            {visiveis.map((it) => (
              <li key={it.os.id}>
                <button
                  type="button"
                  data-cartao-garantia={it.os.id}
                  onClick={() => abrir(it.os)}
                  aria-label={rotuloAbrir(it.os)}
                  className="flex w-full min-w-0 items-stretch gap-2 rounded-xl border border-border/60 bg-background p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-mono text-xs font-semibold text-primary">#{it.os.numero_os}</span>
                      <span className="truncate text-sm font-medium">{it.os.cliente?.nome || t("garantiasOS.clienteSemNome")}</span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {aparelhoDe(it.os)} · {servicoDe(it.os)}
                    </div>
                    <SeloGarantiaOS garantia={it.garantia} />
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground tabular-nums">
                      <DataEntrega item={it} compacto />
                      {it.garantia.vencimento && (
                        <span className="whitespace-nowrap">
                          {t("garantiasOS.venceEmCartao", { data: diaParaTela(it.garantia.vencimento) })} ({t("garantiasOS.prazo", { count: it.garantia.prazo })})
                        </span>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 self-center text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {!erro && !carregandoLista && lista.length > 0 && (
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-between">
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {t("garantiasOS.resultados", { count: filtro === "encerradas" && !busca.trim() ? contagem.encerradas : lista.length })}
            </p>
            {(visiveis.length < lista.length || (filtro === "encerradas" && g.temMaisEncerradas)) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuantos((q) => q + POR_TELA);
                  // Encerradas: a próxima página do servidor vem junto (50 por vez).
                  if (filtro === "encerradas" && g.temMaisEncerradas) g.carregarMaisEncerradas();
                }}
                disabled={g.carregandoMaisEncerradas}
                className="h-11 w-full gap-1.5 sm:h-9 sm:w-auto"
                data-mostrar-mais-garantias
              >
                {g.carregandoMaisEncerradas && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {filtro === "encerradas" ? t("garantiasOS.carregarMais") : t("garantiasOS.mostrarMais")}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
