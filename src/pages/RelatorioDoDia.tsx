import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, ClipboardCheck, FileDown, Info, Loader2, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AppLayout } from "@/components/layout/AppLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFormatadores } from "@/hooks/useFormatadores";
import { useRelatorioDoDia } from "@/hooks/useRelatorioDoDia";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { formatarDataHoraDaConta, noFusoDaConta } from "@/lib/horaBrasilia/formatoBrasilia";
import { formatarData, formatarHora } from "@/lib/i18n/formatadores";
import { abrirDestinoImpressaoRecibo, caminhoImpressaoRecibo } from "@/lib/impressao/destinoImpressaoRecibo";
import { colunasDaLista, montarDocumento, type DocumentoRelatorio, type Secao } from "@/lib/relatorioDoDia/documento";
import { documentoImpressao } from "@/lib/relatorioDoDia/impressao";
import { deslocarDia, diaValido } from "@/lib/relatorioDoDia/regras";
import { cn } from "@/lib/utils";

export default function RelatorioDoDia() {
  const { t, i18n } = useTranslation("relatorioDoDia");
  const fmt = useFormatadores();
  const hoje = dataBrasiliaISO();
  const ontem = deslocarDia(hoje, -1);
  // O dia fica no endereço (?dia=): atualizar a página não volta para hoje.
  const [parametros, setParametros] = useSearchParams();
  const pedido = parametros.get("dia");
  const dia = diaValido(pedido, hoje) ? pedido : hoje;
  const irPara = (novo: string) => {
    if (!diaValido(novo, hoje)) return;
    setParametros((atuais) => {
      const proximos = new URLSearchParams(atuais);
      if (novo === hoje) proximos.delete("dia");
      else proximos.set("dia", novo);
      return proximos;
    }, { replace: true });
  };

  const { data, isError, isFetching, refetch } = useRelatorioDoDia(dia);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  const doc = useMemo(
    () => data && montarDocumento(data, (chave, valores) => t(chave as never, valores as never) as unknown as string, {
      moeda: fmt.moeda,
      data: (d) => formatarData(d, fmt.ctx),
      hora: (v) => formatarHora(v, noFusoDaConta(fmt.ctx)),
      dataHora: (v) => formatarDataHoraDaConta(v, fmt.ctx),
    }),
    [data, t, fmt],
  );
  const pronto = !!doc && !isFetching && !isError;

  const baixarPdf = async () => {
    if (!doc) return;
    setGerandoPdf(true);
    try {
      const { criarPDFRelatorioDoDia } = await import("@/lib/relatorioDoDia/pdf");
      criarPDFRelatorioDoDia(doc, (pagina, total) => t("cabecalho.pagina", { pagina, total })).save(`relatorio-do-dia-${dia}.pdf`);
    } catch (erro) {
      console.error("[relatorio do dia] PDF:", erro);
      toast.error(t("erroPdf"));
    } finally {
      setGerandoPdf(false);
    }
  };

  // Mesmo caminho do recibo do PDV: janela, ou a camada do app no iPhone instalado.
  const imprimir = () => {
    if (!doc) return;
    const caminho = caminhoImpressaoRecibo("pdv");
    const destino = caminho === "janela" || caminho === "camada-ios"
      ? abrirDestinoImpressaoRecibo(caminho, { titulo: `${doc.titulo} ${dia}`, formato: "a4" })
      : null;
    if (!destino) {
      toast.error(t("erroImprimir"));
      return;
    }
    destino.document.write(documentoImpressao(doc, i18n.language));
    destino.document.close();
  };

  return (
    <AppLayout>
      <main className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white">
              <ClipboardCheck className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold leading-tight sm:text-3xl">{t("titulo")}</h1>
              <p className="text-sm text-muted-foreground">{t("subtitulo")}</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="grid grid-cols-2 gap-2 sm:flex">
              {([[hoje, "hoje"], [ontem, "ontem"]] as const).map(([valor, chave]) => (
                <Button key={chave} type="button" variant={dia === valor ? "default" : "outline"} aria-pressed={dia === valor} className="h-11 sm:px-6" onClick={() => irPara(valor)}>
                  {t(chave)}
                </Button>
              ))}
              <Input type="date" aria-label={t("escolherDia")} title={t("escolherDia")} value={dia} max={hoje} onChange={(e) => irPara(e.target.value)} className="col-span-2 h-11 sm:w-44" />
            </div>
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:flex">
              <Button type="button" className="h-11 px-3 sm:px-4" disabled={!pronto} onClick={imprimir}>
                <Printer className="mr-2 h-4 w-4" aria-hidden />{t("imprimir")}
              </Button>
              <Button type="button" variant="outline" className="h-11 px-3 sm:px-4" disabled={!pronto || gerandoPdf} onClick={baixarPdf}>
                {gerandoPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <FileDown className="mr-2 h-4 w-4" aria-hidden />}{t("baixarPdf")}
              </Button>
              <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label={t("atualizar")} title={t("atualizar")} disabled={isFetching} onClick={() => void refetch()}>
                <RefreshCw className={cn("h-4 w-4", isFetching && "animate-spin")} aria-hidden />
              </Button>
            </div>
          </div>

          {isError && !isFetching ? (
            <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/40 p-5">
              <p>{t("erro")}</p>
              <Button type="button" variant="outline" className="h-11" onClick={() => void refetch()}>{t("tentarDeNovo")}</Button>
            </div>
          ) : doc && !isError ? (
            <Relatorio doc={doc} />
          ) : (
            <p role="status" className="flex items-center gap-2 py-12 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />{t("carregando")}
            </p>
          )}
        </div>
      </main>
    </AppLayout>
  );
}

