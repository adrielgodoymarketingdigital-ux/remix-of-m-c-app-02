import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/layout/AppLayout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useClientes } from "@/hooks/useClientes";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useFuncionarios } from "@/hooks/useFuncionarios";
import { usePodeVerRelatorioDoDia } from "@/hooks/usePodeVerRelatorioDoDia";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { empresaIdHerdado, papelDeGravacao, precisaDaMatriz, resolverLojaGravacao } from "@/lib/multiempresas/resolverLojaGravacao";
import { buscarMatrizId } from "@/lib/multiempresas/identidadeGravacao";
import { ShoppingCart, Plus, Layout, Settings, CreditCard, DollarSign, History, XCircle, Info, ShoppingBag, Smartphone, Settings2, Banknote, QrCode, Clock, ArrowDownCircle, UserRound, ShieldCheck, FileText, ClipboardCheck } from "lucide-react";
import { DialogSelecionarItem, ItemVenda } from "@/components/pdv/DialogSelecionarItem";
import { DialogConfiguracaoLayoutPDV } from "@/components/pdv/DialogConfiguracaoLayoutPDV";
import { DialogPersonalizarReciboVendaSobDemanda, ItemMenuPersonalizarReciboVenda } from "@/components/vendas/recibo-config/AcessoPersonalizarReciboVenda";
import { DialogAberturaCaixa } from "@/components/pdv/DialogAberturaCaixa";
import { DialogFechamentoCaixa } from "@/components/pdv/DialogFechamentoCaixa";
import { DialogHistoricoCaixas } from "@/components/pdv/DialogHistoricoCaixas";
import { DialogStatusCaixa } from "@/components/pdv/DialogStatusCaixa";
import { PagamentoDuplo } from "@/components/pdv/PagamentoDuplo";
import { useCaixa } from "@/hooks/useCaixa";
import { AvisoRelogioAparelho } from "@/components/pdv/AvisoRelogioAparelho";
import { relogioServidor } from "@/lib/horaBrasilia/relogioServidor";
import { Caixa } from "@/types/caixa";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ItemCarrinho } from "@/components/pdv/ItemCarrinho";
import { SelecionadorCliente } from "@/components/pdv/SelecionadorCliente";
import { formatCurrency } from "@/lib/formatters";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useNomesFormaPagamento } from "@/hooks/useNomesFormaPagamento";
import { ComNegrito } from "@/components/i18n/ComNegrito";
import i18n from "@/lib/i18n/instancia";
import { z } from "zod";
import { useEventDispatcher } from "@/hooks/useEventDispatcher";
import { Dispositivo } from "@/types/dispositivo";
import { Cliente } from "@/types/cliente";
import { toast as sonnerToast } from "sonner";
import { DialogReciboPDV, DadosReciboPDV } from "@/components/pdv/DialogReciboPDV";
import { ConfiguracaoTaxasCartao } from "@/components/configuracoes/ConfiguracaoTaxasCartao";
import { SeletorBandeiraCartao } from "@/components/pdv/SeletorBandeiraCartao";
import { useTaxasCartao } from "@/hooks/useTaxasCartao";
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { useNotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import { useAndamentoNotaVenda } from "@/hooks/useNotaVenda";
import { DialogFecharPedido, type PedidoParaFechar } from "@/components/pdv/fechamento/DialogFecharPedido";
import { DialogAndamentoNota } from "@/components/pdv/fechamento/DialogAndamentoNota";
import { DialogAoFecharVenda } from "@/components/pdv/fechamento/DialogAoFecharVenda";
import { type AcaoFechar, corpoEmissaoVenda } from "@/lib/fiscal/pdvNota";
import { linhasDoPedido } from "@/lib/fiscal/pedidoPDV";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DialogVendaAvulsa } from "@/components/pdv/DialogVendaAvulsa";
import { DialogDispositivoEntrada } from "@/components/pdv/DialogDispositivoEntrada";
import { useFormasPagamentoCustomizadas } from "@/hooks/useFormasPagamentoCustomizadas";
import { DialogFormasPagamentoConfig } from "@/components/pdv/DialogFormasPagamentoConfig";
import { DialogSangria } from "@/components/pdv/DialogSangria";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DadosEntradaTroca,
  FormaDevolucao,
  NOME_FORMA_TROCA_TOTAL,
  NOMES_FORMA_DEVOLUCAO,
  MENSAGEM_TROCA_MAIOR_QUE_ITENS_SEM_PECA,
  calcularDevolucao,
  calcularTotaisComTroca,
  devolucaoPassaDaGaveta,
  planejarTroca,
  ratearPorPeso,
  valorSegundaFormaItem,
  valoresContaReceberComTroca,
} from "@/lib/vendas/trocaPDV";
import { linkConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";
import { ContextoEntradaTroca, ProgressoEntradaTroca, registrarEntradaTroca } from "@/lib/vendas/registrarEntradaTroca";
import { camposGarantiaVenda, congelarTextosDaVenda, escolhaGarantiaValida, type ResultadoTextosVenda, textoACongelar } from "@/lib/garantias/vendaGarantia";
import { repositorioTextosSupabase } from "@/lib/garantias/textosVendaSupabase";

/**
 * Timestamp UTC completo do instante atual (ex.: "2026-09-27T00:13:55.178Z"),
 * não uma data de calendário local — apesar do nome anterior ("dataLocalHoje")
 * sugerir o contrário. Correto para colunas timestamptz (ex.: vendas.data):
 * o Postgres guarda o instante exato, sem ambiguidade de fuso.
 *
 * ⚠️ NÃO usar como valor de coluna `date` pura (ex.: contas.data) — nesse
 * caso o Postgres trunca pra data usando o fuso da SESSÃO do banco (UTC),
 * não Brasília, e uma venda feita entre 21h e meia-noite (horário de
 * Brasília) grava a data do dia UTC seguinte. Esse uso já existe abaixo
 * (contas a receber de venda a prazo) e não foi corrigido nesta entrega —
 * ver DIVIDA-TECNICA.md.
 */
const agoraISO = (): string => relogioServidor.agoraISO();

// Entrada da troca que não foi cadastrada depois da venda gravada: guardada no
// navegador para o "Tentar novamente" sobreviver a recarregar a página.
interface EntradaTrocaPendente {
  dados: DadosEntradaTroca;
  ctx: ContextoEntradaTroca;
  progresso: ProgressoEntradaTroca;
  erro: string;
}
const CHAVE_ENTRADA_PENDENTE = "pdv_entrada_troca_pendente";
// Toasts e mensagens: lidos na hora (podem sair depois de um await; ver convencoes.md, item 10).
const tPDV = (chave: string, opcoes?: Record<string, unknown>) => i18n.t(chave, { ns: "pdv", ...opcoes });
const lerEntradaPendente = (): EntradaTrocaPendente | null => {
  try {
    const salvo = localStorage.getItem(CHAVE_ENTRADA_PENDENTE);
    return salvo ? (JSON.parse(salvo) as EntradaTrocaPendente) : null;
  } catch {
    return null;
  }
};
const salvarEntradaPendente = (pendente: EntradaTrocaPendente | null) => {
  try {
    if (pendente) localStorage.setItem(CHAVE_ENTRADA_PENDENTE, JSON.stringify(pendente));
    else localStorage.removeItem(CHAVE_ENTRADA_PENDENTE);
  } catch {
    // sem storage (aba anônima etc.): o alerta só não sobrevive a recarregar
  }
};

const clienteSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(100),
  telefone: z.string().trim().max(20).optional(),
  cpf: z.string().trim().max(14).optional(),
  endereco: z.string().trim().max(200).optional(),
});

const FormasPagamentoIcones: Record<string, React.ReactNode> = {
  dinheiro: <Banknote className="h-4 w-4 text-emerald-600" />,
  pix: (
    <svg viewBox="0 0 24 24" className="h-4 w-4 fill-teal-500" xmlns="http://www.w3.org/2000/svg">
      <path d="M11.9999 0C5.3723 0 0 5.3723 0 12s5.3723 12 11.9999 12C18.6277 24 24 18.6277 24 12S18.6277 0 11.9999 0zm4.4284 14.7933l-2.4046 2.4046c-.6093.6093-1.6471.6093-2.2564 0L9.3633 14.793c-.1406-.1406-.3315-.2197-.5302-.2197H7.2384a.4688.4688 0 01-.4688-.4688v-4.209c0-.1241.0493-.243.1372-.3308l2.7735-2.7736c.6093-.6093 1.6471-.6093 2.2564 0l2.4046 2.4046c.1406.1406.3315.2197.5302.2197h1.4297c.1241 0 .243.0493.3308.1372l.7032.7031a.4688.4688 0 010 .6628l-.7032.7032a.4677.4677 0 01-.3308.1372h-1.4297c-.1987 0-.3896.0791-.5302.2197z"/>
    </svg>
  ),
  debito: <CreditCard className="h-4 w-4 text-blue-500" />,
  credito: <CreditCard className="h-4 w-4 text-violet-500" />,
  credito_parcelado: <CreditCard className="h-4 w-4 text-violet-400" />,
  a_receber: <Clock className="h-4 w-4 text-amber-500" />,
};

/** Fiscal 9: o que a pessoa escolheu no resumo do pedido. */
interface EscolhaFechamento {
  acao: AcaoFechar;
  entendeNotaReal: boolean;
}

