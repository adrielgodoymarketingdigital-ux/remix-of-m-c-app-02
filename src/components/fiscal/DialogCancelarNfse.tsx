import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Clock, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  type AmbienteNfse,
  MOTIVO_CANCELAMENTO_MAX,
  MOTIVO_CANCELAMENTO_MIN,
  podeConfirmarCancelamento,
  validarMotivoCancelamento,
} from "@/lib/fiscal/nfse";
import type { SituacaoPrazo } from "@/lib/fiscal/prazoCancelamento";
import { cn } from "@/lib/utils";

export interface DialogCancelarNfseProps {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  ambiente: AmbienteNfse;
  cancelando: boolean;
  /** Motivo já sem espaços nas pontas; só é chamado com motivo válido e checkbox marcado. */
  onConfirmar: (motivo: string) => void;
  /** Nota de produtos ("NFC-e" ou "NF-e"): troca só os textos. Ausente = NFS-e. */
  produtos?: string;
  /** Prazo da nota de produtos (usePrazoCancelamento). null/ausente = sem hora confiável: só o aviso genérico. */
  prazo?: SituacaoPrazo | null;
}

/**
 * Diálogo "Cancelar NFS-e": aviso em linguagem simples, campo Motivo (15 a 255
 * caracteres, uma linha) e checkbox obrigatório. Dois passos, igual ao "Separar a
 * peça": preencher -> confirmar (o emissor só é chamado no segundo clique).
 * O prazo e a pergunta da mercadoria só informam: nunca travam os botões.
 */
