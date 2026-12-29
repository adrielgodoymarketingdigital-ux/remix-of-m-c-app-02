import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useTermosFiscais } from "@/hooks/useTermosFiscais";
import { dataBrasilia, podeAceitarTermos, TEXTO_TERMOS_FISCAIS, VERSAO_TERMOS_FISCAIS } from "@/lib/fiscal/termos";

interface Props {
  /** Chamado depois que o aceite foi gravado (o passo a passo avança). */
  onAceito?: () => void;
  /** Aceitar no fluxo da página, também no celular (dentro de uma tela com outras seções). */
  semBarraFixa?: boolean;
}

/**
 * Caixa "Termos de responsabilidade" (Parte D, D4): texto, "Li e concordo" e
 * Aceitar. Usada pelo assistente de ativação (D5).
 */
export function CaixaTermosFiscais({ onAceito, semBarraFixa }: Props) {
  const { aceitou, ultimoAceite, carregando, erroLeitura, aceitar } = useTermosFiscais();
  const [marcado, setMarcado] = useState(false);
  const enviando = aceitar.isPending;

  return (
    <section className="rounded-lg border bg-card p-4 space-y-4" aria-labelledby="termos-fiscais-titulo">
      <div>
        <h3 id="termos-fiscais-titulo" className="text-base font-semibold">Termos de responsabilidade</h3>
        <p className="text-xs text-muted-foreground">Versão {VERSAO_TERMOS_FISCAIS}</p>
      </div>
      {/* Texto longo: rola aqui dentro, para o "Li e concordo" e o Aceitar ficarem à vista. */}
      <div
        role="region"
        aria-labelledby="termos-fiscais-titulo"
        tabIndex={0}
        data-testid="termos-fiscais-texto"
        className="max-h-[calc(100dvh-36rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-32 overflow-y-auto rounded-md border bg-muted/30 p-3 text-sm leading-relaxed whitespace-pre-line break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {TEXTO_TERMOS_FISCAIS}
      </div>

      {carregando ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Conferindo…
        </div>
      ) : aceitou ? (
        <p className="flex items-center gap-2 text-sm text-green-700 dark:text-green-400">
          <CheckCircle2 className="h-4 w-4" />
          Você aceitou estes termos{ultimoAceite?.aceito_em ? ` em ${dataBrasilia(ultimoAceite.aceito_em)}` : ""}.
        </p>
      ) : (
        // Celular: barra fixa acima do menu inferior (3.5rem + borda + área segura, como em
        // MobileBottomNav), para o Aceitar nunca ficar atrás dele. Quem usa deixa espaço no fim (pb-24).
        <div
          data-testid="termos-fiscais-acoes"
          className={semBarraFixa ? "space-y-3" : "fixed inset-x-0 bottom-[calc(3.5rem+1px+max(env(safe-area-inset-bottom),8px))] z-30 space-y-2 border-t bg-background px-4 py-3 lg:static lg:z-auto lg:space-y-3 lg:border-0 lg:bg-transparent lg:p-0"}
        >
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <label className="flex min-h-[44px] items-center gap-3 text-base cursor-pointer">
              <Checkbox checked={marcado} onCheckedChange={(v) => setMarcado(v === true)} disabled={enviando} />
              <span>Li e concordo</span>
            </label>
            <Button
              type="button"
              className="h-12 px-8 text-base"
              disabled={!podeAceitarTermos({ marcado, enviando, jaAceito: aceitou })}
              onClick={() => aceitar.mutate(undefined, { onSuccess: () => onAceito?.() })}
            >
              {enviando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Aceitar
            </Button>
          </div>
          {aceitar.error instanceof Error && <p className="text-sm text-destructive">{aceitar.error.message}</p>}
          {erroLeitura && <p className="text-sm text-destructive">{erroLeitura}</p>}
        </div>
      )}
    </section>
  );
}
