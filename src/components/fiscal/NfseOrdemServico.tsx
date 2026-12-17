import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PainelNfseOS } from "@/components/fiscal/PainelNfseOS";
import { ErroFiscal } from "@/hooks/useConexaoEmissor";
import { useConfigFiscal } from "@/hooks/useConfigFiscal";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { urlAssinadaNota, useNfseOS } from "@/hooks/useNfse";
import { fiscalConectado } from "@/lib/fiscal/nfse";
/**
 * NFS-e da OS (fase 4): só para admin e só com o fiscal conectado em
 * homologação. Emitir pede confirmação (ambiente de TESTE); nada é emitido
 * automaticamente. Mostra o status, o motivo em português e baixa XML/PDF por
 * URL assinada de 60 s.
 */
export function NfseOrdemServico({ ordemId }: { ordemId: string }) {
  const { t } = useTranslation("configuracoes");
  const visivel = useFiscalVisivel();
  const { config } = useConfigFiscal(visivel);
  const habilitado = visivel && fiscalConectado(config);
  const { nota, carregando, erro, emitir, atualizar } = useNfseOS(ordemId, habilitado);
  const [confirmando, setConfirmando] = useState(false);
  const [baixando, setBaixando] = useState<"xml" | "pdf" | null>(null);

  if (!habilitado) return null;

  const mostrarErro = (err: unknown) => {
    const e = err instanceof ErroFiscal ? err : null;
    const msg = err instanceof Error ? err.message : t("nfse.os.erroCarregar");
    toast.error(e?.faltando?.length ? `${msg} ${e.faltando.join(", ")}` : msg);
  };

  const confirmarEmissao = async () => {
    setConfirmando(false);
    try {
      const r = await emitir.mutateAsync();
      toast.success(t("nfse.os.enviada"));
      // Uma conferência automática logo depois do envio (polling manual depois disso).
      if (r?.nota?.status === "processando" && r.nota.id) {
        setTimeout(() => atualizar.mutate(r.nota.id), 4000);
      }
    } catch (err) {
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
    <PainelNfseOS
      nota={nota}
      carregando={carregando}
      erroCarregar={!!erro}
      emitindo={emitir.isPending}
      atualizando={atualizar.isPending}
      baixando={baixando}
      confirmando={confirmando}
      onConfirmando={setConfirmando}
      onConfirmarEmissao={() => void confirmarEmissao()}
      onAtualizar={() => nota && atualizar.mutate(nota.id, { onError: mostrarErro })}
      onBaixar={(tipo) => void baixar(tipo)}
    />
  );
}
