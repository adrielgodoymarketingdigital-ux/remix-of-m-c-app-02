import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Archive, Building2, CheckCircle2, Download, FileArchive, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ValorMonetario } from "@/components/ui/valor-monetario";
import { DialogZipNotas } from "@/components/notas-fiscais/DialogZipNotas";
import { EstadosLista, PaginacaoNotas } from "@/components/notas-fiscais/EstadosLista";
import { FiltrosNotas } from "@/components/notas-fiscais/FiltrosNotas";
import { BarraSelecao, CaixaNota, CaixaPagina, FaixaFiltro, MotivoCaixa } from "@/components/notas-fiscais/SelecaoNotas";
import { useFormatadores } from "@/hooks/useFormatadores";
import { urlAssinadaNota } from "@/hooks/useNfse";
import { useGuardarCopia, useNaMatriz, useNotasSaida, useNumerosOS } from "@/hooks/useNotasSaida";
import type { SelecaoDaAba } from "@/hooks/useSelecaoNotas";
import { dataBrasiliaISO } from "@/lib/dataBrasilia";
import { arquivosParaBaixar, copiaPendente, nomeArquivoNota, origemArquivoNota, type TipoArquivoNota } from "@/lib/fiscal/copiaNota";
import {
  ambientesNoPeriodo, diasDoPeriodo, filtrarSaida, type FiltroSaida, NOME_TIPO, nomeDoZip, type NotaSaida, paginar, type PeriodoNotas,
  planejarZipSaida, STATUS_NOTA, type StatusNota, temArquivo, TIPOS_NOTA, totaisSaida,
} from "@/lib/fiscal/listaNotas";
import { bloqueioSaida, comDadosAtuais, marcar, type PacoteZip, planejarSelecaoSaida, situacaoSelecao } from "@/lib/fiscal/selecaoNotas";
import { cn } from "@/lib/utils";

const COR_STATUS: Record<StatusNota, string> = {
  autorizada: "border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400",
  processando: "border-blue-600/30 bg-blue-600/10 text-blue-700 dark:text-blue-400",
  cancelada: "border-border bg-muted text-muted-foreground",
  rejeitada: "border-red-600/30 bg-red-600/10 text-red-700 dark:text-red-400",
  erro: "border-red-600/30 bg-red-600/10 text-red-700 dark:text-red-400",
};

