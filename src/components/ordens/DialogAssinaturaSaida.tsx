import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, XCircle, Smartphone, Loader2, Banknote, CreditCard, Wallet, Calendar, DollarSign, ClipboardCheck, ChevronDown, ChevronUp, Pencil } from "lucide-react";
import { OrdemServico } from "@/hooks/useOrdensServico";
import { AvariasOS, Checklist, TipoAssinatura } from "@/types/ordem-servico";
import { AssinaturaDigital } from "./AssinaturaDigital";
import { ChecklistDispositivo } from "./ChecklistDispositivo";
import { formatCurrency } from "@/lib/formatters";
import { checklistIcons } from "@/lib/checklist-icons";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { ajustarCaixasFechadosOS } from "@/lib/caixa/ajustarCaixasFechadosOS";
import { quitarContaReceberDaOS, lerContaDaOS, registrarParteAPrazoContaOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import { PagamentoDuploOS } from "./PagamentoDuploOS";
import {
  PAGAMENTO_DUPLO_DESLIGADO,
  colunasSegundaFormaParaGravar,
  contasTaxaParaLancarOS,
  dadosPagamentoComSegundaForma,
  divisaoTemParteAPrazoOS,
  estadoPagamentoDuploDaOS,
  restanteNaPrimeiraFormaOS,
  segundaFormaDoEstadoOS,
  taxasDoPagamentoDuploOS,
  validarEstadoPagamentoDuploOS,
  type EstadoPagamentoDuploOS,
} from "@/lib/ordemServico/pagamentoDuploTelaOS";
import { fatiasQuitacaoEntregaOS, lerSegundaFormaOS, montarContasTaxaCartaoOS, planejarRecebimentoEntregaOS } from "@/lib/ordemServico/pagamentoOS";
import { traduzirErroGravacaoSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import type { OrdemParaCaixa } from "@/lib/caixa/servicosCaixa";
import { preservarDadosFiscaisItens } from "@/lib/ordemServico/dadosFiscaisItemOS";
import { aplicarEscolhaFotosDoBanco } from "@/lib/acompanhamento/fotosAcompanhamento";
import { useOsDispositivosAdicionais } from "@/hooks/useOsDispositivosAdicionais";
import { marcaModelo, numeroAdicional, tituloDispositivo } from "@/lib/ordemServico/dispositivosAdicionaisOS";
import { empresaIdHerdado } from "@/lib/multiempresas/resolverLojaGravacao";
import { CartaoNaSaidaOS } from "./CartaoNaSaidaOS";
import { textoAceiteEntrega } from "@/lib/ordemServico/textoAceiteEntrega";
import type { TaxaCartao } from "@/hooks/useTaxasCartao";
import {
  CATEGORIA_TAXA_CARTAO,
  dadosPagamentoDaSaida,
  ehFormaCartao,
  jaTemContaTaxa,
  montarContaTaxaCartao,
  motivoSemTaxaAntesDaConsulta,
  parcelasPadraoDaForma,
  SEM_TAXA,
  taxaDaSaida,
  valorRecebidoAgora,
  type CalcularTaxa,
} from "@/lib/ordemServico/taxaCartaoSaida";

const FORMAS_PAGAMENTO = [
  { value: 'dinheiro', label: 'Dinheiro', icon: Banknote },
  { value: 'pix', label: 'PIX', icon: Smartphone },
  { value: 'debito', label: 'Cartão de Débito', icon: CreditCard },
  { value: 'credito', label: 'Cartão de Crédito', icon: CreditCard },
  { value: 'credito_parcelado', label: 'Crédito Parcelado', icon: Wallet },
  { value: 'a_prazo', label: 'A Prazo', icon: Calendar },
];

interface DialogAssinaturaSaidaProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ordem: OrdemServico | null;
  onSuccess: () => void;
}

/** Vencimento padrão do saldo a prazo: 30 dias depois de hoje (Brasília). */
const vencimentoSaldoPadrao = () => dataBrasiliaISO(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));

