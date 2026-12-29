import type { ReactNode } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatarData } from "@/lib/fiscal/conexaoEmissor";
import { diasValidadeCertificado, situacaoValidadeCertificado } from "@/lib/fiscal/validadeCertificado";
import { cn } from "@/lib/utils";

interface Props {
  /** fiscal_config.certificado_validade (ou a da empresa real). Sem data: não mostra nada. */
  validade: string | null | undefined;
  /** YYYY-MM-DD de Brasília. */
  hoje: string;
  /** Versão curta do painel da OS: só na última semana ou vencido. */
  curto?: boolean;
  /** Certificado trocado pelo suporte (produção configurada à mão): não promete "envie aqui". */
  peloSuporte?: boolean;
  /** Botão ou link para trocar o certificado. */
  children?: ReactNode;
  className?: string;
}

/**
 * Aviso de validade do certificado digital: amarelo de 30 a 8 dias, laranja na
 * última semana, vermelho vencido. Só avisa; não muda nenhuma regra de emissão.
 */
export function AvisoValidadeCertificado({ validade, hoje, curto = false, peloSuporte = false, children, className }: Props) {
  const { t } = useTranslation("configuracoes");
  const situacao = situacaoValidadeCertificado(validade, hoje);
  const dias = diasValidadeCertificado(validade, hoje);
  if (situacao === null || dias === null || situacao === "ok" || (curto && situacao === "vence_em_breve")) return null;

  const vencido = situacao === "vencido";
  const prazo = vencido
    ? t("validadeCertificado.venceu", { data: formatarData(validade) })
    : t("validadeCertificado.venceEm", { count: dias });
  const acao = peloSuporte ? "acaoSuporte" : curto ? "acaoCurta" : vencido ? "acaoVencido" : "acao";

  return (
    <Alert
      variant={vencido ? "destructive" : "default"}
      className={cn(
        situacao === "vence_em_breve" && "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
        situacao === "vence_esta_semana" && "border-orange-500 bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-100",
        className,
      )}
      data-testid="aviso-validade-certificado"
      data-situacao={situacao}
    >
      {vencido ? <ShieldAlert className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
      {!curto && <AlertTitle>{t(vencido ? "validadeCertificado.tituloVencido" : "validadeCertificado.titulo")}</AlertTitle>}
      <AlertDescription className="space-y-2">
        <p>{prazo} {t(`validadeCertificado.${acao}`)}</p>
        {children}
      </AlertDescription>
    </Alert>
  );
}
