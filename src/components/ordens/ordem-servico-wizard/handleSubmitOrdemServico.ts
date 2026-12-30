import { camposRetiradaParaGravar } from "@/lib/ordemServico/avisoRetirada";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import { OrdemServico } from "@/hooks/useOrdensServico";
import { AvariasOS } from "@/types/ordem-servico";
import { encryptSenhaDesbloqueio, encryptValue } from "@/lib/password-encryption";
import { formatCurrency, dataHoje } from "@/lib/formatters";
import { resolverIdentidadeOS } from "@/lib/ordemServico/resolverIdentidadeOS";
import { empresaIdHerdado } from "@/lib/multiempresas/resolverLojaGravacao";
import { criarOuAtualizarCliente } from "@/lib/ordemServico/criarOuAtualizarCliente";
import { ConfirmacaoClienteNecessaria, DecisaoAlteracaoCliente } from "@/lib/ordemServico/confirmacaoAlteracaoCliente";
import { gerarNumeroOSComRetry } from "@/lib/ordemServico/gerarNumeroOSComRetry";
import { criarContaAReceberOS } from "@/lib/ordemServico/criarContaAReceberOS";
import { lerContaDaOS, registrarParteAPrazoContaOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import {
  colunasSegundaFormaParaGravar,
  contasTaxaParaLancarOS,
  segundaFormaDoEstadoOS,
  taxasDoPagamentoDuploOS,
  validarEstadoPagamentoDuploOS,
} from "@/lib/ordemServico/pagamentoDuploTelaOS";
import { montarDadosPagamentoWizardOS } from "@/lib/ordemServico/dadosPagamentoOS";
import { montarContasTaxaCartaoOS, planejarRecebimentoEntregaOS } from "@/lib/ordemServico/pagamentoOS";
import { traduzirErroGravacaoSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import { baixarEstoqueNovaOS, sincronizarEstoqueEdicaoOS, ItemOSEstoque } from "@/lib/ordemServico/estoqueItensOS";
import { lucroLinhaServico, valorLinhaServico } from "@/lib/ordemServico/totaisPecasOS";
import { preservarDadosFiscaisItens } from "@/lib/ordemServico/dadosFiscaisItemOS";
import { ajustarCaixasFechadosOS } from "@/lib/caixa/ajustarCaixasFechadosOS";
import type { OrdemParaCaixa } from "@/lib/caixa/servicosCaixa";
import { TaxaCartao } from "@/hooks/useTaxasCartao";
import {
  CandidatoAmbiguo,
  ComissaoCalculo,
  TipoServicoResumo,
  calcularComissaoDoItem,
  resolverComissaoDoServico,
  formatarMotivoComissao,
} from "@/lib/ordemServico/comissaoPorTipoServico";
import { FormData, TecnicoOS } from "./tipos";
import {
  ComissaoFuncionarioTipoRow,
  entradaComissaoServico,
  montarLinhasTecnicosOS,
  servicosDeOutrosTecnicos,
  tecnicosParaGravar,
  temServicoDeOutroTecnico,
} from "@/lib/ordemServico/tecnicosPorServicoOS";
import { aplicarEscolhaFotosDoBanco } from "@/lib/acompanhamento/fotosAcompanhamento";
import {
  BUCKET_FOTOS_OS,
  ClienteGravacaoAdicionais,
  EntradaGravacaoAdicionais,
  ResultadoGravacaoAdicionais,
  executarGravacaoAdicionais,
  limparLigacoesOrfas,
  planejarGravacaoAdicionais,
  validarDispositivosAdicionais,
} from "@/lib/ordemServico/gravacaoDispositivosAdicionaisOS";
import {
  EntradaTecnicosAdicionais,
  avisoFalhaTecnicosAdicionais,
  planejarGravacaoTecnicosAdicionais,
} from "@/lib/ordemServico/tecnicosAdicionaisOS";

/** Banco real da gravação dos dispositivos adicionais (a lógica fica no módulo puro). */
const clienteAdicionaisSupabase: ClienteGravacaoAdicionais = {
  upsert: (linhas) =>
    supabase
      .from("os_dispositivos_adicionais")
      .upsert(linhas as unknown as TablesInsert<"os_dispositivos_adicionais">[], { onConflict: "id" }),
  remover: (osId, ids) =>
    supabase.from("os_dispositivos_adicionais").delete().eq("os_id", osId).in("id", ids),
  apagarFotos: (caminhos) => supabase.storage.from(BUCKET_FOTOS_OS).remove(caminhos),
};

interface SalvarOrdemServicoParams {
  formData: FormData;
  ordem: OrdemServico | null;
  tecnicoId: string | null;
  tecnicosOS: TecnicoOS[];
  tipoServicoId: string | null;
  clienteSelecionadoId: string | null;
  bandeiraSelecionada: string;
  taxasAtivas: TaxaCartao[];
  tiposServico: TipoServicoResumo[];
  funcionarioId: string | null;
  tecnicoObrigatorioOS: boolean;
  isProprietario: boolean;
  empresaAtivaCtx: string | null;
  temAcessoModulo: (modulo: string) => boolean;
  calcularTaxa: (
    taxa: TaxaCartao,
    formaPagamento: string,
    numeroParcelas?: number,
    valorTotal?: number
  ) => { percentual: number; valor: number };
  toast: (opts: { title: string; description?: string; variant?: "destructive" }) => void;
  trackOSCriada: (numeroOS: string, temCliente: boolean, temDispositivo: boolean) => void;
  dispararConfetti: (tipo: string) => void;
  dispatchEvent: (evento: string, payload: Record<string, unknown>) => void;
  navigate: (path: string) => void;
  onSuccess: () => void;
  onOpenChange: (open: boolean) => void;
  /**
   * true quando a OS está sendo criada pelo card "Primeiros Passos" do
   * Dashboard: entra com nao_conta_limite=true (fora da cota do plano) e
   * suprime o redirect automático para /financeiro pós-save.
   */
  primeiraOsOnboarding?: boolean;
  /**
   * Dispositivos adicionais da OS (os_dispositivos_adicionais). Ausente = a
   * gravação não toca na tabela nem nas ligações de serviço — é o caso de
   * todo mundo hoje (nenhuma tela envia ainda).
   */
  dispositivosAdicionais?: EntradaGravacaoAdicionais;
  /**
   * Técnicos adicionais (os_tecnicos_adicionais, pela função salvar_tecnicos_os).
   * Ausente = a gravação não chama a função nem toca na tabela (freio: só admin).
   */
  tecnicosAdicionais?: EntradaTecnicosAdicionais;
  /**
   * Resposta do diálogo "dados do cadastro do cliente" (ausente = ainda não
   * perguntou). Sem ela, se a gravação for alterar um cliente que tem outras OS,
   * salvarOrdemServico lança ConfirmacaoClienteNecessaria antes de gravar nada.
   */
  decisaoCliente?: DecisaoAlteracaoCliente;
}

/** Aviso dos adicionais para o toast; null quando não há o que avisar (sempre, sem a lista). */
export function avisoAdicionaisToast(
  r: ResultadoGravacaoAdicionais | null,
  entrada?: EntradaGravacaoAdicionais,
): string | null {
  if (r?.status === "falhou") return "⚠️ Os aparelhos adicionais NÃO foram gravados. Tente salvar de novo.";
  if (r?.status === "remocao_falhou") {
    const rotulos = r.idsNaoRemovidos
      .map((id) => entrada?.removidos.find((x) => x.id === id)?.rotulo)
      .filter((x): x is string => !!x);
    return rotulos.length > 0
      ? `⚠️ Não consegui remover o aparelho ${rotulos.join(", ")}. Abra a OS e tente de novo.`
      : `⚠️ Não foi possível remover ${r.idsNaoRemovidos.length} aparelho(s) adicional(is). Tente salvar de novo.`;
  }
  return null;
}

/**
 * "Gravar aparelhos de novo": grava SÓ os adicionais na OS que já foi salva
 * (osId), sem tocar na OS nem criar outra. Nunca rejeita.
 */
export async function gravarSomenteDispositivosAdicionais(params: {
  osId: string;
  entrada: EntradaGravacaoAdicionais;
  fotosDispositivo1: string[];
  isProprietario: boolean;
  empresaAtivaCtx: string | null;
}): Promise<ResultadoGravacaoAdicionais> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { status: "falhou", etapa: "upsert", mensagem: "Usuário não autenticado", tentativas: 0 };
    const { effectiveUserId } = await resolverIdentidadeOS(user.id, params.isProprietario, params.empresaAtivaCtx);
    const plano = planejarGravacaoAdicionais(params.entrada, {
      osId: params.osId,
      userId: effectiveUserId,
      fotosDispositivo1: params.fotosDispositivo1,
    });
    return await executarGravacaoAdicionais(clienteAdicionaisSupabase, plano);
  } catch (e) {
    return { status: "falhou", etapa: "upsert", mensagem: e instanceof Error ? e.message : String(e), tentativas: 0 };
  }
}

/** O que a tela recebe quando a OS foi salva (undefined = OS não salva, erro já avisado). */
export interface ResultadoSalvarOrdemServico {
  osId: string | null;
  numeroOS: string | null;
  /** null quando dispositivosAdicionais não foi enviado. "falhou" = OS salva, adicionais não. */
  adicionais: ResultadoGravacaoAdicionais | null;
  /** Ausente = nada a gravar (ou não enviado); true = gravado; false = OS salva, técnicos adicionais não. */
  tecnicosAdicionaisGravados?: boolean;
}

