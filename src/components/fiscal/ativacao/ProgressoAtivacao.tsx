import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PASSOS_ATIVACAO, type PassoAtivacao } from "@/lib/fiscal/ativacao";
import { cn } from "@/lib/utils";

/** "Passo 2 de 6" e a barra. Só mostra; andar é pelos botões do passo. */
export function ProgressoAtivacao({ passo }: { passo: PassoAtivacao }) {
  const { t } = useTranslation("configuracoes");
  const atual = PASSOS_ATIVACAO.indexOf(passo) + 1;
  const total = PASSOS_ATIVACAO.length;
  return (
    <div className="space-y-2" data-testid="progresso-ativacao" data-passo={passo}>
      <p className="text-sm font-medium text-muted-foreground">{t("ativacaoFiscal.progresso", { atual, total })}</p>
      <div className="flex gap-1.5" aria-hidden="true">
        {PASSOS_ATIVACAO.map((p, i) => (
          <span key={p} className={cn("h-2 flex-1 rounded-full", i < atual ? "bg-primary" : "bg-muted")} />
        ))}
      </div>
    </div>
  );
}

interface RodapeProps {
  onVoltar?: () => void;
  /** Ausente = ainda não dá para continuar (o passo mostra a própria ação). */
  onContinuar?: () => void;
  rotuloContinuar?: string;
  desabilitado?: boolean;
}

/** Botões do fim do passo: no celular, Continuar em cima e largura toda. */
export function RodapePasso({ onVoltar, onContinuar, rotuloContinuar, desabilitado }: RodapeProps) {
  const { t } = useTranslation("configuracoes");
  return (
    <div className="flex flex-col gap-3 sm:flex-row-reverse sm:justify-between">
      {onContinuar && (
        <Button type="button" className="h-12 w-full text-base sm:w-auto sm:px-8" onClick={onContinuar} disabled={desabilitado}>
          {rotuloContinuar ?? t("ativacaoFiscal.continuar")}
        </Button>
      )}
      {onVoltar && (
        <Button type="button" variant="outline" className="h-12 w-full text-base sm:mr-auto sm:w-auto sm:px-8" onClick={onVoltar} disabled={desabilitado}>
          {t("ativacaoFiscal.voltar")}
        </Button>
      )}
    </div>
  );
}
