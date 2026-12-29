import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Funcionario, ComissaoTipo, ComissaoEscopo, ComissaoCargo } from "@/types/funcionario";
import { startOfMonth, endOfMonth, subMonths, format } from "date-fns";
import {
  type LinhaBaseSistemaA,
  type LinhaTecnicoComissao,
  type ServicoRealizadoBase,
  baseSistemaADaOS,
  comissaoOsDaParticipacao,
  participacoesDoFuncionario,
} from "@/lib/comissao/comissaoOsDoSnapshot";
import { type DetalheComissao, calcularComissaoSistemaA } from "@/lib/comissao/sistemaA";
import { type ResumoAvulsos, calcularAvulsosDoFuncionario, resumirAvulsos } from "@/lib/comissao/comissaoAvulsos";
import { buscarAvulsosDoPeriodo } from "@/lib/comissao/consultaAvulsos";

export interface ComissaoFuncionario {
  funcionarioId: string;
  nome: string;
  cargo: string | null;
  comissaoTipo: ComissaoTipo | null;
  comissaoValor: number;
  comissaoEscopo: ComissaoEscopo | null;
  comissoesPorCargo: Record<string, ComissaoCargo> | null;
  totalVendasProdutos: number;
  totalVendasDispositivos: number;
  totalVendas: number;
  totalServicos: number;
  quantidadeVendas: number;
  quantidadeOS: number;
  comissaoCalculada: number;
  /** true quando a parte de OS veio do snapshot do Sistema B (tem "Comissão por Tipo de Serviço") */
  comissaoOSViaSnapshot: boolean;
  detalhePorCargo: { cargo: string; comissao: number; base: number }[];
  /** Vendas avulsas dele no mês (já somadas em totalVendas e quantidadeVendas). */
  vendasAvulsas: ResumoAvulsos;
  /** Serviços avulsos dele no mês (já somados em totalServicos; não contam como OS). */
  servicosAvulsos: ResumoAvulsos;
}

const ESCOPOS_DE_OS = new Set(["servicos_os", "tudo"]);

// --- shape mínimo das linhas que buscamos ---
interface OSRow {
  id: string;
  funcionario_id: string | null;
  status: string | null;
  total: number | null;
  created_at: string | null;
  data_saida: string | null;
  comissao_calculada_snapshot: number | null;
  /** avarias->servicos_realizados (só para achar o serviço de cada técnico). */
  servicos_realizados?: ServicoRealizadoBase[] | null;
}
type OSTecnicoRow = LinhaTecnicoComissao & LinhaBaseSistemaA;
interface VendaRow {
  funcionario_id: string | null;
  total: number | null;
  tipo: string | null;
  data?: string | null;
}

// `: string` de propósito: com o caminho json (avarias->…) o tipo literal do
// select estoura o TypeScript (TS2589); o resultado é convertido para OSRow.
const OS_SELECT: string = "id, funcionario_id, status, total, created_at, data_saida, comissao_calculada_snapshot, servicos_realizados:avarias->servicos_realizados";

function campoDataDe(f: Funcionario): "data_saida" | "created_at" {
  return f.base_comissao === "entrega" ? "data_saida" : "created_at";
}

/**
 * Comissão de OS de um funcionário num intervalo:
 *  - tem config de Tipo de Serviço → soma os snapshots (Sistema B), EXATAMENTE
 *    como o Perfil de Desempenho (useDesempenhoFuncionario + resolverComissaoOS),
 *    nas OS em que ele participa (participacoesDoFuncionario):
 *      · Técnico Principal → como sempre (linhas dele em os_tecnicos, senão o
 *        snapshot da OS);
 *      · só em "Técnicos por Serviço" → só as linhas DELE ligadas a um
 *        serviço (regra "a": ganha só pelo serviço dele; o snapshot da OS é
 *        do principal e nunca entra aqui).
 *    Cada OS entra uma vez por funcionário.
 *  - não tem                       → usa a parteOS do Sistema A (escopo/cargo).
 */
function comissaoOSNoPeriodo(
  temConfig: boolean,
  parteOSSistemaA: number,
  participacoes: ReturnType<typeof participacoesDoFuncionario<OSRow, OSTecnicoRow>>,
): number {
  if (!temConfig) return parteOSSistemaA;

  let total = 0;
  for (const { os, participacao } of participacoes) {
    total += comissaoOsDaParticipacao(os, participacao) || 0;
  }
  return total;
}