/**
 * Resultado de calcularComissaoPorServico:
 * - total: soma das comissões calculadas com sucesso.
 * - itensSemComissaoConfigurada: nomes de itens que não bateram com NENHUM
 *   tipo de serviço configurado para o funcionário — contribuem 0 à soma,
 *   mas ficam registrados em vez de desaparecer silenciosamente.
 * - itensComissaoAmbigua: itens que bateram com MAIS DE UM tipo configurado
 *   e nem match exato nem a marca do aparelho resolveram qual usar (ver
 *   encontrarComissaoPorNomeServico) — também contribuem 0, mas precisam de
 *   revisão manual porque existe % configurado, só não dá para saber qual.
 * - itensCustoNaoConfirmado: SÓ no modo "Comissão sobre Lucro" — itens com
 *   custo R$ 0,00 ainda não confirmado no banner da OS. Não dá para calcular
 *   (preço − custo) × % com segurança, então contribuem 0 até o custo ser
 *   confirmado (mesmo tratamento seguro dos outros dois casos).
 * - itensFallbackTipoFormulario: itens cuja comissão FOI aplicada e ENTROU na
 *   soma, mas usando o Tipo de Serviço selecionado no formulário da OS
 *   (Etapa 4) como fallback — o nome do serviço não casou sozinho com nenhum
 *   Tipo cadastrado. Não é problema de pagamento; é só um empurrão para o
 *   dono renomear o serviço no catálogo. Gera aviso BRANDO (ℹ️), não "revise".
 * - itensVinculoSemConfig: itens cujo serviço de catálogo ESTÁ vinculado a um
 *   Tipo de Serviço (`servicos.tipo_servico_id`), mas o técnico não tem
 *   percentual configurado para esse Tipo. Comissão R$ 0,00 INTENCIONAL —
 *   aviso BRANDO (ℹ️), nunca "revise": o dono vinculou de propósito e só não
 *   configurou o quanto pagar.
 * O aviso ao salvar a OS (toast) e o indicador no Perfil de Desempenho do
 * Funcionário usam esses campos para mostrar exatamente quais itens
 * precisam de revisão manual e por quê.
 */
interface ResultadoComissaoPorServico {
  total: number | null;
  itensSemComissaoConfigurada: string[];
  itensComissaoAmbigua: { nome: string; candidatos: CandidatoAmbiguo[] }[];
  itensCustoNaoConfirmado: string[];
  itensFallbackTipoFormulario: string[];
  itensVinculoSemConfig: string[];
}

/**
 * Calcula a comissão do Técnico Principal somando, serviço a serviço, a
 * comissão do Tipo de Serviço do item. Para cada item a resolução é (ver
 * resolverComissaoDoServico):
 *   1. Se o serviço de catálogo do item tem `tipo_servico_id` vinculado →
 *      usa ESSE Tipo DIRETO (sem match de nome, sem marca, sem ambiguidade).
 *      Sem % configurada para o técnico nesse Tipo → comissão 0 intencional
 *      (itensVinculoSemConfig, aviso brando).
 *   2. Sem vínculo → cai no match por nome histórico
 *      (encontrarComissaoPorNomeServico: bidirecional + exato + marca + valor
 *      idêntico) e, para OS de 1 serviço, no fallback do Tipo da Etapa 4.
 * Isso substitui o cálculo antigo que aplicava uma única % (a do
 * tipoServicoId selecionado na Etapa 4) sobre o TOTAL da OS — errado quando
 * a OS tem múltiplos serviços com comissões diferentes entre si.
 *
 * dispositivoMarca é usado só para desambiguar quando um item bate com mais
 * de um tipo configurado (variantes por marca, ex: tampa de iPhone vs. de
 * Android) — nunca para decidir se um item bate ou não.
 *
 * Itens cujo nome não bate com nenhum tipo de serviço configurado para o
 * funcionário não entram na soma e são reportados em
 * itensSemComissaoConfigurada (comissão explicitamente configurada como 0
 * pelo dono da loja não conta como "sem configuração" — é intencional).
 * Itens ambíguos (batem com mais de um tipo, marca não resolveu) são
 * reportados em itensComissaoAmbigua e também não entram na soma — nunca
 * aplicamos um percentual "no chute".
 *
 * FALLBACK DO TIPO DO FORMULÁRIO (item "B"): quando a OS tem EXATAMENTE 1
 * serviço e o match por nome falha (sem config OU ambíguo mesmo após o
 * desempate por valor idêntico), mas o Tipo de Serviço selecionado no
 * formulário da OS (tipoServicoIdFallback, o dropdown da Etapa 4) tem uma
 * comissão > 0 configurada para esse funcionário, a comissão é aplicada com
 * ESSA config — porém na BASE CORRETA por serviço (preço, ou preço − custo
 * no modo lucro) e com a proteção de custo não confirmado ativa. O fallback
 * NUNCA tem prioridade sobre um match por nome bem-sucedido, e o item entra
 * em itensFallbackTipoFormulario para gerar o aviso brando (renomeie o
 * serviço). Só vale para 1 serviço: com 2+ não existe um único dropdown que
 * represente cada serviço.
 *
 * SERVIÇO DE OUTRO TÉCNICO (indicesExcluidos, ver servicosDeOutrosTecnicos):
 * serviço ligado a outro técnico em "Técnicos por Serviço" não entra na base
 * do principal — quem recebe por ele é o técnico ligado. A regra do fallback
 * continua olhando a OS inteira (1 serviço na OS). Se TODOS os serviços são de
 * outros técnicos, a comissão do principal é R$ 0,00 (calculada, não "—").
 * Sem exclusões o cálculo é exatamente o de antes.
 */
async function calcularComissaoPorServico(
  funcId: string,
  servicos: FormData["servicos"],
  dispositivoMarca?: string | null,
  tipoServicoIdFallback?: string | null,
  indicesExcluidos: Set<number> = new Set(),
): Promise<ResultadoComissaoPorServico> {
  if (servicos.length === 0) {
    return { total: null, itensSemComissaoConfigurada: [], itensComissaoAmbigua: [], itensCustoNaoConfirmado: [], itensFallbackTipoFormulario: [], itensVinculoSemConfig: [] };
  }

  const { data: tiposServicoTodos } = await supabase
    .from("tipos_servico")
    .select("id, nome");

  const { data: comissoesFuncionario } = await supabase
    .from("comissoes_tipo_servico")
    .select("tipo_servico_id, comissao_tipo, comissao_valor")
    .eq("funcionario_id", funcId);

  // Vínculo direto: serviço de catálogo → Tipo de Serviço. Tem prioridade
  // absoluta sobre o match por nome. Buscado sempre no catálogo ATUAL (não no
  // snapshot da OS), então re-salvar uma OS antiga já passa a considerar
  // vínculos criados depois. Ids "manual_*" não são de catálogo.
  const idsCatalogo = [...new Set(
    servicos.map(s => s.id).filter((id): id is string => !!id && !id.startsWith("manual_"))
  )];
  const vinculoPorServicoId = new Map<string, string>();
  if (idsCatalogo.length > 0) {
    const { data: servicosCatalogo } = await supabase
      .from("servicos")
      .select("id, tipo_servico_id")
      .in("id", idsCatalogo);
    (servicosCatalogo || []).forEach((s: { id: string; tipo_servico_id: string | null }) => {
      if (s.tipo_servico_id) vinculoPorServicoId.set(s.id, s.tipo_servico_id);
    });
  }

  // Sobre o que a comissão desse funcionário incide (faturamento x lucro).
  const { data: funcRow } = await supabase
    .from("loja_funcionarios")
    .select("comissao_calculo")
    .eq("id", funcId)
    .maybeSingle();
  const comissaoCalculo: ComissaoCalculo =
    funcRow?.comissao_calculo === "lucro" ? "lucro" : "faturamento";

  const comissaoPorTipoServicoId = new Map(
    (comissoesFuncionario || []).map(c => [c.tipo_servico_id, c])
  );

  const tiposComComissao = (tiposServicoTodos || []).filter(
    t => comissaoPorTipoServicoId.has(t.id)
  );

  // Fallback do Tipo de Serviço do formulário (Etapa 4) — só para OS de 1
  // serviço e só quando aquele tipo tem comissão > 0 para o funcionário.
  const configFallbackFormulario =
    servicos.length === 1 && tipoServicoIdFallback
      ? comissaoPorTipoServicoId.get(tipoServicoIdFallback)
      : undefined;

  let comissaoTotal = 0;
  let algumEncontrado = false;
  const itensSemComissaoConfigurada: string[] = [];
  const itensComissaoAmbigua: { nome: string; candidatos: CandidatoAmbiguo[] }[] = [];
  const itensCustoNaoConfirmado: string[] = [];
  const itensFallbackTipoFormulario: string[] = [];
  const itensVinculoSemConfig: string[] = [];

  for (const [indice, servico] of servicos.entries()) {
    if (indicesExcluidos.has(indice)) continue;
    const resultado = resolverComissaoDoServico(
      servico.nome,
      vinculoPorServicoId.get(servico.id),
      tiposComComissao,
      comissaoPorTipoServicoId,
      dispositivoMarca,
    );

    // Serviço vinculado a um Tipo, mas sem % para o técnico: comissão R$ 0,00
    // INTENCIONAL (aviso brando ℹ️, nunca "revise"). O fallback do formulário
    // NÃO entra aqui — o dono vinculou de propósito.
    if (resultado.vinculoSemConfig) {
      itensVinculoSemConfig.push(servico.nome);
      continue;
    }

    // Vínculo direto (com config) e match por nome resolvido têm SEMPRE
    // prioridade. Só quando nada resolve é que o fallback do formulário entra
    // — e apenas para serviço SEM vínculo, com comissão > 0.
    const resolveu = !!resultado.config && !resultado.ambiguo;
    const usarFallback =
      !resolveu
      && !resultado.viaVinculoDireto
      && !!configFallbackFormulario
      && Number(configFallbackFormulario.comissao_valor) > 0;

    if (!resolveu && !usarFallback) {
      if (resultado.ambiguo) {
        itensComissaoAmbigua.push({ nome: servico.nome, candidatos: resultado.candidatosAmbiguos || [] });
      } else {
        itensSemComissaoConfigurada.push(servico.nome);
      }
      continue;
    }

    const config = usarFallback ? configFallbackFormulario! : resultado.config!;

    if (config.comissao_valor > 0) {
      // Cada item usa o SEU (preço − custo) e o SEU percentual, isoladamente
      // (nunca a soma do lucro da OS × um percentual único). Isso vale
      // TAMBÉM quando a config veio do fallback: a base continua sendo o
      // preço do serviço, nunca o total da OS.
      const calc = calcularComissaoDoItem(entradaComissaoServico(servico), config, comissaoCalculo);
      if (calc.custoNaoConfirmado) {
        itensCustoNaoConfirmado.push(servico.nome);
        continue;
      }
      algumEncontrado = true;
      comissaoTotal += calc.valor;
      if (usarFallback) itensFallbackTipoFormulario.push(servico.nome);
    }
  }

  if (itensSemComissaoConfigurada.length > 0) {
    console.warn(
      "[comissao] Item(ns) de serviço sem tipo de serviço configurado para o funcionário — não entraram na soma da comissão:",
      { funcionarioId: funcId, itens: itensSemComissaoConfigurada },
    );
  }

  if (itensComissaoAmbigua.length > 0) {
    console.warn(
      "[comissao] Item(ns) de serviço com comissão AMBÍGUA (mais de um tipo configurado bate e a marca do aparelho não resolveu) — não entraram na soma, revisão manual necessária:",
      { funcionarioId: funcId, dispositivoMarca, itens: itensComissaoAmbigua },
    );
  }

  if (itensCustoNaoConfirmado.length > 0) {
    console.warn(
      "[comissao] Comissão sobre LUCRO: item(ns) com custo R$ 0,00 não confirmado — não entraram na soma até o custo ser confirmado na OS:",
      { funcionarioId: funcId, itens: itensCustoNaoConfirmado },
    );
  }

  if (itensFallbackTipoFormulario.length > 0) {
    console.info(
      "[comissao] Comissão aplicada via fallback do Tipo de Serviço do formulário (nome do serviço não casou sozinho) — considere renomear o serviço no catálogo:",
      { funcionarioId: funcId, tipoServicoIdFallback, itens: itensFallbackTipoFormulario },
    );
  }

  if (itensVinculoSemConfig.length > 0) {
    console.info(
      "[comissao] Item(ns) com serviço vinculado a um Tipo de Serviço, mas sem % configurada para o técnico — comissão R$ 0,00 intencional (não é 'revise'):",
      { funcionarioId: funcId, itens: itensVinculoSemConfig },
    );
  }

  const todosDeOutrosTecnicos = indicesExcluidos.size > 0 && servicos.every((_, i) => indicesExcluidos.has(i));

  return {
    total: algumEncontrado ? comissaoTotal : (todosDeOutrosTecnicos ? 0 : null),
    itensSemComissaoConfigurada,
    itensComissaoAmbigua,
    itensCustoNaoConfirmado,
    itensFallbackTipoFormulario,
    itensVinculoSemConfig,
  };
}

