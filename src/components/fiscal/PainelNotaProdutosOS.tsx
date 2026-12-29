import { useTranslation } from "react-i18next";
import { AlertTriangle, CircleAlert, Download, FilePen, FileText, FlaskConical, Loader2, RefreshCw, RotateCcw, ShoppingBag } from "lucide-react";
import { CopiaNotaFiscal } from "@/components/fiscal/CopiaNotaFiscal";
import { COR_STATUS } from "@/components/fiscal/PainelNfseOS";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { acoesNfse, type AmbienteNfse } from "@/lib/fiscal/nfse";
import type { NotaProdutosOS } from "@/hooks/useNotaProdutosEmissao";
import type { ItemNotaProdutosOS, SituacaoNotaProdutos } from "@/lib/fiscal/notaProdutosOS";
import { arquivosParaBaixar, copiaPendente, type CopiaNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import { textoAliquota } from "@/lib/fiscal/perfilFiscalLoja";
import { formatCurrency } from "@/lib/formatters";

export interface PainelNotaProdutosOSProps {
  /** null enquanto carrega ou com erro. */
  situacao: SituacaoNotaProdutos | null;
  carregando: boolean;
  erroCarregar: boolean;
  /** 5B: abre "Informar dados fiscais" de um item avulso pendente. Ausente = sem botão. */
  onInformarDadosFiscais?: (item: ItemNotaProdutosOS) => void;
  /** Fase 6: abre "Informar ICMS-ST" de um item com perfil 201/202. Ausente = sem botão. */
  onInformarSt?: (item: ItemNotaProdutosOS) => void;
  /** 5C: só "homologacao" habilita o Emitir. Ausente = desabilitado, como em produção. */
  ambiente?: AmbienteNfse;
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
}

/**
 * Aba "Venda de produtos" da OS: valor, itens e "O que falta". Parte visual, sem
 * banco. 5B: item avulso pendente ganha "Informar dados fiscais". 5C: Emitir só em
 * homologação e sem pendência, com o aviso de nota de teste; em produção fica
 * desabilitado com a explicação. Sem cancelamento nesta fase.
 */
export function PainelNotaProdutosOS(p: PainelNotaProdutosOSProps) {
  const { situacao, carregando, erroCarregar, onInformarDadosFiscais } = p;
  const { t } = useTranslation("configuracoes");
  const s = situacao;
  const nota = p.nota ?? null;
  const acoes = acoesNfse(nota);
  const podeEmitir = acoes.emitir || acoes.tentarDeNovo;
  const teste = p.ambiente === "homologacao";
  const ocupado = p.emitindo === true || p.atualizando === true;
  const bloqueado = !teste || ocupado || carregando || p.carregandoNota === true || p.erroNota === true || !s || s.pendencias.length > 0 || !p.onEmitir;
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

      {/* Nesta fase toda nota de produtos é de teste, mesmo que a loja já tenha ido para produção. */}
      {(teste || nota) && (
        <p
          className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm font-semibold text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="nota-produtos-aviso-teste"
        >
          <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("nfse.os.produtos.avisoTeste")}
        </p>
      )}
      {p.erroNota && <p className="text-xs text-destructive">{t("nfse.os.erroCarregar")}</p>}
      {nota?.motivo_erro && <p className="break-words text-sm text-muted-foreground" data-testid="nota-produtos-motivo">{nota.motivo_erro}</p>}

      {erroCarregar && <p className="text-xs text-destructive">{t("nfse.os.produtos.erroCarregar")}</p>}

      {s && (
        <>
          <p className="text-sm text-muted-foreground">
            {s.modelo === "nfe" ? t("nfse.os.produtos.explicacaoNfe") : t("nfse.os.produtos.explicacaoNfce")}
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
                  <li key={item.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <span className="min-w-0 break-words">
                      {item.nome}
                      <span className="block text-xs text-muted-foreground">
                        {t("nfse.os.produtos.quantidade", { n: item.quantidade })}
                        {item.origem === "peca_separada" && ` · ${t("nfse.os.produtos.pecaSeparada")}`}
                      </span>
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
                <ul className="space-y-2" data-testid="nota-produtos-pendencias">
                  {s.pendencias.map((p) => (
                    <li
                      key={p.codigo}
                      className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                      data-codigo={p.codigo}
                    >
                      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words">
                        <span className="block font-medium">{t(`nfse.os.produtos.pendencias.${p.codigo}.motivo`)}</span>
                        {p.itens && p.itens.length > 0 && !p.faltas && <span className="block">{p.itens.join(", ")}</span>}
                        {p.faltas && p.itens?.map((nome, i) => (
                          <span key={nome} className="block" data-testid="nota-produtos-perfil-falta">
                            {nome}{p.faltas![i].length > 0 && `: ${p.faltas![i].map((f) => t(`perfisFiscais.faltas.${f}`)).join(", ")}`}
                          </span>
                        ))}
                        <span className="block">{t(`nfse.os.produtos.pendencias.${p.codigo}.acao`, { modelo: modeloNome })}</span>
                      </span>
                    </li>
                  ))}
                </ul>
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

      {!teste && podeEmitir && (
        <p className="text-sm text-muted-foreground" data-testid="nota-produtos-producao">{t("nfse.os.produtos.producaoIndisponivel")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {podeEmitir && (
          <Button type="button" size="sm" disabled={bloqueado} onClick={p.onEmitir} data-testid="nota-produtos-emitir">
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
        {acoes.atualizar && (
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
      </div>

      {p.onGuardarCopia && (nota?.status === "autorizada" || nota?.status === "cancelada") && (
        <CopiaNotaFiscal
          pendente={copiaPendente(nota, p.copias)}
          guardando={p.atualizando === true}
          desabilitado={ocupado}
          onGuardar={p.onGuardarCopia}
        />
      )}
    </div>
  );
}
