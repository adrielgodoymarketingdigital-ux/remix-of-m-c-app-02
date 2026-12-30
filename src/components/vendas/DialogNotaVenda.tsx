import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { DialogCancelarNfse } from "@/components/fiscal/DialogCancelarNfse";
import { PainelNotaProdutosOS } from "@/components/fiscal/PainelNotaProdutosOS";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBaixarArquivoNota } from "@/hooks/useBaixarArquivoNota";
import { useCopiasNota } from "@/hooks/useCopiasNota";
import type { CopiaDaConsulta } from "@/hooks/useNfse";
import { useNotaProdutosEmissao } from "@/hooks/useNotaProdutosEmissao";
import { motivoDaFalha, useSituacaoNotaVenda, useVendaGravada } from "@/hooks/useNotaVenda";
import { usePrazoCancelamento } from "@/hooks/usePrazoCancelamento";
import type { NotaVendaDisponivel } from "@/hooks/useNotaVendaDisponivel";
import { corpoCancelamentoNfse, mascararDocumento, podeConfirmarEmissao } from "@/lib/fiscal/nfse";
import { corpoEmissaoVenda } from "@/lib/fiscal/pdvNota";
import { textoDaRecusa } from "@/lib/fiscal/prazoCancelamento";

/** Vendas › nota fiscal da venda do PDV: emitir, consultar, cancelar e baixar, no mesmo painel da nota de produtos da OS. */
export function DialogNotaVenda({ grupoVenda, fiscal, onFechar }: { grupoVenda: string; fiscal: NotaVendaDisponivel; onFechar: () => void }) {
  const { t } = useTranslation("vendas");
  const { t: tFiscal } = useTranslation("configuracoes");
  const { ambiente } = fiscal;
  const venda = useVendaGravada(grupoVenda, true);
  const { situacao, carregando, erro, reconferir } = useSituacaoNotaVenda(fiscal, venda.data?.linhas ?? null, venda.data?.cliente ?? null, true);
  const { nota, carregando: carregandoNota, erro: erroNota, emitir, atualizar, cancelar } = useNotaProdutosEmissao(grupoVenda, true, "venda");
  const copias = useCopiasNota(nota, true);
  const { baixando, baixar } = useBaixarArquivoNota(nota, copias);
  const [confirmando, setConfirmando] = useState(false);
  const [entende, setEntende] = useState(false);
  const [cancelandoAberto, setCancelandoAberto] = useState(false);
  const prazo = usePrazoCancelamento(nota?.id, cancelandoAberto);

  const mostrarErro = (err: unknown) => toast.error(textoDaRecusa(motivoDaFalha(err, tFiscal("nfse.os.erroCarregar")), tFiscal));

  const emitirNota = async () => {
    if (!ambiente || !podeConfirmarEmissao(ambiente, entende)) return;
    const corpo = corpoEmissaoVenda(grupoVenda, ambiente, entende);
    setConfirmando(false);
    setEntende(false);
    try {
      const r = await emitir.mutateAsync(corpo);
      if (r.aviso) toast.warning(r.aviso);
      else toast.success(tFiscal("nfse.os.produtos.enviada"));
      if (r.nota.status === "processando") setTimeout(() => atualizar.mutate(r.nota.id), 4000);
    } catch (err) {
      mostrarErro(err);
      // Venda, cliente ou cadastro podem ter mudado em outra aba: confere de novo.
      void venda.refetch();
      reconferir();
    }
  };

  const confirmarCancelamento = async (motivo: string) => {
    if (!nota) return;
    try {
      const r = await cancelar.mutateAsync(corpoCancelamentoNfse(nota.id, motivo));
      setCancelandoAberto(false);
      toast.success(tFiscal(`nfse.os.produtos.cancelamento.${r?.cancelamento === "cancelada" ? "concluido" : "solicitado"}`));
    } catch (err) {
      // Diálogo fica aberto (motivo preservado) para tentar de novo ou fechar.
      mostrarErro(err);
    }
  };

  /** Só consulta a nota: o servidor guarda o que falta. Nada é emitido. */
  const aposGuardar = (r: CopiaDaConsulta) => {
    if (r?.copia?.pendentes.length === 0) toast.success(tFiscal("nfse.os.copia.guardada"));
    else toast.warning(tFiscal("nfse.os.copia.falhou"));
  };

  return (
    <>
      <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
        <DialogContent className="flex flex-col gap-2 sm:max-w-xl" data-testid="venda-nota-dialogo">
          <DialogHeader className="pr-8 text-left">
            <DialogTitle>{t("nota.titulo")}</DialogTitle>
            <DialogDescription>
              {[venda.data?.numero ? `#${venda.data.numero}` : null, venda.data ? venda.data.cliente?.nome || tFiscal("nfse.venda.consumidorFinal") : null]
                .filter(Boolean).join(" · ")}
            </DialogDescription>
          </DialogHeader>
          <PainelNotaProdutosOS
            origem="venda"
            soConsulta={fiscal.soConsulta}
            situacao={situacao}
            carregando={venda.isLoading || carregando}
            erroCarregar={venda.isError || erro}
            ambiente={ambiente ?? undefined}
            producaoLiberada={fiscal.producaoProdutos.liberada}
            confirmando={confirmando}
            onConfirmando={(aberto) => {
              if (aberto) setEntende(false);
              setConfirmando(aberto);
            }}
            entendeNotaReal={entende}
            onEntendeNotaReal={setEntende}
            resumoReal={venda.data
              ? {
                numeroOs: venda.data.numero,
                cliente: venda.data.cliente?.nome ?? null,
                documentoMascarado: mascararDocumento(venda.data.cliente?.cnpj) ?? mascararDocumento(venda.data.cliente?.cpf),
              }
              : null}
            onCancelar={() => setCancelandoAberto(true)}
            cancelando={cancelar.isPending}
            nota={nota}
            carregandoNota={carregandoNota}
            erroNota={!!erroNota}
            emitindo={emitir.isPending}
            atualizando={atualizar.isPending}
            baixando={baixando}
            onEmitir={() => void emitirNota()}
            onAtualizar={() => nota && atualizar.mutate(nota.id, { onError: mostrarErro })}
            onBaixar={(tipo) => void baixar(tipo)}
            copias={copias}
            onGuardarCopia={() => nota && atualizar.mutate(nota.id, { onSuccess: aposGuardar, onError: mostrarErro })}
          />
        </DialogContent>
      </Dialog>
      {nota?.status === "autorizada" && (
        <DialogCancelarNfse
          open={cancelandoAberto}
          onOpenChange={setCancelandoAberto}
          ambiente={nota.ambiente === "producao" ? "producao" : "homologacao"}
          cancelando={cancelar.isPending}
          onConfirmar={(motivo) => void confirmarCancelamento(motivo)}
          produtos={nota.tipo === "nfe" ? "NF-e" : "NFC-e"}
          prazo={prazo}
        />
      )}
    </>
  );
}
