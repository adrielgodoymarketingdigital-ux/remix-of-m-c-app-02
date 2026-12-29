import { useTranslation } from "react-i18next";
import { CheckCircle2, CircleAlert, Clock, Download, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBaixarArquivoNota } from "@/hooks/useBaixarArquivoNota";
import { useCopiasNota } from "@/hooks/useCopiasNota";
import type { AndamentoNotaVenda } from "@/hooks/useNotaVenda";
import { arquivosParaBaixar } from "@/lib/fiscal/copiaNota";

interface DialogAndamentoNotaProps {
  andamento: AndamentoNotaVenda;
  onFechar: () => void;
  onImprimir: () => void;
}

/** Depois de fechar o pedido: a venda já está salva; aqui só se acompanha a nota. */
export function DialogAndamentoNota({ andamento, onFechar, onImprimir }: DialogAndamentoNotaProps) {
  const { t } = useTranslation("pdv");
  const { t: tFiscal } = useTranslation("configuracoes");
  const { fase, nota } = andamento;
  const autorizada = fase === "autorizada";
  const copias = useCopiasNota(nota, autorizada);
  const { baixando, baixar } = useBaixarArquivoNota(nota, copias);
  const modelo = nota?.tipo === "nfe" ? "NF-e" : "NFC-e";
  // Termina sempre com ponto: o texto continua depois do motivo.
  const motivo = (andamento.motivo ?? t("notaVenda.motivoPadrao")).trim().replace(/[.\s]*$/, ".");
  const texto = fase === "falhou"
    ? t("notaVenda.falhou", { motivo })
    : autorizada
      ? t(nota?.numero ? "notaVenda.autorizadaNumero" : "notaVenda.autorizada", { modelo, numero: nota?.numero })
      : t(`notaVenda.${fase}`);

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="flex flex-col gap-4 sm:max-w-md" data-testid="pdv-andamento-nota" data-fase={fase}>
        <DialogHeader className="min-h-8 pr-8 text-left">
          <DialogTitle>{t("notaVenda.titulo")}</DialogTitle>
          <DialogDescription className="sr-only">{t("notaVenda.titulo")}</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-3 rounded-xl border p-3" role="status" aria-live="polite">
          {autorizada
            ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            : fase === "falhou"
              ? <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
              : fase === "demorando"
                ? <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
                : <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />}
          <p className="min-w-0 break-words text-sm font-medium" data-testid="pdv-andamento-texto">{texto}</p>
        </div>
        {autorizada && (
          <div className="flex flex-wrap gap-2">
            {arquivosParaBaixar(nota, copias).map((tipo) => (
              <Button key={tipo} type="button" variant="outline" size="sm" disabled={!!baixando} onClick={() => void baixar(tipo)} data-testid={`pdv-nota-${tipo}`}>
                {baixando === tipo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {tFiscal(tipo === "pdf" ? "nfse.os.baixarPdf" : tipo === "xml" ? "nfse.os.baixarXml" : "nfse.os.copia.baixarXmlCancelamento")}
              </Button>
            ))}
          </div>
        )}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={onImprimir} data-testid="pdv-andamento-imprimir">
            <Printer className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            {t("notaVenda.imprimir")}
          </Button>
          <Button type="button" onClick={onFechar} data-testid="pdv-andamento-fechar">{t("notaVenda.fechar")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
