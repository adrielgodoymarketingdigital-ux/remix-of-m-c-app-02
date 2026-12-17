import { useTranslation } from "react-i18next";
import { Download, FileText, Loader2, RefreshCw, RotateCcw } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { acoesNfse, type NotaNfseOS, type StatusNfse } from "@/lib/fiscal/nfse";

const COR_STATUS: Record<StatusNfse, string> = {
  processando: "bg-amber-100 text-amber-800",
  autorizada: "bg-emerald-100 text-emerald-800",
  rejeitada: "bg-red-100 text-red-800",
  cancelada: "bg-muted text-muted-foreground",
  erro: "bg-red-100 text-red-800",
};

export interface PainelNfseOSProps {
  nota: NotaNfseOS | null;
  carregando: boolean;
  erroCarregar: boolean;
  emitindo: boolean;
  atualizando: boolean;
  baixando: "xml" | "pdf" | null;
  confirmando: boolean;
  onConfirmando: (aberto: boolean) => void;
  onConfirmarEmissao: () => void;
  onAtualizar: () => void;
  onBaixar: (tipo: "xml" | "pdf") => void;
}

/** Parte visual (sem banco): status, motivo, ações e a confirmação de ambiente de TESTE. */
export function PainelNfseOS(p: PainelNfseOSProps) {
  const { t } = useTranslation("configuracoes");
  const acoes = acoesNfse(p.nota);
  const ocupado = p.emitindo || p.atualizando;
  return (
    <div className="mt-3 rounded-xl border p-3 space-y-2" data-testid="nfse-os">
      <div className="flex flex-wrap items-center gap-2">
        <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="text-sm font-semibold">{t("nfse.os.titulo")}</span>
        {p.nota && (
          <Badge className={COR_STATUS[p.nota.status]} variant="secondary" data-status={p.nota.status}>
            {t(`nfse.os.status.${p.nota.status}`)}
          </Badge>
        )}
        {p.nota?.numero && <span className="text-xs text-muted-foreground">{t("nfse.os.numero", { numero: p.nota.numero })}</span>}
        {p.nota && p.nota.tentativa > 1 && <span className="text-xs text-muted-foreground">{t("nfse.os.tentativa", { n: p.nota.tentativa })}</span>}
        {p.carregando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {p.erroCarregar && <p className="text-xs text-destructive">{t("nfse.os.erroCarregar")}</p>}
      {p.nota?.motivo_erro && <p className="text-sm text-muted-foreground" data-testid="nfse-os-motivo">{p.nota.motivo_erro}</p>}

      <div className="flex flex-wrap gap-2">
        {(acoes.emitir || acoes.tentarDeNovo) && (
          <Button type="button" size="sm" disabled={ocupado || p.carregando} onClick={() => p.onConfirmando(true)}>
            {p.emitindo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : acoes.tentarDeNovo ? <RotateCcw className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
            {p.emitindo ? t("nfse.os.emitindo") : acoes.tentarDeNovo ? t("nfse.os.tentarDeNovo") : t("nfse.os.emitir")}
          </Button>
        )}
        {acoes.atualizar && p.nota && (
          <Button type="button" size="sm" variant="outline" disabled={ocupado}
            onClick={p.onAtualizar}>
            {p.atualizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {p.atualizando ? t("nfse.os.atualizando") : t("nfse.os.atualizar")}
          </Button>
        )}
        {acoes.baixar && p.nota?.pdf_url && (
          <Button type="button" size="sm" variant="outline" disabled={p.baixando !== null} onClick={() => p.onBaixar("pdf")}>
            {p.baixando === "pdf" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {t("nfse.os.baixarPdf")}
          </Button>
        )}
        {acoes.baixar && p.nota?.xml_url && (
          <Button type="button" size="sm" variant="outline" disabled={p.baixando !== null} onClick={() => p.onBaixar("xml")}>
            {p.baixando === "xml" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {t("nfse.os.baixarXml")}
          </Button>
        )}
      </div>

      <AlertDialog open={p.confirmando} onOpenChange={p.onConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("nfse.os.confirmarTitulo")}</AlertDialogTitle>
            <AlertDialogDescription>{t("nfse.os.confirmarTexto")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("nfse.os.cancelar")}</AlertDialogCancel>
            <AlertDialogAction onClick={p.onConfirmarEmissao}>{t("nfse.os.confirmar")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
