import { Fragment, useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputDecimal } from "@/components/ui/input-decimal";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useFuncionarioPermissoes } from "@/hooks/useFuncionarioPermissoes";
import { Caixa } from "@/types/caixa";
import { useTranslation } from "react-i18next";
import i18n from "@/lib/i18n/instancia";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useNomesFormaPagamento } from "@/hooks/useNomesFormaPagamento";
import { Users, ArrowDownCircle, ArrowUpCircle, Wallet, Wrench, Repeat } from "lucide-react";
import { agruparVendasPorFormaPagamento, CORES_BADGE_FORMA_PAGAMENTO, BreakdownFormaPagamento, calcularDinheiroEsperado } from "@/lib/formaPagamento";
import {
  agregarServicosNoCaixa,
  derivarEventosRecebimentoOS,
  isVendaDeItemOS,
  type OrdemParaCaixa,
} from "@/lib/caixa/servicosCaixa";
import { TOTAIS_DEVOLUCOES_ZERO, type TotaisDevolucoesTroca } from "@/lib/caixa/devolucoesTroca";
import { carregarDevolucoesDoCaixa } from "@/lib/caixa/carregarDevolucoesTroca";
import { mapaStatusContaPorOS } from "@/lib/ordemServico/quitarContaReceberDaOS";
import { consultarComSegundaFormaOS } from "@/lib/ordemServico/colunasPagamentoDuploOS";
import { agregarVendasPorFuncionario, COLUNAS_VENDAS_CAIXA, SEM_FUNCIONARIO, somarVendasNoCaixa } from "@/lib/caixa/vendasDoCaixa";
import { limiteSuperiorDaSoma } from "@/lib/caixa/janelaFechamento";
import { AvisoRelogioAparelho } from "@/components/pdv/AvisoRelogioAparelho";
import { DetalheSaldoInicialCaixa } from "@/components/pdv/DetalheSaldoInicialCaixa";
import { lerDetalheSaldoInicial } from "@/lib/caixa/aberturaCaixa";
import { relogioServidor } from "@/lib/horaBrasilia/relogioServidor";

interface ResumoFechamento {
  total_dinheiro: number;
  total_pix: number;
  total_cartao: number;
  total_a_receber: number;
  total_vendas: number;
  total_vendido: number;
  saldo_final: number;
}

interface VendaFuncionario {
  funcionario_id: string | null;
  nome: string;
  total: number;
  quantidade: number;
}

interface DialogFechamentoCaixaProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caixa: Caixa;
  onCaixaFechado: () => void;
  fecharCaixa: (caixaId: string, observacoes?: string, saldoFinalContado?: number) => Promise<boolean>;
}