const PDV = () => {
  const navigate = useNavigate();
  const podeVerRelatorioDoDia = usePodeVerRelatorioDoDia();
  const location = useLocation();
  const { toast } = useToast();
  // Textos: namespace "pdv"; moeda: useFormatadores (conta).
  const { t } = useTranslation("pdv");
  const fmt = useFormatadores();
  const nomesForma = useNomesFormaPagamento();
  const textoBloqueioTroca = (bloqueio: string) => (bloqueio === MENSAGEM_TROCA_MAIOR_QUE_ITENS_SEM_PECA ? t("pagina.troca.bloqueio") : bloqueio);
  const { clientes, refetch: carregarClientes, criarCliente } = useClientes({ modoSilencioso: true });
  const { lojaUserId, funcionarioId, isFuncionario, funcionarioEmpresaId } = useFuncionarioPermissoes();
  // Passa lojaUserId como override para garantir que busca os funcionários do dono,
  // independente de empresaAtiva no contexto (que causaria retorno vazio)
  const { funcionarios } = useFuncionarios(lojaUserId);
  const { empresaAtiva: empresaAtivaCtx, isProprietario } = useEmpresa();
  const { dispatchEvent } = useEventDispatcher();
  const [loading, setLoading] = useState(true);
  const [finalizando, setFinalizando] = useState(false);
  const [dialogItemAberto, setDialogItemAberto] = useState(false);
  const [dialogReciboAberto, setDialogReciboAberto] = useState(false);
  const [dialogLayoutAberto, setDialogLayoutAberto] = useState(false);
  const [dialogReciboConfigAberto, setDialogReciboConfigAberto] = useState(false);
  const [dialogTaxasCartaoAberto, setDialogTaxasCartaoAberto] = useState(false);
  const [dialogAberturaCaixaAberto, setDialogAberturaCaixaAberto] = useState(false);
  const [dialogFechamentoCaixaAberto, setDialogFechamentoCaixaAberto] = useState(false);
  const [dialogHistoricoCaixasAberto, setDialogHistoricoCaixasAberto] = useState(false);
  const [dialogStatusCaixaAberto, setDialogStatusCaixaAberto] = useState(false);
  const [dialogVendaAvulsaAberto, setDialogVendaAvulsaAberto] = useState(false);
  const [dialogDispositivoEntradaAberto, setDialogDispositivoEntradaAberto] = useState(false);
  // Entrada da troca: só dados na tela até a venda ser finalizada (ver registrarEntradaTroca).
  const [entradaTroca, setEntradaTroca] = useState<DadosEntradaTroca | null>(null);
  const valorDispositivoEntrada = entradaTroca?.valorEntrada ?? 0;
  // Fase 2: aparelho recebido vale mais que a venda → a diferença volta ao cliente.
  const [formaDevolucao, setFormaDevolucao] = useState<FormaDevolucao | null>(null);
  const [confirmacaoGaveta, setConfirmacaoGaveta] = useState<{ devolucao: number; gaveta: number; escolha: EscolhaFechamento | null } | null>(null);
  const [entradaPendente, setEntradaPendenteEstado] = useState<EntradaTrocaPendente | null>(lerEntradaPendente);
  const [registrandoEntrada, setRegistrandoEntrada] = useState(false);
  const setEntradaPendente = (pendente: EntradaTrocaPendente | null) => {
    salvarEntradaPendente(pendente);
    setEntradaPendenteEstado(pendente);
  };
  const { formas: formasCustomizadas } = useFormasPagamentoCustomizadas(empresaAtivaCtx);
  const [dialogFormasPagamentoAberto, setDialogFormasPagamentoAberto] = useState(false);
  const [dialogSangriaAberto, setDialogSangriaAberto] = useState(false);
  const { caixaAtual, caixaEstaAberto, carregarCaixaAtual, abrirCaixa, fecharCaixa, estimarDinheiroNaGaveta } = useCaixa();
  const [pagamentoDuploAtivo, setPagamentoDuploAtivo] = useState(false);
  const [valorPrimeiraPagamento, setValorPrimeiraPagamento] = useState(0);
  const [segundaFormaPagamento, setSegundaFormaPagamento] = useState("");
  const [valorSegundaPagamento, setValorSegundaPagamento] = useState(0);
  const [dataPrevistaSegundaForma, setDataPrevistaSegundaForma] = useState("");
  const [tipoRecebimentoSegunda, setTipoRecebimentoSegunda] = useState<"a_vista" | "parcelado">("a_vista");
  const [numParcelasSegunda, setNumParcelasSegunda] = useState(2);
  const [datasParcelasSegunda, setDatasParcelasSegunda] = useState<string[]>([]);
  const [dadosRecibo, setDadosRecibo] = useState<DadosReciboPDV | null>(null);
  const [bandeiraSelecionada, setBandeiraSelecionada] = useState("");
  const { taxasAtivas, calcularTaxa } = useTaxasCartao();
  // Fiscal 9: sem a nota de produtos disponível, nada abaixo aparece e a venda fecha como sempre.
  const fiscalVenda = useNotaVendaDisponivel();
  const andamentoNota = useAndamentoNotaVenda(t("notaVenda.motivoPadrao"));
  const [pedidoParaFechar, setPedidoParaFechar] = useState<PedidoParaFechar | null>(null);
  const [dialogAoFecharAberto, setDialogAoFecharAberto] = useState(false);

  // Funcionário selecionado para a venda
  const [funcionarioSelecionadoId, setFuncionarioSelecionadoId] = useState<string | null>(null);

  // Pré-selecionar funcionário logado quando os dados carregarem
  useEffect(() => {
    if (isFuncionario && funcionarioId) {
      setFuncionarioSelecionadoId(funcionarioId);
    }
  }, [isFuncionario, funcionarioId]);

  // Dados do cliente
  const [clienteSelecionado, setClienteSelecionado] = useState<Cliente | null>(null);

  // Carrinho
  const [itensCarrinho, setItensCarrinho] = useState<ItemVenda[]>([]);
  // A venda aberta só existe nesta tela: sair sem avisar perderia os itens.
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);
  const irParaConfiguracoes = () => navigate(linkConfiguracoes("vendas"));
  const abrirConfiguracoes = () =>
    itensCarrinho.length > 0 || entradaTroca ? setConfirmandoSaida(true) : irParaConfiguracoes();
  const [descontoValor, setDescontoValor] = useState(0);
  const [tipoDesconto, setTipoDesconto] = useState<"valor" | "porcentagem">("valor");
  const [formaPagamento, setFormaPagamento] = useState("");
  const [numeroParcelas, setNumeroParcelas] = useState(2);
  const [dataPrevistaRecebimento, setDataPrevistaRecebimento] = useState("");
  const [tipoRecebimento, setTipoRecebimento] = useState<"a_vista" | "parcelado">("a_vista");
  const [numParcelasReceber, setNumParcelasReceber] = useState(2);
  const [datasParcelasReceber, setDatasParcelasReceber] = useState<string[]>([]);

  useEffect(() => {
    checkAuth();
    carregarClientes();

    // Verificar se há dispositivo selecionado
    const state = location.state as { dispositivoSelecionado?: Dispositivo; entradaTrocaInicial?: DadosEntradaTroca | null; garantiaEscolhida?: unknown };
    if (state?.dispositivoSelecionado) {
      const dispositivo = state.dispositivoSelecionado;
      
      // Adicionar dispositivo ao carrinho
      const itemVenda: ItemVenda = {
        id: dispositivo.id,
        tipo: 'dispositivo',
        nome: `${dispositivo.marca} ${dispositivo.modelo}`,
        preco: dispositivo.preco || 0,
        custo: dispositivo.custo || 0,
        quantidade: 1,
        estoque: dispositivo.quantidade,
        dispositivo_id: dispositivo.id,
        imei_dispositivo: dispositivo.imei || undefined,
        imei: dispositivo.imei || undefined,
        imei2: dispositivo.imei2 || undefined,
        condicao: dispositivo.condicao || undefined,
        tempo_garantia: dispositivo.tempo_garantia,
        cor: (dispositivo as any).cor || undefined,
        capacidade_gb: (dispositivo as any).capacidade_gb || undefined,
        numero_serie: (dispositivo as any).numero_serie || undefined,
        // Fase B de "Minhas garantias": garantia escolhida no cartão (só com o seletor novo).
        ...(escolhaGarantiaValida(state.garantiaEscolhida) ? { garantia_escolhida: state.garantiaEscolhida } : {}),
      };
      
      setItensCarrinho([itemVenda]);
      if (state.entradaTrocaInicial && state.entradaTrocaInicial.valorEntrada > 0) {
        setEntradaTroca(state.entradaTrocaInicial);
      }
      sonnerToast.success(tPDV("pagina.toast.dispositivoAdicionado"));
      
      // Limpar state
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, []);

  const checkAuth = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      navigate("/auth");
    }
    setLoading(false);
  };

  const adicionarItem = (item: ItemVenda) => {
    const itemExistente = itensCarrinho.find((i) => i.id === item.id);
    if (itemExistente) {
      const novaQuantidade = itemExistente.quantidade + item.quantidade;
      // Validar estoque para dispositivos e produtos
      if (item.estoque !== undefined && novaQuantidade > item.estoque) {
        toast({
          title: tPDV("pagina.toast.quantidadeInsuficiente"),
          description: tPDV("pagina.toast.estoqueDisponivel", { quantidade: item.estoque }),
          variant: "destructive",
        });
        return;
      }
      setItensCarrinho((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? { ...i, quantidade: novaQuantidade }
            : i
        )
      );
    } else {
      setItensCarrinho((prev) => [...prev, item]);
    }
  };

  const removerItem = (id: string) => {
    setItensCarrinho((prev) => {
      const novosItens = prev.filter((item) => item.id !== id);
      const itemRemovido = prev.find(item => item.id === id);
      if (itemRemovido?.tipo === "dispositivo" && !novosItens.some(i => i.tipo === "dispositivo")) {
        setEntradaTroca(null);
      }
      return novosItens;
    });
  };

  const atualizarQuantidade = (id: string, quantidade: number) => {
    setItensCarrinho((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const maxQtd = item.estoque !== undefined ? Math.min(quantidade, item.estoque) : quantidade;
          return { ...item, quantidade: Math.max(1, maxQtd) };
        }
        return item;
      })
    );
  };

  const atualizarPreco = (id: string, preco: number) => {
    setItensCarrinho((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, preco: Math.max(0, preco) } : item
      )
    );
  };

  const calcularSubtotal = () => {
    return itensCarrinho.reduce(
      (acc, item) => acc + item.preco * item.quantidade,
      0
    );
  };

  // Calcula o valor real do desconto (em R$) baseado no tipo selecionado
  const calcularDescontoReal = () => {
    const sub = calcularSubtotal();
    if (tipoDesconto === "porcentagem") {
      return Math.min(sub, (sub * descontoValor) / 100);
    }
    return Math.min(sub, descontoValor);
  };

  // Diferença calculada sem esconder a entrada maior que a venda (situação "maior" bloqueia).
  const calcularTotaisVenda = () =>
    calcularTotaisComTroca({ subtotal: calcularSubtotal(), desconto: calcularDescontoReal(), valorEntrada: valorDispositivoEntrada });

  /**
   * Quanto o cliente paga (dinheiro/pix/cartão/a receber), já sem a troca.
   * Sem troca: exatamente a conta de antes (sem arredondar em centavos), para
   * pagamento duplo, taxa de cartão e 2ª forma gravarem os mesmos valores.
   */
  const calcularTotal = () => {
    const totais = calcularTotaisVenda();
    return totais.valorEntrada > 0 ? totais.aPagar : Math.max(0, calcularSubtotal() - calcularDescontoReal());
  };

  /**
   * Plano da troca (valor_troca por linha, fatia da 2ª forma por item, bloqueio
   * de peça) com o estado atual da tela. null = venda sem troca. Usado na tela,
   * na validação e na gravação, para os três verem exatamente o mesmo plano.
   */
  const calcularPlanoTroca = (totais = calcularTotaisVenda()) => {
    if (totais.valorEntrada <= 0) return null;
    const trocaPagaTudo = totais.cobreTudo;
    const forma = trocaPagaTudo ? "outro" : formaPagamento;
    const duplo = pagamentoDuploAtivo && !trocaPagaTudo;
    const parcelasReceber = forma === "a_receber" && tipoRecebimento === "parcelado" ? numParcelasReceber : 1;
    const descontoPorItem = calcularDescontoReal() / Math.max(1, itensCarrinho.length);
    return planejarTroca({
      itens: itensCarrinho.map((i) => ({ bruto: i.preco * i.quantidade, desconto: descontoPorItem, peca: i.tipo === "peca" })),
      parcelasPorItem: itensCarrinho.map(() => parcelasReceber),
      valorTroca: totais.valorEntrada,
      valorSegunda: duplo && valorSegundaPagamento > 0 ? valorSegundaPagamento : 0,
      // Troca igual ou maior que o total: cada linha fica líquida em zero (inclusive peça),
      // com o desconto rateado proporcionalmente ao valor do item.
      ...(trocaPagaTudo ? { cobreTudo: { descontoTotal: calcularDescontoReal() } } : {}),
    });
  };

  const labelFormaPagamento: Record<string, string> = {
    dinheiro: "Dinheiro",
    pix: "PIX",
    debito: "Débito",
    credito: "Crédito",
    credito_parcelado: "Crédito Parcelado",
    a_receber: "A Receber",
  };

  const getLabelFormaPagamento = (forma: string): string => {
    if (labelFormaPagamento[forma]) return labelFormaPagamento[forma];
    if (forma.startsWith("custom_")) {
      const id = forma.replace("custom_", "");
      return formasCustomizadas.find(f => f.id === id)?.nome || forma;
    }
    return forma;
  };

  const resolverFormaPagamentoBanco = (forma: string): string => {
    if (forma.startsWith("custom_")) return "outro";
    return forma;
  };

  const handleConfirmarDispositivoEntrada = (dados: DadosEntradaTroca) => {
    setEntradaTroca(dados);
    setDialogDispositivoEntradaAberto(false);
    sonnerToast.success(tPDV("pagina.toast.entradaIncluida", { valor: fmt.moeda(dados.valorEntrada) }));
  };

  /** Repete só o cadastro do aparelho da troca (a venda já foi gravada), reaproveitando o que já foi gravado. */
  const tentarNovamenteEntrada = async () => {
    if (!entradaPendente || registrandoEntrada) return;
    setRegistrandoEntrada(true);
    const progresso = { ...entradaPendente.progresso };
    const resultado = await registrarEntradaTroca(entradaPendente.dados, entradaPendente.ctx, progresso);
    setRegistrandoEntrada(false);
    if (resultado.ok) {
      setEntradaPendente(null);
      sonnerToast.success(tPDV("pagina.toast.entradaCadastrada"));
      return;
    }
    console.error(`[PDV] etapa=entrada da troca (${resultado.etapa}) — nova tentativa`, { grupoVenda: entradaPendente.ctx.grupoVenda, erro: resultado.mensagem, progresso });
    setEntradaPendente({ ...entradaPendente, progresso, erro: resultado.mensagem });
  };

  const validarVenda = () => {
    if (itensCarrinho.length === 0) {
      toast({
        title: tPDV("pagina.toast.erro"),
        description: tPDV("pagina.toast.semItens"),
        variant: "destructive",
      });
      return false;
    }

    const totais = calcularTotaisVenda();
    if (totais.exigeFormaDevolucao && !formaDevolucao) {
      toast({ title: tPDV("pagina.toast.devolucaoTitulo"), description: tPDV("pagina.toast.devolucaoDescricao", { dinheiro: nomesForma.curto.dinheiro, pix: nomesForma.pixAvulsa }), variant: "destructive" });
      return false;
    }
    const bloqueioTroca = calcularPlanoTroca(totais)?.bloqueio;
    if (bloqueioTroca) {
      toast({ title: tPDV("pagina.toast.trocaMaior"), description: textoBloqueioTroca(bloqueioTroca), variant: "destructive" });
      return false;
    }
    // Só uma entrada pendente por vez (o "Tentar novamente" guarda uma); vendas sem troca seguem livres.
    if (entradaPendente && totais.valorEntrada > 0) {
      toast({
        title: tPDV("pagina.toast.trocaPendenteTitulo"),
        description: tPDV("pagina.toast.trocaPendenteDescricao"),
        variant: "destructive",
      });
      return false;
    }
    // Troca igual ao total: não há pagamento, então não há forma nem datas a validar.
    if (!totais.exigeFormaPagamento) return true;

    if (!formaPagamento) {
      toast({
        title: tPDV("pagina.toast.erro"),
        description: tPDV("pagina.toast.selecioneForma"),
        variant: "destructive",
      });
      return false;
    }

    if (pagamentoDuploAtivo && segundaFormaPagamento === "a_receber") {
      if (tipoRecebimentoSegunda === "a_vista" && !dataPrevistaSegundaForma) {
        toast({
          title: tPDV("pagina.toast.erro"),
          description: tPDV("pagina.toast.dataSegundaForma"),
          variant: "destructive",
        });
        return false;
      }
      if (tipoRecebimentoSegunda === "parcelado") {
        if (datasParcelasSegunda.some(d => !d) || datasParcelasSegunda.length < numParcelasSegunda) {
          toast({
            title: tPDV("pagina.toast.erro"),
            description: tPDV("pagina.toast.datasSegundaForma"),
            variant: "destructive",
          });
          return false;
        }
      }
    }

    if (formaPagamento === "a_receber") {
      if (tipoRecebimento === "a_vista" && !dataPrevistaRecebimento) {
        toast({
          title: tPDV("pagina.toast.erro"),
          description: tPDV("pagina.toast.dataPrevista"),
          variant: "destructive",
        });
        return false;
      }
      if (tipoRecebimento === "parcelado") {
        const datasVazias = datasParcelasReceber.some(d => !d);
        if (datasVazias || datasParcelasReceber.length < numParcelasReceber) {
          toast({
            title: tPDV("pagina.toast.erro"),
            description: tPDV("pagina.toast.datasParcelas"),
            variant: "destructive",
          });
          return false;
        }
      }
    }

    return true;
  };

  /** Clique em "Finalizar Venda": com a nota de produtos disponível, mostra antes o resumo do pedido. */
  const clicarFinalizar = () => {
    if (!fiscalVenda.disponivel) {
      void finalizarVenda();
      return;
    }
    if (!validarVenda()) return;
    const totais = calcularTotaisVenda();
    const forma = totais.cobreTudo ? "outro" : resolverFormaPagamentoBanco(formaPagamento);
    const duplo = pagamentoDuploAtivo && !totais.cobreTudo && !!segundaFormaPagamento && valorSegundaPagamento > 0;
    setPedidoParaFechar({
      data: dataBrasiliaISO(),
      cliente: clienteSelecionado,
      itens: itensCarrinho.map(({ id, nome, quantidade, preco }) => ({ id, nome, quantidade, preco })),
      desconto: calcularDescontoReal(),
      troca: totais.valorEntrada,
      total: calcularTotal(),
      linhas: linhasDoPedido(itensCarrinho, calcularDescontoReal(), totais.valorEntrada, {
        forma,
        segundaForma: duplo ? resolverFormaPagamentoBanco(segundaFormaPagamento) : null,
        valorSegunda: duplo ? valorSegundaPagamento : null,
        parcelasReceber: forma === "a_receber" && tipoRecebimento === "parcelado" ? numParcelasReceber : 1,
      }),
    });
  };

  const finalizarVenda = async (gavetaConfirmada = false, escolha: EscolhaFechamento | null = null) => {
    if (!validarVenda()) return;

    // Devolução em dinheiro maior que o dinheiro estimado na gaveta: avisa e pede
    // confirmação (não bloqueia). Sem estimativa (erro de leitura), segue sem avisar.
    const totaisAntes = calcularTotaisVenda();
    if (totaisAntes.exigeFormaDevolucao && formaDevolucao === "dinheiro" && !gavetaConfirmada && caixaAtual?.id) {
      const devolucao = calcularDevolucao(totaisAntes.valorEntrada, calcularPlanoTroca(totaisAntes)?.trocaAplicada ?? totaisAntes.trocaAplicada);
      const gaveta = await estimarDinheiroNaGaveta(caixaAtual.id);
      if (gaveta !== null && devolucaoPassaDaGaveta({ valorDevolucao: devolucao, forma: "dinheiro", dinheiroNaGaveta: gaveta })) {
        setConfirmacaoGaveta({ devolucao, gaveta, escolha });
        return;
      }
    }

    setFinalizando(true);
    try {
      await relogioServidor.sincronizar();

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      // Verificar se é gerente de filial
      const { data: gerenteFilialData } = await supabase
        .from("empresa_usuarios")
        .select("proprietario_id, empresa_id")
        .eq("gerente_id", user.id)
        .maybeSingle();

      // User ID para registrar: proprietário da filial (se gerente) > dono da loja (se funcionário) > próprio ID
      const userIdParaVenda = gerenteFilialData?.proprietario_id || lojaUserId || user.id;

      // Empresa ID (regra única em resolverLojaGravacao): gerente → filial dele;
      // funcionário → loja dele (sem loja = matriz); dono → empresa ativa ou matriz.
      // Matriz que não dá para ler fica null — nunca bloqueia a venda.
      const entradaLoja = {
        papel: papelDeGravacao({ ehGerente: !!gerenteFilialData?.proprietario_id, ehFuncionario: isFuncionario }),
        gerenteEmpresaId: gerenteFilialData?.empresa_id ?? null,
        funcionarioEmpresaId,
        isProprietario,
        empresaAtiva: empresaAtivaCtx,
      };
      const matrizIdPDV = precisaDaMatriz(entradaLoja) ? await buscarMatrizId(userIdParaVenda) : null;
      const empresaIdPDV: string | null = resolverLojaGravacao({ ...entradaLoja, matrizId: matrizIdPDV });

      // Usar cliente selecionado
      const clienteId = clienteSelecionado?.id || null;

      // Gerar ID de grupo para vincular todas as vendas desta transação
      const grupoVendaId = crypto.randomUUID();

      // Troca igual ou maior que o total: grava a forma "Troca" (outro + [forma:Troca],
      // enum existente), sem pagamento duplo nem taxa de cartão. Maior: a diferença
      // vira devolução ao cliente (vendas_trocas.valor_devolvido).
      const totais = calcularTotaisVenda();
      const temTroca = totais.valorEntrada > 0;
      const trocaPagaTudo = totais.cobreTudo;
      const forma = trocaPagaTudo ? "outro" : formaPagamento;
      const formaBanco = trocaPagaTudo ? "outro" : resolverFormaPagamentoBanco(formaPagamento);
      const nomeForma = trocaPagaTudo ? NOME_FORMA_TROCA_TOTAL : getLabelFormaPagamento(formaPagamento);
      const sufixoForma = trocaPagaTudo || formaPagamento.startsWith("custom_");
      const duplo = pagamentoDuploAtivo && !trocaPagaTudo;

      // Calcular desconto proporcional por item
      const valorDescontoManualPorItem = calcularDescontoReal() / itensCarrinho.length;

      // Troca: valor_troca por linha (soma exata = entrada, nunca em peça) e, com
      // pagamento duplo, a fatia da 2ª forma de cada item. Sem troca o plano é null:
      // valor_troca nem vai no insert e a 2ª forma é gravada como sempre.
      const plano = calcularPlanoTroca(totais);
      if (plano?.bloqueio) throw new Error(plano.bloqueio); // validarVenda já barra; defesa extra
      const trocaPorLinha = plano ? plano.trocaPorLinha : null;
      const segundaPorItem = plano?.segundaPorItem ?? null;
      // Troca sem pagamento duplo: desconto dividido entre os itens em centavos exatos, só para as contas a receber.
      const descontoContasComTroca = trocaPorLinha && !duplo ? ratearPorPeso(calcularDescontoReal(), itensCarrinho.map(() => 1)) : null;
      const valorDevolucao = plano && totais.exigeFormaDevolucao ? calcularDevolucao(totais.valorEntrada, plano.trocaAplicada) : 0;

      const vendasRegistradas = [];

      // Fase B de "Minhas garantias": texto do termo CONGELADO, um por texto
      // distinto, em nome do dono da venda (só aparelhos com o seletor novo;
      // sem nenhum, nada é consultado). Nunca impede a venda: se falhar, o item
      // fica sem garantia_texto_id e o aviso aparece no fim.
      let textosGarantia: ResultadoTextosVenda = { textoIdPorItem: [], falhas: 0 };
      if (itensCarrinho.some((i) => textoACongelar(i))) {
        try {
          textosGarantia = await congelarTextosDaVenda(repositorioTextosSupabase(supabase), userIdParaVenda, itensCarrinho);
        } catch (erroTexto) {
          console.error("[PDV] texto da garantia não gravado; a venda segue", erroTexto);
          textosGarantia = { textoIdPorItem: [], falhas: itensCarrinho.filter((i) => textoACongelar(i)).length };
        }
      }

      for (const [idxItem, item] of itensCarrinho.entries()) {
        // Peças são tratadas como produtos no banco (tipo_produto só aceita 'produto' ou 'dispositivo')
        const tipoParaBanco = item.tipo === "dispositivo" ? "dispositivo" : "produto";
        
        // IDs para o banco
        // - Dispositivo: usa dispositivo_id
        // - Produto: usa produto_id
        // - Peça: usa peca_id (NÃO usa produto_id, pois produto_id tem FK para produtos)
        const dispositivoId = item.tipo === "dispositivo" ? (item.dispositivo_id || item.id) : null;

        let produtoId: string | null = null;
        let pecaId: string | null = null;

        if (item.tipo === "produto") {
          produtoId = item.produto_id || item.id;
        }

        if (item.tipo === "peca") {
          pecaId = item.peca_id || item.id;
        }

        console.log(
          `[PDV] Item: ${item.nome}, Tipo: ${item.tipo}, ID: ${item.id}, produto_id: ${item.produto_id}, peca_id: ${item.peca_id}, Final produtoId: ${produtoId}, Final pecaId: ${pecaId}`
        );
        
        // Determinar parcelas para "a_receber"
        const isParceladoReceber = forma === "a_receber" && tipoRecebimento === "parcelado";
        const totalParcelas = isParceladoReceber ? numParcelasReceber : 1;
        // Total bruto do item (SEM desconto — o desconto é salvo separadamente em valor_desconto_manual)
        // A tela de vendas subtrai o desconto na exibição para mostrar o valor cobrado ao cliente
        const totalBrutoItem = item.preco * item.quantidade;
        const valorPorParcela = totalBrutoItem / totalParcelas;
        // Troca que cobre tudo: desconto proporcional ao valor do item (plano). Senão, o de sempre.
        const descontoPorParcela = (plano?.descontoPorItem ? plano.descontoPorItem[idxItem] : valorDescontoManualPorItem) / totalParcelas;
        // Venda com troca: conta a receber = o que o cliente ainda deve do item, por parcela (null = conta de sempre).
        const contasComTroca = descontoContasComTroca && trocaPorLinha
          ? valoresContaReceberComTroca({
              bruto: totalBrutoItem,
              desconto: descontoContasComTroca[idxItem],
              trocaPorParcela: trocaPorLinha[idxItem],
              duplo,
            })
          : null;

        for (let parcIdx = 0; parcIdx < totalParcelas; parcIdx++) {
          let dataPrevisao: string | null = null;
          if (forma === "a_receber") {
            if (isParceladoReceber) {
              dataPrevisao = datasParcelasReceber[parcIdx] || null;
            } else {
              dataPrevisao = dataPrevistaRecebimento || null;
            }
          }

          const vendaData = {
            tipo: tipoParaBanco as "produto" | "dispositivo",
            cliente_id: clienteId,
            dispositivo_id: dispositivoId,
            produto_id: produtoId,
            peca_id: pecaId,
            quantidade: item.quantidade,
            // Registro principal guarda o total BRUTO do item (sem desconto)
            // O desconto fica em valor_desconto_manual e é subtraído na exibição
            // Em pagamento duplo: total bruto do item (a tela de Vendas usa este valor para exibir
            // o total da venda; o fechamento de caixa é quem precisa ratear entre as 2 formas)
            // Em parcelado a_receber: valor por parcela (bruto / número de parcelas)
            total: duplo ? totalBrutoItem : valorPorParcela,
            custo_unitario: isParceladoReceber ? (item.custo || 0) / totalParcelas : item.custo,
            forma_pagamento: formaBanco as "dinheiro" | "pix" | "debito" | "credito" | "credito_parcelado" | "a_receber" | "outro",
            user_id: userIdParaVenda,
            empresa_id: empresaIdPDV,
            // `data` não é enviada: o banco grava a hora do servidor (default now()).
            data_prevista_recebimento: dataPrevisao,
            recebido: forma !== "a_receber",
            grupo_venda: grupoVendaId,
            valor_desconto_manual: descontoPorParcela,
            funcionario_id: funcionarioSelecionadoId || null,
            parcela_numero: isParceladoReceber ? parcIdx + 1 : null,
            total_parcelas: isParceladoReceber ? totalParcelas : null,
            // Salva o nome do item como fallback (usado quando o join com dispositivos/produtos falha por RLS)
            // Quando forma customizada, sufixo "[forma:NomeDaForma]" preserva o nome real para exibição
            observacoes: sufixoForma
              ? `${item.nome || ""} [forma:${nomeForma}]`.trim()
              : item.nome || null,
            // Se houver pagamento duplo, guarda a 2ª forma no registro principal para exibição
            segunda_forma_pagamento: (duplo && segundaFormaPagamento) ? resolverFormaPagamentoBanco(segundaFormaPagamento) : null,
            valor_segunda_forma: (duplo && valorSegundaPagamento > 0) ? (segundaPorItem?.[idxItem] ?? valorSegundaPagamento) : null,
            imei_dispositivo: item.tipo === "dispositivo" ? (item.imei_dispositivo || null) : null,
            tempo_garantia: item.tipo === "dispositivo" ? (item.tempo_garantia ?? null) : null,
            ...(trocaPorLinha ? { valor_troca: trocaPorLinha[idxItem][parcIdx] } : {}),
            // Garantia escolhida (fase B): {} no fluxo antigo → linha igual à de sempre.
            ...camposGarantiaVenda(item, textosGarantia.textoIdPorItem[idxItem]),
          };

          const { data: venda, error: vendaError } = await supabase
            .from("vendas")
            .insert([vendaData])
            .select()
            .single();

          if (vendaError) throw vendaError;

          if (venda) {
            vendasRegistradas.push(venda);

            // Marcar IMEI individual como vendido
            if (item.tipo === "dispositivo" && item.imei_dispositivo) {
              await supabase
                .from("dispositivo_imeis")
                .update({ vendido: true, venda_id: venda.id })
                .eq("dispositivo_id", item.dispositivo_id || item.id)
                .eq("imei", item.imei_dispositivo);
            }

            // Criar lançamento em Contas a Receber para vendas a prazo
            if (forma === "a_receber") {
              const nomeItem = item.nome || "Item";
              const nomeCliente = clienteSelecionado?.nome || "Cliente avulso";
              const sufixoParcela = isParceladoReceber ? ` (${parcIdx + 1}/${totalParcelas})` : "";
              const valorBaseConta = duplo
                ? totalBrutoItem - (segundaPorItem?.[idxItem] ?? valorSegundaPagamento)
                : vendaData.total;
              // Com troca, a conta é só o que o cliente ainda deve (com o desconto; no duplo, como antes).
              const valorPrimeiraForma = contasComTroca
                ? contasComTroca[parcIdx]
                : trocaPorLinha
                  ? Math.max(0, valorBaseConta - trocaPorLinha[idxItem][parcIdx])
                  : valorBaseConta;

              await supabase.from("contas").insert({
                nome: `Venda - ${nomeItem} - ${nomeCliente}${sufixoParcela}`,
                tipo: "receber",
                valor: valorPrimeiraForma,
                data: dataPrevisao || agoraISO(),
                data_vencimento: dataPrevisao || null,
                status: "pendente",
                recorrente: false,
                categoria: "Vendas",
                descricao: `venda_id:${venda.id}`,
                user_id: userIdParaVenda,
                // Conta da venda herda a loja da venda que a originou.
                empresa_id: empresaIdHerdado(venda),
              });
            }
          }
        }

        // Atualizar estoque na tabela correta
        if (item.tipo === "dispositivo") {
          const dispositivoIdParaEstoque = item.dispositivo_id || item.id;
          
          // Buscar quantidade atual do banco para evitar estoque desatualizado
          const { data: dispAtual, error: fetchError } = await supabase
            .from("dispositivos")
            .select("quantidade")
            .eq("id", dispositivoIdParaEstoque)
            .single();
          
          if (fetchError) throw fetchError;
          
          const estoqueAtual = dispAtual?.quantidade ?? item.estoque;
          const novaQuantidade = Math.max(0, estoqueAtual - item.quantidade);
          
          const { error: estoqueError } = await supabase
            .from("dispositivos")
            .update({
              quantidade: novaQuantidade,
              vendido: novaQuantidade === 0,
            })
            .eq("id", dispositivoIdParaEstoque);

          if (estoqueError) throw estoqueError;
        } else if (item.tipo === "produto") {
          const { error: estoqueError } = await supabase
            .from("produtos")
            .update({
              quantidade: item.estoque - item.quantidade,
            })
            .eq("id", item.id);

          if (estoqueError) throw estoqueError;
        } else if (item.tipo === "peca") {
          const { error: estoqueError } = await supabase
            .from("pecas")
            .update({
              quantidade: item.estoque - item.quantidade,
            })
            .eq("id", item.id);

          if (estoqueError) throw estoqueError;
        }
      }

      // === REGISTRAR SEGUNDA FORMA DE PAGAMENTO ===
      if (duplo && segundaFormaPagamento && valorSegundaPagamento > 0) {
        const isParceladoSegunda = segundaFormaPagamento === "a_receber" && tipoRecebimentoSegunda === "parcelado";
        const totalParcelasSegunda = isParceladoSegunda ? numParcelasSegunda : 1;

        for (const [idxItem, item] of itensCarrinho.entries()) {
          const tipoParaBanco = item.tipo === "dispositivo" ? "dispositivo" : "produto";
          const dispositivoId = item.tipo === "dispositivo" ? (item.dispositivo_id || item.id) : null;
          let produtoId: string | null = null;
          let pecaId: string | null = null;
          if (item.tipo === "produto") produtoId = item.produto_id || item.id;
          if (item.tipo === "peca") pecaId = item.peca_id || item.id;
          // Com troca: a mesma fatia gravada na linha principal, dividida em centavos exatos entre as parcelas.
          const parcelasDaFatia = segundaPorItem
            ? ratearPorPeso(segundaPorItem[idxItem], Array.from({ length: totalParcelasSegunda }, () => 1))
            : null;

          for (let parcIdx = 0; parcIdx < totalParcelasSegunda; parcIdx++) {
            const valorItemSegundaParcela = parcelasDaFatia
              ? parcelasDaFatia[parcIdx]
              : valorSegundaFormaItem({
                  itemBruto: item.preco * item.quantidade,
                  subtotal: calcularSubtotal(),
                  totalAPagar: calcularTotal(),
                  valorSegunda: valorSegundaPagamento,
                  temTroca: false,
                }) / totalParcelasSegunda;

            let dataPrevisaoSegunda: string | null = null;
            if (segundaFormaPagamento === "a_receber") {
              if (isParceladoSegunda) {
                dataPrevisaoSegunda = datasParcelasSegunda[parcIdx] || null;
              } else {
                dataPrevisaoSegunda = dataPrevistaSegundaForma || null;
              }
            }

            const vendaSegundaForma = {
              tipo: tipoParaBanco as "produto" | "dispositivo",
              cliente_id: clienteId,
              dispositivo_id: dispositivoId,
              produto_id: produtoId,
              peca_id: pecaId,
              quantidade: item.quantidade,
              total: valorItemSegundaParcela,
              custo_unitario: 0,
              forma_pagamento: resolverFormaPagamentoBanco(segundaFormaPagamento) as "dinheiro" | "pix" | "debito" | "credito" | "credito_parcelado" | "a_receber" | "outro",
              user_id: userIdParaVenda,
              empresa_id: empresaIdPDV,
              // `data` não é enviada: o banco grava a hora do servidor (default now()).
              data_prevista_recebimento: dataPrevisaoSegunda,
              recebido: segundaFormaPagamento !== "a_receber",
              grupo_venda: grupoVendaId,
              valor_desconto_manual: 0,
              funcionario_id: funcionarioSelecionadoId || null,
              parcela_numero: isParceladoSegunda ? parcIdx + 1 : null,
              total_parcelas: isParceladoSegunda ? totalParcelasSegunda : null,
              // Marca como registro auxiliar de pagamento duplo — não aparece na listagem de vendas
              observacoes: "pagamento_duplo_secundario",
            };

            const { data: vendaSegunda, error: errSegunda } = await supabase
              .from("vendas")
              .insert([vendaSegundaForma])
              .select()
              .single();

            if (errSegunda) {
              console.error("[PDV] Erro ao registrar segunda forma:", errSegunda);
            }

            if (vendaSegunda && segundaFormaPagamento === "a_receber") {
              const sufixoParcela = isParceladoSegunda ? ` (${parcIdx + 1}/${totalParcelasSegunda})` : "";
              await supabase.from("contas").insert({
                nome: `Venda - ${item.nome} - ${clienteSelecionado?.nome || "Cliente avulso"}${sufixoParcela} (2ª forma)`,
                tipo: "receber",
                valor: valorItemSegundaParcela,
                data: dataPrevisaoSegunda || agoraISO(),
                data_vencimento: dataPrevisaoSegunda || null,
                status: "pendente",
                recorrente: false,
                categoria: "Vendas",
                descricao: `venda_id:${vendaSegunda.id}`,
                user_id: userIdParaVenda,
                empresa_id: empresaIdPDV,
              });
            }
          }
        }
      }

      // === REGISTRAR TAXA DE CARTÃO NO FINANCEIRO ===
      if (!trocaPagaTudo && bandeiraSelecionada && bandeiraSelecionada !== "nenhuma") {
        const taxaSel = taxasAtivas.find(t => t.id === bandeiraSelecionada);
        console.log("[PDV] Taxa cartão - bandeira:", bandeiraSelecionada, "taxaSel:", taxaSel, "formaPagamento:", formaPagamento);
        if (taxaSel) {
          const totalVenda = calcularTotal();
          const { percentual, valor: valorTaxa } = calcularTaxa(taxaSel, formaPagamento, numeroParcelas, totalVenda);
          console.log("[PDV] Taxa cartão - percentual:", percentual, "valorTaxa:", valorTaxa, "totalVenda:", totalVenda);
          if (valorTaxa > 0) {
            const { error: taxaError } = await supabase.from("contas").insert({
              nome: `Taxa Cartão ${taxaSel.bandeira} - Venda PDV`,
              tipo: "pagar" as const,
              valor: valorTaxa,
              data: agoraISO(),
              status: "pago" as const,
              recorrente: false,
              categoria: "Taxa de Cartão",
              descricao: `Taxa ${percentual}% da bandeira ${taxaSel.bandeira} sobre venda de ${formatCurrency(totalVenda)}`,
              user_id: userIdParaVenda,
              // Mesma loja das linhas da venda.
              empresa_id: empresaIdPDV,
            });
            if (taxaError) {
              console.error("[PDV] Erro ao registrar taxa de cartão:", taxaError);
            } else {
              console.log("[PDV] Taxa de cartão registrada com sucesso:", valorTaxa);
            }
          }
        }
      }

      // === ENTRADA DA TROCA: só depois que as linhas da venda foram gravadas ===
      let entradaFalhou = false;
      if (entradaTroca && temTroca) {
        const pendente: EntradaTrocaPendente = {
          dados: entradaTroca,
          ctx: {
            userId: userIdParaVenda,
            empresaId: empresaIdPDV,
            grupoVenda: grupoVendaId,
            caixaId: caixaAtual?.id ?? null,
            devolucao: valorDevolucao > 0 && formaDevolucao ? { valor: valorDevolucao, forma: formaDevolucao } : null,
          },
          progresso: {},
          erro: "",
        };
        const resultado = await registrarEntradaTroca(pendente.dados, pendente.ctx, pendente.progresso);
        if (!resultado.ok) {
          entradaFalhou = true;
          console.error(`[PDV] etapa=entrada da troca (${resultado.etapa})`, { grupoVenda: grupoVendaId, erro: resultado.mensagem, progresso: pendente.progresso });
          setEntradaPendente({ ...pendente, erro: resultado.mensagem });
        }
      }

      toast({
        title: tPDV("pagina.toast.finalizada"),
        description: tPDV("pagina.toast.finalizadaTotal", { valor: fmt.moeda(calcularTotal()) }),
        duration: 3000,
      });
      if (entradaFalhou) {
        toast({ title: tPDV("pagina.entradaPendente.titulo"), description: tPDV("pagina.entradaPendente.mensagem"), variant: "destructive", duration: 10000 });
      }
      if (textosGarantia.falhas > 0) {
        sonnerToast.warning(tPDV("pagina.toast.garantiaSemTexto"), { duration: 10000 });
      }

      // Disparar evento de notificação automática
      dispatchEvent("SALE_CREATED", {
        total: calcularTotal().toFixed(2),
        clienteNome: clienteSelecionado?.nome || "Cliente avulso",
        grupoVendaId,
      });

      // Preparar dados completos para o recibo com TODOS os itens
      if (vendasRegistradas.length > 0) {
        const dadosParaRecibo: DadosReciboPDV = {
          itens: [...itensCarrinho], // Clonar para preservar estado
          cliente: clienteSelecionado,
          subtotal: calcularSubtotal(),
          descontoManual: calcularDescontoReal(),
          descontoCupom: 0,
          total: calcularTotal(),
          formaPagamento: forma,
          nomeFormaPagamento: nomeForma,
          numeroParcelas: forma === "credito_parcelado" ? numeroParcelas : undefined,
          troca: temTroca && entradaTroca
            ? {
                aparelho: {
                  marca: entradaTroca.aparelho.marca,
                  modelo: entradaTroca.aparelho.modelo,
                  capacidadeGb: entradaTroca.aparelho.capacidadeGb,
                  cor: entradaTroca.aparelho.cor,
                  imei: entradaTroca.aparelho.imei,
                  imei2: entradaTroca.aparelho.imei2 ?? null,
                },
                valorEntrada: totais.valorEntrada,
                cancelada: false,
                valorDevolvido: valorDevolucao,
                formaDevolucao: valorDevolucao > 0 ? formaDevolucao : null,
              }
            : undefined,
          // Hora gravada pelo banco na venda.
          data: vendasRegistradas[0]?.data ?? agoraISO(),
          grupoVendaId: grupoVendaId,
          numeroVenda: vendasRegistradas[0]?.numero_venda ?? null,
          empresaId: empresaIdPDV,
          pagamentoDuplo: duplo && segundaFormaPagamento ? {
            valorPrimeira: valorPrimeiraPagamento,
            segundaForma: segundaFormaPagamento,
            nomeSegundaForma: getLabelFormaPagamento(segundaFormaPagamento),
            valorSegunda: valorSegundaPagamento,
          } : undefined,
        };

        setDadosRecibo(dadosParaRecibo);
        // Sem o resumo do pedido (escolha null), o recibo abre sempre, como antes.
        if (!escolha || escolha.acao === "comprovante") setDialogReciboAberto(true);
        // A venda já está gravada: a nota corre à parte e nunca a desfaz.
        if (escolha?.acao === "nota" && fiscalVenda.ambiente) {
          void andamentoNota.iniciar(corpoEmissaoVenda(grupoVendaId, fiscalVenda.ambiente, escolha.entendeNotaReal));
        }
      }

      // Limpar formulário
      setItensCarrinho([]);
      setClienteSelecionado(null);
      // Manter funcionário selecionado se for funcionário logado; limpar se for dono
      if (!isFuncionario) setFuncionarioSelecionadoId(null);
      setDescontoValor(0);
      setTipoDesconto("valor");
      setFormaPagamento("");
      setNumeroParcelas(2);
      setDataPrevistaRecebimento("");
      setTipoRecebimento("a_vista");
      setNumParcelasReceber(2);
      setDatasParcelasReceber([]);
      setBandeiraSelecionada("");
      setPagamentoDuploAtivo(false);
      setValorPrimeiraPagamento(0);
      setSegundaFormaPagamento("");
      setValorSegundaPagamento(0);
      setDataPrevistaSegundaForma("");
      setTipoRecebimentoSegunda("a_vista");
      setNumParcelasSegunda(2);
      setDatasParcelasSegunda([]);
      setEntradaTroca(null);
      setFormaDevolucao(null);
    } catch (error: any) {
      console.error("Erro ao finalizar venda:", error);
      toast({
        title: tPDV("pagina.toast.erroFinalizar"),
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setFinalizando(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        {t("pagina.carregando")}
      </div>
    );
  }

  const subtotal = calcularSubtotal();
  const totaisVenda = calcularTotaisVenda();
  const total = calcularTotal();
  const planoTrocaTela = calcularPlanoTroca(totaisVenda);
  const bloqueioTroca = planoTrocaTela?.bloqueio ?? null;
  const devolucaoTela = totaisVenda.exigeFormaDevolucao
    ? calcularDevolucao(totaisVenda.valorEntrada, planoTrocaTela?.trocaAplicada ?? totaisVenda.trocaAplicada)
    : 0;

  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-auto">
        <AvisoRelogioAparelho className="mb-6" />
        {entradaPendente && (
          <Alert variant="destructive" className="mb-6">
            <AlertTitle>{t("pagina.entradaPendente.titulo")}</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{t("pagina.entradaPendente.mensagem")}</p>
              <p className="text-xs">
                {t("pagina.entradaPendente.detalhe", {
                  aparelho: `${entradaPendente.dados.aparelho.marca} ${entradaPendente.dados.aparelho.modelo}`,
                  valor: fmt.moeda(entradaPendente.dados.valorEntrada),
                  erro: entradaPendente.erro,
                })}
              </p>
              <Button size="sm" variant="outline" onClick={tentarNovamenteEntrada} disabled={registrandoEntrada}>
                {registrandoEntrada ? t("pagina.entradaPendente.cadastrando") : t("pagina.entradaPendente.tentarNovamente")}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="mb-6 sm:mb-8">
          <h1 className="text-xl sm:text-3xl font-semibold mb-1 leading-tight break-normal">
            {t("pagina.titulo")}
          </h1>
          <p className="text-muted-foreground text-xs sm:text-base">{t("pagina.subtitulo")}</p>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 lg:flex lg:flex-row gap-2 sm:gap-3 mb-6 sm:mb-8">
          <button
            type="button"
            onClick={() => setDialogVendaAvulsaAberto(true)}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
          >
            <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-violet-500/10 text-violet-600">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
              {t("pagina.atalhos.vendaAvulsa")}
            </span>
          </button>

          {!caixaEstaAberto ? (
            <button
              type="button"
              onClick={() => setDialogAberturaCaixaAberto(true)}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
            >
              <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-green-500/10 text-green-600">
                <DollarSign className="h-5 w-5" />
              </span>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
                {t("pagina.atalhos.abrirCaixa")}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDialogFechamentoCaixaAberto(true)}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
            >
              <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-red-500/10 text-red-600">
                <XCircle className="h-5 w-5" />
              </span>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
                {t("pagina.atalhos.fecharCaixa")}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!caixaAtual}
            onClick={() => setDialogSangriaAberto(true)}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent disabled:opacity-40 disabled:pointer-events-none"
          >
            <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <ArrowDownCircle className="h-5 w-5" />
            </span>
            <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
              {t("pagina.atalhos.sangria")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDialogStatusCaixaAberto(true)}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
          >
            <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-sky-500/10 text-sky-600">
              <Info className="h-5 w-5" />
            </span>
            <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
              {t("pagina.atalhos.statusCaixa")}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDialogHistoricoCaixasAberto(true)}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
          >
            <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-blue-500/10 text-blue-600">
              <History className="h-5 w-5" />
            </span>
            <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
              {t("pagina.atalhos.historico")}
            </span>
          </button>

          {podeVerRelatorioDoDia && (
            <button
              type="button"
              data-testid="pdv-relatorio-do-dia"
              onClick={() => navigate("/relatorio-do-dia")}
              className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
            >
              <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                <ClipboardCheck className="h-5 w-5" />
              </span>
              <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
                {t("pagina.atalhos.relatorioDoDia")}
              </span>
            </button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 sm:p-4 lg:p-3 lg:w-28 lg:shrink-0 text-center transition-colors hover:bg-accent"
              >
                <span className="flex h-10 w-10 sm:h-11 sm:w-11 lg:h-9 lg:w-9 items-center justify-center rounded-full bg-slate-500/10 text-slate-600">
                  <Settings className="h-5 w-5" />
                </span>
                <span className="text-[10px] sm:text-xs font-semibold uppercase tracking-wide leading-tight">
                  {t("pagina.atalhos.configuracoes")}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => setDialogLayoutAberto(true)}>
                <Layout className="h-4 w-4 mr-2" />
                {t("pagina.atalhos.layoutImpressao")}
              </DropdownMenuItem>
              {/* Só admin e dono da loja (useTelaPersonalizarReciboVisivel); para os demais, nada muda. */}
              <ItemMenuPersonalizarReciboVenda onAbrir={() => setDialogReciboConfigAberto(true)} />
              {fiscalVenda.disponivel && (
                <DropdownMenuItem onClick={() => setDialogAoFecharAberto(true)} data-testid="pdv-menu-ao-fechar">
                  <FileText className="h-4 w-4 mr-2" />
                  {t("aoFechar.menu")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setDialogTaxasCartaoAberto(true)}>
                <CreditCard className="h-4 w-4 mr-2" />
                {t("pagina.atalhos.taxasCartao")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={abrirConfiguracoes}>
                <Settings className="h-4 w-4 mr-2" />
                {t("pagina.atalhos.configuracoesGerais")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Limite de notas do mês perto do fim ou atingido: explica por que o PDV deixa de oferecer a nota. */}
        {(fiscalVenda.disponivel || fiscalVenda.noLimite) && <AvisoUsoNotas semContagem className="mb-4" />}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          {/* Formulário de venda */}
          <div className="lg:col-span-2 space-y-4 sm:space-y-6">
            <Card className="p-4 sm:p-6">
              <div className="flex items-center gap-3 mb-4">
                <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
                  <UserRound className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <h2 className="text-lg sm:text-xl font-semibold">{t("pagina.dadosCliente")}</h2>
              </div>

              <SelecionadorCliente
                clientes={clientes}
                clienteSelecionado={clienteSelecionado}
                onClienteChange={setClienteSelecionado}
                onCriarCliente={async (dados) => {
                  const cliente = await criarCliente({
                    nome: dados.nome,
                    telefone: dados.telefone || undefined,
                    cpf: dados.cpf || undefined,
                    cnpj: dados.cnpj || undefined,
                    endereco: dados.endereco || undefined,
                  });
                  return cliente;
                }}
              />
            </Card>

            <Card className="p-4 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
                    <ShoppingCart className="h-4 w-4 sm:h-5 sm:w-5" />
                  </span>
                  <h2 className="text-lg sm:text-xl font-semibold">{t("pagina.itens.titulo")}</h2>
                </div>
                <Button
                  size="sm"
                  onClick={() => setDialogItemAberto(true)}
                  data-walkthrough="pdv-adicionar-item"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  <span className="hidden xs:inline">{t("pagina.itens.adicionar")}</span> {t("pagina.itens.item")}
                </Button>
              </div>

              {itensCarrinho.length === 0 ? (
                <div className="text-center text-muted-foreground py-8 sm:py-12">
                  <ShoppingCart className="h-10 w-10 sm:h-12 sm:w-12 mx-auto mb-4 opacity-50" />
                  <p className="text-sm sm:text-base">{t("pagina.itens.vazio")}</p>
                  <p className="text-xs sm:text-sm mt-1">
                    {t("pagina.itens.vazioDica")}
                  </p>
                </div>
              ) : (
                <div className="space-y-2 sm:space-y-3">
                  {itensCarrinho.map((item) => (
                    <ItemCarrinho
                      key={item.id}
                      item={item}
                      onRemover={removerItem}
                      onAtualizarQuantidade={atualizarQuantidade}
                      onAtualizarPreco={atualizarPreco}
                    />
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Resumo da venda */}
          <div className="space-y-4 sm:space-y-6">
            <Card className="p-4 sm:p-6 lg:sticky lg:top-6">
              <div className="flex items-center gap-3 mb-4">
                <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/20 text-primary">
                  <DollarSign className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <h2 className="text-lg sm:text-xl font-semibold">{t("pagina.resumo.titulo")}</h2>
              </div>

              <div className="space-y-3 mb-4 sm:mb-6">
                <div className="flex justify-between text-sm items-center">
                  <span className="text-muted-foreground">{t("pagina.resumo.subtotal")}</span>
                  <span className="font-medium">{fmt.moeda(subtotal)}</span>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-sm items-center">
                    <span className="text-muted-foreground whitespace-nowrap">{t("pagina.resumo.desconto")}</span>
                    <div className="flex items-center gap-1">
                      <Select value={tipoDesconto} onValueChange={(v) => setTipoDesconto(v as "valor" | "porcentagem")}>
                        <SelectTrigger className="w-16 h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="valor">{fmt.simboloMoeda}</SelectItem>
                          <SelectItem value="porcentagem">{t("pagina.resumo.descontoPorcentagem")}</SelectItem>
                        </SelectContent>
                      </Select>
                      <InputDecimal
                        min="0"
                        max={tipoDesconto === "porcentagem" ? 100 : subtotal}
                        value={descontoValor}
                        onChange={(v) => {
                          const val = Number(v) || 0;
                          const maxVal = tipoDesconto === "porcentagem" ? 100 : subtotal;
                          setDescontoValor(Math.min(maxVal, Math.max(0, val)));
                        }}
                        className="w-20 h-8 text-right"
                      />
                    </div>
                  </div>
                  {calcularDescontoReal() > 0 && (
                    <div className="text-xs text-muted-foreground text-right">
                      {t("pagina.resumo.descontoValor", { valor: fmt.moeda(calcularDescontoReal()) })}
                    </div>
                  )}
                </div>

                {valorDispositivoEntrada > 0 && (
                  <div className="flex justify-between text-sm text-amber-600">
                    <span>{t("pagina.resumo.entrada")}</span>
                    <span>{t("pagina.resumo.entradaValor", { valor: fmt.moeda(valorDispositivoEntrada) })}</span>
                  </div>
                )}

                <div className="border-t pt-3 flex justify-between items-center">
                  <span className="font-semibold">{t("pagina.resumo.total")}</span>
                  <span className="text-xl sm:text-2xl font-bold">
                    {fmt.moeda(total)}
                  </span>
                </div>
                {bloqueioTroca && <p className="text-xs text-destructive">{textoBloqueioTroca(bloqueioTroca)}</p>}
              </div>

              {/* Seletor de vendedor */}
              {funcionarios.length > 0 && (
                <div className="mb-4 space-y-1">
                  <Label>{t("pagina.resumo.vendedor")}</Label>
                  <Select
                    value={funcionarioSelecionadoId ?? "nenhum"}
                    onValueChange={(v) => setFuncionarioSelecionadoId(v === "nenhum" ? null : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("pagina.resumo.selecioneVendedor")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nenhum">{t("pagina.resumo.nenhumVendedor")}</SelectItem>
                      {funcionarios.filter(f => f.ativo).map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome}{f.cargo ? ` (${f.cargo})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {itensCarrinho.some(item => item.tipo === "dispositivo") && (
                <div className="mb-4 space-y-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDialogDispositivoEntradaAberto(true)}
                    className="gap-1.5 text-xs border-amber-500/40 text-amber-600 hover:bg-amber-500/5 w-full"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    {valorDispositivoEntrada > 0
                      ? t("pagina.troca.entradaConfirmada", { valor: fmt.moeda(valorDispositivoEntrada) })
                      : t("pagina.troca.adicionarEntrada")}
                  </Button>
                  {valorDispositivoEntrada > 0 && (
                    <>
                      <p className="text-xs text-muted-foreground text-center">
                        <ComNegrito texto={t("pagina.troca.restante", { valor: fmt.moeda(Math.max(0, total)) })} />
                      </p>
                      <Button variant="link" size="sm" className="h-auto w-full p-0 text-xs" onClick={() => setEntradaTroca(null)}>
                        {t("pagina.troca.remover")}
                      </Button>
                    </>
                  )}
                </div>
              )}

              {totaisVenda.exigeFormaPagamento ? (
              <div className="space-y-4 mb-6">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>{t("pagina.pagamento.forma")}</Label>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDialogFormasPagamentoAberto(true)}
                      className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                    >
                      <Settings2 className="h-3 w-3" />
                      {t("pagina.pagamento.configurar")}
                    </Button>
                  </div>
                  <Select value={formaPagamento} onValueChange={(value) => {
                    setFormaPagamento(value);
                    setBandeiraSelecionada("");
                    if (value !== "a_receber") {
                      setDataPrevistaRecebimento("");
                      setTipoRecebimento("a_vista");
                      setNumParcelasReceber(2);
                      setDatasParcelasReceber([]);
                    }
                    if (value !== "credito_parcelado") {
                      setNumeroParcelas(2);
                    }
                  }}>
                    <SelectTrigger>
                      <SelectValue placeholder={t("pagina.pagamento.selecione")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(["dinheiro", "pix", "debito", "credito", "credito_parcelado", "a_receber"] as const).map((value) => ({ value, label: nomesForma.curto[value] })).map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          <div className="flex items-center gap-2">
                            {FormasPagamentoIcones[value]}
                            <span>{label}</span>
                          </div>
                        </SelectItem>
                      ))}
                      {formasCustomizadas.length > 0 && (
                        <>
                          <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground border-t mt-1 pt-2">
                            {t("pagina.pagamento.personalizadas")}
                          </div>
                          {formasCustomizadas.map((f) => (
                            <SelectItem key={f.id} value={`custom_${f.id}`}>
                              {f.nome}
                            </SelectItem>
                          ))}
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>

                {formaPagamento === "credito_parcelado" && (
                  <div className="space-y-2">
                    <Label>{t("pagina.pagamento.numeroParcelas")}</Label>
                    <Select value={String(numeroParcelas)} onValueChange={(v) => setNumeroParcelas(Number(v))}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {t("pagina.pagamento.parcelas", { count: n, valor: fmt.moeda(calcularTotal() / n) })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Seletor de Bandeira de Cartão */}
                {(() => {
                  const taxaSel = taxasAtivas.find(t => t.id === bandeiraSelecionada);
                  const taxaCalc = taxaSel ? calcularTaxa(taxaSel, formaPagamento, numeroParcelas, total) : { percentual: 0, valor: 0 };
                  return (
                    <SeletorBandeiraCartao
                      taxasAtivas={taxasAtivas}
                      bandeiraSelecionada={bandeiraSelecionada}
                      onBandeiraChange={setBandeiraSelecionada}
                      formaPagamento={formaPagamento}
                      numeroParcelas={numeroParcelas}
                      valorTotal={total}
                      taxaCalculada={taxaCalc}
                    />
                  );
                })()}
                
                {formaPagamento && formaPagamento !== "credito_parcelado" && (
                  <PagamentoDuplo
                    valorTotal={total}
                    formaPagamento={formaPagamento}
                    numeroParcelas={numeroParcelas}
                    formasCustomizadas={formasCustomizadas}
                    onPagamentoDuploChange={(dados) => {
                      setPagamentoDuploAtivo(dados.ativo);
                      setValorPrimeiraPagamento(dados.valorPrimeira);
                      setSegundaFormaPagamento(dados.segundaForma);
                      setValorSegundaPagamento(dados.valorSegunda);
                      setDataPrevistaSegundaForma(dados.dataPrevistaSegunda || "");
                      setTipoRecebimentoSegunda(dados.tipoRecebimentoSegunda || "a_vista");
                      setNumParcelasSegunda(dados.numParcelasSegunda || 2);
                      setDatasParcelasSegunda(dados.datasParcelasSegunda || []);
                    }}
                  />
                )}

                {formaPagamento === "a_receber" && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label>{t("pagina.pagamento.tipoRecebimento")}</Label>
                      <Select value={tipoRecebimento} onValueChange={(v) => {
                        setTipoRecebimento(v as "a_vista" | "parcelado");
                        if (v === "a_vista") {
                          setDatasParcelasReceber([]);
                        } else {
                          // Inicializar datas das parcelas
                          const datas = Array.from({ length: numParcelasReceber }, () => "");
                          setDatasParcelasReceber(datas);
                        }
                      }}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="a_vista">{t("pagina.pagamento.aVista")}</SelectItem>
                          <SelectItem value="parcelado">{t("pagina.pagamento.parcelado")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {tipoRecebimento === "a_vista" && (
                      <div className="space-y-2">
                        <Label>{t("pagina.pagamento.dataPrevista")}</Label>
                        <Input
                          type="date"
                          value={dataPrevistaRecebimento}
                          onChange={(e) => setDataPrevistaRecebimento(e.target.value)}
                          min={new Date().toISOString().split("T")[0]}
                        />
                      </div>
                    )}

                    {tipoRecebimento === "parcelado" && (
                      <div className="space-y-3">
                        <div className="space-y-2">
                          <Label>{t("pagina.pagamento.numeroParcelas")}</Label>
                          <Select value={String(numParcelasReceber)} onValueChange={(v) => {
                            const num = Number(v);
                            setNumParcelasReceber(num);
                            const datas = Array.from({ length: num }, (_, i) => datasParcelasReceber[i] || "");
                            setDatasParcelasReceber(datas);
                          }}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => (
                                <SelectItem key={n} value={String(n)}>
                                  {t("pagina.pagamento.parcelas", { count: n, valor: fmt.moeda(calcularTotal() / n) })}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label>{t("pagina.pagamento.datasRecebimento")}</Label>
                          <div className="space-y-2 max-h-48 overflow-y-auto">
                            {Array.from({ length: numParcelasReceber }).map((_, idx) => (
                              <div key={idx} className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground w-16 shrink-0">
                                  {t("pagina.pagamento.parcelaN", { n: idx + 1 })}
                                </span>
                                <Input
                                  type="date"
                                  value={datasParcelasReceber[idx] || ""}
                                  onChange={(e) => {
                                    const novasDatas = [...datasParcelasReceber];
                                    novasDatas[idx] = e.target.value;
                                    setDatasParcelasReceber(novasDatas);
                                  }}
                                  min={new Date().toISOString().split("T")[0]}
                                  className="flex-1"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              ) : totaisVenda.exigeFormaDevolucao ? (
                <div className="mb-6 space-y-2 rounded-lg border border-amber-500/40 p-3">
                  <p className="text-sm font-medium">
                    {t("pagina.troca.clientePaga", { pago: fmt.moeda(0), devolver: fmt.moeda(devolucaoTela) })}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("pagina.troca.comoDevolver")}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(NOMES_FORMA_DEVOLUCAO) as FormaDevolucao[]).map((f) => (
                      <Button
                        key={f}
                        type="button"
                        size="sm"
                        variant={formaDevolucao === f ? "default" : "outline"}
                        onClick={() => setFormaDevolucao(f)}
                        aria-pressed={formaDevolucao === f}
                      >
                        {f === "pix" ? nomesForma.pixAvulsa : nomesForma.curto.dinheiro}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="mb-6 rounded-lg border p-3 text-xs text-muted-foreground">
                  {t("pagina.troca.cobreTudo")}
                </p>
              )}

              {!caixaEstaAberto && (
                <p className="text-xs text-center text-muted-foreground mb-2">
                  {t("pagina.abraCaixa")}
                </p>
              )}
              <Button
                className="w-full"
                size="lg"
                onClick={clicarFinalizar}
                disabled={finalizando || itensCarrinho.length === 0 || !caixaEstaAberto || !totaisVenda.podeFinalizar || !!bloqueioTroca}
                data-walkthrough="pdv-finalizar"
              >
                {finalizando ? t("pagina.finalizando") : t("pagina.finalizar")}
              </Button>
            </Card>
          </div>
        </div>

        <div className="mt-6 sm:mt-8 flex items-center gap-3 rounded-xl border bg-card p-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold">{t("pagina.seguro.titulo")}</p>
            <p className="text-xs text-muted-foreground">
              {t("pagina.seguro.texto")}
            </p>
          </div>
        </div>
      </main>

      <DialogSelecionarItem
        open={dialogItemAberto}
        onOpenChange={setDialogItemAberto}
        onAdicionarItem={adicionarItem}
      />

      <DialogVendaAvulsa
        open={dialogVendaAvulsaAberto}
        onOpenChange={setDialogVendaAvulsaAberto}
      />

      <AlertDialog open={confirmandoSaida} onOpenChange={setConfirmandoSaida}>
        <AlertDialogContent data-testid="pdv-confirmar-saida">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pagina.saida.titulo")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pagina.saida.descricao")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("pagina.saida.ficar")}</AlertDialogCancel>
            <AlertDialogAction onClick={irParaConfiguracoes}>{t("pagina.saida.sair")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmacaoGaveta} onOpenChange={(aberto) => !aberto && setConfirmacaoGaveta(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pagina.gaveta.titulo")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("pagina.gaveta.descricao", { devolucao: fmt.moeda(confirmacaoGaveta?.devolucao ?? 0), gaveta: fmt.moeda(confirmacaoGaveta?.gaveta ?? 0) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("pagina.gaveta.voltar")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const escolha = confirmacaoGaveta?.escolha ?? null; setConfirmacaoGaveta(null); void finalizarVenda(true, escolha); }}>
              {t("pagina.gaveta.confirmar")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {pedidoParaFechar && (
        <DialogFecharPedido
          pedido={pedidoParaFechar}
          fiscal={fiscalVenda}
          onCancelar={() => setPedidoParaFechar(null)}
          onFechar={(acao, entendeNotaReal) => {
            setPedidoParaFechar(null);
            void finalizarVenda(false, { acao, entendeNotaReal });
          }}
        />
      )}
      {andamentoNota.estado && (
        <DialogAndamentoNota
          andamento={andamentoNota.estado}
          onFechar={andamentoNota.fechar}
          onImprimir={() => { andamentoNota.fechar(); setDialogReciboAberto(true); }}
        />
      )}
      {dialogAoFecharAberto && <DialogAoFecharVenda fiscal={fiscalVenda} onFechar={() => setDialogAoFecharAberto(false)} />}

      <DialogDispositivoEntrada
        open={dialogDispositivoEntradaAberto}
        onOpenChange={setDialogDispositivoEntradaAberto}
        onConfirmar={handleConfirmarDispositivoEntrada}
        // Mesma lista (e o mesmo filtro de loja) do cliente da venda; o diálogo não carrega nada.
        clientes={clientes}
        clienteVenda={clienteSelecionado}
      />

      <DialogFormasPagamentoConfig
        open={dialogFormasPagamentoAberto}
        onOpenChange={setDialogFormasPagamentoAberto}
        empresaId={empresaAtivaCtx || null}
      />

      <DialogReciboPDV
        open={dialogReciboAberto}
        onOpenChange={setDialogReciboAberto}
        dados={dadosRecibo}
      />

      <DialogConfiguracaoLayoutPDV
        open={dialogLayoutAberto}
        onOpenChange={setDialogLayoutAberto}
      />

      <DialogPersonalizarReciboVendaSobDemanda open={dialogReciboConfigAberto} onOpenChange={setDialogReciboConfigAberto} />

      <Dialog open={dialogTaxasCartaoAberto} onOpenChange={setDialogTaxasCartaoAberto}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <ConfiguracaoTaxasCartao />
        </DialogContent>
      </Dialog>

      <DialogAberturaCaixa
        open={dialogAberturaCaixaAberto}
        onOpenChange={setDialogAberturaCaixaAberto}
        abrirCaixa={abrirCaixa}
        onCaixaAberto={(_caixa: Caixa) => { setDialogAberturaCaixaAberto(false); }}
      />

      {caixaAtual && (
        <DialogFechamentoCaixa
          open={dialogFechamentoCaixaAberto}
          onOpenChange={setDialogFechamentoCaixaAberto}
          caixa={caixaAtual}
          fecharCaixa={fecharCaixa}
          onCaixaFechado={() => { setDialogFechamentoCaixaAberto(false); carregarCaixaAtual(); }}
        />
      )}

      <DialogHistoricoCaixas
        open={dialogHistoricoCaixasAberto}
        onOpenChange={setDialogHistoricoCaixasAberto}
      />

      {caixaAtual && (
        <DialogSangria
          open={dialogSangriaAberto}
          onOpenChange={setDialogSangriaAberto}
          caixaId={caixaAtual.id}
        />
      )}

      <DialogStatusCaixa
        open={dialogStatusCaixaAberto}
        onOpenChange={setDialogStatusCaixaAberto}
        caixaAtual={caixaAtual}
        caixaEstaAberto={caixaEstaAberto}
        onAbrirCaixa={() => {
          setDialogStatusCaixaAberto(false);
          setDialogAberturaCaixaAberto(true);
        }}
        onFecharCaixa={() => {
          setDialogStatusCaixaAberto(false);
          setDialogFechamentoCaixaAberto(true);
        }}
      />
    </AppLayout>
  );
};

export default PDV;
