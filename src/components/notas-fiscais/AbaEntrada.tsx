import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowLeft, Copy, Download, FileArchive, FileUp, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { DialogZipNotas } from "@/components/notas-fiscais/DialogZipNotas";
import { EstadosLista, PaginacaoNotas } from "@/components/notas-fiscais/EstadosLista";
import { FiltrosNotas } from "@/components/notas-fiscais/FiltrosNotas";
import { useFormatadores } from "@/hooks/useFormatadores";
import { urlAssinadaNota } from "@/hooks/useNfse";
import { useNotasEntrada } from "@/hooks/useNotasEntrada";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import {
  BUCKET_XML_COMPRA, diasDoPeriodo, filtrarEntrada, type FiltroEntrada, nomeDoZip, type NotaEntrada, paginar, type PeriodoNotas,
  planejarZipEntrada, totaisEntrada,
} from "@/lib/fiscal/listaNotas";
import { cn } from "@/lib/utils";

const ImportarXmlCompra = lazy(() => import("@/pages/ImportarXmlCompra"));

const documento = (d: string) =>
  d.length === 14
    ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
    : d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

/** Notas de compra importadas por XML. A importação é a de sempre (LeitorXmlCompra), aberta aqui dentro. */
export function AbaEntrada({ importando, onImportando }: { importando: boolean; onImportando: (v: boolean) => void }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais" });
  if (!importando) return <ListaEntrada onImportar={() => onImportando(true)} />;
  return (
    <div className="space-y-4" data-testid="entrada-importar">
      <Button type="button" variant="ghost" className="-ml-3 h-11" onClick={() => onImportando(false)} data-testid="entrada-voltar">
        <ArrowLeft className="mr-2 h-4 w-4" />{t("entrada.voltar")}
      </Button>
      <h2 className="text-lg font-bold">{t("entrada.importar")}</h2>
      <Suspense fallback={<Loader2 className="mx-auto my-10 h-8 w-8 animate-spin text-primary" aria-hidden="true" />}>
        <ImportarXmlCompra />
      </Suspense>
    </div>
  );
}