/** Linhas de os_tecnicos por OS (de TODOS os técnicos da OS). */
function indexarOsTecnicosPorOS(osTecnicos: OSTecnicoRow[]): Map<string, OSTecnicoRow[]> {
  const porOS = new Map<string, OSTecnicoRow[]>();
  osTecnicos.forEach((t) => {
    if (!porOS.has(t.os_id)) porOS.set(t.os_id, []);
    porOS.get(t.os_id)!.push(t);
  });
  return porOS;
}

/**
 * Sistema A (F0d/F0e/F0f): base de OS do principal sem os serviços ligados a
 * outros técnicos com comissão configurada (baseSistemaADaOS), mesmo quando
 * ele tem linha própria — valor para o percentual e quantidade de OS para o
 * valor fixo. Sem técnicos por serviço = Σ os.total e nº de OS, como antes.
 */
function baseOSSistemaA(osPrincipal: OSRow[], linhasPorOS: Map<string, OSTecnicoRow[]>): { valor: number; quantidade: number } {
  let valor = 0;
  let quantidade = 0;
  for (const o of osPrincipal) {
    const b = baseSistemaADaOS(o, linhasPorOS.get(o.id) || [], o.servicos_realizados);
    valor += b.valor;
    if (b.conta) quantidade += 1;
  }
  return { valor, quantidade };
}

function indexarOsTecnicos(osTecnicos: OSTecnicoRow[]): Map<string, OSTecnicoRow[]> {
  const tecnicosPorFuncOS = new Map<string, OSTecnicoRow[]>();
  osTecnicos.forEach((t) => {
    const k = `${t.funcionario_id}:${t.os_id}`;
    if (!tecnicosPorFuncOS.has(k)) tecnicosPorFuncOS.set(k, []);
    tecnicosPorFuncOS.get(k)!.push(t);
  });
  return tecnicosPorFuncOS;
}

function ajustarDetalhePorCargo(detalhes: DetalheComissao[], temConfig: boolean, comissaoOS: number): { cargo: string; comissao: number; base: number }[] {
  const strip = ({ cargo, comissao, base }: DetalheComissao) => ({ cargo, comissao, base });
  if (!temConfig) return detalhes.map(strip);
  // Com config: a parte de OS vem do snapshot; troca as linhas de escopo de OS
  // por uma única linha "Comissão por Tipo de Serviço".
  const semOS = detalhes.filter((d) => !ESCOPOS_DE_OS.has(String(d.escopo))).map(strip);
  if (comissaoOS > 0.005) semOS.push({ cargo: "Comissão por Tipo de Serviço", comissao: comissaoOS, base: 0 });
  return semOS;
}

