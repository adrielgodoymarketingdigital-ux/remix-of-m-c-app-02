import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { urlAssinadaNota } from "@/hooks/useNfse";
import type { NotaProdutosOS } from "@/hooks/useNotaProdutosEmissao";
import { type CopiaNota, nomeArquivoNota, origemArquivoNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";

/** Baixa o XML/PDF guardado da nota de produtos, por link assinado de curta duração. */
export function useBaixarArquivoNota(nota: NotaProdutosOS | null, copias: CopiaNota[] | null) {
  const { t } = useTranslation("configuracoes");
  const [baixando, setBaixando] = useState<TipoArquivoNota | null>(null);
  const baixar = async (tipo: TipoArquivoNota): Promise<void> => {
    const origem = origemArquivoNota(nota, copias, tipo);
    if (!origem) return;
    setBaixando(tipo);
    try {
      const nome = nomeArquivoNota(nota?.tipo === "nfe" ? "NF-e" : "NFC-e", nota?.numero, tipo);
      window.open(await urlAssinadaNota(origem.bucket, origem.caminho, nome), "_blank", "noopener");
    } catch {
      toast.error(t("nfse.os.erroDownload"));
    } finally {
      setBaixando(null);
    }
  };
  return { baixando, baixar };
}
