import { type ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FileArchive, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { type ArquivoZip, type ForaDoZip, LIMITE_ARQUIVOS_ZIP, passaDoLimite } from "@/lib/fiscal/listaNotas";
import { algumPassaDoLimite, type PacoteZip } from "@/lib/fiscal/selecaoNotas";

interface Props {
  /** Um ZIP; dois quando a seleção mistura notas reais e de teste. Com `comPdf` só a Saída muda. */
  planejar: (comPdf: boolean) => PacoteZip[];
  permitePdf: boolean;
  /** Quantas notas a pessoa marcou. Sem isto, é o ZIP do período. */
  selecionadas?: number;
  onFechar: () => void;
}

interface PacotePronto {
  nome: string;
  teste?: boolean;
  bytes: Uint8Array | null;
  incluidos: number;
  fora: ForaDoZip[];
}

/** Lê do bucket privado com a sessão da pessoa (RLS do storage): nem chega a existir um link. */
async function baixarDoBucket({ bucket, caminho }: ArquivoZip): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(bucket).download(caminho);
  if (error || !data) throw error ?? new Error("sem arquivo");
  return new Uint8Array(await data.arrayBuffer());
}

function salvarNoAparelho(bytes: Uint8Array, nome: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // O celular pode demorar a começar a salvar.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** "Baixar XMLs do período" e "Exportar XML" da seleção: o ZIP é montado aqui no navegador e nada é enviado. */
export function DialogZipNotas({ planejar, permitePdf, selecionadas, onFechar }: Props) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.zip" });
  const [comPdf, setComPdf] = useState(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const [fim, setFim] = useState<{ prontos: PacotePronto[]; erro?: boolean } | null>(null);
  const cancelado = useRef(false);
  useEffect(() => {
    cancelado.current = false;
    return () => { cancelado.current = true; };
  }, []);

  const pacotes = planejar(comPdf);
  const varios = pacotes.length > 1;
  const total = pacotes.reduce((soma, p) => soma + p.plano.arquivos.length, 0);
  const acimaDoLimite = algumPassaDoLimite(pacotes);
  const gerando = progresso !== null && fim === null;
  const titulo = selecionadas === undefined ? t("titulo") : t("selecao.titulo");

  const gerar = async () => {
    setProgresso({ feitos: 0, total });
    try {
      const { gerarZipNotas } = await import("@/lib/fiscal/gerarZipNotas");
      const prontos: PacotePronto[] = [];
      let anteriores = 0;
      for (const { nome, teste, plano } of pacotes) {
        const r = await gerarZipNotas(plano.arquivos, {
          baixar: baixarDoBucket,
          onProgresso: (feitos) => !cancelado.current && setProgresso({ feitos: anteriores + feitos, total }),
          cancelado: () => cancelado.current,
        });
        if (r.cancelado) return;
        prontos.push({ nome, teste, bytes: r.zip, incluidos: r.incluidos, fora: [...plano.fora, ...r.falhas] });
        anteriores += plano.arquivos.length;
      }
      // Só salva com todos prontos: cancelar ou falhar no meio não deixa metade no aparelho.
      for (const p of prontos) if (p.bytes) salvarNoAparelho(p.bytes, p.nome);
      setFim({ prontos });
    } catch {
      if (!cancelado.current) setFim({ prontos: pacotes.map((p) => ({ nome: p.nome, teste: p.teste, bytes: null, incluidos: 0, fora: p.plano.fora })), erro: true });
    }
  };

  const fechar = () => {
    cancelado.current = true;
    onFechar();
  };

  return (
    // Gerando: só o botão Cancelar fecha (um toque fora não pode jogar o trabalho fora).
    <Dialog open onOpenChange={(aberto) => !aberto && !gerando && fechar()}>
      <DialogContent className="flex flex-col sm:max-h-[90vh] sm:max-w-md" data-testid="notas-zip" data-fase={fim ? "fim" : gerando ? "gerando" : "inicio"}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{titulo}</DialogTitle>
          <DialogDescription className={varios ? undefined : "break-all"}>{varios ? t("selecao.separados") : pacotes[0]?.nome}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
          {fim ? (
            fim.erro
              ? <><Falha texto={t("erro")} />{fim.prontos.map((p) => <ListaFora key={p.nome} fora={p.fora} />)}</>
              : (
                <>
                  {fim.prontos.map((p) => (
                    <Pacote key={p.nome} nome={p.nome} teste={p.teste} varios={varios}>
                      {p.incluidos > 0
                        ? <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />{t("pronto", { count: p.incluidos })}</p>
                        : <Falha texto={t("nenhum")} />}
                      <ListaFora fora={p.fora} />
                      {/* O navegador pode segurar o segundo arquivo: aqui ele sai com um toque próprio. */}
                      {varios && p.bytes && (
                        <Button type="button" variant="outline" className="h-11" onClick={() => salvarNoAparelho(p.bytes!, p.nome)} data-testid="notas-zip-salvar-de-novo">
                          <Download className="mr-2 h-4 w-4" />{t("selecao.baixarDeNovo")}
                        </Button>
                      )}
                    </Pacote>
                  ))}
                  {varios && <p className="text-muted-foreground">{t("selecao.segundoArquivo")}</p>}
                </>
              )
          ) : gerando ? (
            <div className="space-y-2" aria-live="polite">
              <Progress value={(progresso.feitos / Math.max(1, progresso.total)) * 100} aria-label={titulo} />
              <p className="tabular-nums text-muted-foreground" data-testid="notas-zip-progresso">{t("progresso", progresso)}</p>
            </div>
          ) : (
            <>
              <p>{selecionadas !== undefined ? t("selecao.explicacao", { count: selecionadas }) : permitePdf ? t("explicacaoSaida") : t("explicacaoEntrada")}</p>
              {varios && (
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400" data-testid="notas-zip-separados">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("selecao.avisoSeparados")}
                </p>
              )}
              {permitePdf && (
                <div className="flex min-h-[44px] items-center gap-2">
                  <Checkbox id="notas-zip-pdf" checked={comPdf} onCheckedChange={(v) => setComPdf(v === true)} />
                  <Label htmlFor="notas-zip-pdf">{t("incluirPdf")}</Label>
                </div>
              )}
              {pacotes.map((p) => (
                <Pacote key={p.nome} nome={p.nome} teste={p.teste} varios={varios}>
                  <p className="font-medium" data-testid="notas-zip-quantidade">{t("arquivos", { count: p.plano.arquivos.length })}</p>
                  {passaDoLimite(p.plano) && (
                    <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400" data-testid="notas-zip-limite">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{selecionadas === undefined ? t("limite", { limite: LIMITE_ARQUIVOS_ZIP }) : t("selecao.limite", { limite: LIMITE_ARQUIVOS_ZIP })}
                    </p>
                  )}
                  <ListaFora fora={p.plano.fora} />
                </Pacote>
              ))}
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {fim
            ? <Button type="button" className="h-11" onClick={fechar}>{t("fechar")}</Button>
            : (
              <>
                <Button type="button" variant="outline" className="h-11" onClick={fechar} data-testid="notas-zip-cancelar">{t("cancelar")}</Button>
                <Button type="button" className="h-11" disabled={gerando || acimaDoLimite || total === 0} onClick={() => void gerar()} data-testid="notas-zip-gerar">
                  {gerando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileArchive className="mr-2 h-4 w-4" />}
                  {gerando ? t("gerando") : varios ? t("selecao.gerarVarios", { quantidade: pacotes.length }) : t("gerar")}
                </Button>
              </>
            )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Com um ZIP só, o conteúdo direto; com dois, um quadro para cada um. */
function Pacote({ nome, teste, varios, children }: { nome: string; teste?: boolean; varios: boolean; children: ReactNode }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.saida" });
  if (!varios) return <>{children}</>;
  return (
    <section className="space-y-2 rounded-xl border p-3" data-testid="notas-zip-pacote" data-teste={teste === true}>
      <p className="font-semibold">{teste ? t("teste") : t("reais")}</p>
      <p className="break-all text-xs text-muted-foreground">{nome}</p>
      {children}
    </section>
  );
}

const Falha = ({ texto }: { texto: string }) => (
  <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{texto}</p>
);

function ListaFora({ fora }: { fora: ForaDoZip[] }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.zip" });
  if (fora.length === 0) return null;
  return (
    <div className="rounded-lg border border-amber-500/50 p-3" data-testid="notas-zip-fora">
      <p className="font-medium">{t("fora", { count: fora.length })}</p>
      <ul className="mt-1 max-h-44 space-y-1 overflow-y-auto text-xs">
        {fora.map((f) => <li key={f.nome} className="break-all"><span className="font-mono">{f.nome}</span>: {t(`motivos.${f.motivo}`)}</li>)}
      </ul>
    </div>
  );
}