/**
 * Salva técnicos da OS com snapshot de comissão individual. A comissão de
 * cada técnico é calculada sobre o preço do serviço específico vinculado a
 * ele (servico_id) — importante quando a OS tem múltiplos serviços com
 * preços/comissões diferentes.
 *
 * A % de comissão usada é a configurada para o tipo de serviço cujo nome
 * bate com o NOME DO SERVIÇO VINCULADO ao técnico (mesma lógica de
 * calcularComissaoPorServico) — não o tipoServicoId único da OS inteira
 * (Etapa de Informações), que pode ser diferente do serviço que esse
 * técnico específico realizou e fazia a comissão sair errada mesmo depois
 * de vincular corretamente o técnico ao serviço.
 * Quando não há serviço vinculado (dados antigos/legados), cai no
 * fallback antigo: tipoServicoId da OS sobre o total da OS.
 *
 * Retorna os itens cuja comissão NÃO pôde ser aplicada (comissão ambígua, ou
 * — no modo "lucro" — custo R$ 0,00 não confirmado). Quem chama usa isso para
 * montar o MESMO aviso visível (toast) do fluxo do Técnico Principal, para
 * que "Técnicos por Serviço" não zere comissão silenciosamente.
 */
interface ResultadoSalvarTecnicos {
  itensCustoNaoConfirmado: { nome: string; tecnico: string }[];
  itensComissaoAmbigua: { nome: string; tecnico: string; candidatos: CandidatoAmbiguo[] }[];
  /** A gravação em os_tecnicos falhou (a OS já está salva). */
  falhou: boolean;
}

/** Texto do aviso quando a OS salvou mas os técnicos por serviço não. */
export const AVISO_FALHA_TECNICOS_OS =
  "A OS foi salva, mas os técnicos por serviço não foram gravados. Abra a OS e salve de novo.";

/** Configuração de comissão dos técnicos por serviço (as 4 consultas de salvarTecnicosOS). */
interface DadosComissaoTecnicos {
  tiposServicoTodos: TipoServicoResumo[];
  comissoesFuncionarios: ComissaoFuncionarioTipoRow[];
  funcsCalculo: { id: string; nome: string; comissao_calculo: string | null }[];
  servicosCatalogoVinculo: { id: string; tipo_servico_id: string | null }[];
}

async function buscarDadosComissaoTecnicos(tecnicos: TecnicoOS[]): Promise<DadosComissaoTecnicos> {
  const funcionarioIds = [...new Set(tecnicos.map(t => t.funcionario_id))];
  // Ids de serviço de catálogo referenciados pelos técnicos (para buscar o
  // vínculo direto servico → Tipo de Serviço). "manual_*" não é catálogo.
  const idsCatalogoTecnicos = [...new Set(
    tecnicos.map(t => t.servico_id).filter((id): id is string => !!id && !id.startsWith("manual_"))
  )];

  const [{ data: tiposServicoTodos }, { data: comissoesFuncionarios }, { data: funcsCalculo }, { data: servicosCatalogoVinculo }] = await Promise.all([
    supabase.from("tipos_servico").select("id, nome"),
    funcionarioIds.length > 0
      ? supabase
          .from("comissoes_tipo_servico")
          .select("funcionario_id, tipo_servico_id, comissao_tipo, comissao_valor")
          .in("funcionario_id", funcionarioIds)
      : Promise.resolve({ data: [] as ComissaoFuncionarioTipoRow[] }),
    funcionarioIds.length > 0
      ? supabase
          .from("loja_funcionarios")
          .select("id, nome, comissao_calculo")
          .in("id", funcionarioIds)
      : Promise.resolve({ data: [] as { id: string; nome: string; comissao_calculo: string | null }[] }),
    idsCatalogoTecnicos.length > 0
      ? supabase.from("servicos").select("id, tipo_servico_id").in("id", idsCatalogoTecnicos)
      : Promise.resolve({ data: [] as { id: string; tipo_servico_id: string | null }[] }),
  ]);

  return {
    tiposServicoTodos: tiposServicoTodos || [],
    comissoesFuncionarios: (comissoesFuncionarios || []) as ComissaoFuncionarioTipoRow[],
    funcsCalculo: funcsCalculo || [],
    servicosCatalogoVinculo: servicosCatalogoVinculo || [],
  };
}

async function salvarTecnicosOS(
  osId: string,
  tecnicos: TecnicoOS[],
  servicosOS: FormData["servicos"],
  totalOS: number,
  tipoServicoId: string | null,
  dispositivoMarca?: string | null,
  // Ids de serviço do catálogo que AINDA existem (ver salvarOrdemServico).
  // Usado para não gravar em os_tecnicos.servico_id um id de serviço já
  // excluído fisicamente do catálogo.
  servicoIdsValidos: Set<string> = new Set(),
  // Já buscados antes do snapshot do principal (F0e): não busca de novo.
  dadosPrevios?: DadosComissaoTecnicos,
): Promise<ResultadoSalvarTecnicos> {
  const resultado: ResultadoSalvarTecnicos = { itensCustoNaoConfirmado: [], itensComissaoAmbigua: [], falhou: false };
  const falhar = (etapa: string, erro: unknown, extra: Record<string, unknown> = {}): ResultadoSalvarTecnicos => {
    console.error("[os_tecnicos] Falha ao gravar os técnicos por serviço da OS:", { osId, etapa, erro, ...extra });
    resultado.falhou = true;
    return resultado;
  };

  if (tecnicos.length === 0) {
    // Nada a gravar: limpa os técnicos existentes.
    const { error: erroLimpar } = await supabase.from("os_tecnicos").delete().eq("os_id", osId);
    if (erroLimpar) return falhar("limpar", erroLimpar);
    return resultado;
  }

  // Ordem segura: 1) anota as linhas antigas, 2) insere as novas, 3) só então
  // apaga as antigas (pelo id). Se o insert falhar, as antigas ficam intactas.
  const { data: antigas, error: erroLerAntigas } = await supabase
    .from("os_tecnicos")
    .select("id")
    .eq("os_id", osId);
  if (erroLerAntigas) return falhar("ler_antigas", erroLerAntigas);
  const idsAntigos = (antigas || []).map((l: { id: string }) => l.id);

  const dados = dadosPrevios ?? await buscarDadosComissaoTecnicos(tecnicos);

  const montado = montarLinhasTecnicosOS({
    osId,
    tecnicos,
    servicosOS,
    totalOS,
    tipoServicoId,
    dispositivoMarca,
    servicoIdsValidos,
    ...dados,
  });
  const tecnicosParaInserir = montado.linhas;

  let { data: inseridas, error: erroInsertTecnicos } = await supabase
    .from("os_tecnicos")
    .insert(tecnicosParaInserir)
    .select("id");
  // Coluna servico_linha_id ainda não criada no banco (migration da etapa 2
  // não aplicada): grava sem ela, como antes, em vez de perder os técnicos.
  if (erroInsertTecnicos && /servico_linha_id/.test(erroInsertTecnicos.message || "")) {
    console.warn("[os_tecnicos] coluna servico_linha_id ausente — gravando sem ela:", erroInsertTecnicos.message);
    ({ data: inseridas, error: erroInsertTecnicos } = await supabase
      .from("os_tecnicos")
      .insert(
        tecnicosParaInserir.map((tec) => {
          const semColuna = { ...tec };
          delete semColuna.servico_linha_id;
          return semColuna;
        }),
      )
      .select("id"));
  }
  if (erroInsertTecnicos) {
    return falhar("inserir", erroInsertTecnicos, { linhas: tecnicosParaInserir.length, antigasMantidas: idsAntigos.length });
  }

  if (idsAntigos.length > 0) {
    const { error: erroApagarAntigas } = await supabase
      .from("os_tecnicos")
      .delete()
      .eq("os_id", osId)
      .in("id", idsAntigos);
    if (erroApagarAntigas) {
      // Antigas e novas juntas contariam a comissão em dobro: desfaz as novas.
      const idsNovos = (inseridas || []).map((l: { id: string }) => l.id);
      if (idsNovos.length > 0) {
        const { error: erroDesfazer } = await supabase.from("os_tecnicos").delete().in("id", idsNovos);
        if (erroDesfazer) console.error("[os_tecnicos] Não foi possível desfazer as linhas novas:", { osId, idsNovos, erro: erroDesfazer });
      }
      return falhar("apagar_antigas", erroApagarAntigas, { idsAntigos });
    }
  }

  resultado.itensCustoNaoConfirmado.push(...montado.itensCustoNaoConfirmado);
  resultado.itensComissaoAmbigua.push(...montado.itensComissaoAmbigua);
  return resultado;
}