function Relatorio({ doc }: { doc: DocumentoRelatorio }) {
  return (
    <article data-testid="relatorio-do-dia" className="space-y-5">
      <div className="text-sm">
        <p className="text-base font-semibold">{[doc.loja, doc.dia].filter(Boolean).join(" · ")}</p>
        <p className="text-muted-foreground">{doc.gerado}</p>
      </div>

      <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
        {doc.cartoes.map((c) => (
          <div key={c.id} data-testid={`total-${c.id}`} className={cn("rounded-2xl border bg-card p-4", c.id === "total" && "border-emerald-600/40 bg-emerald-500/10")}>
            <dt className="text-sm text-muted-foreground">{c.rotulo}</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums">{c.valor}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">{c.ajuda}</dd>
          </div>
        ))}
      </dl>

      <Bloco titulo={doc.conferir.titulo} id="conferir">
        {doc.conferir.itens.length === 0 ? (
          <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />{doc.conferir.vazio}</p>
        ) : (
          <ul className="space-y-2.5">
            {doc.conferir.itens.map((i, n) => (
              <li key={`${i.codigo}-${n}`} data-codigo={i.codigo} className="flex items-start gap-2 text-sm">
                {i.nivel === "atencao"
                  ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                  : <Info className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                <span className="min-w-0 break-words">{i.texto}</span>
              </li>
            ))}
          </ul>
        )}
      </Bloco>

      {doc.secoes.map((s) => <Bloco key={s.id} titulo={s.titulo} id={s.id}><ConteudoSecao secao={s} doc={doc} /></Bloco>)}
      <p className="text-xs text-muted-foreground">{doc.rodapeQuem}</p>
    </article>
  );
}

function Bloco({ titulo, id, children }: { titulo: string; id: string; children: React.ReactNode }) {
  return (
    <section data-testid={`secao-${id}`} className="rounded-2xl border bg-card p-4 sm:p-5">
      <h2 className="mb-3 text-lg font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

const Par = ({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) => (
  <div className={cn("flex items-baseline justify-between gap-4 py-1.5", forte && "border-t text-base font-bold")}>
    <dt>{rotulo}</dt>
    <dd className="shrink-0 tabular-nums">{valor}</dd>
  </div>
);

function ConteudoSecao({ secao: s, doc }: { secao: Secao; doc: DocumentoRelatorio }) {
  if (s.tipo === "quadro") {
    return (
      <table className="w-full text-xs tabular-nums sm:text-sm">
        <thead>
          <tr className="border-b text-muted-foreground">
            {s.colunas.map((c, i) => <th key={c} scope="col" className={cn("py-2 font-medium", i ? "pl-2 text-right" : "text-left")}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {[...s.linhas, s.total].map((l, n) => (
            <tr key={l[0]} className={cn("border-b last:border-0", n === s.linhas.length && "font-bold")}>
              {l.map((c, i) => <td key={i} className={cn("py-2", i ? "whitespace-nowrap pl-2 text-right" : "text-left")}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (s.tipo === "caixa") {
    if (!s.caixas.length) return <p className="text-sm text-muted-foreground">{s.vazio}</p>;
    return (
      <div className="space-y-6">
        {s.caixas.map((c, n) => (
          <div key={n} className="text-sm">
            <p className="mb-1 text-muted-foreground">{c.titulo}</p>
            <dl>
              {c.linhas.map((l) => <Par key={l.rotulo} {...l} />)}
              <Par {...c.esperado} forte />
              {c.fechamento.map((l) => <Par key={l.rotulo} {...l} />)}
            </dl>
            {c.notas.map((nota) => <p key={nota} className="mt-1 text-xs text-muted-foreground">{nota}</p>)}
          </div>
        ))}
      </div>
    );
  }
  if (!s.linhas.length) return <p className="text-sm text-muted-foreground">{s.vazio}</p>;
  const colunas = colunasDaLista(s.linhas);
  return (
    <>
      {/* Celular: uma linha por lançamento, com o detalhe embaixo. */}
      <ul className="divide-y text-sm sm:hidden">
        {s.linhas.map((l, n) => (
          <li key={n} className="py-2.5">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words font-medium">{l.descricao}</span>
              <span className="shrink-0 font-semibold tabular-nums">{l.valor}</span>
            </div>
            <p className="mt-0.5 break-words text-xs text-muted-foreground">{[l.hora, l.forma, l.quem].filter(Boolean).join(" · ")}</p>
          </li>
        ))}
        <li className="flex justify-between py-2.5 font-bold"><span>{doc.colunas.total}</span><span className="tabular-nums">{s.total}</span></li>
      </ul>
      <table className="hidden w-full text-sm sm:table">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            {colunas.map((c) => <th key={c} scope="col" className={cn("py-2 pr-3 font-medium", c === "valor" && "pr-0 text-right")}>{doc.colunas[c]}</th>)}
          </tr>
        </thead>
        <tbody>
          {s.linhas.map((l, n) => (
            <tr key={n} className="border-b align-top">
              {colunas.map((c) => <td key={c} className={cn("py-2 pr-3", c === "valor" ? "whitespace-nowrap pr-0 text-right font-medium tabular-nums" : c !== "hora" && "break-words")}>{l[c]}</td>)}
            </tr>
          ))}
          <tr className="font-bold">
            <td colSpan={colunas.length - 1} className="py-2">{doc.colunas.total}</td>
            <td className="py-2 text-right tabular-nums">{s.total}</td>
          </tr>
        </tbody>
      </table>
      {s.nota && <p className="mt-2 text-xs text-muted-foreground">{s.nota}</p>}
    </>
  );
}
