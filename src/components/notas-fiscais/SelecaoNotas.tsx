import { FileArchive, Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { MotivoSemXml, SituacaoSelecao } from "@/lib/fiscal/selecaoNotas";
import { cn } from "@/lib/utils";

const PREFIXO = "notasFiscais.selecao";

/** Caixa de uma nota: o quadrado de 44px inteiro responde ao toque. Sem XML: desligada, com o motivo. */
export function CaixaNota({ nome, marcada, motivo, onMudar, className }: {
  nome: string;
  marcada: boolean;
  motivo: MotivoSemXml | null;
  onMudar: (ligar: boolean) => void;
  className?: string;
}) {
  const { t } = useTranslation("configuracoes", { keyPrefix: PREFIXO });
  const area = cn("flex h-11 w-11 shrink-0 items-center justify-center", className);
  if (motivo) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {/* Caixa desligada não recebe foco nem mouse: quem mostra o motivo é a área em volta. */}
          <span className={cn(area, "cursor-not-allowed")} tabIndex={0} data-testid="nota-caixa-area">
            <Checkbox checked={false} disabled className="pointer-events-none" aria-label={`${t("nota", { nota: nome })}. ${t(`motivos.${motivo}`)}`} data-testid="nota-caixa" />
          </span>
        </TooltipTrigger>
        <TooltipContent>{t(`motivos.${motivo}`)}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <label className={cn(area, "cursor-pointer")}>
      <Checkbox checked={marcada} onCheckedChange={(v) => onMudar(v === true)} aria-label={t("nota", { nota: nome })} data-testid="nota-caixa" />
    </label>
  );
}

/** No celular não há tooltip: o motivo fica escrito no cartão. */
export function MotivoCaixa({ motivo }: { motivo: MotivoSemXml | null }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: `${PREFIXO}.motivos` });
  return motivo && <p className="text-xs text-muted-foreground" data-testid="nota-motivo-caixa">{t(motivo)}</p>;
}

/** "Selecionar todas desta página": só a caixa na tabela; com o texto ao lado nos cartões. */
export function CaixaPagina({ situacao, comTexto, onMudar }: { situacao: SituacaoSelecao; comTexto?: boolean; onMudar: (ligar: boolean) => void }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: PREFIXO });
  const desligada = situacao.selecionaveisPagina === 0;
  return (
    <label
      className={cn("flex min-h-[44px] items-center text-sm", comTexto ? "w-fit gap-1 pr-3" : "w-11 justify-center", desligada ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer")}
      title={comTexto ? undefined : t("pagina")}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center">
        <Checkbox checked={situacao.pagina} disabled={desligada} onCheckedChange={(v) => onMudar(v === true)} aria-label={t("pagina")} data-testid="notas-caixa-pagina" />
      </span>
      {comTexto && t("pagina")}
    </label>
  );
}

/** Como nas listas de e-mail: página toda marcada e ainda há notas no filtro. */
export function FaixaFiltro({ situacao, onTodas }: { situacao: SituacaoSelecao; onTodas: () => void }) {
  const { t } = useTranslation("configuracoes", { keyPrefix: PREFIXO });
  if (!situacao.filtro) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded-xl border bg-muted/50 px-3 py-1 text-sm" data-testid="notas-faixa-filtro" data-situacao={situacao.filtro}>
      {situacao.filtro === "completo"
        ? <p className="flex min-h-[44px] items-center font-medium">{t("filtroCompleto", { count: situacao.selecionaveisFiltro })}</p>
        : <Button type="button" variant="link" className="h-auto min-h-[44px] whitespace-normal px-0 text-left" onClick={onTodas} data-testid="notas-selecionar-filtro">{t("filtro", { count: situacao.selecionaveisFiltro })}</Button>}
      {situacao.bloqueadasFiltro > 0 && <span className="text-xs text-muted-foreground">{t("semXml", { count: situacao.bloqueadasFiltro })}</span>}
    </div>
  );
}

/** Contador fixo no rodapé (acima do menu do celular), visível também com a lista vazia ou em outra página. */
export function BarraSelecao({ quantidade, detalhe, gerando, onLimpar, onExportar }: {
  quantidade: number;
  detalhe?: string;
  gerando: boolean;
  onLimpar: () => void;
  onExportar: () => void;
}) {
  const { t } = useTranslation("configuracoes", { keyPrefix: PREFIXO });
  if (quantidade === 0) return null;
  return (
    <>
      {/* Espaço para a barra não cobrir a última nota nem a paginação. */}
      <div className="h-36 sm:h-24" aria-hidden="true" />
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 px-3 lg:bottom-6 print:hidden">
        <div className="pointer-events-auto mx-auto flex max-w-xl flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-xl" role="region" aria-label={t("barra")} data-testid="notas-barra-selecao">
          <p className="min-w-0 flex-1 text-sm" aria-live="polite">
            <strong data-testid="notas-contador">{t("contador", { count: quantidade })}</strong>
            {detalhe && <span className="block text-xs text-muted-foreground">{detalhe}</span>}
          </p>
          <Button type="button" variant="ghost" className="h-11 px-3" disabled={gerando} onClick={onLimpar} data-testid="notas-limpar-selecao">
            <X className="h-4 w-4" />{t("limpar")}
          </Button>
          <Button type="button" className="h-11 w-full px-4 sm:w-auto" disabled={gerando} onClick={onExportar} data-testid="notas-exportar-selecao">
            {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileArchive className="h-4 w-4" />}
            {gerando ? t("gerando") : t("exportar", { quantidade })}
          </Button>
        </div>
      </div>
    </>
  );
}