// ===========================================================================
export function useComissoes(funcionarios: Funcionario[], mes?: Date) {
  const mesRef = mes || new Date();
  const inicioDate = startOfMonth(mesRef);
  const fimDate = endOfMonth(mesRef);
  const inicio = inicioDate.toISOString();
  const fim = fimDate.toISOString();

  const funcionarioIds = funcionarios.map((f) => f.id);

  const { data, isLoading } = useQuery({
    queryKey: ["comissoes", funcionarioIds, inicio, fim],
    queryFn: async () => {
      if (!funcionarioIds.length) return { atual: [], totalComissoes: 0, totalVendido: 0 };

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return { atual: [], totalComissoes: 0, totalVendido: 0 };

      const { data: vendasMes } = await supabase
        .from("vendas")
        .select("funcionario_id, total, quantidade, tipo")
        .eq("user_id", user.id)
        .in("funcionario_id", funcionarioIds)
        .gte("data", inicio)
        .lte("data", fim)
        .eq("cancelada", false)
        .is("deleted_at", null)
        // Exclui registros auxiliares de pagamento duplo (não representam vendas reais)
        .or("observacoes.is.null,observacoes.neq.pagamento_duplo_secundario");

      // OS entregues do período — uma busca por data de criação, outra por
      // data de saída; a base de data certa é aplicada por funcionário em JS.
      const [osPorCriacao, osPorEntrega] = await Promise.all([
        supabase.from("ordens_servico").select(OS_SELECT)
          .eq("user_id", user.id).is("deleted_at", null).eq("is_teste", false)
          .eq("status", "entregue").gte("created_at", inicio).lte("created_at", fim)
          .then((r) => (r.data || []) as unknown as OSRow[]),
        supabase.from("ordens_servico").select(OS_SELECT)
          .eq("user_id", user.id).is("deleted_at", null).eq("is_teste", false)
          .eq("status", "entregue").not("data_saida", "is", null)
          .gte("data_saida", inicio).lte("data_saida", fim)
          .then((r) => (r.data || []) as unknown as OSRow[]),
      ]);
      const osById0 = new Map<string, OSRow>();
      [...osPorCriacao, ...osPorEntrega].forEach((o) => osById0.set(o.id, o));
      const osTodas = [...osById0.values()];

      const osIds = osTodas.map((o) => o.id);
      const { data: osTecnicos } = osIds.length > 0
        // Todos os técnicos das OS (não só os da lista): o Sistema A do
        // principal desconta o serviço de qualquer outro técnico. "*" porque
        // servico_linha_id só existe depois da migration 20261025120000.
        ? await supabase.from("os_tecnicos")
            .select("*")
            .in("os_id", osIds)
        : { data: [] as OSTecnicoRow[] };

      const { data: cfgTipo } = await supabase
        .from("comissoes_tipo_servico")
        .select("funcionario_id, tipo_servico_id, comissao_tipo, comissao_valor")
        .in("funcionario_id", funcionarioIds);
      const funcIdsComConfig = new Set((cfgTipo || []).map((c: { funcionario_id: string }) => c.funcionario_id));

      const avulsos = await buscarAvulsosDoPeriodo(user.id, funcionarioIds, inicio, fim);

      const tecnicosPorFuncOS = indexarOsTecnicos((osTecnicos || []) as OSTecnicoRow[]);
      const linhasPorOS = indexarOsTecnicosPorOS((osTecnicos || []) as OSTecnicoRow[]);

      const atual = funcionarios.map((f) => {
        const vendasFunc = (vendasMes || []).filter((v: VendaRow) => v.funcionario_id === f.id);
        const totalVendasProdutos = vendasFunc
          .filter((v: VendaRow) => v.tipo === "produto" || v.tipo === "peca")
          .reduce((acc: number, v: VendaRow) => acc + Number(v.total), 0);
        const totalVendasDispositivos = vendasFunc
          .filter((v: VendaRow) => v.tipo === "dispositivo")
          .reduce((acc: number, v: VendaRow) => acc + Number(v.total), 0);
        const quantidadeVendas = vendasFunc.length;

        const campo = campoDataDe(f);
        const dentroMes = (o: OSRow) => {
          const raw = o[campo];
          if (!raw) return false;
          const d = new Date(raw);
          return d >= inicioDate && d <= fimDate;
        };
        const osDoMes = osTodas.filter(dentroMes);
        const osPrincipal = osDoMes.filter((o) => o.funcionario_id === f.id);
        // Valor de OS e Sistema A continuam só com as OS em que ele é o principal
        // (somar a OS inteira para cada técnico dela contaria o valor em dobro).
        const totalServicos = osPrincipal.reduce((acc, o) => acc + Number(o.total || 0), 0);

        const temConfig = funcIdsComConfig.has(f.id);
        // Sistema A (sem Comissão por Tipo de Serviço): base sem os serviços de
        // outros técnicos. Com config, a parte de OS vem do snapshot (abaixo).
        const baseA = temConfig
          ? { valor: totalServicos, quantidade: osPrincipal.length }
          : baseOSSistemaA(osPrincipal, linhasPorOS);
        const sa = calcularComissaoSistemaA(
          f, totalVendasProdutos, totalVendasDispositivos, baseA.valor, quantidadeVendas, baseA.quantidade,
        );
        // Com config, a OS conta também onde ele é só técnico por serviço.
        const participacoes = temConfig ? participacoesDoFuncionario(f.id, osDoMes, tecnicosPorFuncOS) : [];
        const quantidadeOS = temConfig ? participacoes.length : osPrincipal.length;
        const comissaoOS = comissaoOSNoPeriodo(temConfig, sa.parteOS, participacoes);
        // Avulsos com funcionário: mesma regra dele (venda / serviço), somados à
        // parte. Sem avulso tudo abaixo soma zero e o resultado é o de sempre.
        const itensAvulsos = calcularAvulsosDoFuncionario(f, avulsos, cfgTipo || []);
        const vendasAvulsas = resumirAvulsos(itensAvulsos, "venda");
        const servicosAvulsos = resumirAvulsos(itensAvulsos, "servico");
        const comissaoCalculada = sa.parteVendas + comissaoOS + vendasAvulsas.comissao + servicosAvulsos.comissao;

        return {
          funcionarioId: f.id,
          nome: f.nome,
          cargo: f.cargo,
          comissaoTipo: f.comissao_tipo,
          comissaoValor: f.comissao_valor,
          comissaoEscopo: f.comissao_escopo,
          comissoesPorCargo: f.comissoes_por_cargo,
          totalVendasProdutos,
          totalVendasDispositivos,
          totalVendas: totalVendasProdutos + totalVendasDispositivos + vendasAvulsas.valor,
          totalServicos: totalServicos + servicosAvulsos.valor,
          quantidadeVendas: quantidadeVendas + vendasAvulsas.quantidade,
          quantidadeOS,
          comissaoCalculada,
          comissaoOSViaSnapshot: temConfig,
          detalhePorCargo: ajustarDetalhePorCargo(sa.detalhes, temConfig, comissaoOS),
          vendasAvulsas,
          servicosAvulsos,
        } as ComissaoFuncionario;
      });

      return {
        atual,
        totalComissoes: atual.reduce((acc, c) => acc + c.comissaoCalculada, 0),
        totalVendido: atual.reduce((acc, c) => acc + c.totalVendas + c.totalServicos, 0),
      };
    },
    enabled: funcionarioIds.length > 0,
  });

  return {
    comissoes: data?.atual || [],
    totalComissoes: data?.totalComissoes || 0,
    totalVendido: data?.totalVendido || 0,
    carregando: isLoading,
  };
}

