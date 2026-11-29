import type { PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatarMinutos, separarRetirada, tempoRestante } from "@/lib/ordemServico/avisoRetirada";
import { useAvisosRetiradaOS, type AvisoRetiradaNaTela } from "@/hooks/useAvisosRetiradaOS";

const MAX_VISIVEIS = 3;

/**
 * Radix Dialog/Popover fecham com pointerdown fora deles (ouvinte no document).
 * O cartão fica por cima dos diálogos (z-[60]) e para o evento aqui, no root do
 * React — clicar em "Entendi" não fecha uma venda aberta no PDV.
 */
const naoFecharDialogo = (e: ReactPointerEvent) => e.stopPropagation();

interface PilhaAvisosRetiradaProps {
  avisos: AvisoRetiradaNaTela[];
  agora: number;
  onVer: (aviso: AvisoRetiradaNaTela) => void;
  onAdiar: (aviso: AvisoRetiradaNaTela) => void;
  onEntendi: (aviso: AvisoRetiradaNaTela) => void;
}

/** Só o desenho (sem consulta): usado pelo AvisosRetiradaOS e pela página de teste. */
export function PilhaAvisosRetirada({ avisos, agora, onVer, onAdiar, onEntendi }: PilhaAvisosRetiradaProps) {
  const { t } = useTranslation("servicos");
  if (avisos.length === 0) return null;
  const visiveis = avisos.slice(0, MAX_VISIVEIS);
  const resto = avisos.length - visiveis.length;
  const hojeData = separarRetirada(new Date(agora).toISOString()).data;

  return (
    <div
      role="region"
      aria-label={t("retiradaOS.regiaoAvisos")}
      onPointerDown={naoFecharDialogo}
      className={cn(
        "pointer-events-auto fixed z-[60] flex flex-col gap-2",
        // celular: topo, largura total, abaixo do entalhe
        "inset-x-0 top-0 px-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]",
        // computador: topo-direita
        "sm:inset-x-auto sm:right-4 sm:top-4 sm:w-[22rem] sm:px-0 sm:pt-0",
      )}
      data-avisos-retirada
    >
      {visiveis.map((aviso) => {
        const iso = aviso.os.retirada_prevista_em as string;
        const { data, hora } = separarRetirada(iso);
        const [, mes, dia] = data.split("-");
        const titulo = data === hojeData
          ? t("retiradaOS.avisoTitulo", { hora })
          : t("retiradaOS.avisoTituloOutroDia", { hora, data: `${dia}/${mes}` });
        const tr = tempoRestante(agora, aviso.retiradaMs);
        const quando = tr.tipo === "agora"
          ? t("retiradaOS.agora")
          : t(tr.tipo === "faltam" ? "retiradaOS.faltam" : "retiradaOS.passou", { tempo: formatarMinutos(tr.minutos) });
        const aparelho = [aviso.os.dispositivo_marca, aviso.os.dispositivo_modelo].filter(Boolean).join(" ");
        const linha = [`OS #${aviso.os.numero_os}`, aviso.os.cliente?.nome || t("retiradaOS.clienteSemNome"), aparelho].filter(Boolean).join(" · ");
        return (
          <div
            key={aviso.osId}
            role="alert"
            aria-live="assertive"
            aria-atomic="true"
            className="rounded-2xl border bg-card p-3 text-card-foreground shadow-lg ring-1 ring-black/5 dark:ring-white/10"
            data-aviso-retirada={aviso.osId}
          >
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  tr.tipo === "faltam" ? "bg-primary/10 text-primary" : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
                )}
                aria-hidden="true"
              >
                <Clock className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight">{titulo}</p>
                <p className={cn("text-sm font-medium", tr.tipo === "faltam" ? "text-primary" : "text-amber-700 dark:text-amber-300")} data-aviso-quando>
                  {quando}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={linha}>{linha}</p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Button type="button" size="sm" variant="outline" className="h-11 px-2 text-xs sm:h-9" onClick={() => onVer(aviso)}>
                {t("retiradaOS.verOS")}
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-11 px-2 text-xs sm:h-9" onClick={() => onAdiar(aviso)}>
                {t("retiradaOS.adiar")}
              </Button>
              <Button type="button" size="sm" className="h-11 px-2 text-xs sm:h-9" onClick={() => onEntendi(aviso)}>
                {t("retiradaOS.entendi")}
              </Button>
            </div>
          </div>
        );
      })}
      {resto > 0 && (
        <p className="self-end rounded-full bg-foreground/85 px-3 py-1 text-xs font-medium text-background shadow" data-avisos-resto>
          {t("retiradaOS.maisAvisos", { count: resto })}
        </p>
      )}
    </div>
  );
}

/**
 * Aviso global de retirada (montado no AppLayout para a área da loja). Não é
 * modal: fica por cima, sem travar a tela. "Ver OS" abre a visualização da OS
 * (/os?ver=<id>) e conta como visto; "Adiar 5 min" vale só neste aparelho.
 */
export function AvisosRetiradaOS({ ativo }: { ativo: boolean }) {
  const navigate = useNavigate();
  const { avisos, agora, dispensar, adiar } = useAvisosRetiradaOS(ativo);
  return (
    <PilhaAvisosRetirada
      avisos={avisos}
      agora={agora}
      onVer={(aviso) => {
        dispensar(aviso);
        navigate(`/os?ver=${encodeURIComponent(aviso.osId)}`);
      }}
      onAdiar={adiar}
      onEntendi={dispensar}
    />
  );
}
