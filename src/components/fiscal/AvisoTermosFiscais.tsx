import { useTranslation } from "react-i18next";
import { ScrollText } from "lucide-react";
import { CaixaTermosFiscais } from "@/components/fiscal/CaixaTermosFiscais";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useTermosFiscais } from "@/hooks/useTermosFiscais";

/**
 * Termos com versão nova, na tela Fiscal. O assistente só mostra os termos à loja em
 * teste: sem isto, a loja que já emite nota REAL não teria onde aceitar de novo e a
 * emissão pararia. `emProducao`: mostra mesmo sem aceite anterior. Some depois de aceitar.
 */
export function AvisoTermosFiscais({ emProducao }: { emProducao: boolean }) {
  const { t } = useTranslation("configuracoes");
  const { aceitou, ultimoAceite, carregando, erroLeitura } = useTermosFiscais();
  if (carregando || erroLeitura || aceitou || (!emProducao && !ultimoAceite)) return null;
  return (
    <div className="space-y-3" data-testid="aviso-termos-fiscais">
      <Alert className="border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
        <ScrollText className="h-4 w-4" />
        <AlertTitle>{t("termosNovos.titulo")}</AlertTitle>
        <AlertDescription>{t(emProducao ? "termosNovos.producao" : "termosNovos.teste")}</AlertDescription>
      </Alert>
      <CaixaTermosFiscais semBarraFixa />
    </div>
  );
}