function ListaEntrada({ onImportar }: { onImportar: () => void }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais" });
  const fmt = useFormatadores();
  const [periodo, setPeriodo] = useState<PeriodoNotas>({ tipo: "este_mes", inicio: "", fim: "" });
  const [filtro, setFiltro] = useState<FiltroEntrada>({ status: "todos", busca: "" });
  const [pagina, setPagina] = useState(1);
  const [zipAberto, setZipAberto] = useState(false);
  const [baixando, setBaixando] = useState<string | null>(null);

  const dias = diasDoPeriodo(periodo);
  const consulta = useNotasEntrada(dias, true);
  const notas = useMemo(() => consulta.data ?? [], [consulta.data]);
  const filtradas = useMemo(() => filtrarEntrada(notas, filtro), [notas, filtro]);
  const total = totaisEntrada(filtradas);
  const visiveis = paginar(filtradas, pagina);

  const mudar = (parte: Partial<FiltroEntrada>) => {
    setFiltro((f) => ({ ...f, ...parte }));
    setPagina(1);
  };

  const baixar = async (n: NotaEntrada) => {
    if (!n.xml_path) return;
    setBaixando(n.id);
    try {
      window.open(await urlAssinadaNota(BUCKET_XML_COMPRA, n.xml_path, `${n.chave_acesso}.xml`), "_blank", "noopener");
    } catch {
      toast.error(t("erroDownload"));
    } finally {
      setBaixando(null);
    }
  };
  const copiar = async (chave: string) => {
    try {
      await navigator.clipboard.writeText(chave);
      toast.success(t("entrada.chaveCopiada"));
    } catch {
      toast.error(t("entrada.erroCopiar"));
    }
  };

  // O dia é o de Brasília, o mesmo do filtro de período.
  const emissao = (n: NotaEntrada) => fmt.data(dataBrasiliaISO(new Date(n.data_emissao)));
  const fornecedor = (n: NotaEntrada) => (
    <div className="min-w-0">
      <p className="break-words font-semibold">{n.emitente_nome}</p>
      <p className="text-xs text-muted-foreground">{documento(n.emitente_cnpj)}</p>
    </div>
  );
  const status = (n: NotaEntrada) => (
    <Badge
      variant="outline"
      data-status={n.status}
      className={cn("whitespace-nowrap", n.status === "concluida" ? "border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400" : "bg-muted text-muted-foreground")}
    >
      {t(`status.${n.status}`)}
    </Badge>
  );
  const chave = (n: NotaEntrada) => (
    <div className="flex items-center gap-1">
      <span className="break-all font-mono text-[11px] leading-tight text-muted-foreground">{n.chave_acesso}</span>
      <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 xl:h-8 xl:w-8" onClick={() => void copiar(n.chave_acesso)} aria-label={t("entrada.copiarChave")} title={t("entrada.copiarChave")} data-testid="nota-copiar-chave">
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
  const arquivo = (n: NotaEntrada) =>
    n.xml_path
      ? (
        <Button type="button" size="sm" variant="outline" className="h-10 px-3 xl:h-9" disabled={baixando !== null} onClick={() => void baixar(n)} data-testid="nota-baixar-xml">
          {baixando === n.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}{t("arquivos.xml")}
        </Button>
      )
      : <span className="text-xs text-muted-foreground" data-testid="nota-sem-xml">{t("entrada.semXml")}</span>;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{t("entrada.descricao")}</p>
        <Button type="button" className="h-11 shrink-0" onClick={onImportar} data-testid="entrada-abrir-importacao">
          <FileUp className="mr-2 h-4 w-4" />{t("entrada.botaoImportar")}
        </Button>
      </div>

      <FiltrosNotas
        periodo={periodo}
        onPeriodo={(p) => { setPeriodo(p); setPagina(1); }}
        selecoes={[{
          id: "status", rotulo: t("filtros.status"), valor: filtro.status, onMudar: (v) => mudar({ status: v as FiltroEntrada["status"] }),
          opcoes: [{ valor: "todos", rotulo: t("filtros.todos") }, ...(["concluida", "cancelada"] as const).map((x) => ({ valor: x, rotulo: t(`status.${x}`) }))],
        }]}
        busca={filtro.busca}
        onBusca={(busca) => mudar({ busca })}
        dicaBusca={t("entrada.busca")}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm" data-testid="notas-totais">
          <strong>{t("totais.concluidas", { count: total.quantidade })}</strong>
          <span className="text-muted-foreground"> · {t("totais.valor")}: </span>
          <strong><ValorMonetario valor={total.centavos / 100} /></strong>
        </p>
        <Button type="button" variant="outline" className="h-11" disabled={total.quantidade === 0} onClick={() => setZipAberto(true)} data-testid="notas-abrir-zip">
          <FileArchive className="mr-2 h-4 w-4" />{t("zip.botao")}
        </Button>
      </div>

      <EstadosLista
        carregando={consulta.isLoading} erro={consulta.isError} onTentar={() => void consulta.refetch()} periodoInvalido={!dias}
        noPeriodo={notas.length} filtradas={filtradas.length} dicaVazio={t("entrada.dicaVazio")}
      >
        <div className="hidden rounded-2xl border bg-card xl:block">
          <Table className="min-w-0">
            <TableHeader>
              <TableRow>
                <TableHead>{t("colunas.fornecedor")}</TableHead>
                <TableHead>{t("colunas.nota")}</TableHead>
                <TableHead>{t("colunas.emissao")}</TableHead>
                <TableHead className="text-right">{t("colunas.valor")}</TableHead>
                <TableHead>{t("colunas.status")}</TableHead>
                <TableHead>{t("colunas.chave")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visiveis.itens.map((n) => (
                <TableRow key={n.id} data-testid="nota-entrada" data-nota={n.id}>
                  <TableCell className="min-w-[150px]">{fornecedor(n)}</TableCell>
                  <TableCell className="whitespace-nowrap"><Numero nota={n} /></TableCell>
                  <TableCell className="whitespace-nowrap">{emissao(n)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium"><ValorMonetario valor={n.valor_total_centavos / 100} /></TableCell>
                  <TableCell>{status(n)}</TableCell>
                  <TableCell className="min-w-[190px]">{chave(n)}{arquivo(n)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="space-y-3 xl:hidden">
          {visiveis.itens.map((n) => (
            <article key={n.id} className="space-y-2 rounded-2xl border bg-card p-4" data-testid="nota-entrada" data-nota={n.id}>
              <div className="flex items-start justify-between gap-2">{fornecedor(n)}{status(n)}</div>
              <div className="flex items-end justify-between gap-2 text-sm">
                <div><Numero nota={n} /><p className="text-muted-foreground">{emissao(n)}</p></div>
                <span className="whitespace-nowrap font-semibold"><ValorMonetario valor={n.valor_total_centavos / 100} /></span>
              </div>
              {chave(n)}
              {arquivo(n)}
            </article>
          ))}
        </div>
        <PaginacaoNotas pagina={visiveis.pagina} paginas={visiveis.paginas} onPagina={setPagina} />
      </EstadosLista>

      {zipAberto && dias && (
        <DialogZipNotas nomeZip={nomeDoZip("entrada", dias)} planejar={() => planejarZipEntrada(filtradas)} permitePdf={false} onFechar={() => setZipAberto(false)} />
      )}
    </div>
  );
}

function Numero({ nota }: { nota: NotaEntrada }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.lista" });
  return (
    <div>
      <p className="font-medium">{t("numero", { numero: nota.numero })}</p>
      <p className="text-xs text-muted-foreground">{t("serie", { serie: nota.serie })} · {t("itens", { count: nota.itens })}</p>
    </div>
  );
}