export function DialogCancelarNfse({ open, onOpenChange, ambiente, cancelando, onConfirmar, produtos, prazo }: DialogCancelarNfseProps) {
  const { t } = useTranslation("configuracoes");
  const texto = (chave: "titulo" | "aviso" | "motivoPlaceholder" | "confirmarTexto") =>
    produtos ? t(`nfse.os.produtos.cancelamento.${chave}`, { modelo: produtos }) : t(`nfse.os.cancelamento.${chave}`);
  const [motivo, setMotivo] = useState("");
  const [entende, setEntende] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [levou, setLevou] = useState<"sim" | "nao" | "">("");

  // Cada abertura começa vazia e com o checkbox desmarcado.
  useEffect(() => {
    if (open) {
      setMotivo("");
      setEntende(false);
      setRevisando(false);
      setLevou("");
    }
  }, [open]);

  const v = validarMotivoCancelamento(motivo);
  const valido = podeConfirmarCancelamento(motivo, entende);
  const limites = { min: MOTIVO_CANCELAMENTO_MIN, max: MOTIVO_CANCELAMENTO_MAX };

  const encerrado = !!produtos && prazo?.tipo === "encerrado";
  const textoPrazo = !produtos
    ? t("nfse.os.cancelamento.prazo.municipio")
    : !prazo
      ? null
      : prazo.tipo === "encerrado"
        ? t("nfse.os.cancelamento.prazo.encerrado")
        : t(`nfse.os.cancelamento.prazo.${prazo.tipo}`, { count: prazo.valor });

  return (
    <Dialog open={open} onOpenChange={(aberto) => !cancelando && onOpenChange(aberto)}>
      <DialogContent className="max-w-md" data-testid="dialog-cancelar-nfse">
        <DialogHeader>
          <DialogTitle>{revisando ? t("nfse.os.cancelamento.confirmarTitulo") : texto("titulo")}</DialogTitle>
          <DialogDescription>
            {revisando ? texto("confirmarTexto") : texto("aviso")}
          </DialogDescription>
        </DialogHeader>

        {textoPrazo && (
          <p
            className={cn(
              "flex items-start gap-1.5 self-start rounded-lg border p-2 text-sm",
              encerrado
                ? "border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                : "bg-muted/40",
            )}
            data-testid="cancelar-nota-prazo"
            data-situacao={produtos ? prazo?.tipo : "municipio"}
          >
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{textoPrazo}</span>
          </p>
        )}

        {revisando && produtos && (
          <div className="space-y-2 self-start" data-testid="cancelar-nota-mercadoria">
            <p id="cancelar-nota-mercadoria-pergunta" className="text-sm font-medium">{t("nfse.os.cancelamento.mercadoria.pergunta")}</p>
            <RadioGroup
              value={levou}
              onValueChange={(v) => setLevou(v === "sim" ? "sim" : "nao")}
              aria-labelledby="cancelar-nota-mercadoria-pergunta"
              className="flex gap-2"
            >
              {(["sim", "nao"] as const).map((opcao) => (
                <Label key={opcao} className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3">
                  <RadioGroupItem value={opcao} data-testid={`cancelar-nota-mercadoria-${opcao}`} />
                  {t(`nfse.os.cancelamento.mercadoria.${opcao}`)}
                </Label>
              ))}
            </RadioGroup>
            {levou === "sim" && (
              <p
                className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                role="status"
                data-testid="cancelar-nota-devolucao"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">{t("nfse.os.cancelamento.mercadoria.devolucao")}</span>
              </p>
            )}
          </div>
        )}

        {ambiente === "homologacao" && !revisando && (
          <p className="text-sm text-muted-foreground" data-testid="cancelar-nfse-aviso-teste">{t("nfse.os.cancelamento.avisoTeste")}</p>
        )}

        {revisando ? (
          <dl className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
            <dt className="text-muted-foreground">{t("nfse.os.cancelamento.motivoRevisao")}</dt>
            <dd className="break-words font-medium" data-testid="cancelar-nfse-motivo-revisao">{v.ok ? v.motivo : ""}</dd>
          </dl>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="motivo-cancelamento-nfse">{t("nfse.os.cancelamento.motivo")}</Label>
              <Textarea
                id="motivo-cancelamento-nfse"
                data-testid="cancelar-nfse-motivo"
                value={motivo}
                // Uma linha só: quebra de linha (digitada ou colada) vira espaço.
                onChange={(e) => setMotivo(e.target.value.replace(/[\r\n]+/g, " "))}
                placeholder={texto("motivoPlaceholder")}
                maxLength={MOTIVO_CANCELAMENTO_MAX}
                rows={3}
                autoComplete="off"
                aria-invalid={motivo !== "" && !v.ok}
              />
              <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                <span>{t("nfse.os.cancelamento.motivoAjuda", limites)}</span>
                <span data-testid="cancelar-nfse-contador">
                  {t("nfse.os.cancelamento.contador", { n: motivo.trim().length, max: MOTIVO_CANCELAMENTO_MAX })}
                </span>
              </div>
              {motivo !== "" && "erro" in v && (
                <p className="text-xs text-destructive" data-testid="cancelar-nfse-erro">{t(`nfse.os.cancelamento.erros.${v.erro}`, limites)}</p>
              )}
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-red-300 p-3 text-sm font-medium">
              <Checkbox checked={entende} onCheckedChange={(c) => setEntende(c === true)} data-testid="cancelar-nfse-checkbox" />
              <span className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                {t("nfse.os.cancelamento.checkbox")}
              </span>
            </label>
          </div>
        )}

        <DialogFooter className="gap-2">
          {revisando ? (
            <>
              <Button type="button" variant="outline" disabled={cancelando} onClick={() => setRevisando(false)}>
                {t("nfse.os.cancelamento.voltar")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={cancelando || !valido}
                onClick={() => v.ok && valido && onConfirmar(v.motivo)}
                data-testid="cancelar-nfse-confirmar"
              >
                {cancelando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {cancelando ? t("nfse.os.cancelamento.cancelando") : texto("titulo")}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("nfse.os.cancelamento.naoCancelar")}
              </Button>
              <Button type="button" disabled={!valido} onClick={() => setRevisando(true)} data-testid="cancelar-nfse-continuar">
                {t("nfse.os.cancelamento.continuar")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