export const DialogAssinaturaSaida = ({
  open,
  onOpenChange,
  ordem,
  onSuccess,
}: DialogAssinaturaSaidaProps) => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  // Trava contra duplo clique (o setLoading só vale no próximo render).
  const salvandoRef = useRef(false);
  const { adicionais } = useOsDispositivosAdicionais(ordem?.id);
  const [assinaturaSaida, setAssinaturaSaida] = useState<string | null>(null);
  const [tipoAssinaturaSaida, setTipoAssinaturaSaida] = useState<TipoAssinatura>("digital");
  const [formaPagamento, setFormaPagamento] = useState<string>("");
  const [dataRecebimento, setDataRecebimento] = useState<string>(() => dataBrasiliaISO());
  const [saldoAPrazo, setSaldoAPrazo] = useState(false);
  const [formaPagamentoSaldo, setFormaPagamentoSaldo] = useState<string>("dinheiro");
  const [dataVencimentoSaldo, setDataVencimentoSaldo] = useState<string>(() => vencimentoSaldoPadrao());
  const [mostrarChecklistSaida, setMostrarChecklistSaida] = useState(false);
  const [editandoChecklistSaida, setEditandoChecklistSaida] = useState(false);
  const [checklistPreenchido, setChecklistPreenchido] = useState<Checklist | null>(null);
  // Cartão na entrega: bandeira e parcelas escolhidas agora; bandeiras e conta vêm do
  // CartaoNaSaidaOS (useTaxasCartao), montado só com forma de cartão.
  const [bandeiraId, setBandeiraId] = useState("");
  // null = o usuário ainda não escolheu: vale o padrão da forma (parcelasPadraoDaForma).
  const [parcelasEscolhidas, setParcelasEscolhidas] = useState<number | null>(null);
  const [taxasCartao, setTaxasCartao] = useState<{ ativas: TaxaCartao[]; calcular: CalcularTaxa<TaxaCartao> } | null>(null);
  // Saldo em duas formas: abre com o que estiver gravado na OS (desligado = como sempre).
  const [pagamentoDuplo, setPagamentoDuplo] = useState<EstadoPagamentoDuploOS>(PAGAMENTO_DUPLO_DESLIGADO);

  // O componente pode ficar montado de um dia para o outro (lista de OS aberta):
  // recalcula as datas padrão a cada abertura, no dia de Brasília.
  useEffect(() => {
    if (!open) return;
    setDataRecebimento(dataBrasiliaISO());
    setDataVencimentoSaldo(vencimentoSaldoPadrao());
  }, [open]);

  // Bandeira e parcelas voltam ao padrão a cada abertura.
  const parcelasGravadas = (ordem?.avarias as AvariasOS | null | undefined)?.dados_pagamento?.parcelas;
  useEffect(() => {
    if (!open) return;
    setBandeiraId("");
    setParcelasEscolhidas(null);
  }, [open, ordem?.id, parcelasGravadas]);

  // Divisão em duas formas pré-preenchida a cada abertura. Só a OS que já tem
  // 2ª forma mexe no vencimento padrão (usa o gravado, se houver).
  useEffect(() => {
    if (!open) return;
    const estado = estadoPagamentoDuploDaOS(ordem as Parameters<typeof estadoPagamentoDuploDaOS>[0]);
    setPagamentoDuplo(estado);
    const vencGravado = (ordem?.avarias as AvariasOS | null | undefined)?.dados_pagamento?.data_vencimento_prazo;
    if (estado.ativo && vencGravado && vencGravado !== "sem_prazo") setDataVencimentoSaldo(vencGravado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ordem?.id]);

  // Tempo gasto é sempre persistido em horas decimais (tempo_gasto_horas), mas o
  // usuário pode digitar em minutos ou horas — a unidade é só facilidade de entrada.
  // Ao editar uma OS com tempo já salvo, escolhe a unidade mais natural para exibição:
  // menos de 1h mostra em minutos, 1h ou mais mostra em horas.
  const tempoGastoInicial = ordem?.tempo_gasto_horas;
  const [unidadeTempo, setUnidadeTempo] = useState<"minutos" | "horas">(
    tempoGastoInicial != null && tempoGastoInicial > 0 && tempoGastoInicial < 1 ? "minutos" : "horas"
  );
  const [tempoGasto, setTempoGasto] = useState<string>(() => {
    if (tempoGastoInicial == null) return "";
    return unidadeTempo === "minutos"
      ? String(Math.round(tempoGastoInicial * 60))
      : String(tempoGastoInicial);
  });

  const handleTrocarUnidade = (novaUnidade: "minutos" | "horas") => {
    if (novaUnidade === unidadeTempo) return;

    const valorAtual = tempoGasto ? Number(tempoGasto.replace(",", ".")) : null;
    if (valorAtual != null && !Number.isNaN(valorAtual)) {
      const valorEmHoras = unidadeTempo === "minutos" ? valorAtual / 60 : valorAtual;
      const novoValor =
        novaUnidade === "minutos" ? String(Math.round(valorEmHoras * 60)) : String(valorEmHoras);
      setTempoGasto(novoValor);
    }
    setUnidadeTempo(novaUnidade);
  };

  if (!ordem) return null;

  const avariasData = ordem.avarias as AvariasOS | null;
  const checklistSaida = avariasData?.checklist?.saida || {};
  const checklistSaidaJaPreenchido = Object.keys(checklistSaida).length > 0;
  const formaPagamentoAtual = avariasData?.dados_pagamento?.forma || (ordem as any).forma_pagamento || "";
  const entradaPaga = Number(avariasData?.dados_pagamento?.entrada || 0);
  const temEntrada = entradaPaga > 0;
  const saldoRestante = temEntrada ? Math.max(0, (ordem.total || 0) - entradaPaga) : (ordem.total || 0);
  // Base da taxa de cartão: o valor recebido agora (= saldoRestante).
  const baseTaxaCartao = valorRecebidoAgora(ordem.total, entradaPaga);
  const formaEscolhidaAgora = formaPagamento || formaPagamentoAtual;
  const parcelas = parcelasEscolhidas ?? parcelasPadraoDaForma(formaEscolhidaAgora, parcelasGravadas);
  // Duas formas: cada forma de cartão paga taxa sobre a sua parte; o "saldo a
  // prazo" de sempre dá lugar à parte a prazo da divisão. Desligada: tudo igual.
  const segundaAgora = segundaFormaDoEstadoOS(pagamentoDuplo);
  const saldoAPrazoEfetivo = saldoAPrazo && !pagamentoDuplo.ativo;
  const basePrimeiraForma = segundaAgora ? restanteNaPrimeiraFormaOS(saldoRestante, pagamentoDuplo) : baseTaxaCartao;

  const handleSalvarAssinatura = async () => {
    // Se for digital, precisa ter assinatura
    if (tipoAssinaturaSaida === 'digital' && !assinaturaSaida) {
      toast({
        title: "Assinatura necessária",
        description: "Por favor, assine no campo para confirmar o recebimento.",
        variant: "destructive",
      });
      return;
    }

    const formaSelecionada = formaPagamento || formaPagamentoAtual;

    const errosDuplo = validarEstadoPagamentoDuploOS(pagamentoDuplo, formaSelecionada, saldoRestante);
    if (errosDuplo.length > 0) {
      toast({
        title: "Pagamento em duas formas",
        description: errosDuplo[0],
        variant: "destructive",
      });
      return;
    }

    if (salvandoRef.current) return;
    salvandoRef.current = true;
    setLoading(true);
    try {
      // Resolver userId efetivo: gerente de filial usa proprietario_id
      const { data: { user: authUser } } = await supabase.auth.getUser();
      const { data: gerenteFilial } = await supabase
        .from('empresa_usuarios' as any)
        .select('proprietario_id, empresa_id')
        .eq('gerente_id' as any, authUser?.id)
        .maybeSingle() as any;

      let effectiveUserId: string;
      let empresaIdParaUpdate: string | null = null;

      if (gerenteFilial?.proprietario_id) {
        effectiveUserId = gerenteFilial.proprietario_id;
        empresaIdParaUpdate = gerenteFilial.empresa_id;
      } else {
        const { data: rpcId, error: rpcError } = await supabase.rpc('get_loja_owner_id');
        if (rpcError || !rpcId) throw new Error("Não foi possível identificar o usuário");
        effectiveUserId = rpcId;
      }

      // Checklist de saída é opcional: só grava se o usuário preencheu algo (etapa nova)
      // ou se entrou explicitamente no modo de edição de um checklist já existente
      const houveChecklistSaidaPreenchido =
        !!checklistPreenchido &&
        (editandoChecklistSaida ||
          Object.keys(checklistPreenchido.saida || {}).length > 0 ||
          !!checklistPreenchido.peca_trocada_descricao_saida);

      // Atualizar o campo avarias com a assinatura de saída e forma de pagamento
      const novasAvarias: AvariasOS = {
        ...avariasData,
        checklist: houveChecklistSaidaPreenchido
          ? {
              ...(avariasData?.checklist || { entrada: {}, saida: {} }),
              saida: checklistPreenchido!.saida || {},
              peca_trocada_descricao_saida: checklistPreenchido!.peca_trocada_descricao_saida,
            }
          : avariasData?.checklist,
        assinaturas: {
          ...avariasData?.assinaturas,
          cliente_saida: tipoAssinaturaSaida === 'digital' ? assinaturaSaida : undefined,
          data_assinatura_saida: new Date().toISOString(),
          tipo_assinatura_saida: tipoAssinaturaSaida,
        },
        // Parcelas só mudam no crédito parcelado; nas outras formas fica como estava.
        // 2ª forma espelhada (desligada: o objeto de sempre).
        dados_pagamento: dadosPagamentoComSegundaForma(
          dadosPagamentoDaSaida(avariasData?.dados_pagamento, formaSelecionada, parcelas),
          pagamentoDuplo,
        ) as AvariasOS["dados_pagamento"],
      };
      // Parte a prazo da divisão: o vencimento escolhido aqui fica gravado na OS.
      if (divisaoTemParteAPrazoOS(formaSelecionada, pagamentoDuplo) && novasAvarias.dados_pagamento) {
        novasAvarias.dados_pagamento = { ...novasAvarias.dados_pagamento, data_vencimento_prazo: dataVencimentoSaldo };
      }
      // Colunas da 2ª forma: {} quando desligada e a OS não tinha (update de sempre).
      const colunasSegundaForma = colunasSegundaFormaParaGravar(pagamentoDuplo, ordem as Parameters<typeof colunasSegundaFormaParaGravar>[1]);

      // "Incluir fotos neste link" pode ter mudado depois que esta OS foi carregada:
      // vale a escolha que está no banco (se a leitura falhar, fica a do objeto da tela).
      const { data: osNoBanco } = await supabase
        .from("ordens_servico")
        .select("avarias, empresa_id")
        .eq("id", ordem.id)
        .maybeSingle();
      if (osNoBanco) aplicarEscolhaFotosDoBanco(novasAvarias, osNoBanco.avarias);
      // Dados fiscais da peça informados depois que esta OS foi carregada: idem.
      if (osNoBanco && novasAvarias.produtos_utilizados) {
        novasAvarias.produtos_utilizados = preservarDadosFiscaisItens(novasAvarias.produtos_utilizados, osNoBanco.avarias);
      }
      // Conta criada na entrega herda a loja da OS (do banco; se a leitura falhar,
      // a do objeto da tela; por último a do gerente, como antes).
      const empresaIdDaOS = osNoBanco
        ? empresaIdHerdado(osNoBanco)
        : (empresaIdHerdado(ordem) ?? empresaIdParaUpdate);

      const tempoGastoDigitado = tempoGasto ? Number(tempoGasto.replace(",", ".")) : null;
      const tempoGastoValido = tempoGastoDigitado != null && !Number.isNaN(tempoGastoDigitado);
      const tempoGastoEmHoras = tempoGastoValido
        ? unidadeTempo === "minutos"
          ? tempoGastoDigitado / 60
          : tempoGastoDigitado
        : null;

      const updateData: any = {
        avarias: novasAvarias as any,
        status: "entregue",
        data_saida: `${dataRecebimento}T${new Date().toTimeString().split(" ")[0]}`,
        // "Data no caixa" (DATE puro) — referência canônica para associar o
        // recebimento desta OS a um caixa no fechamento.
        data_caixa: dataRecebimento,
        tempo_gasto_horas: tempoGastoEmHoras,
      };

      // Atualizar forma_pagamento na tabela principal também
      if (formaSelecionada) {
        updateData.forma_pagamento = formaSelecionada;
      }
      Object.assign(updateData, colunasSegundaForma);

      let qUpdate = supabase
        .from("ordens_servico")
        .update(updateData)
        .eq("id", ordem.id)
        .eq("user_id", effectiveUserId);
      if (empresaIdParaUpdate) qUpdate = (qUpdate as any).eq("empresa_id", empresaIdParaUpdate);
      const { error, data: updatedRows } = await (qUpdate as any).select("id");

      if (error) throw traduzirErroGravacaoSegundaFormaOS(error);
      if (!updatedRows || updatedRows.length === 0) throw new Error("Nenhuma OS atualizada — verifique RLS ou empresa_id");

      if (houveChecklistSaidaPreenchido) {
        await supabase.from("os_audit_log").insert({
          os_id: ordem.id,
          acao: "CHECKLIST_SAIDA",
          user_id: effectiveUserId,
          dados_depois: { checklist_saida: checklistPreenchido!.saida },
        } as any);
      }

      // Duas formas com uma parte a prazo: a conta registra entrada + parte paga
      // agora e só a parte a prazo fica pendente (planejarRecebimentoEntregaOS).
      // Duas formas sem parte a prazo quitam pelo caminho de sempre (abaixo).
      const planoDuasFormas = segundaAgora
        ? planejarRecebimentoEntregaOS({
            ...(ordem as unknown as Parameters<typeof planejarRecebimentoEntregaOS>[0]),
            forma_pagamento: formaSelecionada || null,
            ...colunasSegundaForma,
            avarias: novasAvarias as unknown as Parameters<typeof planejarRecebimentoEntregaOS>[0]["avarias"],
          })
        : null;
      // Duas formas pagas na entrega (nada a prazo): uma linha de pagamento por
      // forma no histórico da conta. Uma forma → undefined (quitação de sempre).
      const fatiasQuitacao = fatiasQuitacaoEntregaOS(planoDuasFormas);

      // Baixa da conta a receber: se ela já foi recebida em Contas, nada muda
      // (antes a busca só via 'pendente' e nascia uma 2ª conta "recebido").
      if (planoDuasFormas?.modo === "manter_pendente") {
        const resultadoParcial = await registrarParteAPrazoContaOS({
          userId: effectiveUserId,
          numeroOS: ordem.numero_os,
          total: ordem.total || 0,
          valorAPrazo: planoDuasFormas.valorAPrazo,
          recebidoAteAgora: planoDuasFormas.recebidoAteAgora,
          formaRecebida: planoDuasFormas.fatias.find((f) => f.forma !== planoDuasFormas.formaAPrazo)?.forma ?? null,
          dataRecebimento,
          dataVencimento: dataVencimentoSaldo || null,
          novaConta: {
            nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || ""}`.trim(),
            recorrente: false,
            categoria: "Serviços",
            user_id: effectiveUserId,
            empresa_id: empresaIdDaOS,
          },
        });
        if (resultadoParcial.status === "erro") {
          console.error("[DialogAssinaturaSaida] conta da parte a prazo:", resultadoParcial.etapa);
        }
      } else if (temEntrada && saldoRestante > 0) {
        if (saldoAPrazoEfetivo) {
          // Cenário 2: saldo fica como conta a receber pendente
          await quitarContaReceberDaOS({
            userId: effectiveUserId,
            numeroOS: ordem.numero_os,
            modo: "manter_pendente",
            dataRecebimento,
            camposConta: {
              valor: saldoRestante,
              valor_pago: entradaPaga,
              status: "pendente",
              data_vencimento: dataVencimentoSaldo,
              forma_pagamento: formaPagamentoSaldo,
            },
            novaConta: {
              nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || ""}`.trim(),
              tipo: "receber",
              valor: saldoRestante,
              valor_pago: entradaPaga,
              data: dataVencimentoSaldo,
              data_vencimento: dataVencimentoSaldo,
              os_numero: ordem.numero_os,
              status: "pendente",
              recorrente: false,
              categoria: "Serviços",
              user_id: effectiveUserId,
              empresa_id: empresaIdDaOS,
              forma_pagamento: formaPagamentoSaldo,
            },
          });
        } else {
          // Cenário 1: saldo pago na entrega — marcar conta como recebida
          const formaSelecionadaFinal = formaPagamento || formaPagamentoAtual;
          await quitarContaReceberDaOS({
            userId: effectiveUserId,
            numeroOS: ordem.numero_os,
            modo: "quitar",
            dataRecebimento,
            formaPagamento: formaSelecionadaFinal,
            fatiasPagamento: fatiasQuitacao,
            camposConta: { data: dataRecebimento, forma_pagamento: formaSelecionadaFinal },
            novaConta: {
              nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || ""}`.trim(),
              tipo: "receber",
              valor: saldoRestante,
              valor_pago: entradaPaga,
              data: dataRecebimento,
              data_pagamento: dataRecebimento,
              os_numero: ordem.numero_os,
              status: "recebido",
              recorrente: false,
              categoria: "Serviços",
              user_id: effectiveUserId,
              empresa_id: empresaIdDaOS,
              forma_pagamento: formaSelecionadaFinal,
            },
          });
        }
      } else {
        // Marcar conta vinculada como recebida (exceto se for a_prazo)
        const deveMarcarRecebido = formaSelecionada !== 'a_prazo';

        if (deveMarcarRecebido) {
          await quitarContaReceberDaOS({
            userId: effectiveUserId,
            numeroOS: ordem.numero_os,
            modo: "quitar",
            dataRecebimento,
            formaPagamento: formaSelecionada || null,
            fatiasPagamento: fatiasQuitacao,
            camposConta: { data: dataRecebimento },
            novaConta: {
              nome: `OS ${ordem.numero_os} - ${ordem.cliente?.nome || ""}`.trim(),
              tipo: "receber",
              valor: ordem.total || 0,
              data: dataRecebimento,
              data_pagamento: dataRecebimento,
              os_numero: ordem.numero_os,
              status: "recebido",
              recorrente: false,
              categoria: "Serviços",
              user_id: effectiveUserId,
              empresa_id: empresaIdDaOS,
            },
          });
        }
      }

      // Se a "Data no caixa" cair em um caixa JÁ FECHADO (ex.: entrega
      // retroativa), ajusta os totais congelados desse caixa. Caixa aberto se
      // resolve sozinho no próximo fechamento. Nunca bloqueia a entrega.
      try {
        // Com contas duplicadas o .maybeSingle() devolvia null.
        const contaAtual = await lerContaDaOS(effectiveUserId, ordem.numero_os);

        const ordemBase = ordem as unknown as OrdemParaCaixa & { forma_pagamento?: string | null };
        await ajustarCaixasFechadosOS({
          ordemAntes: { ...ordemBase },
          ordemDepois: {
            ...ordemBase,
            status: "entregue",
            avarias: novasAvarias as unknown as OrdemParaCaixa["avarias"],
            forma_pagamento: formaSelecionada || ordemBase.forma_pagamento || null,
            ...colunasSegundaForma,
            data_caixa: dataRecebimento,
            data_saida: updateData.data_saida,
          },
          statusContaAntes: null,
          statusContaDepois: contaAtual?.status ?? null,
          userIdCaixa: effectiveUserId,
          empresaId: empresaIdParaUpdate,
        });
      } catch (e) {
        console.error("[DialogAssinaturaSaida] ajuste de caixa fechado falhou:", e);
      }

      // Taxa de cartão: mesma conta "Taxa de Cartão" da criação da OS, sobre o valor
      // recebido agora, na Data no caixa. Nunca derruba a entrega (já gravada acima).
      let taxaNaoLancada = false;
      const saldoFicouAPrazo = temEntrada && saldoRestante > 0 && saldoAPrazoEfetivo;
      // Duas formas: uma conta "Taxa de Cartão" por parte de cartão, sobre o valor
      // da parte, sem duplicar (contasTaxaParaLancarOS). Uma forma: o bloco de sempre.
      if (segundaAgora) {
        const contasTaxa = montarContasTaxaCartaoOS(
          taxasDoPagamentoDuploOS({
            formaPrimeira: formaSelecionada,
            saldo: saldoRestante,
            estado: pagamentoDuplo,
            bandeiraPrimeira: bandeiraId,
            parcelasPrimeira: parcelas,
            taxasAtivas: taxasCartao?.ativas ?? [],
            calcularTaxa: taxasCartao?.calcular ?? (() => SEM_TAXA),
          }),
          { numeroOS: ordem.numero_os, dataCaixa: dataRecebimento, userId: effectiveUserId, empresaId: empresaIdDaOS, formatar: formatCurrency },
        );
        if (contasTaxa.length > 0) {
          try {
            const { data: existentes, error: erroConsulta } = await supabase
              .from("contas")
              .select("id, categoria, os_numero, descricao")
              .eq("user_id", effectiveUserId)
              .eq("os_numero", ordem.numero_os)
              .eq("categoria", CATEGORIA_TAXA_CARTAO);
            if (erroConsulta) throw erroConsulta;
            const novas = contasTaxaParaLancarOS(existentes, contasTaxa);
            if (novas.length > 0) {
              const { error: erroTaxa } = await supabase.from("contas").insert(novas);
              if (erroTaxa) throw erroTaxa;
            }
          } catch (e) {
            taxaNaoLancada = true;
            const erro = e as { code?: string; message?: string } | null;
            console.error("[DialogAssinaturaSaida] taxa de cartão não lançada:", erro?.code ?? "", erro?.message ?? "");
          }
        }
      }
      const { taxa: taxaBandeira, percentual: percentualTaxa, valor: valorTaxa } = taxaDaSaida({
        forma: formaSelecionada,
        taxasAtivas: taxasCartao?.ativas ?? [],
        bandeiraId,
        parcelas,
        base: baseTaxaCartao,
        saldoAPrazo: saldoFicouAPrazo,
        calcularTaxa: taxasCartao?.calcular ?? (() => SEM_TAXA),
      });
      if (!segundaAgora && taxaBandeira && motivoSemTaxaAntesDaConsulta(formaSelecionada, taxaBandeira, saldoFicouAPrazo, valorTaxa) === null) {
        try {
          // Reentrega ou taxa já lançada na criação: não duplica.
          const { data: existentes, error: erroConsulta } = await supabase
            .from("contas")
            .select("id, categoria, os_numero")
            .eq("user_id", effectiveUserId)
            .eq("os_numero", ordem.numero_os)
            .eq("categoria", CATEGORIA_TAXA_CARTAO)
            .limit(1);
          if (erroConsulta) throw erroConsulta;
          if (!jaTemContaTaxa(existentes, ordem.numero_os)) {
            const { error: erroTaxa } = await supabase.from("contas").insert(
              montarContaTaxaCartao({
                bandeira: taxaBandeira.bandeira,
                numeroOS: ordem.numero_os,
                percentual: percentualTaxa,
                valorTaxa,
                base: baseTaxaCartao,
                dataCaixa: dataRecebimento,
                userId: effectiveUserId,
                empresaId: empresaIdDaOS,
                formatar: formatCurrency,
              }),
            );
            if (erroTaxa) throw erroTaxa;
          }
        } catch (e) {
          taxaNaoLancada = true;
          // Só código e mensagem do erro (sem dados do cliente).
          const erro = e as { code?: string; message?: string } | null;
          console.error("[DialogAssinaturaSaida] taxa de cartão não lançada:", erro?.code ?? "", erro?.message ?? "");
        }
      }

      toast(
        taxaNaoLancada
          ? {
              title: "Taxa de cartão não lançada",
              description: "A entrega foi confirmada, mas a taxa do cartão não entrou no financeiro. Lance a taxa em Contas a Pagar.",
              variant: "destructive",
            }
          : {
              title: "Entrega confirmada",
              description: "A assinatura de recebimento foi registrada com sucesso.",
            },
      );

      onSuccess();
      onOpenChange(false);
    } catch (error) {
      console.error("Erro ao salvar assinatura:", error);
      toast({
        title: "Erro ao salvar",
        description: "Não foi possível registrar a assinatura.",
        variant: "destructive",
      });
    } finally {
      salvandoRef.current = false;
      setLoading(false);
    }
  };

  const rotuloForma = (forma: string) => FORMAS_PAGAMENTO.find(f => f.value === forma)?.label || forma;
  const segundaGravada = lerSegundaFormaOS(ordem as Parameters<typeof lerSegundaFormaOS>[0]);
  const formaAtualLabel = rotuloForma(formaPagamentoAtual)
    + (segundaGravada ? ` + ${rotuloForma(segundaGravada.forma)} (${formatCurrency(segundaGravada.valor)})` : "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl sm:max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Confirmar Entrega - OS #{ordem.numero_os}</DialogTitle>
          <DialogDescription>
            O cliente deve assinar abaixo para confirmar o recebimento do dispositivo.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Resumo da OS */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Resumo do Serviço</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{adicionais.length > 0 ? `${tituloDispositivo(1)}:` : "Dispositivo:"}</span>
                <span className="font-medium">
                  {ordem.dispositivo_marca} {ordem.dispositivo_modelo}
                </span>
              </div>
              {adicionais.map((a, i) => (
                <div key={a.id} className="flex justify-between">
                  <span className="text-muted-foreground">{`${tituloDispositivo(numeroAdicional(i))}:`}</span>
                  <span className="font-medium">{marcaModelo(a)}</span>
                </div>
              ))}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Defeito:</span>
                <span className="font-medium truncate max-w-[200px]">
                  {ordem.defeito_relatado}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Valor:</span>
                <span className="font-bold text-primary">
                  {formatCurrency(ordem.total || 0)}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1">
                <Label htmlFor="data-recebimento" className="text-muted-foreground font-normal">Data no caixa:</Label>
                <Input
                  id="data-recebimento"
                  type="date"
                  value={dataRecebimento}
                  onChange={(e) => setDataRecebimento(e.target.value)}
                  className="w-auto text-right h-7 text-sm px-2"
                />
              </div>
              <div className="flex justify-between items-center pt-1">
                <Label htmlFor="tempo-gasto" className="text-muted-foreground font-normal">
                  Tempo gasto — opcional:
                </Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id="tempo-gasto"
                    type="text"
                    inputMode="decimal"
                    placeholder={unidadeTempo === "minutos" ? "Ex: 90" : "Ex: 1.5"}
                    value={tempoGasto}
                    onChange={(e) => setTempoGasto(e.target.value)}
                    className="w-20 text-right h-7 text-sm px-2"
                  />
                  <div className="flex items-center rounded-md border overflow-hidden shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTrocarUnidade("minutos")}
                      className={`px-2 h-7 text-xs transition-colors ${
                        unidadeTempo === "minutos"
                          ? "bg-primary text-primary-foreground"
                          : "bg-transparent text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      min
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTrocarUnidade("horas")}
                      className={`px-2 h-7 text-xs transition-colors border-l ${
                        unidadeTempo === "horas"
                          ? "bg-primary text-primary-foreground"
                          : "bg-transparent text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      h
                    </button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {temEntrada && (
            <Card className="border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/20">
              <CardContent className="pt-4 space-y-2">
                <p className="text-sm font-semibold text-blue-700 dark:text-blue-400">Resumo Financeiro</p>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Valor total:</span>
                  <span className="font-medium">{formatCurrency(ordem.total || 0)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Entrada já paga ({avariasData?.dados_pagamento?.forma_pagamento_entrada || 'entrada'}):</span>
                  <span className="font-medium text-green-600">- {formatCurrency(entradaPaga)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold border-t pt-2">
                  <span>Saldo restante:</span>
                  <span className="text-orange-600">{formatCurrency(saldoRestante)}</span>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Forma de Pagamento */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <DollarSign className="h-4 w-4" />
                Forma de Pagamento
              </CardTitle>
            </CardHeader>
            <CardContent>
              {formaPagamentoAtual && (
                <p className="text-xs text-muted-foreground mb-2">
                  Forma atual: <span className="font-medium">{formaAtualLabel}</span>
                </p>
              )}
              <Select value={formaPagamento || formaPagamentoAtual} onValueChange={setFormaPagamento}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a forma de pagamento" />
                </SelectTrigger>
                <SelectContent>
                  {FORMAS_PAGAMENTO.map((forma) => {
                    const Icon = forma.icon;
                    return (
                      <SelectItem key={forma.value} value={forma.value}>
                        <div className="flex items-center gap-2">
                          <Icon className="h-4 w-4" />
                          {forma.label}
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {ehFormaCartao(formaEscolhidaAgora) && (
                <CartaoNaSaidaOS
                  forma={formaEscolhidaAgora}
                  base={basePrimeiraForma}
                  saldoAPrazo={temEntrada && saldoRestante > 0 && saldoAPrazoEfetivo}
                  parcelas={parcelas}
                  onParcelasChange={setParcelasEscolhidas}
                  bandeiraId={bandeiraId}
                  onBandeiraChange={setBandeiraId}
                  onTaxas={(ativas, calcular) => setTaxasCartao({ ativas, calcular })}
                />
              )}
              <div className="mt-3">
                <PagamentoDuploOS
                  idBase="entrega"
                  saldo={saldoRestante}
                  formaPrimeira={formaEscolhidaAgora}
                  formas={FORMAS_PAGAMENTO}
                  estado={pagamentoDuplo}
                  onChange={setPagamentoDuplo}
                  cartaoSegunda={
                    segundaAgora && ehFormaCartao(segundaAgora.forma) ? (
                      <CartaoNaSaidaOS
                        idParcelas="parcelas-saida-segunda"
                        forma={segundaAgora.forma}
                        base={segundaAgora.valor}
                        saldoAPrazo={false}
                        parcelas={pagamentoDuplo.parcelasSegunda}
                        onParcelasChange={(n) => setPagamentoDuplo({ ...pagamentoDuplo, parcelasSegunda: n })}
                        bandeiraId={pagamentoDuplo.bandeiraSegunda}
                        onBandeiraChange={(id) => setPagamentoDuplo({ ...pagamentoDuplo, bandeiraSegunda: id })}
                        onTaxas={(ativas, calcular) => setTaxasCartao({ ativas, calcular })}
                      />
                    ) : undefined
                  }
                  extraAPrazo={
                    divisaoTemParteAPrazoOS(formaEscolhidaAgora, pagamentoDuplo) ? (
                      <div className="space-y-1">
                        <Label htmlFor="vencimento-parte-prazo" className="text-xs text-muted-foreground">
                          Vencimento da parte a prazo
                        </Label>
                        <Input
                          id="vencimento-parte-prazo"
                          type="date"
                          value={dataVencimentoSaldo}
                          onChange={(e) => setDataVencimentoSaldo(e.target.value)}
                        />
                      </div>
                    ) : undefined
                  }
                />
              </div>
            </CardContent>
          </Card>

          {temEntrada && saldoRestante > 0 && !pagamentoDuplo.ativo && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="saldo-prazo"
                  checked={saldoAPrazo}
                  onChange={(e) => setSaldoAPrazo(e.target.checked)}
                  className="rounded"
                />
                <Label htmlFor="saldo-prazo" className="cursor-pointer">
                  Saldo de {formatCurrency(saldoRestante)} será recebido a prazo
                </Label>
              </div>
              {saldoAPrazo && (
                <div className="space-y-2 pl-6">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Forma de pagamento do saldo</Label>
                    <Select value={formaPagamentoSaldo} onValueChange={setFormaPagamentoSaldo}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FORMAS_PAGAMENTO.filter(f => f.value !== 'a_prazo').map(f => (
                          <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Data de vencimento</Label>
                    <Input
                      type="date"
                      value={dataVencimentoSaldo}
                      onChange={(e) => setDataVencimentoSaldo(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Checklist de Saída — se já existe (de uma entrega anterior), mostra resumo com opção de editar;
              se não existe, é uma etapa opcional que pode ser pulada sem afetar a confirmação de entrega */}
          <Card>
            <CardHeader className="pb-2">
              {checklistSaidaJaPreenchido && !editandoChecklistSaida ? (
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">Checklist de Saída</CardTitle>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => {
                      setChecklistPreenchido(avariasData?.checklist || { entrada: {}, saida: {} });
                      setEditandoChecklistSaida(true);
                    }}
                  >
                    <Pencil className="h-3 w-3" />
                    Editar
                  </Button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMostrarChecklistSaida((v) => !v)}
                  className="flex items-center justify-between w-full text-left"
                >
                  <CardTitle className="text-sm flex items-center gap-2">
                    <ClipboardCheck className="h-4 w-4" />
                    Checklist de Saída (opcional)
                  </CardTitle>
                  {mostrarChecklistSaida ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
              )}
              {!checklistSaidaJaPreenchido && !mostrarChecklistSaida && (
                <p className="text-xs text-muted-foreground pt-1">
                  Você pode confirmar a entrega sem preencher esta etapa.
                </p>
              )}
            </CardHeader>

            {/* Resumo somente leitura (já preenchido, ainda não entrou em modo edição) */}
            {checklistSaidaJaPreenchido && !editandoChecklistSaida && (
              <CardContent>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(checklistSaida).map(([item, status]) => {
                    const Icon = checklistIcons[item] || Smartphone;
                    return (
                      <div key={item}>
                        <div className="flex items-center gap-2 text-sm">
                          <Icon className="h-3 w-3 text-muted-foreground" />
                          <span className="flex-1 capitalize text-xs">
                            {item.replace(/_/g, " ")}
                          </span>
                          {status ? (
                            <CheckCircle2 className="h-3 w-3 text-green-600" />
                          ) : (
                            <XCircle className="h-3 w-3 text-red-600" />
                          )}
                        </div>
                        {item === 'peca_trocada' && status && avariasData?.checklist?.peca_trocada_descricao_saida && (
                          <p className="text-xs text-muted-foreground italic pl-5">
                            Peça: {avariasData.checklist.peca_trocada_descricao_saida}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            )}

            {/* Formulário editável: etapa nova (ainda sem dado) expandida, ou edição de um checklist já existente */}
            {((!checklistSaidaJaPreenchido && mostrarChecklistSaida) || (checklistSaidaJaPreenchido && editandoChecklistSaida)) && (
              <CardContent>
                <ChecklistDispositivo
                  tipoDispositivo={ordem.dispositivo_tipo}
                  value={checklistPreenchido || { entrada: {}, saida: {} }}
                  onChange={setChecklistPreenchido}
                  apenasSaida
                />
              </CardContent>
            )}
          </Card>

          <Separator />

          {/* Assinatura */}
          <AssinaturaDigital
            label="Assinatura de Recebimento"
            textoAceite={textoAceiteEntrega(ordem.tempo_garantia)}
            onSave={setAssinaturaSaida}
            onClear={() => setAssinaturaSaida(null)}
            onTipoChange={(tipo) => {
              setTipoAssinaturaSaida(tipo);
              if (tipo === 'fisica') setAssinaturaSaida(null);
            }}
            tipoAssinatura={tipoAssinaturaSaida}
            mostrarCheckbox={true}
            mostrarSeletorTipo={true}
          />
        </div>

        <DialogFooter className="gap-2 mt-4">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            Cancelar
          </Button>
          <Button onClick={handleSalvarAssinatura} disabled={loading || (tipoAssinaturaSaida === 'digital' && !assinaturaSaida)}>
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Salvando...
              </>
            ) : (
              "Confirmar Entrega"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
