import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileArchive } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { type ArquivoZip, type ForaDoZip, LIMITE_ARQUIVOS_ZIP, passaDoLimite, type PlanoZip } from "@/lib/fiscal/listaNotas";

interface Props {
  nomeZip: string;
  /** Plano do filtro atual. Com `comPdf` só a Saída muda. */
  planejar: (comPdf: boolean) => PlanoZip;
  permitePdf: boolean;
  onFechar: () => void;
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

/** "Baixar XMLs do período": o ZIP é montado aqui no navegador e nada é enviado. */
export function DialogZipNotas({ nomeZip, planejar, permitePdf, onFechar }: Props) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.zip" });
  const [comPdf, setComPdf] = useState(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null);
  const [fim, setFim] = useState<{ incluidos: number; fora: ForaDoZip[]; erro?: boolean } | null>(null);
  const cancelado = useRef(false);
  useEffect(() => {
    cancelado.current = false;
    return () => { cancelado.current = true; };
  }, []);

  const plano = planejar(comPdf);
  const acimaDoLimite = passaDoLimite(plano);
  const gerando = progresso !== null && fim === null;

  const gerar = async () => {
    setProgresso({ feitos: 0, total: plano.arquivos.length });
    try {
      const { gerarZipNotas } = await import("@/lib/fiscal/gerarZipNotas");
      const r = await gerarZipNotas(plano.arquivos, {
        baixar: baixarDoBucket,
        onProgresso: (feitos, total) => !cancelado.current && setProgresso({ feitos, total }),
        cancelado: () => cancelado.current,
      });
      if (r.cancelado) return;
      if (r.zip) salvarNoAparelho(r.zip, nomeZip);
      setFim({ incluidos: r.incluidos, fora: [...plano.fora, ...r.falhas] });
    } catch {
      if (!cancelado.current) setFim({ incluidos: 0, fora: plano.fora, erro: true });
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
          <DialogTitle>{t("titulo")}</DialogTitle>
          <DialogDescription className="break-all">{nomeZip}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
          {fim ? (
            <>
              {fim.incluidos > 0
                ? <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />{t("pronto", { count: fim.incluidos })}</p>
                : <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{fim.erro ? t("erro") : t("nenhum")}</p>}
              <ListaFora fora={fim.fora} />
            </>
          ) : gerando ? (
            <div className="space-y-2" aria-live="polite">
              <Progress value={(progresso.feitos / Math.max(1, progresso.total)) * 100} aria-label={t("titulo")} />
              <p className="tabular-nums text-muted-foreground" data-testid="notas-zip-progresso">{t("progresso", progresso)}</p>
            </div>
          ) : (
            <>
              <p>{permitePdf ? t("explicacaoSaida") : t("explicacaoEntrada")}</p>
              {permitePdf && (
                <div className="flex min-h-[44px] items-center gap-2">
                  <Checkbox id="notas-zip-pdf" checked={comPdf} onCheckedChange={(v) => setComPdf(v === true)} />
                  <Label htmlFor="notas-zip-pdf">{t("incluirPdf")}</Label>
                </div>
              )}
              <p className="font-medium" data-testid="notas-zip-quantidade">{t("arquivos", { count: plano.arquivos.length })}</p>
              {acimaDoLimite && (
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400" data-testid="notas-zip-limite">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("limite", { limite: LIMITE_ARQUIVOS_ZIP })}
                </p>
              )}
              <ListaFora fora={plano.fora} />
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {fim
            ? <Button type="button" className="h-11" onClick={fechar}>{t("fechar")}</Button>
            : (
              <>
                <Button type="button" variant="outline" className="h-11" onClick={fechar} data-testid="notas-zip-cancelar">{t("cancelar")}</Button>
                <Button type="button" className="h-11" disabled={gerando || acimaDoLimite || plano.arquivos.length === 0} onClick={() => void gerar()} data-testid="notas-zip-gerar">
                  <FileArchive className="mr-2 h-4 w-4" />{t("gerar")}
                </Button>
              </>
            )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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
