import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useRelatorios } from "@/hooks/useRelatorios";
import { useMovimentosDoPeriodo } from "@/hooks/useMovimentosDoPeriodo";
import { useTranslation } from "react-i18next";
import { useContas } from "@/hooks/useContas";
import { useCategoriasDespesas } from "@/hooks/useCategoriasDespesas";
import { SecaoContasPagarReceber } from "@/components/financeiro/SecaoContasPagarReceber";
import { SecaoAnaliseLucrosCustos } from "@/components/financeiro/SecaoAnaliseLucrosCustos";
import { SecaoVendasPorFormaPagamento } from "@/components/financeiro/SecaoVendasPorFormaPagamento";
import { SecaoLucratividadePorServico } from "@/components/financeiro/SecaoLucratividadePorServico";
import { ConfiguracoesFinanceiro } from "@/components/financeiro/ConfiguracoesFinanceiro";
import { exportarRelatorioPDF } from "@/lib/exportarPDF";
import { FileDown, CalendarRange } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useConfiguracaoLoja } from "@/hooks/useConfiguracaoLoja";
import { useConfetti } from "@/hooks/useConfetti";
import { AppLayout } from "@/components/layout/AppLayout";
import { FiltrosPeriodo } from "@/components/financeiro/FiltroPeriodoAvancado";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { AvisoCustoNaoConfirmado } from "@/components/financeiro/AvisoCustoNaoConfirmado";
import { BannerFinanceiro } from "@/components/financeiro/BannerFinanceiro";

