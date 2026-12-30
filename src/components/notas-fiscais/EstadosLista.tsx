import type { ReactNode } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight, FileText, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

interface Props {
  carregando: boolean;
  erro: boolean;
  onTentar: () => void;
  periodoInvalido: boolean;
  /** Notas lidas do período, antes dos outros filtros. */
  noPeriodo: number;
  filtradas: number;
  dicaVazio?: string;
  children: ReactNode;
}

/** Carregando, erro, período inválido, vazio ou a lista. */
export function EstadosLista({ carregando, erro, onTentar, periodoInvalido, noPeriodo, filtradas, dicaVazio, children }: Props) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.lista" });
  if (periodoInvalido) return <Aviso testId="notas-periodo-invalido" icone={<AlertTriangle className="h-7 w-7 text-amber-600" />} titulo={t("periodoInvalido")} />;
  if (carregando) return <Aviso testId="notas-carregando" icone={<Loader2 className="h-7 w-7 animate-spin text-primary" />} titulo={t("carregando")} />;
  if (erro) {
    return (
      <Aviso testId="notas-erro" icone={<AlertTriangle className="h-7 w-7 text-destructive" />} titulo={t("erro")}>
        <Button type="button" variant="outline" size="sm" className="mt-1 h-10" onClick={onTentar}>{t("tentar")}</Button>
      </Aviso>
    );
  }
  if (filtradas === 0) {
    return (
      <Aviso
        testId="notas-vazio"
        icone={<FileText className="h-7 w-7 text-muted-foreground" />}
        titulo={noPeriodo === 0 ? t("vazio") : t("vazioFiltro")}
        texto={noPeriodo === 0 ? dicaVazio : undefined}
      />
    );
  }
  return <>{children}</>;
}

function Aviso({ icone, titulo, texto, testId, children }: { icone: ReactNode; titulo: string; texto?: string; testId: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-8 text-center" data-testid={testId} role="status">
      {icone}
      <p className="font-medium">{titulo}</p>
      {texto && <p className="max-w-md text-sm text-muted-foreground">{texto}</p>}
      {children}
    </div>
  );
}

export function PaginacaoNotas({ pagina, paginas, onPagina }: { pagina: number; paginas: number; onPagina: (p: number) => void }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: "notasFiscais.lista" });
  if (paginas <= 1) return null;
  return (
    <nav className="flex items-center justify-center gap-3" aria-label={t("paginacao")} data-testid="notas-paginacao">
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={pagina <= 1} onClick={() => onPagina(pagina - 1)} aria-label={t("anterior")}>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="text-sm tabular-nums">{t("pagina", { pagina, paginas })}</span>
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" disabled={pagina >= paginas} onClick={() => onPagina(pagina + 1)} aria-label={t("proxima")}>
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  );
}