export interface PontoSerieMensalComissoes {
  mes: string; // yyyy-MM
  totalVendido: number;
  totalComissoes: number;
}

/**
 * Série mensal (últimos `meses` meses, incluindo o mês de referência) de
 * Total Vendido e Comissões a Pagar da equipe — para sparkline e variação
 * percentual na aba Desempenho. Busca o período inteiro numa query só e
 * agrega em memória por mês, reaproveitando a MESMA regra de comissão de
 * useComissoes (Sistema B por snapshot para quem tem config; Sistema A para o
 * resto).
 */
export function useComissoesSerieMensal(funcionarios: Funcionario[], mesRef: Date, meses: number = 6) {
  const funcionarioIds = funcionarios.map((f) => f.id);
  const inicioSerieDate = startOfMonth(subMonths(mesRef, meses - 1));
  const fimSerieDate = endOfMonth(mesRef);
  const inicioSerie = inicioSerieDate.toISOString();
  const fimSerie = fimSerieDate.toISOString();

  const { data, isLoading } = useQuery({
    queryKey: ["comissoes-serie-mensal", funcionarioIds, inicioSerie, fimSerie],
    queryFn: async (): Promise<PontoSerieMensalComissoes[]> => {
      if (!funcionarioIds.length) return [];

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return [];

      const { data: vendasPeriodo } = await supabase
        .from("vendas")
        .select("funcionario_id, total, quantidade, tipo, data")
        .eq("user_id", user.id)
        .in("funcionario_id", funcionarioIds)
        .gte("data", inicioSerie)
        .lte("data", fimSerie)
        .eq("cancelada", false)
        .is("deleted_at", null)
        .or("observacoes.is.null,observacoes.neq.pagamento_duplo_secundario");

      const [osPorCriacao, osPorEntrega] = await Promise.all([
        supabase.from("ordens_servico").select(OS_SELECT)
          .eq("user_id", user.id).is("deleted_at", null).eq("is_teste", false)
          .eq("status", "entregue").gte("created_at", inicioSerie).lte("created_at", fimSerie)
          .then((r) => (r.data || []) as unknown as OSRow[]),
        supabase.from("ordens_servico").select(OS_SELECT)
          .eq("user_id", user.id).is("deleted_at", null).eq("is_teste", false)
          .eq("status", "entregue").not("data_saida", "is", null)
          .gte("data_saida", inicioSerie).lte("data_saida", fimSerie)
          .then((r) => (r.data || []) as unknown as OSRow[]),
      ]);
      const osById0 = new Map<string, OSRow>();
      [...osPorCriacao, ...osPorEntrega].forEach((o) => osById0.set(o.id, o));
      const osTodas = [...osById0.values()];

      const osIds = osTodas.map((o) => o.id);
      const { data: osTecnicos } = osIds.length > 0
        // Todos os técnicos das OS (não só os da lista): o Sistema A do
        // principal desconta o serviço de qualquer outro técnico. "*" porque
        // servico_linha_id só existe depois da migration 20261025120000.
        ? await supabase.from("os_tecnicos")
            .select("*")
            .in("os_id", osIds)
        : { data: [] as OSTecnicoRow[] };

      const { data: cfgTipo } = await supabase
        .from("comissoes_tipo_servico")
        .select("funcionario_id, tipo_servico_id, comissao_tipo, comissao_valor")
        .in("funcionario_id", funcionarioIds);
      const funcIdsComConfig = new Set((cfgTipo || []).map((c: { funcionario_id: string }) => c.funcionario_id));

      const avulsos = await buscarAvulsosDoPeriodo(user.id, funcionarioIds, inicioSerie, fimSerie);

      const tecnicosPorFuncOS = indexarOsTecnicos((osTecnicos || []) as OSTecnicoRow[]);
      const linhasPorOS = indexarOsTecnicosPorOS((osTecnicos || []) as OSTecnicoRow[]);

      const pontos: PontoSerieMensalComissoes[] = [];
      for (let i = meses - 1; i >= 0; i--) {
        const mesAtualRef = subMonths(mesRef, i);
        const inicioMes = startOfMonth(mesAtualRef);
        const fimMes = endOfMonth(mesAtualRef);

        const vendasMes = (vendasPeriodo || []).filter((v: VendaRow) => {
          if (!v.data) return false;
          const d = new Date(v.data);
          return d >= inicioMes && d <= fimMes;
        });

        let totalVendidoMes = 0;
        let totalComissoesMes = 0;

        funcionarios.forEach((f) => {
          const vendasFunc = vendasMes.filter((v: VendaRow) => v.funcionario_id === f.id);
          const totalVendasProdutos = vendasFunc
            .filter((v: VendaRow) => v.tipo === "produto" || v.tipo === "peca")
            .reduce((acc: number, v: VendaRow) => acc + Number(v.total), 0);
          const totalVendasDispositivos = vendasFunc
            .filter((v: VendaRow) => v.tipo === "dispositivo")
            .reduce((acc: number, v: VendaRow) => acc + Number(v.total), 0);
          const quantidadeVendas = vendasFunc.length;

          const campo = campoDataDe(f);
          const dentroMes = (o: OSRow) => {
            const raw = o[campo];
            if (!raw) return false;
            const d = new Date(raw);
            return d >= inicioMes && d <= fimMes;
          };
          const osDoMes = osTodas.filter(dentroMes);
          const osPrincipal = osDoMes.filter((o) => o.funcionario_id === f.id);
          // Valor de OS e Sistema A continuam só com as OS em que ele é o principal
          // (somar a OS inteira para cada técnico dela contaria o valor em dobro).
          const totalServicos = osPrincipal.reduce((acc, o) => acc + Number(o.total || 0), 0);

          const temConfig = funcIdsComConfig.has(f.id);
          // Sistema A (sem Comissão por Tipo de Serviço): base sem os serviços de
          // outros técnicos. Com config, a parte de OS vem do snapshot (abaixo).
          const baseA = temConfig
            ? { valor: totalServicos, quantidade: osPrincipal.length }
            : baseOSSistemaA(osPrincipal, linhasPorOS);
          const sa = calcularComissaoSistemaA(
            f, totalVendasProdutos, totalVendasDispositivos, baseA.valor, quantidadeVendas, baseA.quantidade,
          );
          // Com config, a comissão conta também onde ele é só técnico por serviço.
          const participacoes = temConfig ? participacoesDoFuncionario(f.id, osDoMes, tecnicosPorFuncOS) : [];
          const comissaoOS = comissaoOSNoPeriodo(temConfig, sa.parteOS, participacoes);

          const itensAvulsos = calcularAvulsosDoFuncionario(f, avulsos, cfgTipo || [], (criadoEm) => {
            const d = new Date(criadoEm);
            return d >= inicioMes && d <= fimMes;
          });
          const vendasAvulsas = resumirAvulsos(itensAvulsos, "venda");
          const servicosAvulsos = resumirAvulsos(itensAvulsos, "servico");

          totalVendidoMes += totalVendasProdutos + totalVendasDispositivos + totalServicos
            + vendasAvulsas.valor + servicosAvulsos.valor;
          totalComissoesMes += sa.parteVendas + comissaoOS + vendasAvulsas.comissao + servicosAvulsos.comissao;
        });

        pontos.push({
          mes: format(mesAtualRef, "yyyy-MM"),
          totalVendido: totalVendidoMes,
          totalComissoes: totalComissoesMes,
        });
      }

      return pontos;
    },
    enabled: funcionarioIds.length > 0,
  });

  return {
    serieMensal: data || [],
    carregando: isLoading,
  };
}
