import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PainelNfseOS, type ResumoNotaReal } from "@/components/fiscal/PainelNfseOS";
import { DialogSepararPecaOS } from "@/components/fiscal/DialogSepararPecaOS";
import { DialogCancelarNfse } from "@/components/fiscal/DialogCancelarNfse";
import { ErroSepararPecaOS, useSepararPecaOS } from "@/hooks/useSepararPecaOS";
import { linhasComPecaEmbutida, type SeparacaoPeca, situacaoPecaEmbutida } from "@/lib/ordemServico/separarPecaOS";
import { osTemPecaSeparada } from "@/lib/ordemServico/juntarPecaSeparadaRecibo";
import { AvisoPecaSeparadaOS } from "@/components/ordens/AvisoPecaSeparadaOS";
import { supabase } from "@/integrations/supabase/client";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { urlAssinadaNota, useNfseOS } from "@/hooks/useNfse";
import {
  ambienteNfseOS,
  corpoCancelamentoNfse,
  corpoEmissaoNfse,
  mascararDocumento,
  podeConfirmarEmissao,
  valorMaoDeObraNfse,
} from "@/lib/fiscal/nfse";
import { avisosReformaNfseOS, type ClienteTomador } from "@/lib/fiscal/reformaTributaria";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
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
  const visivel = useFiscalVisivel();
  const { config } = useConfigFiscal(visivel);
  const ambiente = ambienteNfseOS(config);
  const habilitado = visivel && ambiente !== null;
  const { nota, carregando, erro, emitir, atualizar, cancelar } = useNfseOS(ordemId, habilitado);
  const [confirmando, setConfirmando] = useState(false);
  const [entendeNotaReal, setEntendeNotaReal] = useState(false);
  const [baixando, setBaixando] = useState<"xml" | "pdf" | null>(null);
  const [separando, setSeparando] = useState(false);
  const [cancelandoAberto, setCancelandoAberto] = useState(false);
  const separar = useSepararPecaOS(ordemId);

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
    enabled: habilitado && ambiente === "producao" && confirmando,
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

  // Cliente da OS só para o aviso de tomador obrigatório (2027). Nada disso vai para log.
  const tomador = useQuery({
    queryKey: ["nfse-tomador-os", ordemId],
    enabled: habilitado,
    queryFn: async (): Promise<ClienteTomador | null> => {
      const { data, error } = await supabase
        .from("ordens_servico")
        .select("cliente:clientes!ordens_servico_cliente_fkey(nome, cpf, cnpj)")
        .eq("id", ordemId)
        .maybeSingle();
      if (error) throw error;
      return (data as { cliente: ClienteTomador | null } | null)?.cliente ?? null;
    },
  });

  if (!habilitado || !ambiente) return <AvisoPecaSeparadaOS avarias={avarias} className="mt-3" />;

  const avisos = avisosReformaNfseOS({
    regime: config?.regime_tributario,
    atividade: config?.nfse_atividade_simples,
    // Carregando ou erro: não avisa sobre o tomador (o servidor confere de qualquer jeito).
    cliente: tomador.isSuccess ? tomador.data : undefined,
    hoje: dataBrasiliaISO(),
  });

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

  const abrirConfirmacao = (aberto: boolean) => {
    // Checkbox sempre começa desmarcado a cada abertura.
    if (aberto) setEntendeNotaReal(false);
    setConfirmando(aberto);
  };

  const mostrarErro = (err: unknown) => {
    const e = err instanceof ErroFiscal ? err : null;
    const msg = err instanceof Error ? err.message : t("nfse.os.erroCarregar");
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

  const baixar = async (tipo: "xml" | "pdf") => {
    const caminho = tipo === "xml" ? nota?.xml_url : nota?.pdf_url;
    if (!caminho) return;
    setBaixando(tipo);
    try {
      window.open(await urlAssinadaNota(caminho), "_blank", "noopener");
    } catch {
      toast.error(t("nfse.os.erroDownload"));
    } finally {
      setBaixando(null);
    }
  };

  return (
    <>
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
      onConfirmarEmissao={() => void confirmarEmissao()}
      onAtualizar={() => nota && atualizar.mutate(nota.id, { onError: mostrarErro })}
      onBaixar={(tipo) => void baixar(tipo)}
      pecaEmbutida={pecaEmbutida}
      onSepararPeca={() => setSeparando(true)}
      pecaSeparada={osTemPecaSeparada(avariasOS.isSuccess ? avariasOS.data : avarias)}
      onCancelar={() => setCancelandoAberto(true)}
      cancelando={cancelar.isPending}
    />
    {nota?.status === "autorizada" && (
      <DialogCancelarNfse
        open={cancelandoAberto}
        onOpenChange={setCancelandoAberto}
        ambiente={ambiente}
        cancelando={cancelar.isPending}
        onConfirmar={(motivo) => void confirmarCancelamento(motivo)}
      />
    )}
    {pecaEmbutida.tipo === "separar" && (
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
