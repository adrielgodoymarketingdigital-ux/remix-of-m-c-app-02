import { useTranslation } from "react-i18next";
import { AlertTriangle, Ban, Clock, Download, FileText, Loader2, RefreshCw, RotateCcw, Scissors } from "lucide-react";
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  acoesNfse,
  type AmbienteNfse,
  cancelamentoSemResposta,
  dataCancelamentoNfse,
  estadoCancelamentoNfse,
  type NotaNfseOS,
  podeConfirmarEmissao,
  type StatusNfse,
} from "@/lib/fiscal/nfse";
import { textoDaRecusa } from "@/lib/fiscal/prazoCancelamento";
import type { AvisoReformaNfse, SituacaoTomadorNfse } from "@/lib/fiscal/reformaTributaria";
import { arquivosParaBaixar, copiaPendente, type CopiaNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import { CopiaNotaFiscal } from "@/components/fiscal/CopiaNotaFiscal";
import { AvisoTomadorNfse } from "@/components/fiscal/AvisoTomadorNfse";
import type { SituacaoPecaEmbutida } from "@/lib/ordemServico/separarPecaOS";
import { AvisoPecaSeparadaConteudo } from "@/components/ordens/AvisoPecaSeparadaConteudo";
import { formatCurrency } from "@/lib/formatters";

export const COR_STATUS: Record<StatusNfse, string> = {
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
  baixando: TipoArquivoNota | null;
  confirmando: boolean;
  onConfirmando: (aberto: boolean) => void;
  onConfirmarEmissao: () => void;
  onAtualizar: () => void;
  onBaixar: (tipo: TipoArquivoNota) => void;
  /** Padrão homologação (tela de teste, igual a antes). "producao" = NFS-e REAL. */
  ambiente?: AmbienteNfse;
  /** Só produção: resumo do diálogo (documento JÁ mascarado). */
  resumoReal?: ResumoNotaReal | null;
  carregandoResumo?: boolean;
  /** Só produção: checkbox "Entendo que é uma nota fiscal real". */
  entendeNotaReal?: boolean;
  onEntendeNotaReal?: (marcado: boolean) => void;
  /** Reforma tributária (avisosReformaNfseOS): só informam; quem bloqueia é o servidor. */
  avisos?: AvisoReformaNfse[];
  /**
   * Tomador (situacaoTomadorNfse): "pedir" mostra o aviso e o campo do CPF/CNPJ;
   * com `bloqueia` (a partir de 01/01/2027) Emitir/Tentar de novo ficam desabilitados.
   * null/undefined = ainda carregando: nada aparece nem trava (o servidor confere).
   */
  tomador?: SituacaoTomadorNfse | null;
  onSalvarDocumento?: (documento: string) => Promise<boolean>;
  salvandoDocumento?: boolean;
  /** Peça embutida no preço do serviço (situacaoPecaEmbutida): explica e oferece "Separar a peça". */
  pecaEmbutida?: SituacaoPecaEmbutida;
  onSepararPeca?: () => void;
  /** OS com peça já separada do serviço: aviso azul explicando a separação (o painel só existe para quem tem fiscal). */
  pecaSeparada?: boolean;
  /** Abre o diálogo "Cancelar NFS-e". Sem ele o botão não aparece. Só nota autorizada sem pedido em andamento. */
  onCancelar?: () => void;
  cancelando?: boolean;
  /** Instante atual em ms (só os testes trocam); decide o aviso de 24 horas sem confirmação. */
  agora?: number;
  /** Cópias guardadas do XML/PDF. null/undefined = carregando ou erro: só os arquivos antigos. */
  copias?: CopiaNota[] | null;
  /** "Guardar cópia agora": só consulta a nota (não emite). Ausente = sem o bloco da cópia. */
  onGuardarCopia?: () => void;
  /** Loja sem acesso ao fiscal: só consulta, baixa e cancela a nota já emitida. */
  soConsulta?: boolean;
}

export interface ResumoNotaReal {
  numeroOs: string | null;
  cliente: string | null;
  documentoMascarado: string | null;
  valor: number | null;
}

/**
 * Parte visual (sem banco): status, motivo, ações e a confirmação. Homologação:
 * caixa e diálogo de TESTE (como antes). Produção: "NFS-e REAL" em vermelho e
 * diálogo forte com resumo e checkbox obrigatório.
 */
export function PainelNfseOS(p: PainelNfseOSProps) {
  const { t } = useTranslation("configuracoes");
  const acoesDaNota = acoesNfse(p.nota);
  const acoes = p.soConsulta ? { ...acoesDaNota, emitir: false, tentarDeNovo: false } : acoesDaNota;
  const cancelamento = estadoCancelamentoNfse(p.nota);
  const ocupado = p.emitindo || p.atualizando || p.cancelando === true;
  // Pedido feito: "Atualizar" confere no emissor até ele confirmar, mesmo depois de uma recusa.
  const atualizar = acoes.atualizar || cancelamento === "aguardando" || cancelamento === "recusado";
  const dataCancelada = dataCancelamentoNfse(p.nota?.cancelada_em);
  const ambiente = p.ambiente ?? "homologacao";
  const real = ambiente === "producao";
  const pedirTomador = p.tomador?.tipo === "pedir" ? p.tomador : null;
  const tomadorBloqueia = pedirTomador?.bloqueia === true;
  const avisoTomador = pedirTomador && (
    <AvisoTomadorNfse situacao={pedirTomador} onSalvarDocumento={p.onSalvarDocumento} salvando={p.salvandoDocumento} />
  );
  return (
    <div
      className={real ? "mt-3 rounded-xl border-2 border-red-500 bg-red-50 p-3 space-y-2 dark:bg-red-950/30" : "mt-3 rounded-xl border p-3 space-y-2"}
      data-testid="nfse-os"
      data-ambiente={ambiente}
    >
      <div className="flex flex-wrap items-center gap-2">
        {real
          ? <AlertTriangle className="h-4 w-4 text-red-600" aria-hidden="true" />
          : <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
        {real
          ? <span className="rounded bg-red-600 px-2 py-0.5 text-sm font-bold uppercase tracking-wide text-white">{t("nfse.os.tituloReal")}</span>
          : <span className="text-sm font-semibold">{t("nfse.os.titulo")}</span>}
        {p.nota && (
          <Badge className={COR_STATUS[p.nota.status]} variant="secondary" data-status={p.nota.status}>
            {t(`nfse.os.status.${p.nota.status}`)}
          </Badge>
        )}
        {p.nota?.numero && <span className="text-xs text-muted-foreground">{t("nfse.os.numero", { numero: p.nota.numero })}</span>}
        {p.nota && p.nota.tentativa > 1 && <span className="text-xs text-muted-foreground">{t("nfse.os.tentativa", { n: p.nota.tentativa })}</span>}
        {p.carregando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {p.soConsulta && <p className="text-sm text-muted-foreground" data-testid="nfse-os-so-consulta">{t("fiscalSimples.consulta.soConsulta")}</p>}
      {p.erroCarregar && <p className="text-xs text-destructive">{t("nfse.os.erroCarregar")}</p>}
      {p.nota?.motivo_erro && <p className="text-sm text-muted-foreground" data-testid="nfse-os-motivo">{textoDaRecusa(p.nota.motivo_erro, t)}</p>}
      {cancelamento === "aguardando" && (
        <p
          className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nfse-os-cancelamento-aguardando"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t("nfse.os.cancelamento.aguardando")}
            {cancelamentoSemResposta(p.nota, p.agora ?? Date.now()) && (
              <span className="block font-medium" data-testid="nfse-os-cancelamento-sem-resposta">
                {t("nfse.os.cancelamento.semResposta")}
              </span>
            )}
          </span>
        </p>
      )}
      {cancelamento === "recusado" && (
        <p
          className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nfse-os-cancelamento-recusado"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("nfse.os.cancelamento.recusado")}</span>
        </p>
      )}
      {cancelamento === "cancelada" && (
        <div className="space-y-0.5 rounded-lg border bg-muted/40 p-2 text-sm" data-testid="nfse-os-cancelada">
          <p className="flex items-center gap-1.5 font-medium">
            <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
            {dataCancelada ? t("nfse.os.cancelamento.cancelada", { data: dataCancelada }) : t("nfse.os.cancelamento.canceladaSemData")}
          </p>
          {p.nota?.motivo_cancelamento && (
            <p className="break-words text-muted-foreground">{t("nfse.os.cancelamento.motivoNota", { motivo: p.nota.motivo_cancelamento })}</p>
          )}
        </div>
      )}
      {(acoes.emitir || acoes.tentarDeNovo) && (p.avisos ?? []).map((aviso) => (
        <p
          key={aviso}
          className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid={`nfse-os-aviso-${aviso}`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t(`nfse.os.avisos.${aviso}`)}</span>
        </p>
      ))}
      {(acoes.emitir || acoes.tentarDeNovo) && avisoTomador}

      {p.pecaEmbutida?.tipo === "separar" && (
        <div
          className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nfse-os-peca-embutida"
        >
          <p className="flex items-start gap-1.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t("nfse.os.separar.explicacao")}</span>
          </p>
          {p.onSepararPeca && (
            <Button type="button" size="sm" variant="outline" className="bg-background" disabled={ocupado} onClick={p.onSepararPeca}
              data-testid="nfse-os-separar-peca">
              <Scissors className="mr-2 h-4 w-4" />
              {t("nfse.os.separar.botao")}
            </Button>
          )}
        </div>
      )}
      {p.pecaSeparada && <AvisoPecaSeparadaConteudo />}
      {p.pecaEmbutida?.tipo === "ja_tem_nfse" && (
        <p className="text-sm text-muted-foreground" data-testid="nfse-os-ja-tem-nfse">{t("nfse.os.separar.jaTemNfse")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {(acoes.emitir || acoes.tentarDeNovo) && (
          <Button type="button" size="sm" disabled={ocupado || p.carregando || tomadorBloqueia} onClick={() => p.onConfirmando(true)}
            data-testid="nfse-os-emitir">
            {p.emitindo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : acoes.tentarDeNovo ? <RotateCcw className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
            {p.emitindo ? t("nfse.os.emitindo") : acoes.tentarDeNovo ? t("nfse.os.tentarDeNovo") : t("nfse.os.emitir")}
          </Button>
        )}
        {atualizar && p.nota && (
          <Button type="button" size="sm" variant="outline" disabled={ocupado}
            onClick={p.onAtualizar}>
            {p.atualizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {p.atualizando ? t("nfse.os.atualizando") : t("nfse.os.atualizar")}
          </Button>
        )}
        {arquivosParaBaixar(p.nota, p.copias).map((tipo) => (
          <Button key={tipo} type="button" size="sm" variant="outline" disabled={p.baixando !== null} onClick={() => p.onBaixar(tipo)}>
            {p.baixando === tipo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {t(tipo === "pdf" ? "nfse.os.baixarPdf" : tipo === "xml" ? "nfse.os.baixarXml" : "nfse.os.copia.baixarXmlCancelamento")}
          </Button>
        ))}
        {(cancelamento === "pode_cancelar" || cancelamento === "recusado") && p.onCancelar && (
          <Button type="button" size="sm" variant="outline" className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
            disabled={ocupado} onClick={p.onCancelar} data-testid="nfse-os-cancelar">
            {p.cancelando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Ban className="mr-2 h-4 w-4" />}
            {p.cancelando ? t("nfse.os.cancelamento.cancelando") : t("nfse.os.cancelamento.botao")}
          </Button>
        )}
      </div>

      {p.onGuardarCopia && (p.nota?.status === "autorizada" || p.nota?.status === "cancelada") && (
        <CopiaNotaFiscal
          pendente={copiaPendente(p.nota, p.copias)}
          guardando={p.atualizando === true}
          desabilitado={ocupado}
          onGuardar={p.onGuardarCopia}
        />
      )}

      {real
        ? (
          <AlertDialog open={p.confirmando} onOpenChange={p.onConfirmando}>
            <AlertDialogContent className="border-2 border-red-500">
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  {t("nfse.os.confirmarTituloReal")}
                </AlertDialogTitle>
                <AlertDialogDescription className="font-medium text-red-700 dark:text-red-300">
                  {t("nfse.os.confirmarTextoReal")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {p.carregandoResumo
                ? <p className="text-sm text-muted-foreground">{t("nfse.os.resumoCarregando")}</p>
                : (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm" data-testid="nfse-resumo-real">
                    <dt className="text-muted-foreground">{t("nfse.os.resumoOs")}</dt>
                    <dd className="font-medium">{p.resumoReal?.numeroOs || "—"}</dd>
                    <dt className="text-muted-foreground">{t("nfse.os.resumoCliente")}</dt>
                    <dd className="font-medium">{p.resumoReal?.cliente || t("nfse.os.resumoSemCliente")}</dd>
                    <dt className="text-muted-foreground">{t("nfse.os.resumoDocumento")}</dt>
                    <dd className="font-medium">{p.resumoReal?.documentoMascarado || t("nfse.os.resumoSemDocumento")}</dd>
                    <dt className="text-muted-foreground">{t("nfse.os.resumoValor")}</dt>
                    <dd className="font-semibold">
                      {p.resumoReal?.valor != null ? formatCurrency(p.resumoReal.valor) : t("nfse.os.resumoValorIndisponivel")}
                    </dd>
                  </dl>
                )}
              <label className="flex items-start gap-2 rounded-lg border border-red-300 p-3 text-sm font-medium">
                <Checkbox
                  checked={p.entendeNotaReal === true}
                  onCheckedChange={(v) => p.onEntendeNotaReal?.(v === true)}
                  data-testid="nfse-checkbox-real"
                />
                <span>{t("nfse.os.checkboxReal")}</span>
              </label>
              {avisoTomador}
              <AlertDialogFooter>
                <AlertDialogCancel>{t("nfse.os.cancelar")}</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-red-600 text-white hover:bg-red-700"
                  disabled={tomadorBloqueia || !podeConfirmarEmissao(ambiente, p.entendeNotaReal === true)}
                  onClick={p.onConfirmarEmissao}
                >
                  {t("nfse.os.confirmarReal")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )
        : (
      <AlertDialog open={p.confirmando} onOpenChange={p.onConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("nfse.os.confirmarTitulo")}</AlertDialogTitle>
            <AlertDialogDescription>{t("nfse.os.confirmarTexto")}</AlertDialogDescription>
          </AlertDialogHeader>
          {avisoTomador}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("nfse.os.cancelar")}</AlertDialogCancel>
            <AlertDialogAction disabled={tomadorBloqueia} onClick={p.onConfirmarEmissao}>{t("nfse.os.confirmar")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
        )}
    </div>
  );
}