/**
 * Cria ou atualiza uma Ordem de Serviço — extraída do handleSubmit original
 * de DialogOrdemServico.tsx (linhas 554-1128) sem mudança semântica.
 * Toca as tabelas: clientes, ordens_servico, os_tecnicos,
 * comissoes_tipo_servico (leitura), contas, produtos, pecas, vendas,
 * user_onboarding.
 */
export async function salvarOrdemServico(params: SalvarOrdemServicoParams): Promise<ResultadoSalvarOrdemServico | undefined> {
  const {
    formData,
    ordem,
    tecnicoId,
    tecnicosOS: tecnicosOSDaTela,
    tipoServicoId,
    clienteSelecionadoId,
    bandeiraSelecionada,
    taxasAtivas,
    tiposServico,
    funcionarioId,
    tecnicoObrigatorioOS,
    isProprietario,
    empresaAtivaCtx,
    temAcessoModulo,
    calcularTaxa,
    toast,
    trackOSCriada,
    dispararConfetti,
    dispatchEvent,
    navigate,
    onSuccess,
    onOpenChange,
    primeiraOsOnboarding,
    dispositivosAdicionais,
    tecnicosAdicionais,
    decisaoCliente,
  } = params;

  // Linhas de "Técnicos por Serviço" incompletas (sem técnico, sem serviço ou
  // com o serviço removido da OS) não são gravadas nem entram na comissão.
  const tecnicosOS = tecnicosParaGravar(tecnicosOSDaTela, formData.servicos);

  // Validar técnico obrigatório antes de qualquer operação
  if (tecnicoObrigatorioOS && !tecnicoId && !funcionarioId) {
    toast({
      title: "Técnico obrigatório",
      description: "Selecione um técnico responsável antes de salvar a OS.",
      variant: "destructive",
    });
    throw new Error("TECNICO_OBRIGATORIO");
  }

  // Aparelho adicional incompleto (ou mais de 10): nada é gravado, nem a OS.
  if (dispositivosAdicionais) {
    const errosAdicionais = validarDispositivosAdicionais(dispositivosAdicionais.dispositivos);
    if (errosAdicionais.length > 0) {
      toast({
        title: "Aparelho adicional incompleto",
        description: errosAdicionais[0].mensagem,
        variant: "destructive",
      });
      return undefined;
    }
  }

  // Saldo em duas formas: valida antes de gravar qualquer coisa (desligado = nada a validar).
  if (formData.pagamentoDuplo?.ativo) {
    const subtotalDuplo =
      formData.servicos.reduce((sum, s) => sum + valorLinhaServico(s), 0) +
      formData.produtos.reduce((sum, p) => sum + p.preco_total, 0) +
      formData.custosAdicionais.filter(c => c.repassar_cliente).reduce((sum, c) => sum + c.valor, 0);
    const totalDuplo = Math.max(0, subtotalDuplo - formData.desconto);
    const saldoDuplo = Math.max(0, totalDuplo - (formData.mostrarEntrada ? formData.valorEntrada : 0));
    const errosDuplo = validarEstadoPagamentoDuploOS(formData.pagamentoDuplo, formData.formaPagamento, saldoDuplo);
    if (errosDuplo.length > 0) {
      toast({
        title: "Pagamento em duas formas",
        description: errosDuplo[0],
        variant: "destructive",
      });
      return undefined;
    }
  }

  // Serviço ligado a aparelho que não existe mais volta para a OS/aparelho principal.
  // Sem dispositivosAdicionais as linhas seguem intactas (inclusive as ligações).
  const servicosParaGravar = dispositivosAdicionais
    ? limparLigacoesOrfas(formData.servicos, dispositivosAdicionais.dispositivos.map((d) => d.id))
    : formData.servicos;

  let resultadoAdicionais: ResultadoGravacaoAdicionais | null = null;
  let osIdSalva: string | null = null;
  let numeroOSSalva: string | null = null;

  try {
    // Obter usuário autenticado
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Usuário não autenticado");

    const { effectiveUserId, empresaId } = await resolverIdentidadeOS(
      user.id,
      isProprietario,
      empresaAtivaCtx
    );

    // Usar cliente existente selecionado ou criar/atualizar
    const clienteId = await criarOuAtualizarCliente(
      effectiveUserId,
      {
        nome: formData.clienteNome,
        telefone: formData.clienteTelefone,
        cpf: formData.clienteCPF,
        endereco: formData.clienteEndereco,
        numero: formData.clienteNumero,
        bairro: formData.clienteBairro,
        cidade: formData.clienteCidade,
        estado: formData.clienteEstado,
        cep: formData.clienteCEP,
        dataNascimento: formData.clienteDataNascimento,
      },
      clienteSelecionadoId,
      ordem?.cliente_id,
      // Alterar o cadastro de um cliente com outras OS pede confirmação na tela.
      { osIdAtual: ordem?.id ?? null, decisao: decisaoCliente }
    );

    // Preparar dados de avarias com senha criptografada, serviços realizados, produtos e assinatura
    const ordemAvarias = (ordem?.avarias as AvariasOS) || {};
    const avariasData: AvariasOS = {
      senha_desbloqueio: encryptSenhaDesbloqueio(formData.senhaDesbloqueio),
      checklist: formData.checklist,
      avarias_visuais: formData.avarias,
      servicos_realizados: servicosParaGravar.map(s => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pecaValor = (s as any).peca_valor;
        const custo = pecaValor !== undefined ? Number(pecaValor) : Number(s.custo || 0);
        const preco = Number(s.preco || 0);
        // Custo > 0 já é dado real → confirmado automaticamente. Custo 0 só
        // conta como confirmado se o usuário respondeu ao banner (flag true).
        const custoConfirmado = custo > 0 || s.custo_confirmado === true;
        // Peça repassada: preco = mão de obra, custo = peça → lucro = mão de obra.
        const pecaRepassada = s.peca_repassada === true;
        return {
          id: s.id,
          nome: s.nome,
          preco,
          custo,
          lucro: lucroLinhaServico({ preco, custo, peca_repassada: pecaRepassada }),
          peca_repassada: pecaRepassada || undefined,
          custo_confirmado: custoConfirmado || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_id: (s as any).peca_id || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_nome: (s as any).peca_nome || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_fornecedor_id: (s as any).peca_fornecedor_id || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_fornecedor_nome: (s as any).peca_fornecedor_nome || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_status_pagamento: (s as any).peca_status_pagamento || undefined,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          peca_data_pagamento: (s as any).peca_data_pagamento || undefined,
          peca_valor: pecaValor !== undefined ? pecaValor : undefined,
          // Só o que veio da OS salva (linha_id, quantidade, ...); OS antiga não tem nada aqui.
          ...s.linha_os,
        };
      }),
      produtos_utilizados: formData.produtos.map(p => ({
        id: p.id,
        nome: p.nome,
        tipo: p.tipo,
        quantidade: p.quantidade,
        preco_unitario: p.preco_unitario,
        custo_unitario: p.custo_unitario,
        preco_total: p.preco_total,
        preco_cadastro: p.preco_cadastro,
        preco_editado: p.preco_editado,
        // Peça avulsa (separada do serviço para a NFS-e): marca preservada ao regravar.
        ...(p.avulso ? { avulso: true } : {}),
        ...(p.separado_da_linha ? { separado_da_linha: p.separado_da_linha } : {}),
      })),
      custos_adicionais: formData.custosAdicionais,
      assinaturas: {
        ...ordemAvarias.assinaturas,
        cliente_entrada: formData.assinaturaEntrada || undefined,
        data_assinatura_entrada: formData.assinaturaEntrada
          ? (ordemAvarias.assinaturas?.data_assinatura_entrada || new Date().toISOString())
          : undefined,
        tipo_assinatura_entrada: formData.tipoAssinaturaEntrada,
        cliente_saida: formData.assinaturaSaida || ordemAvarias.assinaturas?.cliente_saida || undefined,
        data_assinatura_saida: formData.assinaturaSaida
          ? new Date().toISOString()
          : ordemAvarias.assinaturas?.data_assinatura_saida,
        tipo_assinatura_saida: formData.tipoAssinaturaSaida,
      },
      fotos_dispositivo: formData.fotosDispositivo,
      observacoes_internas: formData.observacoesInternas || undefined,
      mostrar_obs_internas_impressao: formData.mostrarObsInternasImpressao,
      dispositivo_sistema: formData.dispositivoSistema || undefined,
      dispositivo_fabricante: formData.dispositivoFabricante || undefined,
      dispositivo_subtipo: formData.dispositivoSubtipo || undefined,
    };

    // Calcular total dos serviços + produtos + custos repassados - desconto
    // Serviço com peça repassada: mão de obra + custo da peça (valorLinhaServico).
    const totalServicos = formData.servicos.reduce((sum, s) => sum + valorLinhaServico(s), 0);
    const totalProdutos = formData.produtos.reduce((sum, p) => sum + p.preco_total, 0);
    const totalCustosRepassados = formData.custosAdicionais
      .filter(c => c.repassar_cliente)
      .reduce((sum, c) => sum + c.valor, 0);
    const subtotal = totalServicos + totalProdutos + totalCustosRepassados;
    const total = Math.max(0, subtotal - formData.desconto);

    // Adicionar dados de pagamento ao avarias (+ espelho da 2ª forma, só com a
    // divisão ligada; desligada o objeto é exatamente o de sempre).
    avariasData.dados_pagamento = montarDadosPagamentoWizardOS(formData, subtotal, total);

    // Colunas da 2ª forma: {} quando a divisão está desligada e a OS não tinha
    // 2ª forma (payload igual ao de antes, inclusive sem a migration); nulas ao
    // voltar de 2 formas para 1.
    const colunasSegundaForma = colunasSegundaFormaParaGravar(formData.pagamentoDuplo, ordem);

    // Sanea servico_id contra o catálogo ATUAL: um serviço pode ter sido
    // excluído fisicamente do catálogo (tela Serviços) depois que a OS foi
    // criada. O snapshot em avarias.servicos_realizados preserva o id antigo;
    // regravá-lo em ordens_servico.servico_id viola a FK
    // ordens_servico_servico_id_fkey e derruba o salvamento inteiro. Ids que
    // não existem mais no catálogo viram null (coluna nullable; o vínculo real
    // já se perdeu quando o serviço foi apagado — a FK está ON DELETE SET NULL).
    const idsServicoReferenciados = [...new Set(
      [
        ...formData.servicos.map(s => s.id),
        ...tecnicosOS.map(t => t.servico_id),
      ].filter((id): id is string => !!id && !id.startsWith('manual_'))
    )];
    const idsServicoValidos = new Set<string>();
    if (idsServicoReferenciados.length > 0) {
      const { data: servicosCatalogoAtual } = await supabase
        .from("servicos")
        .select("id")
        .in("id", idsServicoReferenciados);
      (servicosCatalogoAtual || []).forEach((s: { id: string }) => idsServicoValidos.add(s.id));
    }
    const servicoIdAindaExiste = (id: string | null | undefined): id is string =>
      !!id && !id.startsWith('manual_') && idsServicoValidos.has(id);

    // Pegar o primeiro serviço para salvar no campo servico_id (para relatórios)
    // Ignorar serviços manuais (ID não é UUID válido) e serviços de catálogo
    // que já não existem mais (evita violar a FK ao regravar).
    const primeiroServicoCatalogo = formData.servicos.find(s => servicoIdAindaExiste(s.id));
    const primeiroServicoId = primeiroServicoCatalogo?.id || null;
    const primeiroServico = formData.servicos.length > 0 ? formData.servicos[0] : null;

    // === SNAPSHOT DA COMISSÃO ===
    // tipo/valor do snapshot ficam sempre null: o motor único é item-a-item
    // (calcularComissaoPorServico) e não existe uma única % que represente a
    // soma quando os serviços têm percentuais diferentes. Esses dois campos
    // não são lidos por nenhum cálculo nem exibição — só
    // comissao_calculada_snapshot importa.
    const comissaoTipoSnapshot: string | null = null;
    const comissaoValorSnapshot: number | null = null;
    let comissaoCalculadaSnapshot: number | null = null;
    // Buscados antes do snapshot do principal quando há outro técnico ligado a
    // serviço (F0e); reaproveitados por salvarTecnicosOS (sem buscar de novo).
    let dadosComissaoTecnicos: DadosComissaoTecnicos | undefined;
    let tipoServicoNomeSnapshot: string | null = null;
    // Itens que ficaram sem comissão configurada ou ambíguos ao calcular a
    // comissão do Técnico Principal em OS com múltiplos serviços — usados
    // para montar o aviso visível ao usuário logo abaixo, junto ao toast de
    // sucesso do salvamento.
    let avisoComissaoTexto: string | null = null;
    // Aviso BRANDO (ℹ️): a comissão FOI calculada e paga, mas via fallback do
    // Tipo de Serviço do formulário. Não muda o título do toast nem bloqueia
    // nada — só sugere renomear o serviço no catálogo.
    let avisoComissaoBrando: string | null = null;

    const funcId = tecnicoId || funcionarioId || null;
    const tsId = tipoServicoId || null;

    if (tsId) {
      const tipoEncontrado = tiposServico.find(t => t.id === tsId);
      tipoServicoNomeSnapshot = tipoEncontrado?.nome || null;
    }

    if (funcId && formData.servicos.length > 0) {
      // MOTOR ÚNICO de comissão do Técnico Principal (Sistema B), para OS com
      // 1 OU N serviços: soma, serviço a serviço, a comissão configurada para
      // o Tipo de Serviço cujo nome bate com o do item, aplicada sobre o
      // PREÇO daquele serviço (ou preço − custo, no modo "lucro"), com a
      // proteção de "custo R$ 0,00 não confirmado".
      //
      // Antes, OS com exatamente 1 serviço caía num ramo à parte que fazia
      // (total da OS) × % do Tipo de Serviço da Etapa 4 — o que (a) usava como
      // base o total da OS, incluindo produtos e já descontado, em vez do
      // preço do serviço; (b) nunca aplicava a comissão sobre lucro; (c)
      // ignorava a proteção de custo não confirmado; (d) casava pela seleção
      // da Etapa 4 em vez do nome do serviço realmente lançado. Ver P1-c em
      // docs/COMISSAO.md.
      //
      // comissaoTipoSnapshot/comissaoValorSnapshot ficam null de propósito:
      // não existe uma única % que represente a soma quando os itens têm
      // percentuais diferentes entre si, e esses campos não são usados em
      // nenhum cálculo nem exibição (só comissao_calculada_snapshot é lido).
      //
      // tsId (Tipo de Serviço do formulário) entra só como FALLBACK para OS
      // de 1 serviço quando o match por nome falha — nunca sobrepõe um match
      // por nome bem-sucedido. Ver calcularComissaoPorServico.
      //
      // Serviço ligado a OUTRO técnico em "Técnicos por Serviço" sai da base do
      // principal (cada serviço paga comissão uma vez só) — mas só se esse
      // técnico tem comissão configurada para o serviço (F0e); senão o serviço
      // continua com o principal. Para saber, as linhas dos técnicos são
      // calculadas ANTES (mesma função e mesmos dados que salvarTecnicosOS usa
      // depois). Sem técnicos por serviço, ou com o principal tendo linha
      // própria, nada é calculado antes e nada sai.
      let servicosExcluidos = new Set<number>();
      if (temServicoDeOutroTecnico(funcId, tecnicosOS, formData.servicos)) {
        dadosComissaoTecnicos = await buscarDadosComissaoTecnicos(tecnicosOS);
        const previa = montarLinhasTecnicosOS({
          osId: "",
          tecnicos: tecnicosOS,
          servicosOS: formData.servicos,
          totalOS: total,
          tipoServicoId,
          dispositivoMarca: formData.dispositivoMarca,
          servicoIdsValidos: new Set(), // só afeta o servico_id gravado, não a comissão
          ...dadosComissaoTecnicos,
        });
        servicosExcluidos = servicosDeOutrosTecnicos(funcId, tecnicosOS, formData.servicos, previa.linhas);
      }
      const resultadoComissaoPorServico = await calcularComissaoPorServico(
        funcId, formData.servicos, formData.dispositivoMarca, tsId, servicosExcluidos,
      );
      comissaoCalculadaSnapshot = resultadoComissaoPorServico.total;

      const motivos = [
        ...resultadoComissaoPorServico.itensSemComissaoConfigurada.map(nome =>
          formatarMotivoComissao(nome, { ambiguo: false })
        ),
        ...resultadoComissaoPorServico.itensComissaoAmbigua.map(({ nome, candidatos }) =>
          formatarMotivoComissao(nome, { ambiguo: true, candidatosAmbiguos: candidatos })
        ),
        ...resultadoComissaoPorServico.itensCustoNaoConfirmado.map(nome =>
          formatarMotivoComissao(nome, { ambiguo: false, custoNaoConfirmado: true })
        ),
      ];
      if (motivos.length > 0) {
        // Sem quebra de linha de propósito: o toast (ToastDescription) não
        // preserva "\n" no CSS, então itens são separados por " • " para
        // continuarem legíveis mesmo renderizados em um parágrafo só.
        avisoComissaoTexto = `⚠️ Comissão do técnico incompleta — revise: ${motivos.join(" • ")}`;
      }

      const brandos = [
        ...resultadoComissaoPorServico.itensFallbackTipoFormulario.map(nome =>
          formatarMotivoComissao(nome, { ambiguo: false, fallbackTipoFormulario: true })
        ),
        ...resultadoComissaoPorServico.itensVinculoSemConfig.map(nome =>
          formatarMotivoComissao(nome, { ambiguo: false, vinculoSemConfig: true })
        ),
      ];
      if (brandos.length > 0) {
        avisoComissaoBrando = `ℹ️ ${brandos.join(" • ")}`;
      }
    }

    // Junta ao MESMO aviso visível (toast) os itens cuja comissão não pôde ser
    // aplicada no fluxo "Técnicos por Serviço" (salvarTecnicosOS) — mesma
    // redação (formatarMotivoComissao) do fluxo do Técnico Principal, só com o
    // nome do técnico ao final para identificar qual linha revisar.
    let falhaTecnicosOS = false;
    const aplicarAvisoTecnicosOS = (res: ResultadoSalvarTecnicos) => {
      if (res.falhou) {
        falhaTecnicosOS = true;
        return;
      }
      const motivos = [
        ...res.itensComissaoAmbigua.map(({ nome, tecnico, candidatos }) =>
          `${formatarMotivoComissao(nome, { ambiguo: true, candidatosAmbiguos: candidatos })} (técnico: ${tecnico})`
        ),
        ...res.itensCustoNaoConfirmado.map(({ nome, tecnico }) =>
          `${formatarMotivoComissao(nome, { ambiguo: false, custoNaoConfirmado: true })} (técnico: ${tecnico})`
        ),
      ];
      if (motivos.length === 0) return;
      avisoComissaoTexto = avisoComissaoTexto
        ? `${avisoComissaoTexto} • ${motivos.join(" • ")}`
        : `⚠️ Comissão do técnico incompleta — revise: ${motivos.join(" • ")}`;
    };

    // Dispositivos adicionais: logo depois da OS gravada, antes de técnicos,
    // estoque e contas. user_id = dono da OS (effectiveUserId), nunca da tela.
    const gravarAdicionais = async (osId: string | null): Promise<ResultadoGravacaoAdicionais | null> => {
      if (!dispositivosAdicionais) return null;
      if (!osId) {
        return { status: "falhou", etapa: "os_sem_id", mensagem: "Não foi possível localizar a OS recém-criada.", tentativas: 0 };
      }
      const plano = planejarGravacaoAdicionais(dispositivosAdicionais, {
        osId,
        userId: effectiveUserId,
        fotosDispositivo1: formData.fotosDispositivo,
      });
      const resultado = await executarGravacaoAdicionais(clienteAdicionaisSupabase, plano);
      if (resultado.status !== "ok" || resultado.avisos.length > 0) {
        console.warn("[OS] Gravação dos dispositivos adicionais:", resultado);
      }
      return resultado;
    };

    // Técnicos adicionais: depois da OS gravada (e dos técnicos por serviço).
    // Falha não desfaz nada: a OS fica salva e o toast orienta salvar de novo.
    // principal = o que acabou de ser gravado em ordens_servico.funcionario_id.
    const tecnicosAdicionaisRes: { gravados: boolean | null; aviso: string | null } = { gravados: null, aviso: null };
    const gravarTecnicosAdicionais = async (osId: string | null, principal: string | null) => {
      const plano = planejarGravacaoTecnicosAdicionais(tecnicosAdicionais, principal);
      if (plano.acao === "nada") return;
      tecnicosAdicionaisRes.gravados = false;
      if (!osId) {
        tecnicosAdicionaisRes.aviso = avisoFalhaTecnicosAdicionais(null);
        return;
      }
      try {
        const { error } = plano.acao === "rpc"
          ? await supabase.rpc("salvar_tecnicos_os", {
              p_ordem_id: osId,
              p_principal: plano.principal,
              p_adicionais: plano.adicionais,
            })
          // Sem principal a função recusa (TA002): OS que perdeu o principal perde os adicionais.
          : await supabase.from("os_tecnicos_adicionais").delete().eq("os_id", osId);
        if (error) {
          console.warn("[OS] Gravação dos técnicos adicionais:", error);
          tecnicosAdicionaisRes.aviso = avisoFalhaTecnicosAdicionais(error);
          return;
        }
        tecnicosAdicionaisRes.gravados = true;
      } catch (erro) {
        console.warn("[OS] Gravação dos técnicos adicionais:", erro);
        tecnicosAdicionaisRes.aviso = avisoFalhaTecnicosAdicionais(null);
      }
    };

    if (ordem) {
      // Status da conta a receber ANTES da edição — usado para o ajuste
      // retroativo de caixas fechados (getValorFaturavelOS depende dele).
      let statusContaAntesOS: string | null = null;
      if (ordem.numero_os) {
        const contaAntes = await lerContaDaOS(effectiveUserId, ordem.numero_os);
        statusContaAntesOS = contaAntes?.status ?? null;
      }

      // Peças/produtos da OS ANTES desta edição, lidos do banco (o objeto `ordem`
      // da tela pode estar desatualizado) — base da diferença de estoque abaixo.
      const { data: osAntes } = await supabase
        .from("ordens_servico")
        .select("avarias, empresa_id")
        .eq("id", ordem.id)
        .eq("user_id", effectiveUserId)
        .maybeSingle();
      // Contas geradas nesta edição herdam a loja da OS (do banco; se a leitura
      // falhar, a do objeto da tela). Nunca a loja de quem está editando.
      const empresaIdDaOS = empresaIdHerdado(osAntes ?? (ordem as { empresa_id?: string | null }));
      const itensAntes = ((osAntes?.avarias as { produtos_utilizados?: ItemOSEstoque[] } | null)?.produtos_utilizados ?? []);
      // "Incluir fotos neste link" é escolhida fora deste formulário: mantém o valor do
      // banco (se a leitura falhar, o do objeto da tela) — perder um "desmarcado"
      // faria as fotos voltarem ao link do cliente.
      aplicarEscolhaFotosDoBanco(avariasData, osAntes ? osAntes.avarias : ordemAvarias);
      // Dados fiscais informados na linha da peça (fora deste formulário): mantém os do banco.
      avariasData.produtos_utilizados = preservarDadosFiscaisItens(
        avariasData.produtos_utilizados ?? [],
        osAntes ? osAntes.avarias : ordemAvarias,
      );

      // Atualizar ordem existente
      const { error } = await supabase
        .from("ordens_servico")
        .update({
          cliente_id: clienteId!,
          dispositivo_tipo: formData.dispositivoTipo,
          dispositivo_marca: formData.dispositivoMarca,
          dispositivo_modelo: formData.dispositivoModelo,
          dispositivo_cor: formData.dispositivoCor,
          dispositivo_numero_serie: formData.dispositivoNumeroSerie,
          dispositivo_imei: formData.dispositivoIMEI,
          localizacao_fisica: formData.localizacaoFisica || null,
          // Retirada prevista: sem horário (e sem valor antes) não envia as colunas novas.
          ...camposRetiradaParaGravar(formData.retirada, ordem, Date.now()),
          defeito_relatado: formData.defeitoRelatado,
          senha_desbloqueio: encryptValue(formData.senhaDesbloqueio.valor),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          avarias: avariasData as any,
          total: total > 0 ? total : null,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          forma_pagamento: (formData.formaPagamento as any) || null,
          ...colunasSegundaForma,
          servico_id: primeiroServicoId,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_fornecedor_id: (primeiroServico as any)?.fornecedor_id || null,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_status_pagamento: (primeiroServico as any)?.status_pagamento || 'pago',
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_data_pagamento: (primeiroServico as any)?.data_pagamento || null,
          tempo_garantia: formData.tempoGarantia,
          funcionario_id: tecnicoId || null,
          tipo_servico_id: tipoServicoId || null,
          comissao_tipo_snapshot: comissaoTipoSnapshot,
          comissao_valor_snapshot: comissaoValorSnapshot,
          comissao_calculada_snapshot: comissaoCalculadaSnapshot,
          tipo_servico_nome_snapshot: tipoServicoNomeSnapshot,
          created_at: formData.dataEntrada.toISOString(),
          data_saida: formData.status === "entregue"
            ? (formData.dataSaida ? formData.dataSaida.toISOString() : new Date().toISOString())
            : null,
          origem_cliente: formData.origemCliente || null,
          tipo_midia: formData.tipoMidia || null,
        })
        .eq("id", ordem.id)
        .eq("user_id", effectiveUserId);

      if (error) throw traduzirErroGravacaoSegundaFormaOS(error);
      osIdSalva = ordem.id;
      numeroOSSalva = ordem.numero_os ?? null;

      // === DISPOSITIVOS ADICIONAIS (só se a tela enviou a lista) ===
      resultadoAdicionais = await gravarAdicionais(ordem.id);

      // === ESTOQUE DAS PEÇAS/PRODUTOS ALTERADOS NESTA EDIÇÃO ===
      // Item adicionado baixa, removido devolve, quantidade alterada ajusta a
      // diferença. Antes a edição não mexia em estoque nenhum.
      if (ordem.numero_os) {
        try {
          await sincronizarEstoqueEdicaoOS(
            { userId: effectiveUserId, numeroOS: ordem.numero_os, clienteId, formaPagamento: formData.formaPagamento },
            itensAntes,
            formData.produtos,
          );
        } catch (erroEstoque) {
          console.error("[OS] Erro ao atualizar estoque das peças na edição:", erroEstoque);
        }
      }

      // === SALVAR TÉCNICOS DA OS ===
      const resTecnicosEdit = await salvarTecnicosOS(ordem.id, tecnicosOS, formData.servicos, total, tipoServicoId, formData.dispositivoMarca, idsServicoValidos, dadosComissaoTecnicos);
      aplicarAvisoTecnicosOS(resTecnicosEdit);

      // === TÉCNICOS ADICIONAIS (só se a tela enviou a lista) ===
      await gravarTecnicosAdicionais(ordem.id, tecnicoId || null);

      // === ATUALIZAR OU CRIAR CONTA A RECEBER AO EDITAR OS ===
      if (ordem.numero_os) {
        if (total > 0) {
          const temEntrada = formData.mostrarEntrada && formData.valorEntrada > 0;
          const entradaPaga = temEntrada ? formData.valorEntrada : 0;
          const saldoRestante = Math.max(0, total - entradaPaga);
          const dadosPag = avariasData.dados_pagamento;

          const isSemPrazo = dadosPag?.data_vencimento_prazo === 'sem_prazo';
          const dataVencConta = isSemPrazo ? null : (dadosPag?.data_vencimento_prazo || null);

          const descricaoConta = temEntrada
            ? `OS ${ordem.numero_os} - ${formData.defeitoRelatado} (Entrada paga: R$ ${entradaPaga.toFixed(2)})${isSemPrazo ? ' (Sem prazo)' : ''}`
            : `Ordem de Serviço ${ordem.numero_os} - ${formData.defeitoRelatado}${isSemPrazo ? ' (Sem prazo)' : ''}`;

          // Verificar se já existe conta para esta OS (com duplicadas, a
          // recebida mais antiga — o .maybeSingle() devolvia null e criava outra)
          const contaExistente = await lerContaDaOS(effectiveUserId, ordem.numero_os);

          // OS já entregue/garantia com o saldo em duas formas e UMA parte a prazo:
          // a conta registra entrada + parte paga e só a parte a prazo fica
          // pendente (contaParteAPrazoOS.core). Sem 2ª forma, ou sem parte a
          // prazo, segue exatamente o caminho de sempre (abaixo).
          const segundaFormaDepois = segundaFormaDoEstadoOS(formData.pagamentoDuplo);
          const planoDuasFormas =
            segundaFormaDepois && (formData.status === "entregue" || formData.status === "garantia")
              ? planejarRecebimentoEntregaOS({
                  total,
                  forma_pagamento: formData.formaPagamento || null,
                  segunda_forma_pagamento: segundaFormaDepois.forma,
                  valor_segunda_forma: segundaFormaDepois.valor,
                  avarias: avariasData as unknown as Parameters<typeof planejarRecebimentoEntregaOS>[0]["avarias"],
                })
              : null;

          if (planoDuasFormas?.modo === "manter_pendente") {
            if (contaExistente) {
              await supabase.from("contas").update({
                descricao: descricaoConta,
                nome: `OS ${ordem.numero_os} - ${formData.clienteNome}`,
              }).eq("id", contaExistente.id);
            }
            const fatiaPaga = planoDuasFormas.fatias.find((f) => f.forma !== planoDuasFormas.formaAPrazo);
            await registrarParteAPrazoContaOS({
              userId: effectiveUserId,
              numeroOS: ordem.numero_os,
              total,
              valorAPrazo: planoDuasFormas.valorAPrazo,
              recebidoAteAgora: planoDuasFormas.recebidoAteAgora,
              formaRecebida: fatiaPaga?.forma ?? null,
              dataRecebimento: (ordem as { data_caixa?: string | null }).data_caixa ?? dataHoje(),
              dataVencimento: dataVencConta,
              novaConta: {
                nome: `OS ${ordem.numero_os} - ${formData.clienteNome}`,
                recorrente: false,
                categoria: "Serviços",
                descricao: descricaoConta,
                user_id: effectiveUserId,
                empresa_id: empresaIdDaOS,
              },
            });
          } else if (contaExistente) {
            // Se a OS já está entregue/garantia e a forma de pagamento não é mais "a prazo",
            // a conta deve refletir como recebida (evita ficar presa em "pendente" após editar o pagamento)
            const jaEntregueOuGarantia = formData.status === "entregue" || formData.status === "garantia";
            const deveMarcarRecebido = jaEntregueOuGarantia && formData.formaPagamento !== "a_prazo";
            const dataRecebimentoConta = dataHoje();

            // Atualizar conta existente com novos valores
            await supabase.from("contas").update({
              valor: saldoRestante > 0 ? saldoRestante : total,
              valor_pago: entradaPaga > 0 ? entradaPaga : null,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              forma_pagamento: entradaPaga > 0 ? (formData.formaPagamentoEntrada as any) : null,
              descricao: descricaoConta,
              nome: `OS ${ordem.numero_os} - ${formData.clienteNome}`,
              data_vencimento: dataVencConta,
              ...(deveMarcarRecebido
                ? { status: "recebido", data: dataRecebimentoConta, data_pagamento: dataRecebimentoConta }
                : {}),
            }).eq("id", contaExistente.id);
          } else {
            // Criar nova conta
            await supabase.from("contas").insert({
              nome: `OS ${ordem.numero_os} - ${formData.clienteNome}`,
              tipo: "receber",
              valor: saldoRestante > 0 ? saldoRestante : total,
              data: dataVencConta || dataHoje(),
              data_vencimento: dataVencConta,
              valor_pago: entradaPaga > 0 ? entradaPaga : null,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              forma_pagamento: entradaPaga > 0 ? (formData.formaPagamentoEntrada as any) : null,
              os_numero: ordem.numero_os,
              status: "pendente",
              recorrente: false,
              categoria: "Serviços",
              descricao: descricaoConta,
              user_id: effectiveUserId,
              empresa_id: empresaIdDaOS,
            });
          }
        } else {
          // Total zerou (serviços removidos) → remover conta vinculada e limpar entrada
          const { data: contaExistente } = await supabase
            .from("contas")
            .select("id")
            .eq("user_id", effectiveUserId)
            .eq("os_numero", ordem.numero_os)
            .eq("tipo", "receber")
            .maybeSingle();

          if (contaExistente) {
            await supabase.from("contas").delete().eq("id", contaExistente.id);
          }
        }
      }

      // === CRIAR/ATUALIZAR CONTAS A PAGAR PARA PEÇAS NA EDIÇÃO ===
      if (ordem.numero_os) {
        // Contas já casadas com uma linha nesta edição: com o mesmo serviço/peça
        // repetido, cada linha fica com uma conta (em vez de a busca achar
        // várias e criar outra a cada salvamento).
        const contasPecaJaUsadas = new Set<string>();
        for (const servico of formData.servicos) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const s = servico as any;
          const pecaValor = s.peca_valor ?? s.custo ?? 0;
          if (s.peca_status_pagamento === 'a_pagar' && pecaValor > 0) {
            const pecaNome = s.peca_nome || s.nome;
            const fornecedorNome = s.peca_fornecedor_nome ? ` - ${s.peca_fornecedor_nome}` : '';
            const nomeConta = `Peça: ${pecaNome}${fornecedorNome} (OS ${ordem.numero_os})`;

            // Verificar se já existe conta para esta peça nesta OS (prefere a de
            // nome idêntico; ainda não usada por outra linha desta edição)
            const { data: contasPecaMesmoNome } = await supabase
              .from("contas")
              .select("id, nome")
              .eq("user_id", effectiveUserId)
              .eq("os_numero", ordem.numero_os)
              .eq("tipo", "pagar")
              .ilike("nome", `%Peça:%${pecaNome}%`)
              .order("created_at", { ascending: true });
            const livres = (contasPecaMesmoNome || []).filter(c => !contasPecaJaUsadas.has(c.id));
            const contaPecaExistente = livres.find(c => c.nome === nomeConta) ?? livres[0];
            if (contaPecaExistente) contasPecaJaUsadas.add(contaPecaExistente.id);

            if (contaPecaExistente) {
              await supabase.from("contas").update({
                nome: nomeConta,
                valor: Number(pecaValor),
                data: s.peca_data_pagamento || dataHoje(),
                fornecedor_id: s.peca_fornecedor_id || null,
                descricao: `Peça "${pecaNome}" utilizada no serviço "${s.nome}" - OS ${ordem.numero_os}`,
              }).eq("id", contaPecaExistente.id);
            } else {
              await supabase.from("contas").insert({
                nome: nomeConta,
                tipo: "pagar",
                valor: Number(pecaValor),
                data: s.peca_data_pagamento || dataHoje(),
                status: "pendente",
                recorrente: false,
                categoria: "Fornecedores",
                descricao: `Peça "${pecaNome}" utilizada no serviço "${s.nome}" - OS ${ordem.numero_os}`,
                fornecedor_id: s.peca_fornecedor_id || null,
                os_numero: ordem.numero_os,
                user_id: effectiveUserId,
                empresa_id: empresaIdDaOS,
              });
            }
          }
        }
      }

      // === AJUSTE RETROATIVO DE CAIXA(S) FECHADO(S) ===
      // Se a forma/valor de pagamento de uma OS já entregue mudou e o caixa
      // daquele período já foi fechado, corrige os totais congelados dele.
      // Nunca bloqueia o salvamento (erros são logados internamente).
      if (ordem.numero_os) {
        const contaDepois = await lerContaDaOS(effectiveUserId, ordem.numero_os);

        const dataSaidaDepois =
          formData.status === "entregue"
            ? (formData.dataSaida ? formData.dataSaida.toISOString() : new Date().toISOString())
            : null;

        const ordemBaseCaixa = ordem as unknown as OrdemParaCaixa & { data_caixa?: string | null };
        await ajustarCaixasFechadosOS({
          ordemAntes: { ...ordemBaseCaixa },
          ordemDepois: {
            ...ordemBaseCaixa,
            status: formData.status,
            forma_pagamento: formData.formaPagamento || null,
            ...colunasSegundaForma,
            avarias: avariasData as unknown as OrdemParaCaixa["avarias"],
            total: total > 0 ? total : null,
            created_at: formData.dataEntrada.toISOString(),
            data_saida: dataSaidaDepois,
            // A edição pelo wizard não altera a "Data no caixa" definida na entrega.
            data_caixa: ordemBaseCaixa.data_caixa ?? null,
          },
          statusContaAntes: statusContaAntesOS,
          statusContaDepois: contaDepois?.status ?? null,
          userIdCaixa: effectiveUserId,
          empresaId: empresaId,
        });
      }

      toast({
        // O aviso BRANDO (fallback do tipo do formulário) NÃO deixa o título
        // como "precisa de revisão" — a comissão foi calculada normalmente.
        title: resultadoAdicionais?.status === "falhou"
          ? "Ordem atualizada — aparelhos adicionais não gravados"
          : falhaTecnicosOS ? "Ordem atualizada — técnicos por serviço não gravados"
          : tecnicosAdicionaisRes.aviso ? "Ordem atualizada — técnicos adicionais não gravados"
          : avisoComissaoTexto ? "Ordem atualizada — comissão precisa de revisão" : "Ordem atualizada",
        description: ["A ordem de serviço foi atualizada com sucesso.", falhaTecnicosOS ? AVISO_FALHA_TECNICOS_OS : null, tecnicosAdicionaisRes.aviso, avisoAdicionaisToast(resultadoAdicionais, dispositivosAdicionais), avisoComissaoTexto, avisoComissaoBrando]
          .filter(Boolean)
          .join(" "),
        ...(resultadoAdicionais?.status === "falhou" || falhaTecnicosOS || tecnicosAdicionaisRes.aviso ? { variant: "destructive" as const } : {}),
      });
      window.dispatchEvent(new Event("os-salva"));
    } else {
      // Criar nova ordem
      const numeroOS = await gerarNumeroOSComRetry(effectiveUserId, async (numero) => {
        const resultadoInsert = await
        supabase.from("ordens_servico").insert([{
          numero_os: numero,
          cliente_id: clienteId!,
          user_id: effectiveUserId,
          dispositivo_tipo: formData.dispositivoTipo,
          dispositivo_marca: formData.dispositivoMarca,
          dispositivo_modelo: formData.dispositivoModelo,
          dispositivo_cor: formData.dispositivoCor,
          dispositivo_numero_serie: formData.dispositivoNumeroSerie,
          dispositivo_imei: formData.dispositivoIMEI,
          localizacao_fisica: formData.localizacaoFisica || null,
          // Retirada prevista: sem horário não envia as colunas novas (funciona sem a migration).
          ...camposRetiradaParaGravar(formData.retirada, null, Date.now()),
          defeito_relatado: formData.defeitoRelatado,
          senha_desbloqueio: encryptValue(formData.senhaDesbloqueio.valor),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          avarias: avariasData as any,
          total: total > 0 ? total : null,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          forma_pagamento: (formData.formaPagamento as any) || null,
          ...colunasSegundaForma,
          servico_id: primeiroServicoId,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_fornecedor_id: (primeiroServico as any)?.fornecedor_id || null,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_status_pagamento: (primeiroServico as any)?.status_pagamento || 'pago',
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          servico_data_pagamento: (primeiroServico as any)?.data_pagamento || null,
          tempo_garantia: formData.tempoGarantia,
          funcionario_id: tecnicoId || funcionarioId || null,
          tipo_servico_id: tipoServicoId || null,
          comissao_tipo_snapshot: comissaoTipoSnapshot,
          comissao_valor_snapshot: comissaoValorSnapshot,
          comissao_calculada_snapshot: comissaoCalculadaSnapshot,
          tipo_servico_nome_snapshot: tipoServicoNomeSnapshot,
          status: formData.status || "aguardando_aprovacao",
          nao_conta_limite: primeiraOsOnboarding === true,
          created_at: formData.dataEntrada.toISOString(),
          data_saida: formData.status === "entregue"
            ? (formData.dataSaida ? formData.dataSaida.toISOString() : new Date().toISOString())
            : null,
          empresa_id: empresaId,
          origem_cliente: formData.origemCliente || null,
          tipo_midia: formData.tipoMidia || null,
        }]);
        // Banco sem as colunas da 2ª forma: mensagem clara em vez do erro do PostgREST.
        return resultadoInsert.error
          ? { ...resultadoInsert, error: traduzirErroGravacaoSegundaFormaOS(resultadoInsert.error) }
          : resultadoInsert;
      });

      // === SALVAR TÉCNICOS DA OS (INSERT) ===
      // Buscar o ID da OS recém-criada
      const { data: osCriada } = await supabase
        .from("ordens_servico")
        .select("id")
        .eq("numero_os", numeroOS)
        .eq("user_id", effectiveUserId)
        .maybeSingle();
      osIdSalva = osCriada?.id ?? null;
      numeroOSSalva = numeroOS;

      // === DISPOSITIVOS ADICIONAIS (só se a tela enviou a lista) ===
      resultadoAdicionais = await gravarAdicionais(osCriada?.id ?? null);

      if (osCriada) {
        const resTecnicosCreate = await salvarTecnicosOS(osCriada.id, tecnicosOS, formData.servicos, total, tipoServicoId, formData.dispositivoMarca, idsServicoValidos, dadosComissaoTecnicos);
        aplicarAvisoTecnicosOS(resTecnicosCreate);
      }

      // === TÉCNICOS ADICIONAIS (só se a tela enviou a lista) ===
      await gravarTecnicosAdicionais(osCriada?.id ?? null, tecnicoId || funcionarioId || null);

      // === BAIXA NO ESTOQUE E REGISTRO DE VENDAS PARA PRODUTOS/PEÇAS ===
      // Estoque lido do banco na hora (não o valor carregado na tela) e cada
      // baixa gravada como linha "utilizado na OS" — ver lib/ordemServico/estoqueItensOS.
      if (formData.produtos.length > 0) {
        await baixarEstoqueNovaOS(
          { userId: effectiveUserId, numeroOS, clienteId, formaPagamento: formData.formaPagamento },
          formData.produtos,
        );
      }

      // === CRIAR CONTA A RECEBER PARA TODA OS COM VALOR ===
      if (total > 0) {
        const dadosPag = avariasData.dados_pagamento;
        const temEntrada = formData.mostrarEntrada && formData.valorEntrada > 0;
        const entradaPaga = temEntrada ? formData.valorEntrada : 0;

        await criarContaAReceberOS({
          numeroOS,
          clienteId,
          clienteNome: formData.clienteNome,
          defeitoRelatado: formData.defeitoRelatado,
          total,
          entradaPaga,
          formaPagamentoEntrada: temEntrada ? formData.formaPagamentoEntrada : undefined,
          dataVencimentoPrazo: dadosPag?.data_vencimento_prazo,
          effectiveUserId,
          // Mesma loja gravada na OS acima.
          empresaId,
        });
      }

      // === CRIAR CONTAS A PAGAR PARA PEÇAS COM STATUS "A PAGAR" ===
      for (const servico of formData.servicos) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const s = servico as any;
        const pecaValor = s.peca_valor ?? s.custo ?? 0;
        if (s.peca_status_pagamento === 'a_pagar' && pecaValor > 0) {
          const pecaNome = s.peca_nome || s.nome;
          const fornecedorNome = s.peca_fornecedor_nome ? ` - ${s.peca_fornecedor_nome}` : '';
          await supabase.from("contas").insert({
            nome: `Peça: ${pecaNome}${fornecedorNome} (OS ${numeroOS})`,
            tipo: "pagar",
            valor: Number(pecaValor),
            data: s.peca_data_pagamento || dataHoje(),
            status: "pendente",
            recorrente: false,
            categoria: "Fornecedores",
            descricao: `Peça "${pecaNome}" utilizada no serviço "${s.nome}" - OS ${numeroOS}`,
            fornecedor_id: s.peca_fornecedor_id || null,
            os_numero: numeroOS,
            user_id: effectiveUserId,
            empresa_id: empresaId,
          });
        }
      }

      // === REGISTRAR TAXA DE CARTÃO NO FINANCEIRO ===
      // Saldo em duas formas: uma conta "Taxa de Cartão" por parte de cartão,
      // sobre o valor da parte (mesma regra da entrega). Uma forma: como sempre.
      const segundaFormaCriacao = segundaFormaDoEstadoOS(formData.pagamentoDuplo);
      if (segundaFormaCriacao && total > 0) {
        const entradaCriacao = formData.mostrarEntrada ? formData.valorEntrada : 0;
        const contasTaxa = montarContasTaxaCartaoOS(
          taxasDoPagamentoDuploOS({
            formaPrimeira: formData.formaPagamento,
            saldo: Math.max(0, total - entradaCriacao),
            estado: formData.pagamentoDuplo,
            bandeiraPrimeira: bandeiraSelecionada,
            parcelasPrimeira: formData.numeroParcelas,
            taxasAtivas,
            calcularTaxa,
          }),
          { numeroOS, dataCaixa: dataHoje(), userId: effectiveUserId, empresaId, formatar: formatCurrency },
        );
        const novasTaxas = contasTaxaParaLancarOS([], contasTaxa);
        if (novasTaxas.length > 0) {
          const { error: taxaError } = await supabase.from("contas").insert(novasTaxas);
          if (taxaError) console.error("[OS] Erro ao registrar taxa de cartão:", taxaError);
        }
      } else if (bandeiraSelecionada && bandeiraSelecionada !== "nenhuma" && total > 0) {
        const taxaSel = taxasAtivas.find(t => t.id === bandeiraSelecionada);
        console.log("[OS] Taxa cartão - bandeira:", bandeiraSelecionada, "taxaSel:", taxaSel, "formaPagamento:", formData.formaPagamento);
        if (taxaSel) {
          const { percentual, valor: valorTaxa } = calcularTaxa(taxaSel, formData.formaPagamento, formData.numeroParcelas, total);
          console.log("[OS] Taxa cartão - percentual:", percentual, "valorTaxa:", valorTaxa, "total:", total);
          if (valorTaxa > 0) {
            const { error: taxaError } = await supabase.from("contas").insert({
              nome: `Taxa Cartão ${taxaSel.bandeira} - OS ${numeroOS}`,
              tipo: "pagar" as const,
              valor: valorTaxa,
              data: dataHoje(),
              status: "pago" as const,
              recorrente: false,
              categoria: "Taxa de Cartão",
              descricao: `Taxa ${percentual}% da bandeira ${taxaSel.bandeira} sobre OS ${numeroOS} (${formatCurrency(total)})`,
              os_numero: numeroOS,
              user_id: effectiveUserId,
              empresa_id: empresaId,
            });
            if (taxaError) {
              console.error("[OS] Erro ao registrar taxa de cartão:", taxaError);
            } else {
              console.log("[OS] Taxa de cartão registrada com sucesso:", valorTaxa);
            }
          }
        }
      }

      // Tracking de evento e atualização do onboarding
      trackOSCriada(numeroOS, !!clienteId, !!formData.dispositivoModelo);

      // Verificar se precisa navegar para próximo passo
      const { data: onboardingData } = await supabase
        .from('user_onboarding')
        .select('step_lucro_visualizado')
        .eq('user_id', user.id)
        .maybeSingle();

      // Atualizar progresso do onboarding
      await supabase.rpc('update_onboarding_step', {
        _user_id: user.id,
        _step: 'os_criada'
      });

      // Disparar confetti de celebração
      dispararConfetti('celebracao');

      toast({
        title: resultadoAdicionais?.status === "falhou"
          ? "Ordem criada — aparelhos adicionais não gravados"
          : falhaTecnicosOS ? "Ordem criada — técnicos por serviço não gravados"
          : tecnicosAdicionaisRes.aviso ? "Ordem criada — técnicos adicionais não gravados"
          : avisoComissaoTexto ? "Ordem criada — comissão precisa de revisão" : "Ordem criada",
        description: [`Ordem de serviço ${numeroOS} criada com sucesso.`, falhaTecnicosOS ? AVISO_FALHA_TECNICOS_OS : null, tecnicosAdicionaisRes.aviso, avisoAdicionaisToast(resultadoAdicionais, dispositivosAdicionais), avisoComissaoTexto, avisoComissaoBrando]
          .filter(Boolean)
          .join(" "),
        ...(resultadoAdicionais?.status === "falhou" || falhaTecnicosOS || tecnicosAdicionaisRes.aviso ? { variant: "destructive" as const } : {}),
      });

      window.dispatchEvent(new Event("os-salva"));

      // Disparar evento de notificação automática
      dispatchEvent("SERVICE_ORDER_CREATED", {
        numero_os: numeroOS,
        clienteNome: formData.clienteNome,
      });

      // Navegar para próximo passo se ainda não visualizou lucro e tem acesso ao módulo.
      // Suprimido quando a OS vem do card "Primeiros Passos": ali o usuário deve
      // continuar no Dashboard, sem ser jogado para /financeiro.
      // Também suprimido se os adicionais falharam: o assistente fica aberto (ver abaixo).
      if (!primeiraOsOnboarding && !onboardingData?.step_lucro_visualizado && temAcessoModulo('financeiro')
        && resultadoAdicionais?.status !== "falhou") {
        setTimeout(() => navigate('/financeiro'), 1000);
      }
    }

    onSuccess();
    // Adicionais não gravados: o assistente fica aberto com o que o usuário
    // preencheu, para a tela tentar de novo (etapa 5b). A OS já está salva.
    if (resultadoAdicionais?.status !== "falhou") onOpenChange(false);
    return {
      osId: osIdSalva,
      numeroOS: numeroOSSalva,
      adicionais: resultadoAdicionais,
      // Só aparece quando houve gravação: sem a lista, o retorno é o de sempre.
      ...(tecnicosAdicionaisRes.gravados === null ? {} : { tecnicosAdicionaisGravados: tecnicosAdicionaisRes.gravados }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (error: any) {
    if (error?.message === "TECNICO_OBRIGATORIO") return;
    // Nada foi gravado: a tela mostra o diálogo e salva de novo com a decisão.
    if (error instanceof ConfirmacaoClienteNecessaria) throw error;

    console.error("Erro ao salvar ordem:", error);

    let mensagemErro = "Não foi possível salvar a ordem de serviço.";

    if (error?.code === "23505") {
      mensagemErro = "Número da ordem de serviço já existe. Tentando novamente...";
    } else if (error?.message?.includes("JWT")) {
      mensagemErro = "Sua sessão expirou. Por favor, faça login novamente.";
    } else if (error?.message) {
      mensagemErro = error.message;
    }

    toast({
      title: "Erro ao salvar ordem",
      description: mensagemErro,
      variant: "destructive",
    });
    return undefined;
  }
}
