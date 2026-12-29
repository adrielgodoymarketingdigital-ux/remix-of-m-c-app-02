import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import type { ResumoNotaReal } from "@/components/fiscal/PainelNfseOS";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { formatCurrency } from "@/lib/formatters";

export interface DialogNotaRealProdutosProps {
  aberto: boolean;
  onAberto: (aberto: boolean) => void;
  origem?: "os" | "venda";
  /** "NFC-e" ou "NF-e". */
  modelo: string;
  valor: number | null;
  /** numeroOs = número da OS ou da venda (ausente antes de a venda ser gravada). */
  resumo: Omit<ResumoNotaReal, "valor"> | null;
  carregandoResumo?: boolean;
  entende: boolean;
  onEntende: (entende: boolean) => void;
  bloqueado: boolean;
  onConfirmar: () => void;
}

/** Confirmação forte da nota REAL de produtos: resumo e checkbox obrigatório. Usada na OS, em Vendas e no PDV. */
export function DialogNotaRealProdutos(p: DialogNotaRealProdutosProps) {
  const { t } = useTranslation("configuracoes");
  const venda = p.origem === "venda";
  return (
    <AlertDialog open={p.aberto} onOpenChange={p.onAberto}>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto border-2 border-red-500" data-testid="nota-produtos-dialog-real">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            {t("nfse.os.produtos.real.titulo", { modelo: p.modelo })}
          </AlertDialogTitle>
          <AlertDialogDescription className="font-medium text-red-700 dark:text-red-300">{t("nfse.os.produtos.real.texto")}</AlertDialogDescription>
        </AlertDialogHeader>
        {p.carregandoResumo
          ? <p className="text-sm text-muted-foreground">{t("nfse.os.resumoCarregando")}</p>
          : (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="nota-produtos-resumo-real">
              {(!venda || p.resumo?.numeroOs) && (
                <>
                  <dt className="text-muted-foreground">{t(venda ? "nfse.venda.resumoVenda" : "nfse.os.resumoOs")}</dt>
                  <dd className="font-medium">{p.resumo?.numeroOs || "—"}</dd>
                </>
              )}
              <dt className="text-muted-foreground">{t("nfse.os.resumoCliente")}</dt>
              <dd className="min-w-0 break-words font-medium">{p.resumo?.cliente || t(venda ? "nfse.venda.consumidorFinal" : "nfse.os.resumoSemCliente")}</dd>
              <dt className="text-muted-foreground">{t("nfse.os.resumoDocumento")}</dt>
              <dd className="font-medium">{p.resumo?.documentoMascarado || t("nfse.os.resumoSemDocumento")}</dd>
              <dt className="text-muted-foreground">{t("nfse.os.produtos.real.valor")}</dt>
              <dd className="font-semibold">{p.valor === null ? "—" : formatCurrency(p.valor)}</dd>
            </dl>
          )}
        <label className="flex items-start gap-2 rounded-lg border border-red-300 p-3 text-sm font-medium">
          <Checkbox checked={p.entende} onCheckedChange={(v) => p.onEntende(v === true)} data-testid="nota-produtos-checkbox-real" />
          <span>{t("nfse.os.checkboxReal")}</span>
        </label>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("nfse.os.cancelar")}</AlertDialogCancel>
          <AlertDialogAction className="bg-red-600 text-white hover:bg-red-700" disabled={p.bloqueado || !p.entende}
            onClick={p.onConfirmar} data-testid="nota-produtos-confirmar-real">
            {t("nfse.os.confirmarReal")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
