import { CaixaTermosFiscais } from "@/components/fiscal/CaixaTermosFiscais";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import type { PropsPasso } from "@/hooks/useAtivacaoFiscal";

/** Passo 1: aceitar já leva ao próximo; Continuar só aparece para quem volta aqui depois. */
export function PassoTermos({ ativacao, onContinuar }: PropsPasso) {
  return (
    <div className="space-y-4">
      <CaixaTermosFiscais onAceito={onContinuar} />
      {ativacao.estado.termosAceitos && <RodapePasso onContinuar={onContinuar} />}
    </div>
  );
}
