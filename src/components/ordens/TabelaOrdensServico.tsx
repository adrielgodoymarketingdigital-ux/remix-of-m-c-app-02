import { FuncionarioDoAvulso } from "@/components/ordens/FuncionarioDoAvulso";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem } from "@/components/ui/command";
import { BotoesAcaoOrdem } from "./BotoesAcaoOrdem";
import { SeloDispositivosAdicionais } from "./SeloDispositivosAdicionais";
import { AparelhosServicosOS } from "./AparelhosServicosOS";
import { formatCurrency, formatDate, formatTime } from "@/lib/formatters";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { OrdemServico } from "@/hooks/useOrdensServico";
import { Check, ClipboardList, Building2, ArrowDownUp, ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { cn } from "@/lib/utils";
import { useIsMobile, useIsMobileOrTablet } from "@/hooks/use-mobile";
import { useOSStatusConfigContext as useOSStatusConfig } from "@/contexts/OSStatusConfigContext";
import { useOSColunas } from "@/hooks/useOSColunas";
import { useDispositivosAdicionaisOSVisivel } from "@/hooks/useDispositivosAdicionaisOSVisivel";
import { useAdicionaisPorOS } from "@/contexts/AdicionaisPorOSContext";

const fallbackColors: Record<string, string> = {
  aguardando_aprovacao: "#eab308",
  em_andamento: "#3b82f6",
  finalizado: "#22c55e",
  aguardando_retirada: "#f97316",
  entregue: "#a855f7",
  cancelada: "#ef4444",
  garantia: "#d97706",
  estornado: "#be123c",
};

const fallbackLabels: Record<string, string> = {
  aguardando_aprovacao: "Aguardando Aprovação",
  em_andamento: "Serviço em Andamento",
  finalizado: "Serviço Finalizado",
  aguardando_retirada: "Aguardando Retirada",
  entregue: "Serviço Entregue",
  cancelada: "Cancelada",
  garantia: "Em Garantia",
  estornado: "Estornado",
};

interface TabelaOrdensServicoProps {
  ordens: OrdemServico[];
  loading: boolean;
  onVisualizar: (ordem: OrdemServico) => void;
  onEditar: (ordem: OrdemServico) => void;
  onImprimir: (ordem: OrdemServico) => void;
  onExcluir: (ordem: OrdemServico) => void;
  onAtualizarStatus?: (id: string, novoStatus: string) => void;
  onEnviarWhatsApp?: (ordem: OrdemServico) => void;
  onCompartilhar?: (ordem: OrdemServico) => void;
  onImprimirTermo?: (ordem: OrdemServico) => void;
  onImprimirEtiqueta?: (ordem: OrdemServico) => void;
  onEmitirRecibo?: (ordem: OrdemServico) => void;
  termoAtivo?: boolean;
  selecaoAtiva?: boolean;
  itensSelecionados?: Set<string>;
  onToggleSelecionado?: (id: string) => void;
  onToggleTodos?: (ids: string[]) => void;
  mostrarColunaLoja?: boolean;
  resolverNomeLoja?: (empresaId: string | null | undefined) => string;
}

export const TabelaOrdensServico = ({
  ordens,
  loading,
  onVisualizar,
  onEditar,
  onImprimir,
  onExcluir,
  onAtualizarStatus,
  onEnviarWhatsApp,
  onCompartilhar,
  onImprimirTermo,
  onImprimirEtiqueta,
  onEmitirRecibo,
  termoAtivo,
  selecaoAtiva = false,
  itensSelecionados = new Set(),
  onToggleSelecionado,
  onToggleTodos,
  mostrarColunaLoja = false,
  resolverNomeLoja,
}: TabelaOrdensServicoProps) => {
  const [popoverAberto, setPopoverAberto] = useState<string | null>(null);
  const isMobileOrTablet = useIsMobileOrTablet();
  const { statusList, activeStatusList } = useOSStatusConfig();
  const { config } = useOSColunas();
  const colunasAtivas = config.colunas;
  const acoesAtivas = config.acoes_principais;
  // Aparelhos e serviços da OS (etapa 6d): só para quem vê os adicionais e só
  // nas OS com adicionais (as do selo "+N aparelho"); para as demais, nada muda.
  const adicionaisVisiveis = useDispositivosAdicionaisOSVisivel();
  const adicionaisPorOs = useAdicionaisPorOS();
  const [osAbertas, setOsAbertas] = useState<ReadonlySet<string>>(() => new Set());
  const podeAbrir = (ordem: OrdemServico, isAvulso: unknown) =>
    adicionaisVisiveis && !isAvulso && (adicionaisPorOs[ordem.id]?.length ?? 0) > 0;
  const alternarOS = (id: string) =>
    setOsAbertas((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(id)) novo.add(id);
      return novo;
    });
  const dispositivo1 = (ordem: OrdemServico) => ({
    dispositivo_tipo: ordem.dispositivo_tipo,
    dispositivo_marca: ordem.dispositivo_marca,
    dispositivo_modelo: ordem.dispositivo_modelo,
    dispositivo_imei: ordem.dispositivo_imei,
    dispositivo_numero_serie: ordem.dispositivo_numero_serie,
  });

  const statusColors = Object.fromEntries(statusList.map(s => [s.slug, s.cor]));
  const statusLabels = Object.fromEntries(statusList.map(s => [s.slug, s.nome]));

  const opcoesStatus = activeStatusList.map(s => ({
    value: s.slug,
    label: s.nome,
  }));

  if (loading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border/30 bg-muted/20">
            <Skeleton className="h-3 w-10 rounded" />
            <Skeleton className="h-3 w-28 rounded" />
            <Skeleton className="h-3 w-24 rounded" />
            <Skeleton className="h-3 w-16 rounded ml-auto" />
          </div>
        ))}
      </div>
    );
  }

  if (ordens.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground/50">
        <ClipboardList className="h-10 w-10 opacity-30" />
        <p className="text-sm font-medium">Nenhuma ordem encontrada</p>
      </div>
    );
  }

  // Mobile/Tablet
  if (isMobileOrTablet) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-foreground">
            Ordens encontradas
          </span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            Mais recentes
            <ArrowDownUp className="h-3 w-3" />
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
          {ordens.map((ordem) => {
            const cor = statusColors[ordem.status as string] || "#eab308";
            const label = statusLabels[ordem.status as string] || "Aguardando";
            const isAvulso = (ordem.avarias as any)?.is_avulso;
            const expansivel = podeAbrir(ordem, isAvulso);
            const aberta = expansivel && osAbertas.has(ordem.id);

            return (
              <div
                key={ordem.id}
                className="relative rounded-xl border border-border/50 bg-card overflow-hidden transition-all duration-150 hover:border-border"
                style={{ borderLeft: `4px solid ${selecaoAtiva && itensSelecionados.has(ordem.id) ? cor : cor}` }}
              >
                {selecaoAtiva && (
                  <div className="absolute top-3 left-3 z-10">
                    <Checkbox
                      checked={itensSelecionados.has(ordem.id)}
                      onCheckedChange={() => onToggleSelecionado?.(ordem.id)}
                      className="h-4 w-4"
                    />
                  </div>
                )}

                <div className={`flex items-start justify-between gap-3 p-3.5 ${selecaoAtiva ? "pl-9" : ""}`}>
                  {/* Coluna esquerda: identificação */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                      {isAvulso ? (
                        <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-500 font-mono">Avulso</span>
                      ) : (
                        <span className="text-sm font-bold font-mono text-foreground">#{ordem.numero_os}</span>
                      )}
                      {(ordem as any).is_teste && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 font-mono">Teste</span>
                      )}
                      {(ordem as any).tipo_os === "simplificada" && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 font-mono">Simplificada</span>
                      )}
                      {ordem.origem_remessa_corporativa && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 font-mono">Remessa</span>
                      )}
                    </div>

                    <div className="mb-2">
                      {onAtualizarStatus ? (
                        <Popover
                          open={popoverAberto === ordem.id}
                          onOpenChange={(open) => setPopoverAberto(open ? ordem.id : null)}
                        >
                          <PopoverTrigger asChild>
                            <button className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide cursor-pointer transition-opacity hover:opacity-80"
                              style={{ color: cor, backgroundColor: `${cor}18` }}
                            >
                              <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: cor }} />
                              {label}
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-56 p-0" align="start">
                            <Command>
                              <CommandGroup>
                                {opcoesStatus.map((opcao) => (
                                  <CommandItem key={opcao.value} value={opcao.value}
                                    onSelect={() => { onAtualizarStatus(ordem.id, opcao.value); setPopoverAberto(null); }}
                                    className="flex items-center gap-2 cursor-pointer"
                                  >
                                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: statusColors[opcao.value] || "#3b82f6" }} />
                                    <span className="flex-1 text-xs">{opcao.label}</span>
                                    {ordem.status === opcao.value && <Check className="h-3.5 w-3.5" />}
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </Command>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                          style={{ color: cor, backgroundColor: `${cor}18` }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cor }} />
                          {label}
                        </span>
                      )}
                    </div>

                    <p className="text-sm font-bold leading-tight truncate mb-0.5 text-foreground">
                      {isAvulso ? ordem.defeito_relatado : (ordem.cliente?.nome || "N/A")}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {isAvulso ? "Serviço Avulso" : `${ordem.dispositivo_marca} ${ordem.dispositivo_modelo}`}
                    </p>
                    {isAvulso && <FuncionarioDoAvulso ordem={ordem} />}
                    {!isAvulso && <SeloDispositivosAdicionais osId={ordem.id} />}
                    {!isAvulso && colunasAtivas.includes("defeito") && ordem.defeito_relatado && (
                      <p className="text-xs text-muted-foreground/70 truncate italic mt-0.5">
                        {ordem.defeito_relatado}
                      </p>
                    )}
                  </div>

                  {/* Coluna direita: data/valor/canal + ações */}
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="text-right space-y-1">
                      <p className="text-[10px] text-muted-foreground">
                        {formatDate(ordem.created_at)} {formatTime(ordem.created_at)}
                      </p>
                      <div>
                        <p className="text-[10px] text-muted-foreground">Valor</p>
                        <p className="text-sm font-bold font-mono text-foreground">
                          <ValorMonetario valor={ordem.total} tipo="preco" />
                        </p>
                        {(() => {
                          const entrada = (ordem.avarias as any)?.dados_pagamento?.entrada;
                          return entrada > 0 ? (
                            <p className="text-[10px] text-green-500 font-mono">+<ValorMonetario valor={entrada} tipo="preco" /></p>
                          ) : null;
                        })()}
                      </div>
                      {mostrarColunaLoja && resolverNomeLoja ? (
                        <div>
                          <p className="text-[10px] text-muted-foreground">Loja</p>
                          <p className="text-[11px] font-medium truncate max-w-[6rem] text-foreground">{resolverNomeLoja((ordem as any).empresa_id)}</p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-[10px] text-muted-foreground">Canal</p>
                          <p className="text-[11px] font-medium truncate max-w-[6rem] text-foreground">{ordem.origem_remessa_corporativa ? "Remessa" : "Balcão"}</p>
                        </div>
                      )}
                    </div>

                    <BotoesAcaoOrdem
                      onVisualizar={() => onVisualizar(ordem)}
                      onEditar={() => onEditar(ordem)}
                      onImprimir={() => onImprimir(ordem)}
                      onExcluir={() => onExcluir(ordem)}
                      onEnviarWhatsApp={onEnviarWhatsApp ? () => onEnviarWhatsApp(ordem) : undefined}
                      onCompartilhar={() => onCompartilhar?.(ordem)}
                      onImprimirTermo={onImprimirTermo ? () => onImprimirTermo(ordem) : undefined}
                      onImprimirEtiqueta={onImprimirEtiqueta ? () => onImprimirEtiqueta(ordem) : undefined}
                      onEmitirRecibo={onEmitirRecibo && !(ordem.avarias as { is_avulso?: boolean } | null)?.is_avulso ? () => onEmitirRecibo(ordem) : undefined}
                      termoAtivo={termoAtivo}
                      acoesAtivas={acoesAtivas}
                      corIconesNeutros="text-foreground"
                    />
                  </div>
                </div>

                {expansivel && (
                  <>
                    <button
                      type="button"
                      onClick={() => alternarOS(ordem.id)}
                      aria-expanded={aberta}
                      className="flex w-full items-center justify-center gap-1.5 border-t border-border/40 px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/30 hover:text-foreground"
                      data-expandir-os
                    >
                      {aberta ? "Ocultar aparelhos e serviços" : "Ver aparelhos e serviços"}
                      <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", aberta && "rotate-180")} />
                    </button>
                    {aberta && (
                      <div className="border-t border-border/40 bg-muted/20" data-linha-aparelhos-servicos>
                        <AparelhosServicosOS osId={ordem.id} dispositivo1={dispositivo1(ordem)} empilhado />
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Desktop
  const baseWidths: Record<string, number> = {
    selecao: 3,
    numero_os: 6,
    cliente: 13,
    dispositivo: 15,
    entrada: 7,
    data_saida: 7,
    defeito: 18,
    status: 12,
    valor: 7,
    loja: 10,
    acoes: 15,
  };

  const fixedWidth = (selecaoAtiva ? baseWidths.selecao : 0) + baseWidths.numero_os + baseWidths.entrada + baseWidths.acoes;
  const optionalCols = ["cliente", "dispositivo", "data_saida", "defeito", "status", "valor"] as const;
  const activeOptionalBaseWidth = optionalCols
    .filter(c => colunasAtivas.includes(c))
    .reduce((acc, c) => acc + baseWidths[c], 0);
  const lojaWidth = mostrarColunaLoja ? baseWidths.loja : 0;
  const totalBaseWidth = fixedWidth + activeOptionalBaseWidth + lojaWidth;
  const scale = 100 / totalBaseWidth;
  const w = (col: string) => `${(baseWidths[col] * scale).toFixed(2)}%`;
  const totalColunas = (selecaoAtiva ? 1 : 0) + 3 + optionalCols.filter(c => colunasAtivas.includes(c)).length + (mostrarColunaLoja ? 1 : 0);

  return (
    <div className="h-[calc(100vh-24rem)] min-h-[24rem] max-h-[36rem] w-full overflow-x-hidden overflow-y-auto rounded-xl border border-border/40 bg-card">
      <Table className="w-full table-fixed text-[11px]">
        <TableHeader>
          <TableRow className="border-b border-border/50 hover:bg-transparent">
            {selecaoAtiva && (
              <TableHead style={{ width: w("selecao") }} className="px-3 py-2.5 bg-muted/30">
                <Checkbox
                  checked={ordens.length > 0 && ordens.every(o => itensSelecionados.has(o.id))}
                  onCheckedChange={() => onToggleTodos?.(ordens.map(o => o.id))}
                  className="h-4 w-4"
                />
              </TableHead>
            )}
            <TableHead style={{ width: w("numero_os") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
              OS
            </TableHead>
            {colunasAtivas.includes("cliente") && (
              <TableHead style={{ width: w("cliente") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Cliente
              </TableHead>
            )}
            {colunasAtivas.includes("dispositivo") && (
              <TableHead style={{ width: w("dispositivo") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Dispositivo
              </TableHead>
            )}
            <TableHead style={{ width: w("entrada") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
              Entrada
            </TableHead>
            {colunasAtivas.includes("data_saida") && (
              <TableHead style={{ width: w("data_saida") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Saída
              </TableHead>
            )}
            {colunasAtivas.includes("defeito") && (
              <TableHead style={{ width: w("defeito") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Serviço
              </TableHead>
            )}
            {colunasAtivas.includes("status") && (
              <TableHead style={{ width: w("status") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Status
              </TableHead>
            )}
            {colunasAtivas.includes("valor") && (
              <TableHead style={{ width: w("valor") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30 text-right">
                Valor
              </TableHead>
            )}
            {mostrarColunaLoja && (
              <TableHead style={{ width: w("loja") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30">
                Loja
              </TableHead>
            )}
            <TableHead style={{ width: w("acoes") }} className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70 bg-muted/30 text-right">
              Ações
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordens.map((ordem, idx) => {
            const cor = statusColors[ordem.status as string] || "#eab308";
            const label = statusLabels[ordem.status as string] || "Aguardando";
            const isAvulso = (ordem.avarias as any)?.is_avulso;
            const expansivel = podeAbrir(ordem, isAvulso);
            const aberta = expansivel && osAbertas.has(ordem.id);

            return (
              <Fragment key={ordem.id}>
                <TableRow
                  className={`group border-b border-border/20 transition-colors duration-100 hover:bg-muted/30 cursor-default ${selecaoAtiva && itensSelecionados.has(ordem.id) ? "bg-primary/5" : ""}`}
                >
                  {selecaoAtiva && (
                    <TableCell className="px-3 py-2">
                      <Checkbox
                        checked={itensSelecionados.has(ordem.id)}
                        onCheckedChange={() => onToggleSelecionado?.(ordem.id)}
                        className="h-4 w-4"
                      />
                    </TableCell>
                  )}
                  {/* OS */}
                  <TableCell className="px-3 py-2 font-mono">
                    {expansivel && (
                      <button
                        type="button"
                        onClick={() => alternarOS(ordem.id)}
                        aria-expanded={aberta}
                        aria-label={`${aberta ? "Recolher" : "Ver"} aparelhos e serviços da OS ${ordem.numero_os}`}
                        title="Aparelhos e serviços"
                        className="mr-0.5 inline-flex h-4 w-4 items-center justify-center rounded align-middle text-muted-foreground hover:bg-muted hover:text-foreground"
                        data-expandir-os
                      >
                        <ChevronRight className={cn("h-3 w-3 transition-transform", aberta && "rotate-90")} />
                      </button>
                    )}
                    {isAvulso ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-500">Avulso</span>
                    ) : (
                      <span className="text-xs font-bold text-foreground/75">#{ordem.numero_os}</span>
                    )}
                    {(ordem as any).is_teste && (
                      <span className="ml-1 text-[10px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-600">T</span>
                    )}
                    {(ordem as any).tipo_os === "simplificada" && (
                      <span className="ml-1 text-[10px] px-1 py-0.5 rounded bg-sky-500/15 text-sky-600">S</span>
                    )}
                    {ordem.origem_remessa_corporativa && (
                      <span
                        className="ml-1 text-[10px] px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-600"
                        title="Remessa Corporativa"
                      >
                        RC
                      </span>
                    )}
                  </TableCell>

                  {/* Cliente */}
                  {colunasAtivas.includes("cliente") && (
                    <TableCell className="px-3 py-2 overflow-hidden">
                      <span className="block truncate text-xs">
                        {isAvulso ? <span className="text-muted-foreground/40">—</span> : (ordem.cliente?.nome || "N/A")}
                      </span>
                    </TableCell>
                  )}

                  {/* Dispositivo */}
                  {colunasAtivas.includes("dispositivo") && (
                    <TableCell className="px-3 py-2 overflow-hidden">
                      <div className="flex flex-col min-w-0">
                        <span className="font-medium truncate text-xs">
                          {isAvulso ? ordem.defeito_relatado : `${ordem.dispositivo_marca} ${ordem.dispositivo_modelo}`}
                        </span>
                        <span className="text-[10px] text-muted-foreground/60 truncate">{ordem.dispositivo_tipo}</span>
                        {isAvulso && <FuncionarioDoAvulso ordem={ordem} />}
                        {!isAvulso && <SeloDispositivosAdicionais osId={ordem.id} />}
                      </div>
                    </TableCell>
                  )}

                  {/* Entrada */}
                  <TableCell className="px-3 py-2">
                    <div className="font-mono text-[10px] leading-tight text-foreground/70">{formatDate(ordem.created_at)}</div>
                    <div className="font-mono text-[9px] text-muted-foreground/50">{formatTime(ordem.created_at)}</div>
                  </TableCell>

                  {/* Saída */}
                  {colunasAtivas.includes("data_saida") && (
                    <TableCell className="px-3 py-2">
                      {ordem.data_saida ? (
                        <>
                          <div className="font-mono text-[10px] leading-tight text-foreground/70">{formatDate(ordem.data_saida)}</div>
                          <div className="font-mono text-[9px] text-muted-foreground/50">{formatTime(ordem.data_saida)}</div>
                        </>
                      ) : (
                        <span className="text-muted-foreground/30 font-mono text-[10px]">—</span>
                      )}
                    </TableCell>
                  )}

                  {/* Defeito/Serviço */}
                  {colunasAtivas.includes("defeito") && (
                    <TableCell className="max-w-0 truncate px-3 py-2 text-xs text-muted-foreground">
                      {ordem.defeito_relatado}
                    </TableCell>
                  )}

                  {/* Status */}
                  {colunasAtivas.includes("status") && (
                    <TableCell className="overflow-hidden px-3 py-2">
                      {onAtualizarStatus ? (
                        <Popover
                          open={popoverAberto === ordem.id}
                          onOpenChange={(open) => setPopoverAberto(open ? ordem.id : null)}
                        >
                          <PopoverTrigger asChild>
                            <button
                              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer transition-all hover:opacity-80 border max-w-full overflow-hidden"
                              style={{ color: cor, borderColor: `${cor}35`, backgroundColor: `${cor}10` }}
                            >
                              <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: cor }} />
                              <span className="truncate">{label}</span>
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-52 p-0" align="start">
                            <Command>
                              <CommandGroup>
                                {opcoesStatus.map((opcao) => (
                                  <CommandItem
                                    key={opcao.value}
                                    value={opcao.value}
                                    onSelect={() => { onAtualizarStatus(ordem.id, opcao.value); setPopoverAberto(null); }}
                                    className="flex items-center gap-2 cursor-pointer"
                                  >
                                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: statusColors[opcao.value] || "#3b82f6" }} />
                                    <span className="flex-1 text-xs">{opcao.label}</span>
                                    {ordem.status === opcao.value && <Check className="h-3.5 w-3.5 shrink-0" />}
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </Command>
                          </PopoverContent>
                        </Popover>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold border"
                          style={{ color: cor, borderColor: `${cor}35`, backgroundColor: `${cor}10` }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cor }} />
                          {label}
                        </span>
                      )}
                    </TableCell>
                  )}

                  {/* Valor */}
                  {colunasAtivas.includes("valor") && (
                    <TableCell className="px-3 py-2 text-right">
                      <div className="font-mono text-xs font-semibold">
                        <ValorMonetario valor={ordem.total} tipo="preco" />
                      </div>
                      {(() => {
                        const entrada = (ordem.avarias as any)?.dados_pagamento?.entrada;
                        return entrada > 0 ? (
                          <div className="font-mono text-[9px] text-green-500/80">+<ValorMonetario valor={entrada} tipo="preco" /></div>
                        ) : null;
                      })()}
                    </TableCell>
                  )}

                  {/* Loja */}
                  {mostrarColunaLoja && (
                    <TableCell className="px-3 py-2 overflow-hidden">
                      <div className="flex items-center gap-1 min-w-0">
                        <Building2 className="h-3 w-3 text-muted-foreground/50 shrink-0" />
                        <span className="text-[10px] text-muted-foreground truncate">
                          {resolverNomeLoja ? resolverNomeLoja((ordem as any).empresa_id) : "—"}
                        </span>
                      </div>
                    </TableCell>
                  )}

                  {/* Ações */}
                  <TableCell className="overflow-hidden px-3 py-2 text-right">
                    <BotoesAcaoOrdem
                      onVisualizar={() => onVisualizar(ordem)}
                      onEditar={() => onEditar(ordem)}
                      onImprimir={() => onImprimir(ordem)}
                      onExcluir={() => onExcluir(ordem)}
                      onEnviarWhatsApp={onEnviarWhatsApp ? () => onEnviarWhatsApp(ordem) : undefined}
                      onCompartilhar={() => onCompartilhar?.(ordem)}
                      onImprimirTermo={onImprimirTermo ? () => onImprimirTermo(ordem) : undefined}
                      onImprimirEtiqueta={onImprimirEtiqueta ? () => onImprimirEtiqueta(ordem) : undefined}
                      onEmitirRecibo={onEmitirRecibo && !(ordem.avarias as { is_avulso?: boolean } | null)?.is_avulso ? () => onEmitirRecibo(ordem) : undefined}
                      termoAtivo={termoAtivo}
                      acoesAtivas={acoesAtivas}
                      compacto
                    />
                  </TableCell>
                </TableRow>
                {aberta && (
                  <TableRow className="border-b border-border/20 bg-muted/20 hover:bg-muted/20" data-linha-aparelhos-servicos>
                    <TableCell colSpan={totalColunas} className="p-0">
                      <AparelhosServicosOS osId={ordem.id} dispositivo1={dispositivo1(ordem)} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
};
