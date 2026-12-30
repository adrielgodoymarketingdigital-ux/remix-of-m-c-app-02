import { useTranslation } from "react-i18next";
import { AlertTriangle, Ban, Clock, Download, FilePen, FileText, FlaskConical, Loader2, RefreshCw, RotateCcw, ShoppingBag } from "lucide-react";
import { CopiaNotaFiscal } from "@/components/fiscal/CopiaNotaFiscal";
import { COR_STATUS, type ResumoNotaReal } from "@/components/fiscal/PainelNfseOS";
import { DialogNotaRealProdutos } from "@/components/fiscal/DialogNotaRealProdutos";
import { PendenciasNotaProdutos } from "@/components/fiscal/PendenciasNotaProdutos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { acoesNfse, type AmbienteNfse, dataCancelamentoNfse, podePedirCancelamentoProdutos } from "@/lib/fiscal/nfse";
import type { NotaProdutosOS } from "@/hooks/useNotaProdutosEmissao";
import type { ItemNotaProdutosOS, SituacaoNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import { arquivosParaBaixar, copiaPendente, type CopiaNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import { textoDaRecusa } from "@/lib/fiscal/prazoCancelamento";
import { textoAliquota } from "@/lib/fiscal/perfilFiscalLoja";
import { formatCurrency } from "@/lib/formatters";

export interface PainelNotaProdutosOSProps {
  /** De onde é a nota; na venda do PDV (Fiscal 9) mudam só os textos. */
  origem?: "os" | "venda";
  /** null enquanto carrega ou com erro. */
  situacao: SituacaoNotaProdutos | null;
  carregando: boolean;
  erroCarregar: boolean;
  /** 5B: abre "Informar dados fiscais" de um item avulso pendente. Ausente = sem botão. */
  onInformarDadosFiscais?: (item: ItemNotaProdutosOS) => void;
  /** Fase 6: abre "Informar ICMS-ST" de um item com perfil 201/202. Ausente = sem botão. */
  onInformarSt?: (item: ItemNotaProdutosOS) => void;
  /** "homologacao" habilita o Emitir de teste; "producao" só com producaoLiberada. Ausente = desabilitado. */
  ambiente?: AmbienteNfse;
  /** Fiscal 8: nota de produtos em produção liberada para a loja. Ausente = não. */
  producaoLiberada?: boolean;
  /** Diálogo da nota REAL (só produção): quem abre é o botão Emitir. */
  confirmando?: boolean;
  onConfirmando?: (aberto: boolean) => void;
  entendeNotaReal?: boolean;
  onEntendeNotaReal?: (entende: boolean) => void;
  resumoReal?: Omit<ResumoNotaReal, "valor"> | null;
  carregandoResumo?: boolean;
  /** Abre o diálogo de cancelamento. Ausente = sem botão. */
  onCancelar?: () => void;
  cancelando?: boolean;
  /** Instante atual em ms (só os testes trocam). */
  agora?: number;
  /** Nota de produtos mais recente da OS (NFC-e ou NF-e). */
  nota?: NotaProdutosOS | null;
  /** true enquanto não se sabe se já existe nota: não deixa emitir. */
  carregandoNota?: boolean;
  /** Não deu para ler a nota da OS: não deixa emitir. */
  erroNota?: boolean;
  emitindo?: boolean;
  atualizando?: boolean;
  baixando?: TipoArquivoNota | null;
  onEmitir?: () => void;
  onAtualizar?: () => void;
  onBaixar?: (tipo: TipoArquivoNota) => void;
  /** Cópias guardadas do XML/PDF. null/undefined = carregando ou erro: só os arquivos antigos. */
  copias?: CopiaNota[] | null;
  /** "Guardar cópia agora": só consulta a nota (não emite). Ausente = sem o bloco da cópia. */
  onGuardarCopia?: () => void;
  /** Loja sem acesso ao fiscal: só consulta, baixa e cancela a nota já emitida. */
  soConsulta?: boolean;
}

/**
 * Aba "Venda de produtos" da OS: valor, itens e "O que falta". Parte visual, sem
 * banco. 5B: item avulso pendente ganha "Informar dados fiscais". Emitir só sem
 * pendência: em homologação com o aviso de nota de teste; em produção só liberada, e
 * passando pelo diálogo da nota REAL (checkbox obrigatório, como na NFS-e).
 */
export function PainelNotaProdutosOS(p: PainelNotaProdutosOSProps) {
  const { situacao, carregando, erroCarregar, onInformarDadosFiscais } = p;
  const { t } = useTranslation("configuracoes");
  const s = situacao;
  const nota = p.nota ?? null;
  const textos = p.origem === "venda" ? "nfse.venda" : "nfse.os.produtos";
  const acoes = acoesNfse(nota);
  const podeEmitir = !p.soConsulta && (acoes.emitir || acoes.tentarDeNovo);
  const teste = p.ambiente === "homologacao";
  const real = p.ambiente === "producao" && p.producaoLiberada === true;
  const notaReal = nota?.ambiente === "producao";
  const mostrarReal = notaReal || (real && podeEmitir);
  const podeCancelar = podePedirCancelamentoProdutos(nota, p.agora ?? Date.now());
  const recusado = nota?.status === "autorizada" && !!nota.motivo_cancelamento && !!nota.motivo_erro;
  const aguardando = nota?.status === "autorizada" && !!nota.motivo_cancelamento && !recusado;
  const dataCancelada = dataCancelamentoNfse(nota?.cancelada_em);
  // A real é sempre consultável: pode ter sido cancelada por fora.
  const consultar = acoes.atualizar || aguardando || recusado || (notaReal && nota?.status === "autorizada");
  const ocupado = p.emitindo === true || p.atualizando === true || p.cancelando === true;
  const bloqueado = !(teste || real) || ocupado || carregando || p.carregandoNota === true || p.erroNota === true || !s || s.pendencias.length > 0 || !p.onEmitir;
  const nomeDe = (m: string | undefined) => (m === "nfe" ? "NF-e" : "NFC-e");
  const modeloNome = nomeDe(s?.modelo);
  return (
    <div className="mt-3 rounded-xl border p-3 space-y-3" data-testid="nota-produtos-os" data-modelo={s?.modelo ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <ShoppingBag className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="text-sm font-semibold">{t("nfse.os.produtos.titulo", { modelo: modeloNome })}</span>
        {nota && (
          <Badge className={COR_STATUS[nota.status]} variant="secondary" data-status={nota.status} data-testid="nota-produtos-status">
            {t(`nfse.os.status.${nota.status}`)}
          </Badge>
        )}
        {nota?.numero && (
          <span className="text-xs text-muted-foreground" data-testid="nota-produtos-numero">
            {t("nfse.os.produtos.numero", { modelo: nomeDe(nota.tipo), numero: nota.numero })}
          </span>
        )}
        {(carregando || p.carregandoNota) && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {mostrarReal && (
        <p className="flex items-center gap-2 rounded-lg bg-red-600 p-2 text-sm font-bold text-white" data-testid="nota-produtos-aviso-real">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("nfse.os.produtos.avisoReal")}
        </p>
      )}
      {/* Nota de teste continua sendo de teste mesmo que a loja já tenha ido para produção. */}
      {!mostrarReal && (teste || nota) && (
        <p
          className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm font-semibold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nota-produtos-aviso-teste"
        >
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("nfse.os.produtos.avisoTeste")}
        </p>
      )}
      {p.soConsulta && <p className="text-sm text-muted-foreground" data-testid="nota-produtos-so-consulta">{t("fiscalSimples.consulta.soConsulta")}</p>}
      {p.erroNota && <p className="text-xs text-destructive">{t("nfse.os.erroCarregar")}</p>}
      {nota?.motivo_erro && <p className="break-words text-sm text-muted-foreground" data-testid="nota-produtos-motivo">{textoDaRecusa(nota.motivo_erro, t)}</p>}

      {(aguardando || recusado) && (
        <p
          className="flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nota-produtos-cancelamento"
          data-estado={recusado ? "recusado" : "aguardando"}
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t(`nfse.os.produtos.cancelamento.${recusado ? "recusado" : "aguardando"}`)}</span>
        </p>
      )}
      {nota?.status === "cancelada" && (
        <div className="space-y-0.5 rounded-lg border bg-muted/40 p-2 text-sm" data-testid="nota-produtos-cancelada">
          <p className="flex items-center gap-1.5 font-medium">
            <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
            {dataCancelada
              ? t("nfse.os.produtos.cancelamento.cancelada", { modelo: nomeDe(nota.tipo), data: dataCancelada })
              : t("nfse.os.produtos.cancelamento.canceladaSemData", { modelo: nomeDe(nota.tipo) })}
          </p>
          {nota.motivo_cancelamento && (
            <p className="break-words text-muted-foreground">{t("nfse.os.cancelamento.motivoNota", { motivo: nota.motivo_cancelamento })}</p>
          )}
        </div>
      )}

      {erroCarregar && <p className="text-xs text-destructive">{t("nfse.os.produtos.erroCarregar")}</p>}

      {s && (
        <>
          <p className="text-sm text-muted-foreground">
            {s.modelo === "nfe" ? t(`${textos}.explicacaoNfe`) : t(`${textos}.explicacaoNfce`)}
          </p>

          <div className="flex items-baseline justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
            <span className="text-sm text-muted-foreground">{t("nfse.os.produtos.valor")}</span>
            <span className="text-base font-semibold" data-testid="nota-produtos-valor">{formatCurrency(s.valor)}</span>
          </div>

          {s.itens.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("nfse.os.produtos.itens")}</p>
              <ul className="divide-y rounded-lg border text-sm" data-testid="nota-produtos-itens">
                {s.itens.map((item, i) => (
                  <li key={`${item.id}-${i}`} className="flex items-start justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-words">
                      {item.nome}
                      <span className="block text-xs text-muted-foreground">
                        {t("nfse.os.produtos.quantidade", { n: item.quantidade })}
                        {item.origem === "peca_separada" && ` · ${t("nfse.os.produtos.pecaSeparada")}`}
                      </span>
                      {!!item.desconto && (
                        <span className="block text-xs text-muted-foreground" data-testid="nota-produtos-desconto">
                          {t("nfse.venda.desconto", { valor: formatCurrency(item.desconto) })}
                        </span>
                      )}
                      {s.creditos[i] && (
                        <span className="block text-xs text-muted-foreground" data-testid="nota-produtos-credito">
                          {t("nfse.os.produtos.creditoIcms", {
                            aliquota: textoAliquota(s.creditos[i]!.aliquota),
                            valor: formatCurrency(s.creditos[i]!.valor),
                          })}
                        </span>
                      )}
                      {s.exigeSt[i] && item.icmsSt && (
                        <span className="block text-xs text-muted-foreground" data-testid="nota-produtos-st">
                          {t("nfse.os.produtos.icmsSt.linha", {
                            base: formatCurrency(item.icmsSt.base),
                            aliquota: textoAliquota(item.icmsSt.aliquota),
                            valor: formatCurrency(item.icmsSt.valor),
                          })}
                        </span>
                      )}
                      {podeEmitir && s.exigeSt[i] && p.onInformarSt && (
                        <Button type="button" variant="outline" size="sm" className="mt-1.5 h-8"
                          onClick={() => p.onInformarSt?.(item)} data-testid="nota-produtos-informar-st">
                          <FilePen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t(item.icmsSt ? "nfse.os.produtos.icmsSt.alterar" : "nfse.os.produtos.icmsSt.informar")}
                        </Button>
                      )}
                      {onInformarDadosFiscais && s.avulsosPendentes.includes(item.id) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-1.5 h-8"
                          onClick={() => onInformarDadosFiscais(item)}
                          data-testid="nota-produtos-informar-dados"
                        >
                          <FilePen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                          {t("nfse.os.produtos.informarDadosFiscais")}
                        </Button>
                      )}
                    </span>
                    <span className="shrink-0 font-medium">{formatCurrency(item.valor)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {podeEmitir && <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("nfse.os.produtos.oQueFalta")}</p>
            {s.pendencias.length === 0
              ? <p className="text-sm text-muted-foreground" data-testid="nota-produtos-nada-falta">{t("nfse.os.produtos.nadaFalta")}</p>
              : (
                <PendenciasNotaProdutos situacao={s} origem={p.origem} />
              )}
          </div>}

          {podeEmitir && s.avisoDestinatario.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg border p-2 text-sm text-muted-foreground" data-testid="nota-produtos-aviso-destinatario">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{t("nfse.os.produtos.avisoDestinatario", { itens: s.avisoDestinatario.join(", ") })}</span>
            </p>
          )}

          {podeEmitir && s.avisoSemNotaEntrada.length > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg border p-2 text-sm text-muted-foreground" data-testid="nota-produtos-aviso-entrada">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{t("nfse.os.produtos.avisoNotaEntrada", { itens: s.avisoSemNotaEntrada.join(", ") })}</span>
            </p>
          )}
        </>
      )}

      {!teste && !real && podeEmitir && (
        <p className="text-sm text-muted-foreground" data-testid="nota-produtos-producao">{t("nfse.os.produtos.producaoIndisponivel")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {podeEmitir && (
          <Button type="button" size="sm" disabled={bloqueado} onClick={real ? () => p.onConfirmando?.(true) : p.onEmitir} data-testid="nota-produtos-emitir">
            {p.emitindo
              ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              : acoes.tentarDeNovo ? <RotateCcw className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
            {p.emitindo
              ? t("nfse.os.emitindo")
              : acoes.tentarDeNovo
                ? t("nfse.os.tentarDeNovo")
                : t(teste ? "nfse.os.produtos.emitirTeste" : "nfse.os.produtos.emitir", { modelo: modeloNome })}
          </Button>
        )}
        {consultar && (
          <Button type="button" size="sm" variant="outline" disabled={ocupado} onClick={p.onAtualizar} data-testid="nota-produtos-atualizar">
            {p.atualizando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            {p.atualizando ? t("nfse.os.atualizando") : t("nfse.os.produtos.atualizarStatus")}
          </Button>
        )}
        {arquivosParaBaixar(nota, p.copias).map((tipo) => (
          <Button key={tipo} type="button" size="sm" variant="outline" disabled={!!p.baixando} onClick={() => p.onBaixar?.(tipo)} data-testid={`nota-produtos-${tipo}`}>
            {p.baixando === tipo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            {t(tipo === "pdf" ? "nfse.os.baixarPdf" : tipo === "xml" ? "nfse.os.baixarXml" : "nfse.os.copia.baixarXmlCancelamento")}
          </Button>
        ))}
        {podeCancelar && p.onCancelar && (
          <Button type="button" size="sm" variant="outline" className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400"
            disabled={ocupado} onClick={p.onCancelar} data-testid="nota-produtos-cancelar">
            {p.cancelando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Ban className="mr-2 h-4 w-4" />}
            {p.cancelando ? t("nfse.os.cancelamento.cancelando") : t("nfse.os.produtos.cancelamento.titulo", { modelo: nomeDe(nota?.tipo) })}
          </Button>
        )}
      </div>

      {p.onGuardarCopia && (nota?.status === "autorizada" || nota?.status === "cancelada") && (
        <CopiaNotaFiscal
          pendente={copiaPendente(nota, p.copias)}
          guardando={p.atualizando === true}
          desabilitado={ocupado}
          onGuardar={p.onGuardarCopia}
        />
      )}

      {real && (
        <DialogNotaRealProdutos
          aberto={p.confirmando === true}
          onAberto={(aberto) => p.onConfirmando?.(aberto)}
          origem={p.origem}
          modelo={modeloNome}
          valor={s?.valor ?? null}
          resumo={p.resumoReal ?? null}
          carregandoResumo={p.carregandoResumo}
          entende={p.entendeNotaReal === true}
          onEntende={(v) => p.onEntendeNotaReal?.(v)}
          bloqueado={bloqueado}
          onConfirmar={() => p.onEmitir?.()}
        />
      )}
    </div>
  );
}
