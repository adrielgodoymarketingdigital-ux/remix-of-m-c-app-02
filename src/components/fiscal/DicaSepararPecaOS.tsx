import { useTranslation } from "react-i18next";
import { Info } from "lucide-react";
import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { mostrarDicaSepararPeca } from "@/lib/ordemServico/separarPecaOS";

/**
 * Aviso discreto no cadastro/edição da OS: serviço com custo de peça e nenhuma
 * peça lançada como item separado -> a NFS-e não sai. Só informa, não bloqueia.
 * Só para quem vê o módulo fiscal (useFiscalVisivel), como o resto da NFS-e.
 */
export function DicaSepararPecaOS({
  servicos,
  produtos,
}: {
  servicos: { peca_valor?: unknown; peca_repassada?: unknown }[];
  produtos: { tipo?: unknown }[];
}) {
  const { t } = useTranslation("configuracoes");
  const visivel = useFiscalVisivel();
  if (!visivel || !mostrarDicaSepararPeca(servicos, produtos)) return null;
  return (
    <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="dica-separar-peca">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{t("nfse.os.dicaCadastro")}</span>
    </p>
  );
}
