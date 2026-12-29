import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { formatDate } from "@/lib/formatters";
import { User, Wrench, ClipboardList, CalendarIcon, Search, Eye, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { format, startOfMonth, endOfMonth, startOfDay, endOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { Funcionario } from "@/types/funcionario";
import { useDesempenhoFuncionario, type OSFuncionario } from "@/hooks/useDesempenhoFuncionario";
import { useOSStatusConfigContext as useOSStatusConfig } from "@/contexts/OSStatusConfigContext";
import {
  type ComissaoConfig,
  type TipoServicoResumo,
  custoConfirmadoDoItem,
  encontrarComissaoPorNomeServico,
  formatarMotivoComissao,
} from "@/lib/ordemServico/comissaoPorTipoServico";
import { comissaoOsDaParticipacao, valorOsDaParticipacao } from "@/lib/comissao/comissaoOsDoSnapshot";
import { type AvulsoComComissao, resumirAvulsos } from "@/lib/comissao/comissaoAvulsos";
import { ListaAvulsosPerfil } from "@/components/equipe/ListaAvulsosPerfil";
import { useTranslation } from "react-i18next";
import { formatCurrency } from "@/lib/formatters";
import { paginarLista, TAMANHOS_PAGINA, type TamanhoPagina } from "@/lib/equipe/paginarLista";

interface PerfilDesempenhoFuncionarioProps {
  funcionario: Funcionario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mesReferencia?: Date;
}

const STATUS_COMISSIONAVEIS = ["entregue"];

function isOSComissionavel(os: OSFuncionario): boolean {
  return !!os.status && STATUS_COMISSIONAVEIS.includes(os.status.trim().toLowerCase());
}

/**
 * Comissão da OS = SEMPRE o snapshot do Sistema B (mesma regra que o card
 * "Comissões a Pagar" usa via comissaoOsDaParticipacao). Sem fallback de
 * cálculo paralelo na tela: se não há snapshot, devolve null e a UI mostra "—".
 * os.tecnicos_os já vem filtrado por funcionário em useDesempenhoFuncionario.
 * OS em que ele é só técnico por serviço: só as linhas dele (nunca o snapshot
 * da OS, que é do principal).
 */
function resolverComissaoOS(os: OSFuncionario): number | null {
  return comissaoOsDaParticipacao(os, {
    ehPrincipal: os.tecnico_principal !== false,
    linhas: os.tecnicos_os ?? [],
  });
}

/** Valor da OS para ele: total da OS se principal; só os serviços dele se "por serviço". */
function resolverValorOS(os: OSFuncionario): number {
  return valorOsDaParticipacao(os, {
    ehPrincipal: os.tecnico_principal !== false,
    linhas: os.tecnicos_os ?? [],
  });
}

function resolverNomeTipoServico(
  os: OSFuncionario,
  tiposServico: Record<string, string>,
): string | null {
  if (os.tipo_servico_nome_snapshot) return os.tipo_servico_nome_snapshot;
  if (os.tipo_servico_id && tiposServico[os.tipo_servico_id]) return tiposServico[os.tipo_servico_id];
  return null;
}

interface AlertaComissaoItem {
  nome: string;
  motivo: string;
}

/**
 * Reavalia, com a configuração de comissão ATUAL, se algum item da OS
 * ficaria sem comissão configurada, ambíguo, ou — no modo "lucro" — com
 * custo não confirmado. Mesma lógica/redação usada ao salvar a OS
 * (calcularComissaoPorServico e salvarTecnicosOS), reaplicada aqui só para
 * exibição, cobrindo os DOIS fluxos:
 *  - Técnico Principal: soma de múltiplos serviços (2+ itens em
 *    avarias.servicos_realizados).
 *  - "Técnicos por Serviço" (os_tecnicos): cada linha tem snapshot próprio;
 *    reavaliamos só as linhas cuja comissão ficou nula/zerada, para flagrar
 *    quando salvarTecnicosOS não aplicou a comissão (ambígua ou custo 0 não
 *    confirmado no modo lucro).
 *
 * Como usa o catálogo/config de HOJE (não o que existia quando a OS foi
 * salva), é um "melhor esforço": se a configuração mudou desde então, a
 * explicação pode não bater 100% com o que gerou o valor gravado — mas é
 * a mesma informação que o dono veria se editasse a OS agora.
 */
function avaliarAlertasComissaoOS(
  os: OSFuncionario,
  tiposServico: Record<string, string>,
  comissoesTipoServico: Record<string, { tipo: string; valor: number }>,
  comissaoCalculo: "faturamento" | "lucro" = "faturamento",
): AlertaComissaoItem[] {
  const servicosRealizados: { nome?: string; custo?: number; peca_valor?: number; custo_confirmado?: boolean }[] =
    Array.isArray(os.avarias?.servicos_realizados) ? os.avarias.servicos_realizados : [];

  const tiposComComissao: TipoServicoResumo[] = Object.entries(tiposServico)
    .filter(([id]) => id in comissoesTipoServico)
    .map(([id, nome]) => ({ id, nome }));

  const comissaoPorTipoServicoId = new Map<string, ComissaoConfig>(
    Object.entries(comissoesTipoServico).map(([id, c]) => [
      id,
      { tipo_servico_id: id, comissao_tipo: c.tipo, comissao_valor: c.valor },
    ]),
  );

  const alertas: AlertaComissaoItem[] = [];

  // Caminho "Técnicos por Serviço": a comissão de cada linha é um snapshot
  // próprio. Só reavaliamos as linhas cuja comissão ficou nula/zerada.
  if (os.tecnicos_os && os.tecnicos_os.length > 0) {
    for (const t of os.tecnicos_os) {
      const nome = t.servico_nome_snapshot || t.descricao_servico || undefined;
      if (!nome) continue;
      if ((t.comissao_calculada_snapshot || 0) > 0) continue; // aplicada com sucesso
      const resultado = encontrarComissaoPorNomeServico(
        nome, tiposComComissao, comissaoPorTipoServicoId, os.dispositivo_marca,
      );
      if (resultado.ambiguo) {
        alertas.push({ nome, motivo: formatarMotivoComissao(nome, resultado) });
        continue;
      }
      const temPercentual = !!resultado.config && resultado.config.comissao_valor > 0;
      if (!temPercentual) continue; // sem % configurada = sem comissão, intencional
      const item = servicosRealizados.find((it) => it?.nome === nome);
      if (
        comissaoCalculo === "lucro"
        && resultado.config?.comissao_tipo === "porcentagem"
        && item
        && !custoConfirmadoDoItem(item.peca_valor ?? item.custo, item.custo_confirmado)
      ) {
        alertas.push({
          nome,
          motivo: formatarMotivoComissao(nome, { ambiguo: false, custoNaoConfirmado: true }),
        });
      }
    }
    return alertas;
  }

  if (servicosRealizados.length === 0) return [];

  for (const item of servicosRealizados) {
    if (!item?.nome) continue;
    const resultado = encontrarComissaoPorNomeServico(
      item.nome, tiposComComissao, comissaoPorTipoServicoId, os.dispositivo_marca,
    );
    const temPercentual = !!resultado.config && resultado.config.comissao_valor > 0;

    // Custo não confirmado só é problema no modo "lucro" e quando o item tem
    // um percentual configurado (senão o motivo real já é "sem config").
    if (
      comissaoCalculo === "lucro"
      && temPercentual
      && resultado.config?.comissao_tipo === "porcentagem"
      && !custoConfirmadoDoItem(item.peca_valor ?? item.custo, item.custo_confirmado)
    ) {
      alertas.push({
        nome: item.nome,
        motivo: formatarMotivoComissao(item.nome, { ambiguo: false, custoNaoConfirmado: true }),
      });
      continue;
    }

    // "sem config" / "ambíguo": reavaliação de melhor esforço, só faz sentido
    // quando a comissão foi somada por múltiplos serviços do Técnico Principal.
    if (servicosRealizados.length < 2) continue;
    if (resultado.ambiguo) {
      alertas.push({ nome: item.nome, motivo: formatarMotivoComissao(item.nome, resultado) });
    } else if (!resultado.config) {
      alertas.push({ nome: item.nome, motivo: formatarMotivoComissao(item.nome, { ambiguo: false }) });
    }
  }
  return alertas;
}

/**
 * Ícone de alerta clicável (funciona em touch) ao lado de um valor de
 * comissão — ao clicar, mostra em um popover quais itens da OS ficaram
 * sem comissão configurada ou ambíguos, e por quê.
 */
function AlertaComissaoIndicador({ alertas }: { alertas: AlertaComissaoItem[] }) {
  if (alertas.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-center text-amber-500 hover:text-amber-600"
          title="Comissão precisa de revisão"
          onClick={(e) => e.stopPropagation()}
        >
          <AlertTriangle className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 text-sm" align="end">
        <p className="font-medium mb-2 flex items-center gap-1.5 text-amber-600">
          <AlertTriangle className="h-4 w-4" />
          Comissão pode estar incompleta
        </p>
        <ul className="space-y-2 text-muted-foreground">
          {alertas.map((a, idx) => (
            <li key={idx}>{a.motivo}</li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Largura (em px) a partir da qual o histórico vira tabela. Abaixo disso
 * cada OS vira um cartão. Medida no próprio quadro do histórico (não na
 * tela), porque o diálogo tem largura máxima e muda com o padding.
 */
const LARGURA_MIN_TABELA = 900;

/** Largura do elemento, acompanhada com ResizeObserver (ref de callback). */
function useLarguraElemento<T extends HTMLElement>() {
  const [largura, setLargura] = useState(0);
  const observadorRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: T | null) => {
    observadorRef.current?.disconnect();
    observadorRef.current = null;
    if (!el) return;
    setLargura(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(([entrada]) => {
      setLargura(entrada.borderBoxSize?.[0]?.inlineSize ?? entrada.target.getBoundingClientRect().width);
    });
    observador.observe(el);
    observadorRef.current = observador;
  }, []);
  useEffect(() => () => observadorRef.current?.disconnect(), []);
  return [ref, largura] as const;
}

/** Tudo o que uma linha do histórico mostra, calculado uma vez para tabela e cartão. */
interface LinhaHistoricoOS {
  os: OSFuncionario;
  porServico: boolean;
  cliente: string;
  dispositivo: string;
  /** null = sem tipo de serviço ("—"). */
  servicos: string[] | null;
  valor: number | null;
  comissao: number | null;
  alertas: AlertaComissaoItem[];
}

function montarLinhaHistoricoOS(
  os: OSFuncionario,
  tiposServico: Record<string, string>,
  comissoesTipoServico: Record<string, { tipo: string; valor: number }>,
  comissaoCalculo: "faturamento" | "lucro",
): LinhaHistoricoOS {
  const nomeTipo = resolverNomeTipoServico(os, tiposServico);
  const variosServicos = !!os.tecnicos_os
    && (os.tecnicos_os.length > 1 || (os.tecnico_principal === false && os.tecnicos_os.length > 0));
  const servicos = variosServicos
    ? os.tecnicos_os.map((t) => t.servico_nome_snapshot || t.descricao_servico || nomeTipo || "Serviço")
    : nomeTipo ? [nomeTipo] : null;
  return {
    os,
    porServico: os.tecnico_principal === false,
    cliente: os.cliente?.nome || "—",
    dispositivo: `${os.dispositivo_marca ?? ""} ${os.dispositivo_modelo ?? ""}`.trim() || "—",
    servicos,
    valor: os.tecnico_principal === false ? resolverValorOS(os) : os.total,
    comissao: resolverComissaoOS(os),
    alertas: avaliarAlertasComissaoOS(os, tiposServico, comissoesTipoServico, comissaoCalculo),
  };
}

function BadgePorServico() {
  return (
    <Badge
      variant="outline"
      className="px-1.5 py-0 text-[10px] font-normal leading-tight"
      title="Não é o Técnico Principal: ganha só pelo serviço ligado a ele"
    >
      por serviço
    </Badge>
  );
}

/** Quebra em até 2 linhas (até no meio de "aguardando_peca"); além disso, reticências. */
const CLASSE_TEXTO_2_LINHAS = "line-clamp-2 [overflow-wrap:anywhere]";

function BadgesServicos({ servicos }: { servicos: string[] | null }) {
  if (!servicos) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {servicos.map((nome, idx) => (
        <Badge key={idx} variant="outline" className="min-w-0 max-w-full rounded-md px-1.5 py-0 text-[11px] font-normal leading-tight" title={nome}>
          <span className={CLASSE_TEXTO_2_LINHAS}>{nome}</span>
        </Badge>
      ))}
    </div>
  );
}

function BadgeStatusOS({ status }: { status: string | null }) {
  return (
    <Badge variant="secondary" className="min-w-0 max-w-full rounded-md px-1.5 py-0 text-[11px] font-medium leading-tight" title={status || undefined}>
      <span className={CLASSE_TEXTO_2_LINHAS}>{status || "—"}</span>
    </Badge>
  );
}

function ComissaoLinhaOS({ linha }: { linha: LinhaHistoricoOS }) {
  return (
    <div className="flex min-w-0 items-center justify-end gap-1">
      {linha.comissao !== null
        ? <span className="truncate font-medium text-primary"><ValorMonetario valor={linha.comissao} /></span>
        : <span className="text-muted-foreground">—</span>}
      <span className="shrink-0 empty:hidden"><AlertaComissaoIndicador alertas={linha.alertas} /></span>
    </div>
  );
}

function BotaoDetalhesOS({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8 shrink-0"
      onClick={onClick}
      title="Ver serviços e comissões desta OS"
      aria-label="Ver serviços e comissões desta OS"
    >
      <Eye className="h-4 w-4" />
    </Button>
  );
}

const CLASSE_TH = "sticky top-0 z-10 truncate bg-background px-1.5 py-2 text-left text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]";
const CLASSE_TD = "overflow-hidden border-b px-1.5 py-1 align-middle";

/** Versão larga: tabela de largura fixa, sem rolagem lateral. */
function TabelaHistoricoOS({ linhas, onDetalhe }: { linhas: LinhaHistoricoOS[]; onDetalhe: (os: OSFuncionario) => void }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
      <colgroup>
        {/* Somam 100%. Pensadas para caber a partir de ~880px sem cortar data
            nem valores até R$ 999.999,99 (acima disso o valor ganha reticências). */}
        <col className="w-[9%]" />
        <col className="w-[9%]" />
        <col className="w-[20%]" />
        <col className="w-[18%]" />
        <col className="w-[11%]" />
        <col className="w-[12%]" />
        <col className="w-[14%]" />
        <col className="w-[7%]" />
      </colgroup>
      <thead>
        <tr>
          <th className={CLASSE_TH}>OS</th>
          <th className={CLASSE_TH}>Data</th>
          <th className={CLASSE_TH}>Cliente / Dispositivo</th>
          <th className={CLASSE_TH}>Tipo Serviço</th>
          <th className={CLASSE_TH}>Status</th>
          <th className={cn(CLASSE_TH, "text-right")}>Valor</th>
          <th className={cn(CLASSE_TH, "text-right")}>Comissão</th>
          <th className={cn(CLASSE_TH, "px-0.5 text-center")}>Detalhes</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((linha) => (
          <tr key={linha.os.id} className="hover:bg-muted/50">
            <td className={CLASSE_TD}>
              <div className="truncate font-medium" title={linha.os.numero_os}>{linha.os.numero_os}</div>
              {linha.porServico && <BadgePorServico />}
            </td>
            <td className={cn(CLASSE_TD, "text-xs")}>
              <div className="truncate">{formatDate(linha.os.created_at)}</div>
            </td>
            <td className={CLASSE_TD}>
              <div className="truncate" title={linha.cliente}>{linha.cliente}</div>
              <div className="truncate text-xs text-muted-foreground" title={linha.dispositivo}>{linha.dispositivo}</div>
            </td>
            <td className={CLASSE_TD}><BadgesServicos servicos={linha.servicos} /></td>
            <td className={CLASSE_TD}><BadgeStatusOS status={linha.os.status} /></td>
            <td className={cn(CLASSE_TD, "text-right text-[13px] tabular-nums")}>
              <div className="truncate"><ValorMonetario valor={linha.valor} /></div>
            </td>
            <td className={cn(CLASSE_TD, "text-[13px] tabular-nums")}><ComissaoLinhaOS linha={linha} /></td>
            <td className={cn(CLASSE_TD, "px-0 text-center")}>
              <BotaoDetalhesOS onClick={() => onDetalhe(linha.os)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Versão estreita: um cartão compacto por OS, com as mesmas informações da tabela. */
function CartoesHistoricoOS({ linhas, onDetalhe }: { linhas: LinhaHistoricoOS[]; onDetalhe: (os: OSFuncionario) => void }) {
  return (
    <ul className="divide-y">
      {linhas.map((linha) => (
        <li key={linha.os.id} className="space-y-1 px-3 py-2 text-sm">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-1">
              <span className="font-semibold [overflow-wrap:anywhere]">OS {linha.os.numero_os}</span>
              <span className="text-xs text-muted-foreground">{formatDate(linha.os.created_at)}</span>
              {linha.porServico && <BadgePorServico />}
            </div>
            <BotaoDetalhesOS onClick={() => onDetalhe(linha.os)} />
          </div>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <span className="font-medium">{linha.cliente}</span>
            <span className="text-xs text-muted-foreground"> · {linha.dispositivo}</span>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <BadgesServicos servicos={linha.servicos} />
            <BadgeStatusOS status={linha.os.status} />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0.5 tabular-nums">
            <span className="whitespace-nowrap">
              <span className="text-xs text-muted-foreground">Valor </span>
              <ValorMonetario valor={linha.valor} />
            </span>
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="text-xs text-muted-foreground">Comissão </span>
              <ComissaoLinhaOS linha={linha} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PerfilDesempenhoFuncionario({ funcionario, open, onOpenChange, mesReferencia }: PerfilDesempenhoFuncionarioProps) {
  const [dataInicio, setDataInicio] = useState<Date | undefined>(startOfMonth(mesReferencia ?? new Date()));
  const [dataFim, setDataFim] = useState<Date | undefined>(endOfMonth(mesReferencia ?? new Date()));
  const [statusFiltro, setStatusFiltro] = useState("todos");
  const [buscaNumeroOS, setBuscaNumeroOS] = useState("");
  const [osDetalhe, setOsDetalhe] = useState<OSFuncionario | null>(null);
  const { statusList } = useOSStatusConfig();
  const { t } = useTranslation("comum");

  // Ao abrir o dialog para um funcionário, sincroniza o período com o mês
  // selecionado no Dashboard de Equipe (em vez de sempre cair no mês atual).
  useEffect(() => {
    if (open && funcionario) {
      const ref = mesReferencia ?? new Date();
      setDataInicio(startOfMonth(ref));
      setDataFim(endOfMonth(ref));
      setStatusFiltro("todos");
      setBuscaNumeroOS("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, funcionario?.id]);

  // Usa o dia selecionado inteiro no filtro
  const dataInicioISO = dataInicio ? startOfDay(dataInicio).toISOString() : null;
  const dataFimISO = dataFim ? endOfDay(dataFim).toISOString() : null;

  const { data, isLoading } = useDesempenhoFuncionario(
    open && funcionario ? funcionario.id : null,
    dataInicioISO,
    dataFimISO,
  );

  const tiposServico = data?.tiposServico || {};
  const comissoesTipoServico = data?.comissoesTipoServico || {};
  const comissaoCalculo = data?.comissaoCalculo || "faturamento";

  const ordensFiltradas = useMemo(() => {
    let ordens = data?.ordens || [];
    if (statusFiltro !== "todos") {
      ordens = ordens.filter(o => {
        const s = (o.status || "").trim().toLowerCase();
        return s === statusFiltro.trim().toLowerCase();
      });
    }
    const termoBusca = buscaNumeroOS.trim().toLowerCase();
    if (termoBusca) {
      ordens = ordens.filter(o => (o.numero_os || "").toLowerCase().includes(termoBusca));
    }
    return ordens;
  }, [data?.ordens, statusFiltro, buscaNumeroOS]);

  // "Total de OS" no resumo conta apenas OS entregues, para bater com a
  // coluna "OS" da tabela de Desempenho por Funcionário (useComissoes),
  // que só soma OS comissionáveis. A tabela abaixo continua listando o
  // histórico completo (todos os status) quando nenhum filtro é aplicado.
  const ordensComissionaveis = useMemo(
    () => ordensFiltradas.filter(isOSComissionavel),
    [ordensFiltradas],
  );

  // Avulsos seguem os mesmos filtros: período (na consulta), status (só serviço
  // avulso tem) e a busca por número de OS, que nenhum avulso tem.
  const avulsos = useMemo((): AvulsoComComissao[] => {
    if (buscaNumeroOS.trim()) return [];
    const filtro = statusFiltro.trim().toLowerCase();
    return (data?.avulsos || []).filter((a) => filtro === "todos" || (a.status || "").trim().toLowerCase() === filtro);
  }, [data?.avulsos, statusFiltro, buscaNumeroOS]);
  const totalAvulsos = resumirAvulsos(avulsos);

  const totalOS = ordensComissionaveis.length;
  const totalValor = ordensComissionaveis.reduce((acc, o) => acc + resolverValorOS(o), 0) + totalAvulsos.valor;
  const totalComissao = ordensComissionaveis.reduce((acc, o) => {
    const c = resolverComissaoOS(o);
    return acc + (c || 0);
  }, 0) + totalAvulsos.comissao;

  const limparFiltro = () => {
    setDataInicio(undefined);
    setDataFim(undefined);
    setStatusFiltro("todos");
    setBuscaNumeroOS("");
  };

  // Paginação: os totais do resumo acima continuam sobre TODAS as
  // ordensFiltradas; só a lista é recortada.
  const [tamanhoPagina, setTamanhoPagina] = useState<TamanhoPagina>(20);
  const [paginaAtual, setPaginaAtual] = useState(1);
  const pagina = useMemo(
    () => paginarLista(ordensFiltradas, paginaAtual, tamanhoPagina),
    [ordensFiltradas, paginaAtual, tamanhoPagina],
  );
  // Só as OS da página visível (antes, a tabela calculava todas a cada render).
  const linhasPagina = pagina.itens.map((os) =>
    montarLinhaHistoricoOS(os, tiposServico, comissoesTipoServico, comissaoCalculo),
  );

  // Trocar filtro, busca, período, funcionário ou tamanho volta para a página 1.
  useEffect(() => {
    setPaginaAtual(1);
  }, [statusFiltro, buscaNumeroOS, dataInicioISO, dataFimISO, funcionario?.id, open, tamanhoPagina]);

  const [refQuadroHistorico, larguraHistorico] = useLarguraElemento<HTMLElement>();
  const usarTabela = larguraHistorico >= LARGURA_MIN_TABELA;
  const listaRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    listaRef.current?.scrollTo({ top: 0 });
  }, [pagina.pagina, tamanhoPagina, ordensFiltradas]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* A janela não rola inteira: o topo fica parado e só a lista rola por
          dentro. overflow-y-auto fica só como rede de segurança para telas
          muito baixas (a lista tem altura mínima). */}
      <DialogContent className="flex max-w-[95vw] sm:max-w-[95vw] flex-col gap-3 overflow-x-hidden overflow-y-auto sm:h-[92vh] sm:max-h-[92vh] xl:max-w-6xl 2xl:max-w-7xl">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Perfil de Desempenho
          </DialogTitle>
        </DialogHeader>

        {!funcionario ? null : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            {/* Topo fixo: dados, filtros e resumo */}
            <div className="shrink-0 space-y-3">
              {/* Dados básicos */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2 text-sm">
                <span><span className="font-medium max-sm:sr-only">Nome:</span> <span className="break-all max-sm:font-medium">{funcionario.nome}</span></span>
                <span><span className="font-medium max-sm:sr-only">E-mail:</span> <span className="break-all max-sm:text-muted-foreground">{funcionario.email}</span></span>
                {funcionario.cargo && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-medium max-sm:sr-only">Cargo:</span>
                    {funcionario.cargo.split(",").map(c => (
                      <Badge key={c.trim()} variant="outline" className="text-xs">{c.trim()}</Badge>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-1">
                  <span className="font-medium max-sm:sr-only">Status:</span>
                  <Badge variant={funcionario.ativo ? "default" : "secondary"}>
                    {funcionario.ativo ? "Ativo" : "Inativo"}
                  </Badge>
                </div>
              </div>

              {/* Filtro de data */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-muted-foreground"><span className="max-sm:hidden">Filtrar por período:</span><span className="sm:hidden">Período:</span></span>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className={cn("justify-start text-left font-normal min-w-[132px] max-sm:min-w-0 max-sm:px-2", !dataInicio && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4 max-sm:hidden" />
                      {dataInicio ? format(dataInicio, "dd/MM/yyyy") : "Data início"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={dataInicio} onSelect={setDataInicio} initialFocus locale={ptBR} className={cn("p-3 pointer-events-auto")} />
                  </PopoverContent>
                </Popover>
                <span className="text-sm text-muted-foreground">até</span>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className={cn("justify-start text-left font-normal min-w-[132px] max-sm:min-w-0 max-sm:px-2", !dataFim && "text-muted-foreground")}>
                      <CalendarIcon className="mr-2 h-4 w-4 max-sm:hidden" />
                      {dataFim ? format(dataFim, "dd/MM/yyyy") : "Data fim"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar mode="single" selected={dataFim} onSelect={setDataFim} initialFocus locale={ptBR} className={cn("p-3 pointer-events-auto")} />
                  </PopoverContent>
                </Popover>
                <div className="w-[180px]">
                  <Select value={statusFiltro} onValueChange={setStatusFiltro}>
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="Filtrar por status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos os Status</SelectItem>
                      {statusList.filter(s => s.ativo).map((status) => (
                        <SelectItem key={status.slug} value={status.slug}>
                          <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: status.cor }} />
                            {status.nome}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {(dataInicio || dataFim || statusFiltro !== "todos" || buscaNumeroOS) && (
                  <Button variant="ghost" size="sm" onClick={limparFiltro}>Limpar</Button>
                )}
              </div>

              {/* Resumo (mesmos valores dos antigos cartões, numa faixa; 3 colunas no celular) */}
              <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.1fr)_minmax(0,1.1fr)] gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm sm:flex sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1.5">
                <div className="flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5" title="Comissionáveis no período">
                  <span className="flex items-center gap-1.5 text-muted-foreground max-sm:text-xs">
                    <ClipboardList className="h-4 w-4 shrink-0 max-sm:hidden" />
                    OS Entregues
                  </span>
                  <span className="text-base font-bold">{isLoading ? "..." : totalOS}</span>
                  <span className="text-xs text-muted-foreground max-sm:text-[11px] max-sm:leading-tight">
                    <span className="max-sm:hidden">(comissionáveis no período)</span>
                    <span className="sm:hidden">comissionáveis no período</span>
                  </span>
                </div>
                <div className="flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5">
                  <span className="flex items-center gap-1.5 text-muted-foreground max-sm:text-xs">
                    <Wrench className="h-4 w-4 shrink-0 max-sm:hidden" />
                    Valor Total
                  </span>
                  <span className="font-bold tabular-nums [overflow-wrap:anywhere] max-sm:text-[13px] sm:text-base">
                    {isLoading ? "..." : <ValorMonetario valor={totalValor} />}
                  </span>
                </div>
                <div className="flex min-w-0 flex-col sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5">
                  <span className="flex items-center gap-1.5 text-muted-foreground max-sm:text-xs">
                    <Wrench className="h-4 w-4 shrink-0 max-sm:hidden" />
                    Comissão Total
                  </span>
                  <span className="font-bold tabular-nums text-primary [overflow-wrap:anywhere] max-sm:text-[13px] sm:text-base">
                    {isLoading ? "..." : <ValorMonetario valor={totalComissao} />}
                  </span>
                </div>
                {!isLoading && totalAvulsos.quantidade > 0 && (
                  <p className="text-xs text-muted-foreground max-sm:col-span-3">
                    {t("avulsos.incluidos", { count: totalAvulsos.quantidade, comissao: formatCurrency(totalAvulsos.comissao) })}
                  </p>
                )}
              </div>
            </div>

            {/* Histórico de OS: só esta parte rola, por dentro */}
            <section ref={refQuadroHistorico} className="flex min-h-[300px] min-w-0 flex-1 flex-col rounded-md border">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b px-3 py-1.5">
                <h3 className="text-sm font-semibold sm:text-base">Histórico de Ordens de Serviço</h3>
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={buscaNumeroOS}
                    onChange={(e) => setBuscaNumeroOS(e.target.value)}
                    placeholder="Buscar por número da OS..."
                    className="pl-8 h-8"
                  />
                </div>
              </div>

              <div
                ref={listaRef}
                data-lista-historico-os=""
                className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
              >
                {!isLoading && <ListaAvulsosPerfil avulsos={avulsos} />}
                {isLoading ? (
                  <div className="space-y-3 p-3">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : ordensFiltradas.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    {buscaNumeroOS.trim()
                      ? "Nenhuma OS encontrada com esse número."
                      : "Nenhuma ordem de serviço encontrada para o período selecionado."}
                  </p>
                ) : usarTabela ? (
                  <TabelaHistoricoOS linhas={linhasPagina} onDetalhe={setOsDetalhe} />
                ) : (
                  <CartoesHistoricoOS linhas={linhasPagina} onDetalhe={setOsDetalhe} />
                )}
              </div>

              {!isLoading && ordensFiltradas.length > 0 && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t px-3 py-1.5 text-sm max-sm:px-2 max-sm:text-xs">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-muted-foreground">Mostrar:</span>
                    {TAMANHOS_PAGINA.map((t) => (
                      <Button
                        key={String(t)}
                        type="button"
                        variant={t === tamanhoPagina ? "secondary" : "ghost"}
                        size="sm"
                        className="h-8 px-2.5 max-sm:h-7 max-sm:px-2 max-sm:text-xs"
                        aria-pressed={t === tamanhoPagina}
                        onClick={() => setTamanhoPagina(t)}
                      >
                        {t === "todas" ? "Todas" : t}
                      </Button>
                    ))}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {pagina.inicio}–{pagina.fim} de {pagina.totalItens}
                    </span>
                  </div>
                  {pagina.totalPaginas > 1 && (
                    <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:justify-between">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2 max-sm:h-7 max-sm:text-xs"
                        disabled={pagina.pagina <= 1}
                        onClick={() => setPaginaAtual(pagina.pagina - 1)}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        Anterior
                      </Button>
                      <span className="whitespace-nowrap text-muted-foreground">
                        página {pagina.pagina} de {pagina.totalPaginas}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2 max-sm:h-7 max-sm:text-xs"
                        disabled={pagina.pagina >= pagina.totalPaginas}
                        onClick={() => setPaginaAtual(pagina.pagina + 1)}
                      >
                        Próxima
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </DialogContent>

      {/* Detalhe de serviços e comissões de uma OS específica */}
      <Dialog open={!!osDetalhe} onOpenChange={(v) => !v && setOsDetalhe(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ClipboardList className="h-5 w-5" />
              OS {osDetalhe?.numero_os}
            </DialogTitle>
          </DialogHeader>
          {osDetalhe && (() => {
            const nomeTipo = resolverNomeTipoServico(osDetalhe, tiposServico);
            const linhas = osDetalhe.tecnicos_os && osDetalhe.tecnicos_os.length > 0
              ? osDetalhe.tecnicos_os.map((t, idx) => ({
                  key: idx,
                  descricao: t.servico_nome_snapshot || t.descricao_servico || nomeTipo || "Serviço",
                  valorServico: t.preco_servico_snapshot,
                  comissao: t.comissao_calculada_snapshot,
                }))
              : [{
                  key: 0,
                  descricao: nomeTipo || "Serviço",
                  valorServico: osDetalhe.total,
                  comissao: resolverComissaoOS(osDetalhe),
                }];
            const totalComissaoOS = linhas.reduce((acc, l) => acc + (l.comissao || 0), 0);
            const alertasComissaoOS = avaliarAlertasComissaoOS(osDetalhe, tiposServico, comissoesTipoServico, comissaoCalculo);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <p><span className="font-medium">Cliente:</span> {osDetalhe.cliente?.nome || "—"}</p>
                  <p><span className="font-medium">Data:</span> {formatDate(osDetalhe.created_at)}</p>
                  <p><span className="font-medium">Dispositivo:</span> {osDetalhe.dispositivo_marca} {osDetalhe.dispositivo_modelo}</p>
                  <p>
                    <span className="font-medium">Status:</span>{" "}
                    <Badge variant="secondary" className="text-xs">{osDetalhe.status || "—"}</Badge>
                  </p>
                  <p><span className="font-medium">Valor Total da OS:</span> <ValorMonetario valor={osDetalhe.total} /></p>
                </div>

                <div className="rounded-md border overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Serviço Realizado</TableHead>
                        <TableHead className="text-right">Valor do Serviço</TableHead>
                        <TableHead className="text-right">Comissão</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {linhas.map((l) => (
                        <TableRow key={l.key}>
                          <TableCell>{l.descricao}</TableCell>
                          <TableCell className="text-right text-muted-foreground">
                            {l.valorServico != null
                              ? <ValorMonetario valor={l.valorServico} />
                              : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            {l.comissao !== null
                              ? <span className="font-medium text-primary"><ValorMonetario valor={l.comissao} /></span>
                              : <span className="text-muted-foreground">—</span>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {alertasComissaoOS.length > 0 && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-800 dark:text-amber-300">
                    <p className="font-medium flex items-center gap-1.5 mb-1.5">
                      <AlertTriangle className="h-4 w-4" />
                      Comissão desta OS pode estar incompleta
                    </p>
                    <ul className="space-y-1 list-disc pl-5">
                      {alertasComissaoOS.map((a, idx) => (
                        <li key={idx}>{a.motivo}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex justify-end">
                  <div className="text-sm flex items-center gap-1.5">
                    <span className="font-medium">Comissão Total da OS: </span>
                    <span className="font-bold text-primary"><ValorMonetario valor={totalComissaoOS} /></span>
                    <AlertaComissaoIndicador alertas={alertasComissaoOS} />
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
