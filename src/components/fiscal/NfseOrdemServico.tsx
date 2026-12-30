import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PainelNfseOS, type ResumoNotaReal } from "@/components/fiscal/PainelNfseOS";
import { PainelNotaProdutosOS } from "@/components/fiscal/PainelNotaProdutosOS";
import { AvisoUsoNotas } from "@/components/fiscal/AvisoUsoNotas";
import { AvisoValidadeCertificado } from "@/components/fiscal/AvisoValidadeCertificado";
import { DialogDadosFiscaisItemAvulso } from "@/components/fiscal/DialogDadosFiscaisItemAvulso";
import { DialogIcmsStItem } from "@/components/fiscal/DialogIcmsStItem";
import type { ItemNotaProdutosOS } from "@/lib/fiscal/notaProdutosOS";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DialogSepararPecaOS } from "@/components/fiscal/DialogSepararPecaOS";
import { DialogCancelarNfse } from "@/components/fiscal/DialogCancelarNfse";
import { ErroSepararPecaOS, useSepararPecaOS } from "@/hooks/useSepararPecaOS";
import { linhasComPecaEmbutida, type SeparacaoPeca, situacaoPecaEmbutida } from "@/lib/ordemServico/separarPecaOS";
import { osTemPecaSeparada } from "@/lib/ordemServico/juntarPecaSeparadaRecibo";
import { AvisoPecaSeparadaOS } from "@/components/ordens/AvisoPecaSeparadaOS";
import { supabase } from "@/integrations/supabase/client";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useModoFiscal } from "@/hooks/useMeuPainelFiscal";
import { useProducaoLoja } from "@/hooks/useProducaoLoja";
import { useCopiasNota } from "@/hooks/useCopiasNota";
import { type CopiaDaConsulta, urlAssinadaNota, useNfseOS } from "@/hooks/useNfse";
import { type CopiaNota, nomeArquivoNota, origemArquivoNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import {
  ambienteNfseOS,
  corpoCancelamentoNfse,
  corpoEmissaoNfse,
  mascararDocumento,
  type NotaNfseOS,
  podeConfirmarEmissao,
  valorMaoDeObraNfse,
} from "@/lib/fiscal/nfse";
import { avisosReformaNfseOS, type ClienteTomador, situacaoTomadorNfse } from "@/lib/fiscal/reformaTributaria";
import { ErroDocumentoTomador, useSalvarDocumentoTomador } from "@/hooks/useSalvarDocumentoTomador";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { useNotaProdutosOS } from "@/hooks/useNotaProdutosOS";
import { useNotaProdutosEmissao } from "@/hooks/useNotaProdutosEmissao";
import { usePrazoCancelamento } from "@/hooks/usePrazoCancelamento";
import { textoDaRecusa } from "@/lib/fiscal/prazoCancelamento";
import { useProducaoProdutos } from "@/hooks/useProducaoProdutos";
import {
  modeloNotaProdutos,
  osTemItensNotaProdutos,
  situacaoNotaProdutosOS,
  valorForaDaNfse,
} from "@/lib/fiscal/notaProdutosOS";
import { formatCurrency } from "@/lib/formatters";
import { linkConfiguracoes } from "@/lib/configuracoes/abasConfiguracoes";
/**
 * NFS-e da OS: só para admin e só com o fiscal conectado. Homologação: emitir
 * pede confirmação (ambiente de TESTE), como antes. Produção (controlada):
 * "NFS-e REAL", diálogo com resumo e checkbox obrigatório; só então envia
 * confirmarNotaReal: true (o servidor ainda confere a lista de usuários). Nada é
 * emitido automaticamente. Baixa XML/PDF por URL assinada de 60 s.
 */
/**
 * `avarias` (opcional): a OS exibida. Quando a caixa da NFS-e não aparece (fiscal
 * sem emissor conectado), mostra só o aviso de peça separada — assim ele aparece
 * uma vez na visualização da OS, dentro ou fora da caixa.
 */
export function NfseOrdemServico({ ordemId, onOsAlterada, avarias }: { ordemId: string; onOsAlterada?: () => void; avarias?: unknown }) {
  const { t } = useTranslation("configuracoes");
  const { modo } = useModoFiscal();
  // Perdeu o acesso, mas tem nota real: as notas já emitidas continuam aqui, sem emitir.
  const soConsulta = modo === "consulta";
  const visivel = modo === "completo" || soConsulta;
  const { config } = useConfigFiscal(visivel);
  const ambiente = ambienteNfseOS(config);
  const habilitado = visivel && ambiente !== null;
  // Dono em produção: vale o certificado da empresa real. Em homologação e para o admin nenhuma chamada nova.
  const producaoLoja = useProducaoLoja(visivel && ambiente === "producao");
  const donoEmProducao = producaoLoja.dono && ambiente === "producao";
  const certificadoDaLoja = producaoLoja.etapa === "ativa" ? producaoLoja.dados?.certificado_validade : null;
  const { nota: notaDaOs, carregando, erro, emitir, atualizar, cancelar } = useNfseOS(ordemId, habilitado);
  // Sem acesso ao fiscal o servidor só atende nota real.
  const nota = soConsulta && notaDaOs?.ambiente !== "producao" ? null : notaDaOs;
  const [confirmando, setConfirmando] = useState(false);
  const [entendeNotaReal, setEntendeNotaReal] = useState(false);
  const [baixando, setBaixando] = useState<TipoArquivoNota | null>(null);
  const [separando, setSeparando] = useState(false);
  const [cancelandoAberto, setCancelandoAberto] = useState(false);
  const [confirmandoProdutos, setConfirmandoProdutos] = useState(false);
  const [cancelandoProdutos, setCancelandoProdutos] = useState(false);
  const [itemDadosFiscais, setItemDadosFiscais] = useState<ItemNotaProdutosOS | null>(null);
  const [itemSt, setItemSt] = useState<ItemNotaProdutosOS | null>(null);
  const separar = useSepararPecaOS(ordemId);
  const salvarDocumento = useSalvarDocumentoTomador(ordemId);

  // Linhas de serviço da OS, só para saber se há peça embutida (mesma regra do servidor).
  const avariasOS = useQuery({
    queryKey: ["nfse-os-avarias", ordemId],
    enabled: visivel && ambiente !== null,
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await supabase.from("ordens_servico").select("avarias").eq("id", ordemId).maybeSingle();
      if (error) throw error;
      return (data as { avarias: unknown } | null)?.avarias ?? null;
    },
  });

  // Resumo da nota real: só em produção e só com o diálogo aberto. Nada disso vai para log.
  const resumo = useQuery({
    queryKey: ["nfse-resumo-real", ordemId],
    enabled: habilitado && ambiente === "producao" && (confirmando || confirmandoProdutos),
    staleTime: 0,
    queryFn: async (): Promise<ResumoNotaReal> => {
      const { data, error } = await supabase
        .from("ordens_servico")
        .select("numero_os, avarias, cliente:clientes!ordens_servico_cliente_fkey(nome, cpf, cnpj)")
        .eq("id", ordemId)
        .maybeSingle();
      if (error) throw error;
      const linha = data as { numero_os: string | null; avarias: unknown; cliente: { nome: string | null; cpf: string | null; cnpj: string | null } | null } | null;
      const cli = linha?.cliente ?? null;
      return {
        numeroOs: linha?.numero_os ?? null,
        cliente: cli?.nome ?? null,
        documentoMascarado: mascararDocumento(cli?.cnpj) ?? mascararDocumento(cli?.cpf),
        valor: valorMaoDeObraNfse(linha?.avarias),
      };
    },
  });

  // Cliente da OS para o tomador da NFS-e (aviso, campo do documento e bloqueio de 2027). Nada disso vai para log.
  const tomador = useQuery({
    queryKey: ["nfse-tomador-os", ordemId],
    enabled: habilitado && !soConsulta,
    queryFn: async (): Promise<(ClienteTomador & { id: string }) | null> => {
      const { data, error } = await supabase
        .from("ordens_servico")
        .select("cliente:clientes!ordens_servico_cliente_fkey(id, nome, cpf, cnpj)")
        .eq("id", ordemId)
        .maybeSingle();
      if (error) throw error;
      return (data as { cliente: (ClienteTomador & { id: string }) | null } | null)?.cliente ?? null;
    },
  });

  // Nota de produtos (fase 5A, só leitura): abas só quando a OS tem peça separada ou produto/peça de estoque.
  const avariasAtuais = avariasOS.isSuccess ? avariasOS.data : avarias;
  const comProdutos = osTemItensNotaProdutos(avariasAtuais);
  const notaProdutos = useNotaProdutosOS(ordemId, avariasAtuais, habilitado && !soConsulta && comProdutos);
  const emissaoProdutos = useNotaProdutosEmissao(ordemId, habilitado && comProdutos);
  // Fiscal 8: em produção valem o CSC e as séries de PRODUÇÃO, e só com a loja liberada.
  const producaoProdutos = useProducaoProdutos(habilitado && !soConsulta && comProdutos && ambiente === "producao");

  const copiasNfse = useCopiasNota(nota, habilitado);
  const copiasProdutos = useCopiasNota(emissaoProdutos.nota, habilitado && comProdutos);
  const prazoProdutos = usePrazoCancelamento(emissaoProdutos.nota?.id, cancelandoProdutos);

  const notaProdutosReal = emissaoProdutos.nota?.ambiente === "producao";
  if (!habilitado || !ambiente || (soConsulta && !nota && !notaProdutosReal)) return <AvisoPecaSeparadaOS avarias={avarias} className="mt-3" />;

  const hoje = dataBrasiliaISO();
  const avisos = avisosReformaNfseOS({
    regime: config?.regime_tributario,
    atividade: config?.nfse_atividade_simples,
    hoje,
  });
  // Carregando ou erro: sem aviso nem bloqueio de tomador (o servidor confere de qualquer jeito).
  const situacaoTomador = situacaoTomadorNfse(tomador.isSuccess ? tomador.data : undefined, hoje);

  const salvarDocumentoTomador = async (documento: string): Promise<boolean> => {
    const cliente = tomador.data;
    if (!cliente) return false;
    try {
      await salvarDocumento.mutateAsync({ cliente, documento });
      toast.success(t("nfse.os.tomador.salvo"));
      // A OS exibida mostra o documento do cliente: relê.
      onOsAlterada?.();
      return true;
    } catch (err) {
      const codigo = err instanceof ErroDocumentoTomador ? err.codigo : "falha";
      toast.error(t(`nfse.os.tomador.erro.${codigo}`));
      return false;
    }
  };

  const linhasPeca = avariasOS.isSuccess ? linhasComPecaEmbutida(avariasOS.data) : [];
  const pecaEmbutida = situacaoPecaEmbutida(linhasPeca, nota?.status);

  const confirmarSeparacao = async (separacoes: SeparacaoPeca[]) => {
    try {
      const r = await separar.mutateAsync(separacoes);
      setSeparando(false);
      toast.success(r.separadas > 0 ? t("nfse.os.separar.sucesso") : t("nfse.os.separar.jaSeparada"));
      if (r.separadas > 0) onOsAlterada?.();
    } catch (err) {
      const codigo = err instanceof ErroSepararPecaOS ? err.codigo : "desconhecido";
      toast.error(t(`nfse.os.separar.falha.${codigo}`));
    }
  };

  const abrirConfirmacaoProdutos = (aberto: boolean) => {
    if (aberto) setEntendeNotaReal(false);
    setConfirmandoProdutos(aberto);
  };

  const abrirConfirmacao = (aberto: boolean) => {
    // Checkbox sempre começa desmarcado a cada abertura.
    if (aberto) setEntendeNotaReal(false);
    setConfirmando(aberto);
  };

  const mostrarErro = (err: unknown) => {
    const e = err instanceof ErroFiscal ? err : null;
    const msg = err instanceof Error ? textoDaRecusa(err.message, t) : t("nfse.os.erroCarregar");
    toast.error(e?.faltando?.length ? `${msg} ${e.faltando.join(", ")}` : msg);
  };

  const confirmarEmissao = async () => {
    if (!podeConfirmarEmissao(ambiente, entendeNotaReal)) return;
    const corpo = corpoEmissaoNfse(ordemId, ambiente, entendeNotaReal);
    setConfirmando(false);
    setEntendeNotaReal(false);
    try {
      const r = await emitir.mutateAsync(corpo);
      toast.success(t("nfse.os.enviada"));
      // Uma conferência automática logo depois do envio (polling manual depois disso).
      if (r?.nota?.status === "processando" && r.nota.id) {
        setTimeout(() => atualizar.mutate(r.nota.id), 4000);
      }
    } catch (err) {
      mostrarErro(err);
      // O cliente pode ter sido corrigido em outra aba: o aviso de tomador volta a ser conferido.
      void tomador.refetch();
      // Recusa por peça embutida: a OS pode ter mudado; a caixa volta a conferir as linhas.
      void avariasOS.refetch();
    }
  };

  const confirmarCancelamento = async (motivo: string) => {
    if (!nota) return;
    try {
      const r = await cancelar.mutateAsync(corpoCancelamentoNfse(nota.id, motivo));
      setCancelandoAberto(false);
      toast.success(r?.cancelamento === "cancelada" ? t("nfse.os.cancelamento.concluido") : t("nfse.os.cancelamento.solicitado"));
    } catch (err) {
      // Diálogo fica aberto (motivo preservado) para tentar de novo ou fechar.
      mostrarErro(err);
    }
  };

  const emitirProdutos = async () => {
    if (!podeConfirmarEmissao(ambiente, entendeNotaReal) || (ambiente === "producao" && !producaoProdutos.liberada)) return;
    const corpo = corpoEmissaoNfse(ordemId, ambiente, entendeNotaReal);
    setConfirmandoProdutos(false);
    setEntendeNotaReal(false);
    try {
      const r = await emissaoProdutos.emitir.mutateAsync(corpo);
      if (r.aviso) toast.warning(r.aviso);
      else toast.success(t("nfse.os.produtos.enviada"));
      if (r.nota.status === "processando") setTimeout(() => emissaoProdutos.atualizar.mutate(r.nota.id), 4000);
    } catch (err) {
      mostrarErro(err);
      // Cadastro, cliente ou pagamento podem ter mudado em outra aba: confere de novo.
      void notaProdutos.refetch();
      void avariasOS.refetch();
    }
  };

  const confirmarCancelamentoProdutos = async (motivo: string) => {
    if (!emissaoProdutos.nota) return;
    try {
      const r = await emissaoProdutos.cancelar.mutateAsync(corpoCancelamentoNfse(emissaoProdutos.nota.id, motivo));
      setCancelandoProdutos(false);
      toast.success(t(`nfse.os.produtos.cancelamento.${r?.cancelamento === "cancelada" ? "concluido" : "solicitado"}`));
    } catch (err) {
      mostrarErro(err);
    }
  };

  const baixar = async (tipo: TipoArquivoNota, deQual: NotaNfseOS | null, copias: CopiaNota[] | null, documento: string) => {
    const origem = origemArquivoNota(deQual, copias, tipo);
    if (!origem) return;
    setBaixando(tipo);
    try {
      window.open(await urlAssinadaNota(origem.bucket, origem.caminho, nomeArquivoNota(documento, deQual?.numero, tipo)), "_blank", "noopener");
    } catch {
      toast.error(t("nfse.os.erroDownload"));
    } finally {
      setBaixando(null);
    }
  };

  /** Só consulta a nota: o servidor guarda o que falta. Nada é emitido. */
  const aposGuardar = (r: CopiaDaConsulta) => {
    if (r?.copia?.pendentes.length === 0) toast.success(t("nfse.os.copia.guardada"));
    else toast.warning(t("nfse.os.copia.falhou"));
  };

  // Coluna da 5A (fora dos tipos gerados): ausente = regra desligada.
  const exigirNotaEntrada = (config as { exigir_nota_entrada?: unknown } | null)?.exigir_nota_entrada === true;
  const situacaoProdutos = comProdutos && notaProdutos.data
    ? situacaoNotaProdutosOS({
      avarias: avariasAtuais,
      cliente: notaProdutos.data.cliente,
      cadastros: notaProdutos.data.cadastros,
      perfisValidados: notaProdutos.data.perfisValidados,
      perfisPendentes: notaProdutos.data.perfisPendentes,
      comXmlEntrada: notaProdutos.data.comXmlEntrada,
      config: {
        regime_tributario: config?.regime_tributario,
        serie_nfce: ambiente === "producao" ? producaoProdutos.dados?.nfce_serie : config?.serie_nfce,
        serie_nfe: ambiente === "producao" ? producaoProdutos.dados?.nfe_serie : config?.serie_nfe,
        exigir_nota_entrada: exigirNotaEntrada,
      },
      loja: notaProdutos.data.loja,
      cscConfigurado: ambiente === "producao" ? producaoProdutos.dados?.csc_salvo ?? null : notaProdutos.data.cscConfigurado,
      emissao: {
        perfis: notaProdutos.data.perfis,
        ufLoja: notaProdutos.data.loja?.estado ?? null,
        pagamento: notaProdutos.data.pagamento,
      },
    })
    : null;
  const modeloProdutos = situacaoProdutos?.modelo ?? modeloNotaProdutos(tomador.data);

  const painelNfse = (
    <PainelNfseOS
      nota={nota}
      carregando={carregando}
      erroCarregar={!!erro}
      emitindo={emitir.isPending}
      atualizando={atualizar.isPending}
      baixando={baixando}
      confirmando={confirmando}
      onConfirmando={abrirConfirmacao}
      ambiente={ambiente}
      resumoReal={resumo.data ?? null}
      carregandoResumo={resumo.isLoading}
      entendeNotaReal={entendeNotaReal}
      onEntendeNotaReal={setEntendeNotaReal}
      avisos={avisos}
      tomador={soConsulta ? null : situacaoTomador}
      onSalvarDocumento={salvarDocumentoTomador}
      salvandoDocumento={salvarDocumento.isPending}
      onConfirmarEmissao={() => void confirmarEmissao()}
      onAtualizar={() => nota && atualizar.mutate(nota.id, { onError: mostrarErro })}
      onBaixar={(tipo) => void baixar(tipo, nota, copiasNfse, "NFS-e")}
      pecaEmbutida={soConsulta ? undefined : pecaEmbutida}
      soConsulta={soConsulta}
      onSepararPeca={() => setSeparando(true)}
      pecaSeparada={osTemPecaSeparada(avariasOS.isSuccess ? avariasOS.data : avarias)}
      copias={copiasNfse}
      onGuardarCopia={() => nota && atualizar.mutate(nota.id, { onSuccess: aposGuardar, onError: mostrarErro })}
      onCancelar={() => setCancelandoAberto(true)}
      cancelando={cancelar.isPending}
    />
  );

  return (
    <>
    <AvisoUsoNotas className="mt-3" />
    <AvisoValidadeCertificado
      curto
      className="mt-3"
      hoje={hoje}
      validade={donoEmProducao ? certificadoDaLoja : config?.certificado_validade}
      peloSuporte={ambiente === "producao" && !donoEmProducao}
    >
      <Link to={linkConfiguracoes("fiscal", "empresa")} className="inline-flex min-h-[44px] items-center font-medium underline">
        {t("validadeCertificado.abrirFiscal")}
      </Link>
    </AvisoValidadeCertificado>
    {comProdutos
      ? (
        <Tabs defaultValue={soConsulta && !nota ? "produtos" : "servicos"} className="mt-3" data-testid="nota-fiscal-abas">
          <TabsList className="grid h-auto w-full grid-cols-2">
            <TabsTrigger value="servicos" className="whitespace-normal text-xs sm:text-sm" data-testid="aba-nfse">
              {t("nfse.os.abas.servicos")}
            </TabsTrigger>
            <TabsTrigger value="produtos" className="whitespace-normal text-xs sm:text-sm" data-testid="aba-produtos">
              {modeloProdutos === "nfe" ? t("nfse.os.abas.produtosNfe") : t("nfse.os.abas.produtosNfce")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="servicos" className="mt-2 space-y-1">
            <p className="text-sm text-muted-foreground">{t("nfse.os.abas.servicosExplicacao")}</p>
            <p className="text-sm text-muted-foreground" data-testid="nfse-os-fora-da-nota">
              {t("nfse.os.abas.foraDaNota", { valor: formatCurrency(valorForaDaNfse(avariasAtuais)) })}
            </p>
            {painelNfse}
          </TabsContent>
          <TabsContent value="produtos" className="mt-2">
            <PainelNotaProdutosOS
              soConsulta={soConsulta}
              situacao={situacaoProdutos}
              carregando={notaProdutos.isLoading}
              erroCarregar={notaProdutos.isError}
              onInformarDadosFiscais={setItemDadosFiscais}
              onInformarSt={setItemSt}
              ambiente={ambiente}
              producaoLiberada={producaoProdutos.liberada}
              confirmando={confirmandoProdutos}
              onConfirmando={abrirConfirmacaoProdutos}
              entendeNotaReal={entendeNotaReal}
              onEntendeNotaReal={setEntendeNotaReal}
              resumoReal={resumo.data ?? null}
              carregandoResumo={resumo.isLoading}
              onCancelar={() => setCancelandoProdutos(true)}
              cancelando={emissaoProdutos.cancelar.isPending}
              nota={soConsulta && !notaProdutosReal ? null : emissaoProdutos.nota}
              carregandoNota={emissaoProdutos.carregando}
              erroNota={!!emissaoProdutos.erro}
              emitindo={emissaoProdutos.emitir.isPending}
              atualizando={emissaoProdutos.atualizar.isPending}
              baixando={baixando}
              onEmitir={() => void emitirProdutos()}
              onAtualizar={() => emissaoProdutos.nota && emissaoProdutos.atualizar.mutate(emissaoProdutos.nota.id, { onError: mostrarErro })}
              onBaixar={(tipo) => void baixar(tipo, emissaoProdutos.nota, copiasProdutos, emissaoProdutos.nota?.tipo === "nfe" ? "NF-e" : "NFC-e")}
              copias={copiasProdutos}
              onGuardarCopia={() =>
                emissaoProdutos.nota && emissaoProdutos.atualizar.mutate(emissaoProdutos.nota.id, { onSuccess: aposGuardar, onError: mostrarErro })}
            />
            {emissaoProdutos.nota?.status === "autorizada" && (
              <DialogCancelarNfse
                open={cancelandoProdutos}
                onOpenChange={setCancelandoProdutos}
                ambiente={emissaoProdutos.nota.ambiente === "producao" ? "producao" : "homologacao"}
                cancelando={emissaoProdutos.cancelar.isPending}
                onConfirmar={(motivo) => void confirmarCancelamentoProdutos(motivo)}
                produtos={emissaoProdutos.nota.tipo === "nfe" ? "NF-e" : "NFC-e"}
                prazo={prazoProdutos}
              />
            )}
            <DialogDadosFiscaisItemAvulso ordemId={ordemId} item={itemDadosFiscais} onFechar={() => setItemDadosFiscais(null)} />
            <DialogIcmsStItem ordemId={ordemId} item={itemSt} onFechar={() => setItemSt(null)} />
          </TabsContent>
        </Tabs>
      )
      : painelNfse}
    {nota?.status === "autorizada" && (
      <DialogCancelarNfse
        open={cancelandoAberto}
        onOpenChange={setCancelandoAberto}
        ambiente={ambiente}
        cancelando={cancelar.isPending}
        onConfirmar={(motivo) => void confirmarCancelamento(motivo)}
      />
    )}
    {!soConsulta && pecaEmbutida.tipo === "separar" && (
      <DialogSepararPecaOS
        open={separando}
        onOpenChange={setSeparando}
        linhas={pecaEmbutida.linhas}
        salvando={separar.isPending}
        onConfirmar={(s) => void confirmarSeparacao(s)}
      />
    )}
    </>
  );
}
