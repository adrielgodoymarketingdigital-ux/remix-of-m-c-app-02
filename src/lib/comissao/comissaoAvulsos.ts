import {
  type ComissaoCalculo,
  type ComissaoConfig,
  type TipoServicoResumo,
  calcularComissaoDoItem,
  encontrarComissaoPorNomeServico,
} from "../ordemServico/comissaoPorTipoServico.ts";
import { type ConfigComissaoGeral, calcularComissaoSistemaA } from "./sistemaA.ts";

/**
 * Comissão de venda avulsa e serviço avulso: a MESMA regra que o funcionário já
 * tem, sem configuração própria.
 *
 *  - Venda avulsa = venda comum (não é dispositivo): comissão geral dele, na
 *    parte de vendas, sobre o valor cobrado; valor fixo conta 1 por venda.
 *  - Serviço avulso:
 *      · sem "Comissão por Tipo de Serviço" → comissão geral dele, na parte de
 *        OS, sobre o preço; valor fixo conta 1 por serviço;
 *      · com ela → o tipo é achado pelo nome do serviço, igual a um serviço
 *        digitado à mão na OS. Nome sem tipo, ou ambíguo = R$ 0,00.
 *    "Sobre lucro" usa preço − custo digitado no serviço avulso (0 se vazio).
 *
 * Só entra quem tem funcionario_id. Venda apagada (deleted_at) e serviço
 * cancelado ou estornado ficam de fora.
 */

export type OrigemAvulso = "venda" | "servico";

export interface VendaAvulsaBruta {
  id: string;
  user_id?: string;
  funcionario_id: string | null;
  descricao: string;
  valor: number | null;
  created_at: string;
  deleted_at?: string | null;
}

export interface ServicoAvulsoBruto {
  id: string;
  user_id?: string;
  funcionario_id: string | null;
  nome: string;
  custo: number | null;
  preco: number | null;
  status: string | null;
  created_at: string;
}

export interface AvulsosBrutos {
  vendas: VendaAvulsaBruta[];
  servicos: ServicoAvulsoBruto[];
  /** Tipos de serviço da loja (id → nome); só importa com serviço avulso. */
  tiposServico: TipoServicoResumo[];
}

export type ConfigTipoFuncionario = ComissaoConfig & { funcionario_id: string };

export type FuncionarioComissao = ConfigComissaoGeral & { id: string; comissao_calculo?: ComissaoCalculo };

export interface AvulsoComComissao {
  id: string;
  origem: OrigemAvulso;
  descricao: string;
  valor: number;
  comissao: number;
  status: string | null;
  created_at: string;
  /**
   * Só em serviço avulso de quem tem Comissão por Tipo de Serviço: o nome não
   * achou um tipo ("sem_tipo") ou achou mais de um ("ambiguo") → R$ 0,00.
   */
  aviso: "sem_tipo" | "ambiguo" | null;
}

export interface ResumoAvulsos {
  quantidade: number;
  valor: number;
  comissao: number;
}

const STATUS_SEM_COMISSAO = new Set(["cancelado", "cancelada", "estornado", "estornada"]);

export function servicoAvulsoContaComissao(status: string | null | undefined): boolean {
  return !STATUS_SEM_COMISSAO.has((status || "").trim().toLowerCase());
}

export function comissaoDaVendaAvulsa(f: ConfigComissaoGeral, valor: number): number {
  return calcularComissaoSistemaA(f, valor, 0, 0, 1, 0).parteVendas;
}

export function comissaoDoServicoAvulso(
  f: FuncionarioComissao,
  servico: { nome: string; preco: number; custo: number },
  configs: ComissaoConfig[],
  tiposServico: TipoServicoResumo[],
): { comissao: number; aviso: AvulsoComComissao["aviso"] } {
  if (configs.length === 0) {
    return { comissao: calcularComissaoSistemaA(f, 0, 0, servico.preco, 0, 1).parteOS, aviso: null };
  }
  const porTipo = new Map(configs.map((c) => [c.tipo_servico_id, c]));
  const r = encontrarComissaoPorNomeServico(servico.nome, tiposServico.filter((t) => porTipo.has(t.id)), porTipo);
  if (!r.config) return { comissao: 0, aviso: r.ambiguo ? "ambiguo" : "sem_tipo" };
  // Avulso não tem a pergunta "custo R$ 0,00 está correto?" da OS: custo vazio vale 0.
  const item = { preco: servico.preco, custo: servico.custo, custoConfirmado: true };
  return {
    comissao: calcularComissaoDoItem(item, r.config, f.comissao_calculo === "lucro" ? "lucro" : "faturamento").valor,
    aviso: null,
  };
}

/** Avulsos que contam para o funcionário, do mais recente para o mais antigo. */
export function calcularAvulsosDoFuncionario(
  f: FuncionarioComissao,
  avulsos: AvulsosBrutos,
  configsTipo: ConfigTipoFuncionario[],
  noPeriodo: (criadoEm: string) => boolean = () => true,
): AvulsoComComissao[] {
  const configs = configsTipo.filter((c) => c.funcionario_id === f.id);
  const itens: AvulsoComComissao[] = [];
  for (const v of avulsos.vendas) {
    if (v.funcionario_id !== f.id || v.deleted_at || !noPeriodo(v.created_at)) continue;
    const valor = Number(v.valor) || 0;
    itens.push({
      id: v.id, origem: "venda", descricao: v.descricao, valor, comissao: comissaoDaVendaAvulsa(f, valor),
      status: null, created_at: v.created_at, aviso: null,
    });
  }
  for (const s of avulsos.servicos) {
    if (s.funcionario_id !== f.id || !servicoAvulsoContaComissao(s.status) || !noPeriodo(s.created_at)) continue;
    const valor = Number(s.preco) || 0;
    const r = comissaoDoServicoAvulso(f, { nome: s.nome, preco: valor, custo: Number(s.custo) || 0 }, configs, avulsos.tiposServico);
    itens.push({
      id: s.id, origem: "servico", descricao: s.nome, valor, comissao: r.comissao,
      status: s.status, created_at: s.created_at, aviso: r.aviso,
    });
  }
  return itens.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function resumirAvulsos(itens: AvulsoComComissao[], origem?: OrigemAvulso): ResumoAvulsos {
  const r: ResumoAvulsos = { quantidade: 0, valor: 0, comissao: 0 };
  for (const i of itens) {
    if (origem && i.origem !== origem) continue;
    r.quantidade += 1;
    r.valor += i.valor;
    r.comissao += i.comissao;
  }
  return r;
}
