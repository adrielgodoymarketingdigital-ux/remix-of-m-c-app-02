import { useFiscalVisivel } from "@/hooks/useFiscalVisivel";
import { osTemPecaSeparada } from "@/lib/ordemServico/juntarPecaSeparadaRecibo";
import { AvisoPecaSeparadaConteudo } from "./AvisoPecaSeparadaConteudo";

/**
 * Aviso na OS que tem peça separada do serviço ("Separar a peça"). Só para quem
 * tem a função fiscal — o MESMO critério das telas fiscais (useFiscalVisivel →
 * fiscalVisivelPara; hoje, admin do MecApp). Sem fiscal ou sem peça separada: nada.
 */
export function AvisoPecaSeparadaOS({ avarias, className }: { avarias: unknown; className?: string }) {
  const fiscal = useFiscalVisivel();
  if (!fiscal || !osTemPecaSeparada(avarias)) return null;
  return <AvisoPecaSeparadaConteudo className={className} />;
}