/** Notas que a loja emitiu. Só leitura e download: emitir, cancelar e reemitir ficam na OS e na venda. */
export function AbaSaida({ selecao, onSelecao }: SelecaoDaAba<NotaSaida>) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais" });
  const naMatriz = useNaMatriz();
  const [periodo, setPeriodo] = useState<PeriodoNotas>({ tipo: "este_mes", inicio: "", fim: "" });
  const [filtro, setFiltro] = useState<Omit<FiltroSaida, "teste">>({ tipo: "todos", status: "todos", busca: "" });
  const [verTeste, setVerTeste] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [zipAberto, setZipAberto] = useState(false);

  const dias = diasDoPeriodo(periodo);
  const consulta = useNotasSaida(dias, naMatriz);
  const notas = useMemo(() => consulta.data ?? [], [consulta.data]);
  const ambientes = ambientesNoPeriodo(notas);
  // Só há escolha quando o período tem as duas; as de teste nunca entram na soma nem no ZIP das reais.
  const teste = ambientes.teste && (verTeste || !ambientes.reais);
  const filtradas = useMemo(() => filtrarSaida(notas, { ...filtro, teste }), [notas, filtro, teste]);
  const total = totaisSaida(filtradas);
  const visiveis = paginar(filtradas, pagina);
  const numerosOS = useNumerosOS([...new Set(visiveis.itens.filter((n) => n.origem === "os").map((n) => n.origem_id))]);
  const { guardando, guardar } = useGuardarCopia();
  const [baixando, setBaixando] = useState<string | null>(null);
  const [pacotes, setPacotes] = useState<PacoteZip[] | null>(null);
  const situacao = situacaoSelecao(selecao, visiveis.itens, filtradas, bloqueioSaida);
  const selecionar = (lista: NotaSaida[], ligar: boolean) => onSelecao(marcar(selecao, lista, ligar, bloqueioSaida));
  const marcadasTeste = [...selecao.values()].filter((n) => n.ambiente !== "producao").length;

  const mudar = (parte: Partial<typeof filtro>) => {
    setFiltro((f) => ({ ...f, ...parte }));
    setPagina(1);
  };

  /** true = o arquivo foi aberto para baixar. */
  const baixar = async (nota: NotaSaida, tipo: TipoArquivoNota): Promise<boolean> => {
    const origem = origemArquivoNota(nota, nota.copias, tipo);
    if (!origem) return false;
    setBaixando(`${nota.id}-${tipo}`);
    try {
      window.open(await urlAssinadaNota(origem.bucket, origem.caminho, nomeArquivoNota(NOME_TIPO[nota.tipo], nota.numero, tipo)), "_blank", "noopener");
      return true;
    } catch {
      toast.error(t("erroDownload"));
      return false;
    } finally {
      setBaixando(null);
    }
  };

  const exportar = async () => {
    const exportacao = planejarSelecaoSaida(comDadosAtuais(selecao, notas), dataBrasiliaISO());
    if (exportacao.tipo === "zip") setPacotes(exportacao.pacotes);
    if (exportacao.tipo !== "xml") return;
    const { nota } = exportacao;
    if (await baixar(nota, "xml") && origemArquivoNota(nota, nota.copias, "xml_cancelamento")) toast.info(t("selecao.cancelamentoAParte"));
  };

  if (!naMatriz) {
    return (
      <div className="flex items-start gap-2 rounded-2xl border p-4 text-sm" data-testid="notas-saida-filial">
        <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{t("saida.filial")}
      </div>
    );
  }

  const partes = (nota: NotaSaida) => ({
    nota,
    numeroOS: numerosOS.get(nota.origem_id) ?? null,
    guardando: guardando === nota.id,
    ocupado: guardando !== null,
    baixando,
    onBaixar: (tipo: TipoArquivoNota) => void baixar(nota, tipo),
    onGuardar: () => void guardar(nota),
  });

  const caixa = (nota: NotaSaida) => ({
    nome: `${NOME_TIPO[nota.tipo]} ${nota.numero ?? t("lista.semNumero")}`,
    marcada: selecao.has(nota.id),
    motivo: bloqueioSaida(nota),
    onMudar: (v: boolean) => selecionar([nota], v),
  });

  return (
    <div className="space-y-4">
      <FiltrosNotas
        periodo={periodo}
        onPeriodo={(p) => { setPeriodo(p); setPagina(1); }}
        selecoes={[
          {
            id: "tipo", rotulo: t("filtros.tipo"), valor: filtro.tipo, onMudar: (v) => mudar({ tipo: v as FiltroSaida["tipo"] }),
            opcoes: [{ valor: "todos", rotulo: t("filtros.todos") }, ...TIPOS_NOTA.map((x) => ({ valor: x, rotulo: NOME_TIPO[x] }))],
          },
          {
            id: "status", rotulo: t("filtros.status"), valor: filtro.status, onMudar: (v) => mudar({ status: v as FiltroSaida["status"] }),
            opcoes: [{ valor: "todos", rotulo: t("filtros.todos") }, ...STATUS_NOTA.map((x) => ({ valor: x, rotulo: t(`status.${x}`) }))],
          },
        ]}
        busca={filtro.busca}
        onBusca={(busca) => mudar({ busca })}
        dicaBusca={t("saida.busca")}
      />

      {ambientes.reais && ambientes.teste && (
        <div role="group" aria-label={t("saida.ambiente")} className="flex gap-2" data-testid="notas-ambiente">
          {[false, true].map((v) => (
            <Button key={String(v)} type="button" size="sm" className="h-10" variant={teste === v ? "secondary" : "ghost"} aria-pressed={teste === v} onClick={() => { setVerTeste(v); setPagina(1); }}>
              {v ? t("saida.teste") : t("saida.reais")}
            </Button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm" data-testid="notas-totais">
          <strong>{t("totais.notas", { count: total.quantidade })}</strong>
          <span className="text-muted-foreground"> · {t("totais.autorizadas", { count: total.autorizadas })}: </span>
          <strong><ValorMonetario valor={total.centavos / 100} /></strong>
        </p>
        <Button type="button" variant="outline" className="h-11" disabled={!filtradas.some(temArquivo)} onClick={() => setZipAberto(true)} data-testid="notas-abrir-zip">
          <FileArchive className="mr-2 h-4 w-4" />{t("zip.botao")}
        </Button>
      </div>
      {teste && <p className="text-xs text-muted-foreground" data-testid="notas-aviso-teste">{t("saida.avisoTeste")}</p>}

      <EstadosLista
        carregando={consulta.isLoading} erro={consulta.isError} onTentar={() => void consulta.refetch()} periodoInvalido={!dias}
        noPeriodo={notas.length} filtradas={filtradas.length} dicaVazio={t("saida.dicaVazio")}
      >
        <FaixaFiltro situacao={situacao} onTodas={() => selecionar(filtradas, true)} />
        <div className="hidden rounded-2xl border bg-card xl:block">
          <Table className="min-w-0">
            <TableHeader>
              <TableRow>
                <TableHead className="w-11 p-0"><CaixaPagina situacao={situacao} onMudar={(v) => selecionar(visiveis.itens, v)} /></TableHead>
                <TableHead>{t("colunas.nota")}</TableHead>
                <TableHead>{t("colunas.emissao")}</TableHead>
                <TableHead>{t("colunas.origem")}</TableHead>
                <TableHead className="text-right">{t("colunas.valor")}</TableHead>
                <TableHead>{t("colunas.status")}</TableHead>
                <TableHead>{t("colunas.arquivos")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visiveis.itens.map((n) => (
                <TableRow key={n.id} data-testid="nota-saida" data-nota={n.id} data-state={selecao.has(n.id) ? "selected" : undefined}>
                  <TableCell className="p-0"><CaixaNota {...caixa(n)} /></TableCell>
                  <TableCell><Identificacao nota={n} /></TableCell>
                  <TableCell className="whitespace-nowrap"><Emissao quando={n.created_at} /></TableCell>
                  <TableCell className="whitespace-nowrap"><Origem nota={n} numeroOS={numerosOS.get(n.origem_id) ?? null} /></TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium"><ValorMonetario valor={n.valor_total} /></TableCell>
                  <TableCell><StatusSaida status={n.status} /></TableCell>
                  <TableCell><Arquivos {...partes(n)} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="space-y-3 xl:hidden">
          <CaixaPagina comTexto situacao={situacao} onMudar={(v) => selecionar(visiveis.itens, v)} />
          {visiveis.itens.map((n) => (
            <article key={n.id} className="space-y-2 rounded-2xl border bg-card p-4" data-testid="nota-saida" data-nota={n.id}>
              <div className="flex items-start gap-1">
                <CaixaNota {...caixa(n)} className="-mb-2.5 -ml-3 -mt-2.5" />
                <div className="min-w-0 flex-1"><Identificacao nota={n} /><MotivoCaixa motivo={bloqueioSaida(n)} /></div>
                <StatusSaida status={n.status} />
              </div>
              <div className="flex items-end justify-between gap-2 text-sm">
                <div className="min-w-0 text-muted-foreground"><Emissao quando={n.created_at} /> · <Origem nota={n} numeroOS={numerosOS.get(n.origem_id) ?? null} /></div>
                <span className="whitespace-nowrap font-semibold"><ValorMonetario valor={n.valor_total} /></span>
              </div>
              <Arquivos {...partes(n)} />
            </article>
          ))}
        </div>
        <PaginacaoNotas pagina={visiveis.pagina} paginas={visiveis.paginas} onPagina={setPagina} />
      </EstadosLista>

      {zipAberto && dias && (
        <DialogZipNotas planejar={(comPdf) => [{ nome: nomeDoZip("saida", dias, teste), plano: planejarZipSaida(filtradas, comPdf) }]} permitePdf onFechar={() => setZipAberto(false)} />
      )}
      <BarraSelecao
        quantidade={selecao.size}
        detalhe={marcadasTeste > 0 && marcadasTeste < selecao.size ? t("selecao.mistura", { reais: selecao.size - marcadasTeste, teste: marcadasTeste }) : undefined}
        gerando={baixando !== null}
        onLimpar={() => onSelecao(new Map())}
        onExportar={() => void exportar()}
      />
      {pacotes && <DialogZipNotas selecionadas={selecao.size} planejar={() => pacotes} permitePdf={false} onFechar={() => setPacotes(null)} />}
    </div>
  );
}

/** Dia de Brasília, o mesmo do filtro de período, qualquer que seja o relógio do aparelho. */
function Emissao({ quando }: { quando: string }) {
  const fmt = useFormatadores();
  return <span>{fmt.data(dataBrasiliaISO(new Date(quando)))}</span>;
}

function Identificacao({ nota }: { nota: NotaSaida }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais" });
  return (
    <div className="min-w-0">
      <p className="font-semibold">
        {NOME_TIPO[nota.tipo]} {nota.numero ?? <span className="font-normal text-muted-foreground">{t("lista.semNumero")}</span>}
        {nota.ambiente !== "producao" && <Badge variant="outline" className="ml-2 border-amber-500/50 text-amber-700 dark:text-amber-400">{t("saida.seloTeste")}</Badge>}
      </p>
      {nota.serie && <p className="text-xs text-muted-foreground">{t("lista.serie", { serie: nota.serie })}</p>}
    </div>
  );
}

function StatusSaida({ status }: { status: StatusNota }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.status" });
  return <Badge variant="outline" className={cn("whitespace-nowrap", COR_STATUS[status])} data-status={status}>{t(status)}</Badge>;
}

function Origem({ nota, numeroOS }: { nota: NotaSaida; numeroOS: string | null }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.saida" });
  const os = nota.origem === "os";
  return (
    <Link
      to={os ? `/os?ver=${encodeURIComponent(nota.origem_id)}` : `/vendas?nota=${encodeURIComponent(nota.origem_id)}`}
      className="inline-flex min-h-[32px] items-center font-medium text-primary underline-offset-2 hover:underline"
      data-testid="nota-origem"
    >
      {os ? `OS ${numeroOS ?? ""}`.trim() : t("venda")}
    </Link>
  );
}

function Arquivos({ nota, guardando, ocupado, baixando, onBaixar, onGuardar }: {
  nota: NotaSaida;
  guardando: boolean;
  ocupado: boolean;
  baixando: string | null;
  onBaixar: (tipo: TipoArquivoNota) => void;
  onGuardar: () => void;
}) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.arquivos" });
  if (!temArquivo(nota)) return <span className="text-xs text-muted-foreground" data-testid="nota-sem-download">{t("semDownload")}</span>;
  const pendente = copiaPendente(nota, nota.copias);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        {arquivosParaBaixar(nota, nota.copias).map((tipo) => (
          <Button key={tipo} type="button" size="sm" variant="outline" className="h-10 px-3 xl:h-9" disabled={baixando !== null} onClick={() => onBaixar(tipo)} data-testid={`nota-baixar-${tipo}`}>
            {baixando === `${nota.id}-${tipo}` ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}{t(tipo)}
          </Button>
        ))}
        {pendente && (
          <Button type="button" size="sm" variant="secondary" className="h-10 px-3 xl:h-9" disabled={ocupado} onClick={onGuardar} data-testid="nota-guardar">
            {guardando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Archive className="mr-1.5 h-4 w-4" />}{guardando ? t("guardando") : t("guardar")}
          </Button>
        )}
      </div>
      {pendente
        ? <p className="text-xs text-amber-700 dark:text-amber-400" data-testid="nota-copia" data-guardada="nao">{t("pendente")}</p>
        : <p className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="nota-copia" data-guardada="sim"><CheckCircle2 className="h-3.5 w-3.5 text-green-600" />{t("guardada")}</p>}
    </div>
  );
}
