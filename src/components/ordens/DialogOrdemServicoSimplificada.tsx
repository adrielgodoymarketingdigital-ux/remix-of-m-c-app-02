import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { SugestoesDefeito } from "./SugestoesDefeito";
import { Loader2, User, Check } from "lucide-react";
import { Cliente } from "@/types/cliente";
import { Servico } from "@/types/servico";
import { Checklist, AvariasOS, ProdutoUtilizado } from "@/types/ordem-servico";
import { encryptSenhaDesbloqueio } from "@/lib/password-encryption";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { useEmpresa } from "@/contexts/EmpresaContext";
import { useEmpresaInfo, useResolvedUserId } from "@/hooks/useResolvedUserId";
import { useTaxasCartao } from "@/hooks/useTaxasCartao";
import { useEventTracking } from "@/hooks/useEventTracking";
import { useEventDispatcher } from "@/hooks/useEventDispatcher";
import { ChecklistDispositivo } from "./ChecklistDispositivo";
import { SelecionadorServico, type ServicoComPrecoEditado } from "./SelecionadorServico";
import { ComEstoqueOS, SelecionadorProduto } from "./SelecionadorProduto";
import { CampoRetiradaPrevista } from "./retirada/CampoRetiradaPrevista";
import { ESTADO_RETIRADA_VAZIO, camposRetiradaParaGravar, chavePreferenciaAvisos, retiradaIncompleta, type EstadoRetirada } from "@/lib/ordemServico/avisoRetirada";
import { useTranslation } from "react-i18next";
import { custoLinhaServico, lucroLinhaServico, LinhaServicoOS } from "@/lib/ordemServico/totaisPecasOS";
import { calcularTotaisOSSimplificada, produtosUtilizadosParaGravar } from "@/lib/ordemServico/totaisOSSimplificada";
import { baixarEstoqueNovaOS } from "@/lib/ordemServico/estoqueItensOS";
import { DicaSepararPecaOS } from "@/components/fiscal/DicaSepararPecaOS";
import { ResumoFinanceiro } from "./ResumoFinanceiro";
import { ComboboxComTextoLivre } from "./ordem-servico-wizard/ComboboxComTextoLivre";
import { useCatalogoNaOS } from "./ordem-servico-wizard/useCatalogoNaOS";
import { ConteudoSelectTipoDispositivo } from "./catalogo-dispositivos-custom/ConteudoSelectTipoDispositivo";
import { OPCAO_OUTRA, OPCAO_OUTRO_MODELO, OPCAO_OUTRA_COR } from "@/data/catalogoDispositivos";
import { resolverIdentidadeOS } from "@/lib/ordemServico/resolverIdentidadeOS";
import { criarOuAtualizarCliente } from "@/lib/ordemServico/criarOuAtualizarCliente";
import { gerarNumeroOSComRetry } from "@/lib/ordemServico/gerarNumeroOSComRetry";
import { criarContaAReceberOS } from "@/lib/ordemServico/criarContaAReceberOS";
import {
  AVISO_FALHA_CONTA_FORNECEDOR,
  criarContasFornecedorNovaOS,
  idsContasFornecedorNovaOS,
} from "@/lib/ordemServico/contaFornecedorOS";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import {
  PAGAMENTO_DUPLO_DESLIGADO,
  colunasSegundaFormaParaGravar,
  contasTaxaParaLancarOS,
  segundaFormaDoEstadoOS,
  taxasDoPagamentoDuploOS,
  validarEstadoPagamentoDuploOS,
  type EstadoPagamentoDuploOS,
} from "@/lib/ordemServico/pagamentoDuploTelaOS";
import { montarContasTaxaCartaoOS } from "@/lib/ordemServico/pagamentoOS";
import { montarDadosPagamentoSimplificadaOS } from "@/lib/ordemServico/dadosPagamentoOS";
import { traduzirErroGravacaoSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import { formatCurrency } from "@/lib/formatters";
import { useSecoesRecolhidasOS } from "@/hooks/useSecoesRecolhidasOS";
import {
  CabecalhoSecaoRecolhivel,
  ConteudoSecaoRecolhivel,
  SecaoRecolhivel,
} from "./SecaoRecolhivel";
import { rolarAteErroNaSecao } from "./secaoRecolhivelContexto";
import {
  contarItensChecklist,
  primeiraLinha,
  resumoDispositivo,
  rotuloOrigemCliente,
} from "@/lib/ordemServico/secoesRecolhiveisOS";

interface DialogOrdemServicoSimplificadaProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
  /**
   * true quando o dialog é aberto pelo card "Primeiros Passos" do Dashboard:
   * a OS entra fora da cota do plano (nao_conta_limite=true).
   */
  primeiraOsOnboarding?: boolean;
}

interface FormDataSimplificada {
  clienteNome: string;
  clienteTelefone: string;
  clienteCPF: string;
  origemCliente: string;
  tipoMidia: string;
  dispositivoTipo: string;
  dispositivoMarca: string;
  dispositivoModelo: string;
  dispositivoCor: string;
  dispositivoNumeroSerie: string;
  dispositivoIMEI: string;
  dispositivoSistema: string;
  dispositivoFabricante: string;
  dispositivoSubtipo: string;
  senhaDesbloqueio: string;
  senhaNaoInformada: boolean;
  defeitoRelatado: string;
  observacoesInternas: string;
  checklistEntrada: Checklist;
  servicos: Servico[];
  produtos: ProdutoUtilizado[];
  formaPagamento: string;
  desconto: number;
  valorEntrada: number;
  mostrarEntrada: boolean;
  retirada: EstadoRetirada;
  /** Saldo dividido em duas formas (desligado = uma forma só, como sempre). */
  pagamentoDuplo: EstadoPagamentoDuploOS;
}