export function DialogFechamentoCaixa({ open, onOpenChange, caixa, onCaixaFechado, fecharCaixa }: DialogFechamentoCaixaProps) {
  const { toast } = useToast();
  // Textos: namespace "pdv"; moeda: useFormatadores (conta). Toasts e nomes
  // montados depois de um await: lidos na hora (convencoes.md, item 10).
  const { t } = useTranslation("pdv");
  const fmt = useFormatadores();
  const nomesForma = useNomesFormaPagamento();
  const tAgora = (chave: string, opcoes?: Record<string, unknown>) => i18n.t(chave, { ns: "pdv", ...opcoes });
  const { lojaUserId } = useFuncionarioPermissoes();
  const [observacoes, setObservacoes] = useState("");
  const [fechando, setFechando] = useState(false);
  const [resumo, setResumo] = useState<ResumoFechamento | null>(null);
  const [carregandoResumo, setCarregandoResumo] = useState(false);
  const [saldoFinalContado, setSaldoFinalContado] = useState<number>(0);
  const [vendaFuncionarios, setVendaFuncionarios] = useState<VendaFuncionario[]>([]);
  const [totalSangrias, setTotalSangrias] = useState(0);
  const [totalSuprimentos, setTotalSuprimentos] = useState(0);
  const [vendasPorForma, setVendasPorForma] = useState<BreakdownFormaPagamento[]>([]);
  const [servicosEntregues, setServicosEntregues] = useState<{
    forma_pagamento: string;
    total: number;
    numero_os: string;
    cliente_nome: string;
  }[]>([]);
  const [totalServicos, setTotalServicos] = useState(0);
  const [devolucoes, setDevolucoes] = useState<TotaisDevolucoesTroca>(TOTAIS_DEVOLUCOES_ZERO);

  useEffect(() => {
    if (open && caixa) {
      calcularResumoPreview();
    }
  }, [open, caixa]);

  const calcularResumoPreview = async () => {
    setCarregandoResumo(true);
    try {
      // Mesma janela do fechamento real (useCaixa.ts). O status vem do banco: esta
      // tela pode estar aberta num caixa que já foi fechado em outro aparelho.
      await relogioServidor.sincronizar();
      const agoraISO = relogioServidor.agoraISO();
      const { data: caixaNoBanco } = await supabase
        .from("caixas")
        .select("status, data_fechamento")
        .eq("id", caixa.id)
        .maybeSingle();
      const limiteSoma = limiteSuperiorDaSoma(caixaNoBanco, agoraISO);

      // proprietario_id = dono da loja (vendas salvas com esse user_id)
      // lojaUserId = fallback para caixas antigos sem proprietario_id (funcionários)
      const userIdVendas = caixa.proprietario_id ?? lojaUserId ?? caixa.user_id;
      let query = supabase
        .from("vendas")
        .select(`${COLUNAS_VENDAS_CAIXA}, funcionario_id` as const)
        .eq("user_id", userIdVendas)
        .gte("data", caixa.data_abertura)
        .or("cancelada.is.null,cancelada.eq.false");

      if (limiteSoma) query = query.lte("data", limiteSoma);

      if (caixa.empresa_id) {
        query = query.eq("empresa_id", caixa.empresa_id);
      }

      const { data: vendasRaw } = await query;

      // Produtos/peças consumidos numa OS geram linha em `vendas` ("utilizado na OS").
      // Esse valor já está no total da OS (contabilizado via total_servicos abaixo) —
      // remover aqui evita contar 2x. Mesmo filtro do fechamento real (useCaixa.ts).
      const vendas = (vendasRaw ?? []).filter(
        (v: { observacoes?: string | null }) => !isVendaDeItemOS(v.observacoes),
      );

      // Mesma soma do fechamento real (useCaixa.ts → somarVendasNoCaixa): rateia o
      // pagamento duplo, ignora o registro auxiliar e abate o desconto da 1ª forma.
      const somaVendas = somarVendasNoCaixa(vendas ?? []);
      let total_dinheiro = somaVendas.total_dinheiro;
      let total_pix = somaVendas.total_pix;
      let total_cartao = somaVendas.total_cartao;
      let total_a_receber = somaVendas.total_a_receber;

      // Buscar vendas avulsas do período
      let vendasAvulsasQuery = supabase
        .from("vendas_avulsas")
        .select("valor, forma_pagamento")
        .eq("user_id", userIdVendas)
        .gte("created_at", caixa.data_abertura)
        .is("deleted_at", null);

      if (limiteSoma) vendasAvulsasQuery = vendasAvulsasQuery.lte("created_at", limiteSoma);

      const { data: vendasAvulsasPreview } = await vendasAvulsasQuery;

      const formasCartaoPreview = ["debito", "credito", "credito_parcelado"];
      (vendasAvulsasPreview || []).forEach((v: any) => {
        const forma = v.forma_pagamento;
        const valor = Number(v.valor || 0);
        if (forma === "dinheiro") total_dinheiro += valor;
        else if (forma === "pix") total_pix += valor;
        else if (formasCartaoPreview.includes(forma)) total_cartao += valor;
        else if (forma === "a_receber") total_a_receber += valor;
      });

      // Breakdown consolidado (vendas + avulsas no mesmo agrupador) para a seção
      // "Vendas por Forma de Pagamento": inclui formas customizadas e vendas avulsas,
      // usado só para exibição no dialog — não altera o fechamento real (useCaixa.ts).
      const vendasAvulsasComoVenda = (vendasAvulsasPreview || []).map((v: any) => ({
        forma_pagamento: v.forma_pagamento,
        total: Number(v.valor || 0),
      }));
      const breakdownCompleto = agruparVendasPorFormaPagamento([...(vendas ?? []), ...vendasAvulsasComoVenda], nomesForma.curto);
      const total_vendido = breakdownCompleto.reduce((acc, item) => acc + item.total, 0);

      // Agregar por funcionário: valor líquido (total − desconto; a troca não sai),
      // ignorando o registro auxiliar do split de pagamento.
      const mapaFunc = agregarVendasPorFuncionario(vendas ?? []);

      // Buscar nomes dos funcionários
      const funcionarioIds = Object.keys(mapaFunc).filter(id => id !== SEM_FUNCIONARIO);
      const nomesMap: Record<string, string> = {};
      if (funcionarioIds.length > 0) {
        const { data: funcs } = await supabase
          .from("loja_funcionarios")
          .select("id, nome")
          .in("id", funcionarioIds);
        for (const f of funcs ?? []) {
          nomesMap[f.id] = f.nome;
        }
      }

      const breakdownFunc: VendaFuncionario[] = Object.entries(mapaFunc)
        .map(([fid, dados]) => ({
          funcionario_id: fid === SEM_FUNCIONARIO ? null : fid,
          nome: fid === SEM_FUNCIONARIO ? tAgora("caixa.fechamento.semVendedor") : (nomesMap[fid] || tAgora("caixa.fechamento.desconhecido")),
          total: dados.total,
          quantidade: dados.quantidade,
        }))
        .sort((a, b) => b.total - a.total);

      setVendaFuncionarios(breakdownFunc);
      setVendasPorForma(breakdownCompleto);

      // ── Serviços (OS entregues) recebidos na janela do caixa ────────────────
      // Mesma lógica exata do fechamento real (useCaixa.ts): associação por
      // "Data no caixa" (coluna DATE, sem ambiguidade de fuso — não usar
      // data_saida, que é hora local sem timezone), valor via getValorFaturavelOS,
      // entrada e saldo tratados como eventos separados (cada um com a sua forma).
      const janelaFimISO = limiteSoma ?? agoraISO;
      const janelaIniData = String(caixa.data_abertura).slice(0, 10);
      const janelaFimData = janelaFimISO.slice(0, 10);
      // Com a 2ª forma de pagamento da OS (se a migration já existe; sem ela, uma forma só).
      const { data: osEntregues, error: osEntreguesError } = await consultarComSegundaFormaOS<OrdemParaCaixa>((colunasExtras) => {
        let queryOs = supabase
          .from("ordens_servico")
          .select(`numero_os, total, forma_pagamento, avarias, created_at, data_caixa, data_saida, status${colunasExtras}, clientes(nome)`)
          .eq("user_id", userIdVendas)
          .eq("status", "entregue")
          .is("deleted_at", null)
          .gte("data_caixa", janelaIniData)
          .lte("data_caixa", janelaFimData);

        if (caixa.empresa_id) {
          queryOs = queryOs.eq("empresa_id", caixa.empresa_id);
        }
        return queryOs;
      });
      if (osEntreguesError) console.error("Erro ao buscar OS entregues:", osEntreguesError);

      type OSRow = OrdemParaCaixa & { numero_os: string | null };
      const osRows = (osEntregues || []) as unknown as OSRow[];
      const numerosOs = Array.from(
        new Set(osRows.map((o) => o.numero_os).filter((n): n is string => !!n)),
      );
      const statusContaPorOs = new Map<string, string>();
      if (numerosOs.length > 0) {
        let contasQuery = supabase
          .from("contas")
          .select("os_numero, status")
          .eq("user_id", userIdVendas)
          .eq("tipo", "receber")
          .in("os_numero", numerosOs);
        if (caixa.empresa_id) {
          contasQuery = contasQuery.or(`empresa_id.eq.${caixa.empresa_id},empresa_id.is.null`);
        }
        const { data: contasOs } = await contasQuery;
        // OS com contas duplicadas: vale a quitada (antes vencia a última lida).
        mapaStatusContaPorOS(contasOs || []).forEach((status, numero) => statusContaPorOs.set(numero, status));
      }

      const eventosOS = osRows.flatMap((o) =>
        derivarEventosRecebimentoOS(o, statusContaPorOs.get(o.numero_os ?? "")),
      );
      const servicosAgg = agregarServicosNoCaixa(eventosOS, caixa.data_abertura, janelaFimISO);

      // O valor das OS entra TAMBÉM nos totais por forma (igual ao persistido).
      total_dinheiro += servicosAgg.total_dinheiro;
      total_pix += servicosAgg.total_pix;
      total_cartao += servicosAgg.total_cartao;
      total_a_receber += servicosAgg.total_a_receber;

      setServicosEntregues(
        servicosAgg.linhas.map((l) => ({
          numero_os: l.parte === "entrada" ? tAgora("caixa.fechamento.sinal", { numero: l.numeroOs }) : l.numeroOs,
          cliente_nome: l.clienteNome,
          forma_pagamento: l.forma,
          total: l.valor,
        })),
      );
      setTotalServicos(servicosAgg.total_servicos);

      // Buscar movimentações do caixa
      const { data: movimentacoes } = await supabase
        .from("caixa_movimentacoes")
        .select("tipo, valor")
        .eq("caixa_id", caixa.id);

      const sangrias = (movimentacoes ?? [])
        .filter(m => m.tipo === "sangria")
        .reduce((acc, m) => acc + Number(m.valor), 0);

      const suprimentos = (movimentacoes ?? [])
        .filter(m => m.tipo === "suprimento")
        .reduce((acc, m) => acc + Number(m.valor), 0);

      setTotalSangrias(sangrias);
      setTotalSuprimentos(suprimentos);

      // Devoluções da diferença da troca feitas neste caixa (mesma leitura do fechamento real).
      let devolucoesCaixa = TOTAIS_DEVOLUCOES_ZERO;
      try {
        devolucoesCaixa = await carregarDevolucoesDoCaixa(caixa.id);
      } catch (erro) {
        console.error("[caixa] etapa=devoluções de troca do caixa", erro);
        toast({
          title: tAgora("caixa.fechamento.erroDevolucoesTitulo"),
          description: tAgora("caixa.fechamento.erroDevolucoesDescricao"),
          variant: "destructive",
        });
      }
      setDevolucoes(devolucoesCaixa);

      const total_vendas = total_dinheiro + total_pix + total_cartao + total_a_receber;
      const saldo_final = calcularDinheiroEsperado({ saldoInicial: caixa.saldo_inicial, totalDinheiro: total_dinheiro, suprimentos, sangrias, devolucoesDinheiro: devolucoesCaixa.dinheiro });

      setResumo({ total_dinheiro, total_pix, total_cartao, total_a_receber, total_vendas, total_vendido, saldo_final });
      setSaldoFinalContado(saldo_final);
    } finally {
      setCarregandoResumo(false);
    }
  };

  const handleFechar = async () => {
    setFechando(true);
    try {
      const ok = await fecharCaixa(caixa.id, observacoes || undefined, saldoFinalContado);
      if (!ok) throw new Error(tAgora("caixa.fechamento.falha"));
      toast({ title: tAgora("caixa.fechamento.sucesso") });
      onCaixaFechado();
      setObservacoes("");
      setResumo(null);
      setSaldoFinalContado(0);
    } catch (err: unknown) {
      toast({
        title: tAgora("caixa.fechamento.erro"),
        description: err instanceof Error ? err.message : tAgora("caixa.erroDesconhecido"),
        variant: "destructive",
      });
    } finally {
      setFechando(false);
    }
  };

  const linhasResumo = resumo
    ? [
        { label: t("caixa.fechamento.saldoInicial"), valor: caixa.saldo_inicial, detalhe: caixa.saldo_inicial_detalhe },
        { label: t("caixa.fechamento.totalDinheiro"), valor: resumo.total_dinheiro },
        { label: t("caixa.fechamento.totalPix"), valor: resumo.total_pix },
        { label: t("caixa.fechamento.totalCartao"), valor: resumo.total_cartao },
        { label: t("caixa.fechamento.totalAReceber"), valor: resumo.total_a_receber },
      ]
    : [];

  // Só aviso: o dinheiro esperado continua saindo do saldo inicial total.
  const pixDaAbertura = lerDetalheSaldoInicial(caixa.saldo_inicial_detalhe)?.pix ?? 0;

  const temMovimentacoes = totalSangrias > 0 || totalSuprimentos > 0 || devolucoes.dinheiro > 0 || devolucoes.pix > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("caixa.fechamento.titulo")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <AvisoRelogioAparelho />
          {carregandoResumo ? (
            <p className="text-sm text-muted-foreground text-center py-4">{t("caixa.fechamento.calculando")}</p>
          ) : (
            <>
              <Card className="p-4 space-y-3">
                <div className="space-y-2">
                  {linhasResumo.map(({ label, valor, detalhe }) => (
                    <Fragment key={label}>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-medium">{fmt.moeda(valor)}</span>
                      </div>
                      <DetalheSaldoInicialCaixa detalhe={detalhe} formato="linhas" />
                    </Fragment>
                  ))}
                </div>

                {resumo && (
                  <div className="flex justify-between items-center pt-2 border-t">
                    <span className="text-sm font-semibold">{t("caixa.fechamento.totalVendido")}</span>
                    <span className="text-base font-bold">{fmt.moeda(resumo.total_vendido)}</span>
                  </div>
                )}

                {vendasPorForma.length > 0 && (
                  <div className="space-y-2 pt-2 border-t">
                    <div className="flex items-center gap-2 mb-1">
                      <Wallet className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-semibold">{t("caixa.fechamento.porForma")}</span>
                    </div>
                    {vendasPorForma.map((vf) => (
                      <div key={vf.chave} className="flex justify-between items-center text-sm">
                        <span className={CORES_BADGE_FORMA_PAGAMENTO[vf.cor]}>
                          {vf.nome}
                          <span className="ml-1 text-xs text-muted-foreground">
                            {t("caixa.fechamento.vendas", { count: vf.quantidade })}
                          </span>
                        </span>
                        <span className={`font-medium ${CORES_BADGE_FORMA_PAGAMENTO[vf.cor]}`}>{fmt.moeda(vf.total)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {servicosEntregues.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold flex items-center gap-2">
                      <Wrench className="h-4 w-4" />
                      {t("caixa.fechamento.servicosEntregues", { quantidade: servicosEntregues.length })}
                    </h4>
                    <div className="space-y-1">
                      {servicosEntregues.map((os) => (
                        <div key={os.numero_os} className="flex justify-between items-center text-sm py-1 border-b border-border/50 last:border-0">
                          <div className="flex flex-col">
                            <span className="font-medium">{os.numero_os}</span>
                            <span className="text-xs text-muted-foreground">{t("caixa.fechamento.clienteForma", { cliente: os.cliente_nome, forma: os.forma_pagamento })}</span>
                          </div>
                          <span className="font-medium text-green-600">{fmt.moeda(os.total)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-between font-semibold text-sm pt-1 border-t">
                      <span>{t("caixa.fechamento.totalServicos")}</span>
                      <span className="text-green-600">{fmt.moeda(totalServicos)}</span>
                    </div>
                  </div>
                )}

                {resumo && servicosEntregues.length > 0 && (
                  <div className="flex justify-between items-center pt-2 border-t">
                    <span className="text-sm font-bold">{t("caixa.fechamento.totalVendasServicos")}</span>
                    <span className="text-base font-bold">{fmt.moeda(resumo.total_vendido + totalServicos)}</span>
                  </div>
                )}
              </Card>

              {temMovimentacoes && (
                <Card className="p-4 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t("caixa.fechamento.movimentacoes")}</p>
                  {totalSangrias > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-red-600 flex items-center gap-1">
                        <ArrowDownCircle className="h-3.5 w-3.5" /> {t("caixa.sangria.sangrias")}
                      </span>
                      <span className="text-red-600 font-medium">{t("caixa.sangria.menosValor", { valor: fmt.moeda(totalSangrias) })}</span>
                    </div>
                  )}
                  {totalSuprimentos > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-green-600 flex items-center gap-1">
                        <ArrowUpCircle className="h-3.5 w-3.5" /> {t("caixa.sangria.suprimentos")}
                      </span>
                      <span className="text-green-600 font-medium">{t("caixa.sangria.maisValor", { valor: fmt.moeda(totalSuprimentos) })}</span>
                    </div>
                  )}
                  {devolucoes.dinheiro > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-red-600 flex items-center gap-1">
                        <Repeat className="h-3.5 w-3.5" /> {t("caixa.fechamento.devolucoesDinheiro", { quantidade: devolucoes.quantidadeDinheiro })}
                      </span>
                      <span className="text-red-600 font-medium">{t("caixa.sangria.menosValor", { valor: fmt.moeda(devolucoes.dinheiro) })}</span>
                    </div>
                  )}
                  {devolucoes.pix > 0 && (
                    <div className="space-y-0.5">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground flex items-center gap-1">
                          <Repeat className="h-3.5 w-3.5" /> {t("caixa.fechamento.devolucoesPix", { quantidade: devolucoes.quantidadePix })}
                        </span>
                        <span className="text-muted-foreground font-medium">{fmt.moeda(devolucoes.pix)}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{t("caixa.fechamento.naoSaemGaveta")}</p>
                    </div>
                  )}
                  {devolucoes.dinheiro > 0 && resumo && (
                    <div className="flex justify-between text-sm pt-2 border-t font-semibold">
                      <span>{t("caixa.fechamento.dinheiroEsperado")}</span>
                      <span>{fmt.moeda(resumo.saldo_final)}</span>
                    </div>
                  )}
                </Card>
              )}

              {vendaFuncionarios.length > 0 && (
                <Card className="p-4 space-y-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">{t("caixa.fechamento.porVendedor")}</span>
                  </div>
                  {vendaFuncionarios.map((vf) => (
                    <div key={vf.funcionario_id ?? "sem"} className="flex justify-between items-center text-sm">
                      <span className="text-muted-foreground">
                        {vf.nome}
                        <span className="ml-1 text-xs">{t("caixa.fechamento.vendas", { count: vf.quantidade })}</span>
                      </span>
                      <span className="font-medium">{fmt.moeda(vf.total)}</span>
                    </div>
                  ))}
                </Card>
              )}
            </>
          )}

          <div className="space-y-1">
            <Label htmlFor="saldo-contado">{t("caixa.fechamento.saldoContado", { simbolo: fmt.simboloMoeda })}</Label>
            <InputDecimal
              id="saldo-contado"
              min={0}
              value={saldoFinalContado}
              onChange={(v) => setSaldoFinalContado(Number(v) || 0)}
              disabled={carregandoResumo}
            />
            <p className="text-xs text-muted-foreground">
              {t("caixa.fechamento.saldoContadoAjuda")}
            </p>
            {pixDaAbertura > 0 && !carregandoResumo && (
              <p className="text-xs text-amber-700 dark:text-amber-400" data-aviso-pix-abertura>
                {t("caixa.fechamento.pixDaAbertura", { valor: fmt.moeda(pixDaAbertura) })}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="obs-fechamento">{t("caixa.fechamento.observacoes")}</Label>
            <Input
              id="obs-fechamento"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder={t("caixa.fechamento.observacoesPlaceholder")}
            />
          </div>

          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)} disabled={fechando}>
              {t("caixa.fechamento.cancelar")}
            </Button>
            <Button className="flex-1" onClick={handleFechar} disabled={fechando || carregandoResumo}>
              {fechando ? t("caixa.fechamento.fechando") : t("caixa.fechamento.confirmar")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