export default function Financeiro() {
  const { toast } = useToast();
  const { disparar: dispararConfetti, dispararLados } = useConfetti();
  const jaCompletouLucroRef = useRef(false);
  const { podeVerContasPagarReceber, podeVerAnaliseLucros, isDonoLoja } = useFuncionarioPermissoes();
  const {
    loading,
    identidadeCarregando,
    calcularLucroPorItem,
    calcularEvolucaoMensal,
    calcularResumo,
  } = useRelatorios();

  const {
    contas,
    criarConta,
    atualizarConta,
    excluirConta,
    marcarComoPaga,
    registrarPagamentoParcial,
    estornarPagamento,
    listarPagamentos,
  } = useContas();
  const { todasCategorias } = useCategoriasDespesas();
  const { config: configLoja } = useConfiguracaoLoja();
  const buscarMovimentos = useMovimentosDoPeriodo();
  const { t } = useTranslation("financeiro");

  // Track the current filter from the analysis section
  const [filtroAtual, setFiltroAtual] = useState<FiltrosPeriodo>({ dataInicio: "", dataFim: "" });
  const [tipoFiltroAtual, setTipoFiltroAtual] = useState("todos");

  // PDF-specific date filter
  const [pdfDataInicio, setPdfDataInicio] = useState("");
  const [pdfDataFim, setPdfDataFim] = useState("");

  const handleFiltroChange = useCallback((filtro: FiltrosPeriodo, tipo: string) => {
    setFiltroAtual(filtro);
    setTipoFiltroAtual(tipo);
  }, []);

  useEffect(() => {
    verificarOnboarding();
  }, []);

  const verificarOnboarding = async () => {
    if (!isDonoLoja) return;
    if (jaCompletouLucroRef.current) return;
    
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: onboardingData } = await supabase
        .from('user_onboarding')
        .select('step_lucro_visualizado, onboarding_completed')
        .eq('user_id', user.id)
        .maybeSingle();

      if (onboardingData?.step_lucro_visualizado || onboardingData?.onboarding_completed) {
        return;
      }

      await supabase.rpc('update_onboarding_step', {
        _user_id: user.id,
        _step: 'lucro_visualizado'
      });

      jaCompletouLucroRef.current = true;

      dispararLados();
      setTimeout(() => dispararConfetti('conquista'), 300);

      toast({
        title: "🎉 Parabéns!",
        description: "Você completou todos os passos do onboarding! Explore todas as funcionalidades do sistema.",
      });
    } catch (error) {
      console.error('[Financeiro] Erro ao verificar onboarding:', error);
    }
  };

  const handleExportarPDF = async () => {
    try {
      const filtros = {
        dataInicio: pdfDataInicio || filtroAtual.dataInicio,
        dataFim: pdfDataFim || filtroAtual.dataFim,
        tipo: tipoFiltroAtual as any,
      };

      const resumo = await calcularResumo(filtros);
      const lucros = await calcularLucroPorItem(filtros);
      const movimentos = await buscarMovimentos({ dataInicio: filtros.dataInicio, dataFim: filtros.dataFim });

      const formatarData = (d: string) => {
        if (!d) return "início";
        return new Date(d + "T12:00:00").toLocaleDateString("pt-BR");
      };

      await exportarRelatorioPDF(
        resumo,
        lucros,
        formatarData(filtros.dataInicio),
        formatarData(filtros.dataFim),
        configLoja,
        movimentos.totais
      );
      toast({
        title: "PDF exportado com sucesso!",
        description: movimentos.falhou ? t("relatorio.erroPdf") : "O relatório foi baixado.",
      });
    } catch (error: any) {
      console.error("Erro ao exportar PDF:", error);
      toast({
        title: "Erro ao exportar PDF",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  return (
    <AppLayout>
      <main className="flex-1 p-4 sm:p-6 overflow-auto">
        <div className="max-w-7xl lg:max-w-none mx-auto space-y-6 sm:space-y-8">
          <AvisoCustoNaoConfirmado />
          {/* Header. lg:pt-6: o olho flutuante do layout (BotaoOcultarValores,
              fixed top-4 right-4, só no desktop) ficava por cima de "Exportar PDF" */}
          <div className="space-y-4 lg:pt-6">
            <BannerFinanceiro />
            <div className="flex items-center gap-3">
              <ConfiguracoesFinanceiro />

              {/* PDF Export with date filter */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="default"
                    className="h-11 flex-1 sm:flex-none sm:min-w-[200px] rounded-xl px-6 text-[15px] font-semibold"
                    disabled={loading || identidadeCarregando}
                  >
                    <FileDown className="h-4 w-4 mr-2" />
                    Exportar PDF
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80" align="end">
                  <div className="space-y-4">
                    <div>
                      <h4 className="font-medium text-sm mb-1 flex items-center gap-2">
                        <CalendarRange className="h-4 w-4" />
                        Período do Relatório
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Deixe em branco para usar o filtro da análise.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Data Início</Label>
                        <Input
                          type="date"
                          value={pdfDataInicio}
                          onChange={(e) => setPdfDataInicio(e.target.value)}
                          className="text-sm"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Data Fim</Label>
                        <Input
                          type="date"
                          value={pdfDataFim}
                          onChange={(e) => setPdfDataFim(e.target.value)}
                          className="text-sm"
                        />
                      </div>
                    </div>
                    {(pdfDataInicio || pdfDataFim) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs w-full"
                        onClick={() => {
                          setPdfDataInicio("");
                          setPdfDataFim("");
                        }}
                      >
                        Limpar datas
                      </Button>
                    )}
                    <Button
                      className="w-full"
                      onClick={handleExportarPDF}
                      disabled={loading || identidadeCarregando}
                    >
                      <FileDown className="h-4 w-4 mr-2" />
                      Gerar PDF
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Seção 1: Contas a Pagar e a Receber */}
          {(isDonoLoja || podeVerContasPagarReceber) && (
            <SecaoContasPagarReceber
              contas={contas}
              onCriarConta={criarConta}
              onAtualizarConta={atualizarConta}
              onExcluirConta={excluirConta}
              onMarcarComoPaga={marcarComoPaga}
              onRegistrarPagamento={registrarPagamentoParcial}
              onEstornarPagamento={estornarPagamento}
              listarPagamentos={listarPagamentos}
              categoriasExtras={todasCategorias()}
            />
          )}

          {/* Seção 2: Análise de Lucros e Custos */}
          {(isDonoLoja || podeVerAnaliseLucros) && (
            <SecaoAnaliseLucrosCustos
              loading={loading}
              calcularLucroPorItem={calcularLucroPorItem}
              calcularEvolucaoMensal={calcularEvolucaoMensal}
              calcularResumo={calcularResumo}
              onFiltroChange={handleFiltroChange}
            />
          )}

          {/* Seção 3: Vendas por Forma de Pagamento */}
          {(isDonoLoja || podeVerAnaliseLucros) && filtroAtual.dataInicio && (
            <SecaoVendasPorFormaPagamento filtros={filtroAtual} />
          )}

          {/* Seção 4: Lucratividade por Serviço (mão de obra) */}
          {(isDonoLoja || podeVerAnaliseLucros) && filtroAtual.dataInicio && (
            <SecaoLucratividadePorServico filtros={filtroAtual} />
          )}
        </div>
      </main>
    </AppLayout>
  );
}