const formDataInicial: FormDataSimplificada = {
  clienteNome: "",
  clienteTelefone: "",
  clienteCPF: "",
  origemCliente: "",
  tipoMidia: "",
  dispositivoTipo: "",
  dispositivoMarca: "",
  dispositivoModelo: "",
  dispositivoCor: "",
  dispositivoNumeroSerie: "",
  dispositivoIMEI: "",
  dispositivoSistema: "",
  dispositivoFabricante: "",
  dispositivoSubtipo: "",
  senhaDesbloqueio: "",
  senhaNaoInformada: false,
  defeitoRelatado: "",
  observacoesInternas: "",
  checklistEntrada: { entrada: {}, saida: {} },
  servicos: [],
  produtos: [],
  formaPagamento: "",
  desconto: 0,
  valorEntrada: 0,
  mostrarEntrada: false,
  retirada: ESTADO_RETIRADA_VAZIO,
  pagamentoDuplo: PAGAMENTO_DUPLO_DESLIGADO,
};

export const DialogOrdemServicoSimplificada = ({
  open,
  onOpenChange,
  onSuccess,
  primeiraOsOnboarding,
}: DialogOrdemServicoSimplificadaProps) => {
  // Sufixo único por montagem — evita que o navegador ofereça sugestões de
  // autofill de digitações antigas (autocomplete="off" sozinho é ignorado
  // por vários navegadores/Android para esse tipo de campo)
  const instanceId = useId();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { trackOSCriada } = useEventTracking();
  const { dispatchEvent } = useEventDispatcher();
  const { isFuncionario, lojaUserId, funcionarioId, carregando: carregandoPermissoes } = useFuncionarioPermissoes();
  const { t } = useTranslation("servicos");
  const { empresaAtiva: empresaAtivaCtx, isProprietario } = useEmpresa();
  const { empresaId: empresaInfoId, isFilial: isFilialCtx } = useEmpresaInfo();
  const resolvedUserIdFromContext = useResolvedUserId();
  const { taxasAtivas, calcularTaxa } = useTaxasCartao();
  const [bandeiraSelecionada, setBandeiraSelecionada] = useState("");

  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState<FormDataSimplificada>(formDataInicial);

  const [clientesFiltrados, setClientesFiltrados] = useState<Cliente[]>([]);
  const buscaClienteSeqRef = useRef(0);
  const [mostrarSugestoesNome, setMostrarSugestoesNome] = useState(false);
  const [mostrarSugestoesCPF, setMostrarSugestoesCPF] = useState(false);
  const [clienteSelecionadoId, setClienteSelecionadoId] = useState<string | null>(null);
  const nomeInputRef = useRef<HTMLDivElement>(null);
  const cpfInputRef = useRef<HTMLDivElement>(null);
  const defeitoRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Botão Esconder/Mostrar das seções (só visual); escolha lembrada no aparelho.
  const secoes = useSecoesRecolhidasOS("simplificada", open);

  useEffect(() => {
    if (!open) return;
    setFormData(formDataInicial);
    setClienteSelecionadoId(null);
    setBandeiraSelecionada("");
  }, [open]);

  // Buscar clientes por termo — consulta o banco diretamente a cada busca
  // (em vez de pré-carregar todos os clientes e filtrar em memória, o que
  // dependia de um array carregado uma única vez ao abrir o dialog)
  const buscarClientes = async (termo: string, campo: "nome" | "cpf") => {
    if (termo.length < 2) {
      setClientesFiltrados([]);
      setMostrarSugestoesNome(false);
      setMostrarSugestoesCPF(false);
      return;
    }

    // Ainda não sabemos se é funcionário/gerente de filial — evita buscar
    // com identidade provisória
    if (carregandoPermissoes) return;

    const minhaSeq = ++buscaClienteSeqRef.current;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const userId = resolvedUserIdFromContext
      ?? ((isFuncionario && lojaUserId) ? lojaUserId : user.id);

    let query = supabase
      .from("clientes")
      .select("*")
      .eq("user_id", userId)
      .is("deleted_at", null);

    if (isFilialCtx && empresaInfoId) {
      query = query.eq("empresa_id", empresaInfoId);
    }

    if (campo === "nome") {
      query = query.ilike("nome", `%${termo.trim()}%`).order("nome").limit(8);
    } else {
      const digitos = termo.replace(/\D/g, "");
      if (!digitos) {
        setClientesFiltrados([]);
        setMostrarSugestoesCPF(false);
        return;
      }
      query = query.ilike("cpf", `%${digitos}%`).order("nome").limit(8);
    }

    const { data, error } = await query;

    // Ignora resultado se já veio uma busca mais recente
    if (minhaSeq !== buscaClienteSeqRef.current) return;

    if (error) {
      console.error("[OS Simplificada] Erro ao buscar clientes:", error, { userId, campo, termo, isFilialCtx, empresaInfoId });
      toast({
        title: "Não foi possível buscar clientes",
        description: error.message,
        variant: "destructive",
      });
      return;
    }

    const termoLower = termo.toLowerCase();
    // Nomes que começam com o termo digitado vêm primeiro — evita que um
    // match no meio do nome fique acima de nomes mais relevantes
    const resultado = campo === "nome"
      ? [...(data || [])].sort((a, b) => {
          const aComeca = a.nome.toLowerCase().startsWith(termoLower);
          const bComeca = b.nome.toLowerCase().startsWith(termoLower);
          if (aComeca && !bComeca) return -1;
          if (!aComeca && bComeca) return 1;
          return 0;
        })
      : (data || []);

    setClientesFiltrados(resultado);
    if (campo === "nome") {
      setMostrarSugestoesNome(resultado.length > 0);
    } else {
      setMostrarSugestoesCPF(resultado.length > 0);
    }
  };

  const selecionarCliente = (cliente: Cliente) => {
    setFormData((prev) => ({
      ...prev,
      clienteNome: cliente.nome,
      clienteTelefone: cliente.telefone || "",
      clienteCPF: cliente.cpf || "",
    }));
    setClienteSelecionadoId(cliente.id);
    setMostrarSugestoesNome(false);
    setMostrarSugestoesCPF(false);
  };

  const handleClienteNomeChange = (valor: string) => {
    setFormData((prev) => ({ ...prev, clienteNome: valor }));
    setClienteSelecionadoId(null);
    buscarClientes(valor, "nome");
  };

  const handleClienteCPFChange = (valor: string) => {
    setFormData((prev) => ({ ...prev, clienteCPF: valor }));
    setClienteSelecionadoId(null);
    buscarClientes(valor, "cpf");
  };

  // Serviços (peça repassada = mão de obra + custo da peça) + peças/produtos − desconto,
  // a mesma conta da OS completa. Sem produto, igual ao que era antes.
  const { totalServicos, totalProdutos, subtotal, total, entrada: entradaPaga, saldo } = calcularTotaisOSSimplificada({
    servicos: formData.servicos,
    produtos: formData.produtos,
    desconto: formData.desconto,
    mostrarEntrada: formData.mostrarEntrada,
    valorEntrada: formData.valorEntrada,
  });

  // Cascata Tipo → Marca → Modelo → Cor a partir do mesmo catálogo/lógica usados
  // na versão completa do wizard (EtapaDispositivo). Sem catálogo para o tipo,
  // ou com "Outra" escolhida, os campos dependentes caem em texto livre.
  // Sem o que a loja ocultou no Catálogo de Dispositivos (o valor atual fica, marcado).
  const { tipos, opcoes, adicionarModelo } = useCatalogoNaOS({
    tipo: formData.dispositivoTipo,
    marca: formData.dispositivoMarca,
    modelo: formData.dispositivoModelo,
    cor: formData.dispositivoCor,
  });
  const marcasDisponiveis = opcoes.marcas;
  const marcasCustom = opcoes.marcasCustom;
  const modelosDisponiveis = opcoes.modelos;
  const modelosCustom = opcoes.modelosCustom;
  const coresDisponiveis = opcoes.cores;
  const coresCustom = opcoes.coresCustom;

  // Taxa de cada parte quando o saldo está dividido em duas formas (base = parte).
  const taxasDivisao = segundaFormaDoEstadoOS(formData.pagamentoDuplo)
    ? taxasDoPagamentoDuploOS({
        formaPrimeira: formData.formaPagamento,
        saldo,
        estado: formData.pagamentoDuplo,
        bandeiraPrimeira: bandeiraSelecionada,
        parcelasPrimeira: 2,
        taxasAtivas,
        calcularTaxa,
      })
    : null;

  /** Props de uma seção recolhível; resumo = linha mostrada com ela recolhida. */
  const secao = (id: string, resumo?: string | null) => ({
    id,
    aberta: secoes.estaAberta(id),
    onAbertaChange: (aberta: boolean) => secoes.definirAberta(id, aberta),
    resumo: resumo || null,
  });
  const resumoItens = (chave: "servicos" | "itens", quantidade: number, valor: number) =>
    quantidade > 0 ? `${t(`secaoRecolhivel.${chave}`, { count: quantidade })} · ${formatCurrency(valor)}` : null;
  const itensChecklist = contarItensChecklist(formData.checklistEntrada.entrada);

  /** Abre a seção (sem mudar a escolha guardada); se estava recolhida, rola até o campo. */
  const abrirSecaoComErro = (id: string, idCampo?: string) => {
    if (flushSync(() => secoes.abrirSemLembrar([id]))) {
      rolarAteErroNaSecao(formRef.current?.querySelector(`[data-secao-os="${id}"]`) ?? null, idCampo);
    }
  };

  /**
   * Clique em "Criar Ordem" (antes da validação nativa do formulário): campo
   * obrigatório vazio dentro de seção recolhida abre a seção, para o navegador
   * conseguir focar o campo e mostrar o aviso de sempre.
   */
  const abrirSecoesComCampoInvalido = () => {
    const form = formRef.current;
    if (!form) return;
    const ids = new Set<string>();
    form.querySelectorAll(":invalid").forEach((el) => {
      const id = el.closest("[data-secao-os]")?.getAttribute("data-secao-os");
      if (id) ids.add(id);
    });
    if (ids.size > 0) flushSync(() => secoes.abrirSemLembrar([...ids]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Marca/Modelo em modo combobox renderizam um <button>, então o required
    // nativo do <form> não os cobre — valida explicitamente.
    if (!formData.dispositivoMarca.trim() || !formData.dispositivoModelo.trim()) {
      abrirSecaoComErro("dispositivo", !formData.dispositivoMarca.trim() ? "dispositivoMarca" : "dispositivoModelo");
      toast({
        title: "Preencha os dados do dispositivo",
        description: "Marca e modelo são obrigatórios.",
        variant: "destructive",
      });
      return;
    }

    if (retiradaIncompleta(formData.retirada)) {
      toast({ title: t("retiradaOS.titulo"), description: t("retiradaOS.salvarIncompleto"), variant: "destructive" });
      flushSync(() => secoes.abrirSemLembrar(["servico"]));
      document.querySelector("[data-campo-retirada]")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const errosDuplo = validarEstadoPagamentoDuploOS(formData.pagamentoDuplo, formData.formaPagamento, saldo);
    if (errosDuplo.length > 0) {
      abrirSecaoComErro("financeiro");
      toast({ title: "Pagamento em duas formas", description: errosDuplo[0], variant: "destructive" });
      return;
    }

    setLoading(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      const { effectiveUserId, empresaId } = await resolverIdentidadeOS(
        user.id,
        isProprietario,
        empresaAtivaCtx
      );

      const clienteId = await criarOuAtualizarCliente(
        effectiveUserId,
        {
          nome: formData.clienteNome,
          telefone: formData.clienteTelefone,
          cpf: formData.clienteCPF,
          // Sem endereco/dataNascimento: a Simplificada não tem esses campos e
          // não pode apagar a rua e o nascimento do cliente escolhido.
        },
        clienteSelecionadoId,
        null
      );

      // Conta a pagar do fornecedor: o id já vai na linha (igual à OS completa).
      const contasFornecedor = idsContasFornecedorNovaOS(formData.servicos);

      const avariasData: AvariasOS = {
        checklist: { ...formData.checklistEntrada, saida: {} },
        senha_desbloqueio: encryptSenhaDesbloqueio(
          formData.senhaNaoInformada
            ? { tipo: "letra", valor: "", nao_informada: true }
            : formData.senhaDesbloqueio
            ? { tipo: "letra", valor: formData.senhaDesbloqueio }
            : undefined
        ),
        servicos_realizados: formData.servicos.map((s: ServicoComPrecoEditado, indice) => {
          // Mesmo custo usado no total da linha (peca_valor editado na tela, senão o do serviço)
          const custo = custoLinhaServico(s as LinhaServicoOS);
          const preco = Number(s.preco || 0);
          // custo real (>0) já é confirmado; preserva a flag quando vier do form
          const custoConfirmado = custo > 0 || (s as { custo_confirmado?: boolean }).custo_confirmado === true;
          const pecaRepassada = s.peca_repassada === true;
          return {
            id: s.id, nome: s.nome, preco, custo,
            lucro: lucroLinhaServico({ preco, custo, peca_repassada: pecaRepassada }),
            custo_confirmado: custoConfirmado || undefined,
            peca_id: s.peca_id || undefined,
            peca_nome: s.peca_nome || undefined,
            peca_valor: (s as LinhaServicoOS).peca_valor != null ? custo : undefined,
            peca_repassada: pecaRepassada || undefined,
            // Fornecedor e vencimento, para a edição da OS achar e atualizar a conta.
            peca_fornecedor_id: s.peca_fornecedor_id || undefined,
            peca_fornecedor_nome: s.peca_fornecedor_nome || undefined,
            peca_status_pagamento: s.peca_status_pagamento || undefined,
            peca_data_pagamento: s.peca_data_pagamento || undefined,
            peca_conta_id: contasFornecedor[indice],
            // linha_id da linha com peça do estoque (vinculos_servico aponta para ele); nas outras, nada.
            ...s.linha_os,
          };
        }),
        // Mesmo formato da OS completa; OS só com serviço não ganha a chave (igual a antes).
        produtos_utilizados: formData.produtos.length > 0
          ? produtosUtilizadosParaGravar(formData.produtos)
          : undefined,
        observacoes_internas: formData.observacoesInternas || undefined,
      };

      // Espelho da 2ª forma só com a divisão ligada (desligada: o objeto de sempre).
      const dadosPagamento = montarDadosPagamentoSimplificadaOS(formData, { subtotal, total, entrada: entradaPaga, saldo });
      if (dadosPagamento) avariasData.dados_pagamento = dadosPagamento;

      const primeiroServicoCatalogo = formData.servicos.find((s) => !s.id.startsWith("manual_"));
      const primeiroServicoId = primeiroServicoCatalogo?.id || null;

      const numeroOS = await gerarNumeroOSComRetry(effectiveUserId, async (numero) => {
        const resultadoInsert = await supabase.from("ordens_servico").insert([{
          numero_os: numero,
          cliente_id: clienteId,
          user_id: effectiveUserId,
          tipo_os: "simplificada",
          dispositivo_tipo: formData.dispositivoTipo,
          dispositivo_marca: formData.dispositivoMarca,
          dispositivo_modelo: formData.dispositivoModelo,
          dispositivo_cor: formData.dispositivoCor,
          dispositivo_numero_serie: formData.dispositivoNumeroSerie,
          dispositivo_imei: formData.dispositivoIMEI,
          defeito_relatado: formData.defeitoRelatado,
          avarias: avariasData as any,
          total: total > 0 ? total : null,
          forma_pagamento: (formData.formaPagamento as any) || null,
          // {} com a divisão desligada: o insert de sempre (funciona sem a migration).
          ...colunasSegundaFormaParaGravar(formData.pagamentoDuplo, null),
          servico_id: primeiroServicoId,
          status: "aguardando_aprovacao",
          nao_conta_limite: primeiraOsOnboarding === true,
          empresa_id: empresaId,
          origem_cliente: formData.origemCliente || null,
          tipo_midia: formData.tipoMidia || null,
          // Retirada prevista: sem horário não envia as colunas novas (funciona sem a migration).
          ...camposRetiradaParaGravar(formData.retirada, null, Date.now()),
        }]);
        return resultadoInsert.error
          ? { ...resultadoInsert, error: traduzirErroGravacaoSegundaFormaOS(resultadoInsert.error) }
          : resultadoInsert;
      });

      // Baixa de estoque + linha "utilizado na OS", igual à criação na OS completa
      // (estoque lido do banco na hora; estoque zero não bloqueia).
      if (formData.produtos.length > 0) {
        await baixarEstoqueNovaOS(
          { userId: effectiveUserId, numeroOS, clienteId, formaPagamento: formData.formaPagamento },
          formData.produtos,
        );
      }

      if (total > 0) {
        await criarContaAReceberOS({
          numeroOS,
          clienteId,
          clienteNome: formData.clienteNome,
          defeitoRelatado: formData.defeitoRelatado,
          total,
          entradaPaga,
          effectiveUserId,
          // Mesma loja gravada na OS acima.
          empresaId,
        });
      }

      const contaFornecedorOk = await criarContasFornecedorNovaOS(formData.servicos, contasFornecedor, {
        numeroOS,
        userId: effectiveUserId,
        empresaId,
      });

      if (segundaFormaDoEstadoOS(formData.pagamentoDuplo) && total > 0) {
        // Duas formas: uma conta "Taxa de Cartão" por parte de cartão (base = parte).
        const contasTaxa = montarContasTaxaCartaoOS(
          taxasDoPagamentoDuploOS({
            formaPrimeira: formData.formaPagamento,
            saldo,
            estado: formData.pagamentoDuplo,
            bandeiraPrimeira: bandeiraSelecionada,
            parcelasPrimeira: 2,
            taxasAtivas,
            calcularTaxa,
          }),
          { numeroOS, dataCaixa: dataBrasiliaISO(), userId: effectiveUserId, empresaId, formatar: formatCurrency },
        );
        const novasTaxas = contasTaxaParaLancarOS([], contasTaxa);
        if (novasTaxas.length > 0) await supabase.from("contas").insert(novasTaxas);
      } else if (bandeiraSelecionada && bandeiraSelecionada !== "nenhuma" && total > 0) {
        const taxaSel = taxasAtivas.find((t) => t.id === bandeiraSelecionada);
        if (taxaSel) {
          const { percentual, valor: valorTaxa } = calcularTaxa(taxaSel, formData.formaPagamento, undefined, total);
          if (valorTaxa > 0) {
            await supabase.from("contas").insert({
              nome: `Taxa Cartão ${taxaSel.bandeira} - OS ${numeroOS}`,
              tipo: "pagar" as const,
              valor: valorTaxa,
              data: dataBrasiliaISO(),
              status: "pago" as const,
              recorrente: false,
              categoria: "Taxa de Cartão",
              descricao: `Taxa ${percentual}% da bandeira ${taxaSel.bandeira} sobre OS ${numeroOS}`,
              os_numero: numeroOS,
              user_id: effectiveUserId,
              empresa_id: empresaId,
            });
          }
        }
      }

      trackOSCriada(numeroOS, !!clienteId, !!formData.dispositivoModelo);

      toast({
        title: "Ordem criada",
        description: `Ordem de serviço simplificada ${numeroOS} criada com sucesso.${contaFornecedorOk ? "" : ` ${AVISO_FALHA_CONTA_FORNECEDOR}`}`,
        ...(contaFornecedorOk ? {} : { variant: "destructive" as const }),
      });

      window.dispatchEvent(new Event("os-salva"));
      void queryClient.invalidateQueries({ queryKey: ["contas-fornecedor"] });
      dispatchEvent("SERVICE_ORDER_CREATED", {
        numero_os: numeroOS,
        clienteNome: formData.clienteNome,
      });

      onSuccess();
      onOpenChange(false);
    } catch (error: any) {
      console.error("Erro ao salvar ordem simplificada:", error);

      let mensagemErro = "Não foi possível salvar a ordem de serviço.";
      if (error?.code === "23505") {
        mensagemErro = "Número da ordem de serviço já existe. Tente novamente.";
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
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl pb-20 sm:pb-6">
        <DialogHeader>
          <DialogTitle className="text-lg">Nova Ordem de Serviço Simplificada</DialogTitle>
        </DialogHeader>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4 sm:space-y-6 overflow-x-hidden">
          {/* Origem do Cliente */}
          <SecaoRecolhivel {...secao("origem", rotuloOrigemCliente(formData.origemCliente))}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo="Origem do Cliente" classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="origemCliente">Canal de origem</Label>
                <Select
                  value={formData.origemCliente}
                  onValueChange={(v) => setFormData({ ...formData, origemCliente: v })}
                >
                  <SelectTrigger id="origemCliente">
                    <SelectValue placeholder="Selecionar canal" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="instagram">Instagram</SelectItem>
                    <SelectItem value="tiktok">TikTok</SelectItem>
                    <SelectItem value="google">Google</SelectItem>
                    <SelectItem value="facebook">Facebook</SelectItem>
                    <SelectItem value="youtube">YouTube</SelectItem>
                    <SelectItem value="chatgpt_ads">ChatGPT Ads</SelectItem>
                    <SelectItem value="indicacao">Indicação</SelectItem>
                    <SelectItem value="outro">Outro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="tipoMidia">Tipo de mídia</Label>
                <Select
                  value={formData.tipoMidia}
                  onValueChange={(v) => setFormData({ ...formData, tipoMidia: v })}
                >
                  <SelectTrigger id="tipoMidia">
                    <SelectValue placeholder="Selecionar tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="anuncio">Anúncio (pago)</SelectItem>
                    <SelectItem value="organico">Orgânico</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>

          {/* Dados do Cliente */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Dados do Cliente</CardTitle>
              {clienteSelecionadoId && (
                <Badge variant="secondary" className="flex items-center gap-1">
                  <Check className="h-3 w-3" />
                  Cliente existente
                </Badge>
              )}
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="col-span-1 sm:col-span-2 relative" ref={nomeInputRef}>
                <Label htmlFor="clienteNome">Nome *</Label>
                <Input
                  id="clienteNome"
                  name={`clienteNome-${instanceId}`}
                  value={formData.clienteNome}
                  onChange={(e) => handleClienteNomeChange(e.target.value)}
                  onFocus={() => formData.clienteNome.length >= 2 && buscarClientes(formData.clienteNome, "nome")}
                  onBlur={() => setTimeout(() => setMostrarSugestoesNome(false), 200)}
                  autoComplete="off"
                  required
                />
                {mostrarSugestoesNome && clientesFiltrados.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-popover border border-border rounded-md shadow-lg max-h-64 overflow-y-auto">
                    {clientesFiltrados.map((cliente) => (
                      <button
                        key={cliente.id}
                        type="button"
                        className="w-full px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground flex items-center gap-2 transition-colors"
                        onClick={() => selecionarCliente(cliente)}
                      >
                        <User className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{cliente.nome}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {cliente.cpf && `CPF: ${cliente.cpf}`}
                            {cliente.cpf && cliente.telefone && " • "}
                            {cliente.telefone && `Tel: ${cliente.telefone}`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <Label htmlFor="clienteTelefone">Telefone</Label>
                <Input
                  id="clienteTelefone"
                  value={formData.clienteTelefone}
                  onChange={(e) => setFormData({ ...formData, clienteTelefone: e.target.value })}
                />
              </div>
              <div className="relative" ref={cpfInputRef}>
                <Label htmlFor="clienteCPF">CPF / CNPJ</Label>
                <Input
                  id="clienteCPF"
                  name={`clienteCPF-${instanceId}`}
                  value={formData.clienteCPF}
                  onChange={(e) => handleClienteCPFChange(e.target.value)}
                  onFocus={() => formData.clienteCPF.length >= 2 && buscarClientes(formData.clienteCPF, "cpf")}
                  onBlur={() => setTimeout(() => setMostrarSugestoesCPF(false), 200)}
                  autoComplete="off"
                  placeholder="000.000.000-00"
                  maxLength={18}
                />
                {mostrarSugestoesCPF && clientesFiltrados.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 bg-popover border border-border rounded-md shadow-lg max-h-64 overflow-y-auto">
                    {clientesFiltrados.map((cliente) => (
                      <button
                        key={cliente.id}
                        type="button"
                        className="w-full px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground flex items-center gap-2 transition-colors"
                        onClick={() => selecionarCliente(cliente)}
                      >
                        <User className="h-4 w-4 text-muted-foreground shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{cliente.nome}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {cliente.cpf && `${cliente.cpf.replace(/\D/g, "").length > 11 ? "CNPJ" : "CPF"}: ${cliente.cpf}`}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Dados do Dispositivo */}
          <SecaoRecolhivel {...secao("dispositivo", resumoDispositivo(formData.dispositivoMarca, formData.dispositivoModelo))}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo="Dados do Dispositivo" classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="dispositivoTipo">Tipo *</Label>
                <Select
                  value={formData.dispositivoTipo}
                  onValueChange={(value) =>
                    setFormData({
                      ...formData,
                      dispositivoTipo: value,
                      // Zera Marca/Modelo/Cor: o catálogo de marcas muda por tipo e
                      // uma marca "órfã" (que não existe no novo tipo) travaria o
                      // Combobox em texto livre e deixaria o Modelo sem lista.
                      dispositivoMarca: "",
                      dispositivoModelo: "",
                      dispositivoCor: "",
                      dispositivoSistema: "",
                      dispositivoFabricante: "",
                      dispositivoSubtipo: "",
                      checklistEntrada: { entrada: {}, saida: {} },
                    })
                  }
                  required
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <ConteudoSelectTipoDispositivo fixos={tipos.fixos} custom={tipos.custom} ocultos={tipos.ocultosMantidos} />
                </Select>
              </div>
              <div>
                <Label htmlFor="dispositivoMarca">Marca *</Label>
                {(marcasDisponiveis.length > 0 || marcasCustom.length > 0) ? (
                  <ComboboxComTextoLivre
                    id="dispositivoMarca"
                    value={formData.dispositivoMarca}
                    opcoes={marcasDisponiveis}
                    opcoesCustom={marcasCustom}
                    opcaoOutra={OPCAO_OUTRA}
                    opcoesOcultas={opcoes.marcasOcultasMantidas}
                    placeholder="Selecione a marca"
                    buscaPlaceholder="Buscar marca..."
                    onChange={(value) =>
                      setFormData({ ...formData, dispositivoMarca: value, dispositivoModelo: "", dispositivoCor: "" })
                    }
                  />
                ) : (
                  <Input
                    id="dispositivoMarca"
                    value={formData.dispositivoMarca}
                    onChange={(e) => setFormData({ ...formData, dispositivoMarca: e.target.value })}
                    required
                  />
                )}
              </div>
              <div>
                <Label htmlFor="dispositivoModelo">Modelo *</Label>
                {(modelosDisponiveis.length > 0 || modelosCustom.length > 0 || adicionarModelo.onAdicionarNovo) ? (
                  <ComboboxComTextoLivre
                    id="dispositivoModelo"
                    value={formData.dispositivoModelo}
                    opcoes={modelosDisponiveis}
                    opcoesCustom={modelosCustom}
                    opcaoOutra={OPCAO_OUTRO_MODELO}
                    opcoesOcultas={opcoes.modelosOcultosMantidos}
                    placeholder="Selecione o modelo"
                    buscaPlaceholder="Buscar modelo..."
                    // Forma com função: o modelo novo chega depois do await de salvar no catálogo.
                    onChange={(value) => setFormData((prev) => ({ ...prev, dispositivoModelo: value }))}
                    {...adicionarModelo}
                  />
                ) : (
                  <Input
                    id="dispositivoModelo"
                    value={formData.dispositivoModelo}
                    onChange={(e) => setFormData({ ...formData, dispositivoModelo: e.target.value })}
                    required
                  />
                )}
              </div>
              <div>
                <Label htmlFor="dispositivoCor">Cor</Label>
                {(coresDisponiveis.length > 0 || coresCustom.length > 0) ? (
                  <ComboboxComTextoLivre
                    id="dispositivoCor"
                    value={formData.dispositivoCor}
                    opcoes={coresDisponiveis}
                    opcoesCustom={coresCustom}
                    opcaoOutra={OPCAO_OUTRA_COR}
                    opcoesOcultas={opcoes.coresOcultasMantidas}
                    placeholder="Selecione a cor"
                    buscaPlaceholder="Buscar cor..."
                    onChange={(value) => setFormData({ ...formData, dispositivoCor: value })}
                  />
                ) : (
                  <Input
                    id="dispositivoCor"
                    value={formData.dispositivoCor}
                    onChange={(e) => setFormData({ ...formData, dispositivoCor: e.target.value })}
                  />
                )}
              </div>
              <div>
                <Label htmlFor="dispositivoNumeroSerie">Número de Série</Label>
                <Input
                  id="dispositivoNumeroSerie"
                  value={formData.dispositivoNumeroSerie}
                  onChange={(e) => setFormData({ ...formData, dispositivoNumeroSerie: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="dispositivoIMEI">IMEI</Label>
                <Input
                  id="dispositivoIMEI"
                  value={formData.dispositivoIMEI}
                  onChange={(e) => setFormData({ ...formData, dispositivoIMEI: e.target.value })}
                />
              </div>
              <div className="col-span-1 sm:col-span-2 space-y-2">
                <Label htmlFor="senhaDesbloqueio">Senha de Desbloqueio</Label>
                <Input
                  id="senhaDesbloqueio"
                  placeholder="Ex: 1234 ou abc123"
                  value={formData.senhaDesbloqueio}
                  onChange={(e) => setFormData({ ...formData, senhaDesbloqueio: e.target.value })}
                  disabled={formData.senhaNaoInformada}
                />
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="senhaNaoInformada"
                    checked={formData.senhaNaoInformada}
                    onCheckedChange={(checked) =>
                      setFormData({
                        ...formData,
                        senhaNaoInformada: checked === true,
                        senhaDesbloqueio: checked === true ? "" : formData.senhaDesbloqueio,
                      })
                    }
                  />
                  <Label htmlFor="senhaNaoInformada" className="font-normal cursor-pointer">
                    Cliente não quis passar a senha
                  </Label>
                </div>
              </div>
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>

          {/* Defeito Relatado + Observações */}
          <SecaoRecolhivel {...secao("servico", primeiraLinha(formData.defeitoRelatado))}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo="Informações do Serviço" classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="defeitoRelatado">Defeito Relatado *</Label>
                <Textarea
                  ref={defeitoRef}
                  id="defeitoRelatado"
                  value={formData.defeitoRelatado}
                  onChange={(e) => setFormData({ ...formData, defeitoRelatado: e.target.value })}
                  required
                  rows={3}
                />
                <SugestoesDefeito
                  idCampo="defeitoRelatado"
                  valor={formData.defeitoRelatado}
                  onChange={(defeitoRelatado) => setFormData((atual) => ({ ...atual, defeitoRelatado }))}
                  campoRef={defeitoRef}
                />
              </div>
              <div>
                <Label htmlFor="observacoesInternas">Observações</Label>
                <Textarea
                  id="observacoesInternas"
                  value={formData.observacoesInternas}
                  onChange={(e) => setFormData({ ...formData, observacoesInternas: e.target.value })}
                  rows={2}
                  placeholder="Anotações sobre o atendimento"
                />
              </div>
              <CampoRetiradaPrevista
                valor={formData.retirada}
                onChange={(retirada) => setFormData({ ...formData, retirada })}
                chavePreferencia={chavePreferenciaAvisos(lojaUserId, funcionarioId)}
              />
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>

          {/* Checklist de Entrada */}
          <SecaoRecolhivel {...secao("checklist", itensChecklist > 0 ? t("secaoRecolhivel.itensMarcados", { count: itensChecklist }) : null)}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo="Checklist de Entrada" classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="pt-0">
              <ChecklistDispositivo
                tipoDispositivo={formData.dispositivoTipo}
                sistema={formData.dispositivoSistema}
                fabricante={formData.dispositivoFabricante}
                subtipo={formData.dispositivoSubtipo}
                value={formData.checklistEntrada}
                onChange={(checklist) => setFormData({ ...formData, checklistEntrada: checklist })}
                onSistemaChange={(sistema) => setFormData({ ...formData, dispositivoSistema: sistema })}
                onFabricanteChange={(fabricante) => setFormData({ ...formData, dispositivoFabricante: fabricante })}
                onSubtipoChange={(subtipo) => setFormData({ ...formData, dispositivoSubtipo: subtipo })}
                apenasEntrada
              />
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>

          {/* Serviços + Peças: o mesmo estoque carregado serve aos dois seletores */}
          <ComEstoqueOS>{(estoque) => (<>
          <SecaoRecolhivel {...secao("servicos", resumoItens("servicos", formData.servicos.length, totalServicos))}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo="Serviços" classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="pt-0">
              <SelecionadorServico
                value={formData.servicos}
                onChange={(servicos) => setFormData({ ...formData, servicos })}
                pecas={{ estoque, produtos: formData.produtos, onChange: (servicos, produtos) => setFormData((atual) => ({ ...atual, servicos, produtos })) }}
              />
              <DicaSepararPecaOS servicos={formData.servicos} produtos={formData.produtos} />
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>

          {/* Peças e Produtos */}
          <SecaoRecolhivel {...secao("produtos", resumoItens("itens", formData.produtos.length, totalProdutos))}>
          <Card>
            <CardHeader className="py-3">
              <CabecalhoSecaoRecolhivel titulo={t("osSimplificada.produtosPecas")} classeTitulo="text-base font-semibold leading-none tracking-tight" />
            </CardHeader>
            <ConteudoSecaoRecolhivel>
            <CardContent className="pt-0">
              <SelecionadorProduto
                value={formData.produtos}
                onChange={(produtos) => setFormData((atual) => ({ ...atual, produtos }))}
                servicos={formData.servicos}
                estoque={estoque}
              />
            </CardContent>
            </ConteudoSecaoRecolhivel>
          </Card>
          </SecaoRecolhivel>
          </>)}</ComEstoqueOS>

          {/* Resumo Financeiro */}
          <SecaoRecolhivel
            {...secao(
              "financeiro",
              formData.servicos.length + formData.produtos.length > 0
                ? t("secaoRecolhivel.total", { valor: formatCurrency(total) })
                : null,
            )}
          >
          <ResumoFinanceiro
            servicos={formData.servicos}
            produtos={formData.produtos}
            formaPagamento={formData.formaPagamento}
            onFormaPagamentoChange={(forma) => setFormData({ ...formData, formaPagamento: forma })}
            desconto={formData.desconto}
            onDescontoChange={(desconto) => setFormData({ ...formData, desconto })}
            valorEntrada={formData.valorEntrada}
            onValorEntradaChange={(valor) => setFormData({ ...formData, valorEntrada: valor })}
            mostrarEntrada={formData.mostrarEntrada}
            onMostrarEntradaChange={(mostrar) => setFormData({ ...formData, mostrarEntrada: mostrar })}
            taxasAtivas={taxasAtivas}
            bandeiraSelecionada={bandeiraSelecionada}
            onBandeiraChange={setBandeiraSelecionada}
            pagamentoDuplo={formData.pagamentoDuplo}
            onPagamentoDuploChange={(pagamentoDuplo) => setFormData((atual) => ({ ...atual, pagamentoDuplo }))}
            taxaCalculadaSegunda={taxasDivisao?.[1]}
            taxaCalculada={(() => {
              if (taxasDivisao) return taxasDivisao[0];
              const taxaSel = taxasAtivas.find((t) => t.id === bandeiraSelecionada);
              if (!taxaSel) return { percentual: 0, valor: 0 };
              return calcularTaxa(taxaSel, formData.formaPagamento, undefined, total);
            })()}
          />
          </SecaoRecolhivel>

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-4 pb-safe">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={loading} className="w-full sm:w-auto" onClick={abrirSecoesComCampoInvalido}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Salvando...
                </>
              ) : (
                "Criar Ordem"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
