import { useState } from "react";
import { AlertTriangle, CheckCircle2, KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { FormCertificadoA1 } from "@/components/fiscal/FormCertificadoA1";
import { RodapePasso } from "@/components/fiscal/ativacao/ProgressoAtivacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import type { PropsPasso } from "@/hooks/useAtivacaoFiscal";
import { mensagemParaDono, passoConcluido } from "@/lib/fiscal/ativacao";
import { formatarData, motivoFaltaCertificado } from "@/lib/fiscal/conexaoEmissor";

/** Passo 3: envia o A1. Mostra só validade e situação; senha e arquivo somem com o formulário. */
export function PassoCertificado({ ativacao: a, onVoltar, onContinuar }: PropsPasso) {
  const { t } = useTranslation("configuracoes");
  const [erro, setErro] = useState<string | null>(null);
  const enviando = a.conexao.enviarCertificado.isPending;
  const { certificadoStatus: status, certificadoValidade: validade, hoje } = a.estado;

  const enviar = async (arquivo: File, senha: string): Promise<boolean> => {
    setErro(null);
    try {
      await a.conexao.enviarCertificado.mutateAsync({ arquivo, senha });
      toast.success(t("ativacaoFiscal.certificado.enviado"));
      return true;
    } catch (err) {
      setErro(mensagemParaDono((err as Error).message));
      return false;
    }
  };

  if (passoConcluido("certificado", a.estado)) {
    return (
      <div className="space-y-4">
        <Card className="rounded-2xl">
          <CardContent className="flex items-start gap-3 p-4">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <p className="font-medium">{t("ativacaoFiscal.certificado.validoAte", { data: formatarData(validade) })}</p>
          </CardContent>
        </Card>
        <RodapePasso onVoltar={onVoltar} onContinuar={onContinuar} />
      </div>
    );
  }

  // Guardado como válido, mas a data já passou: para o dono, está vencido.
  const venceu = !!validade && validade < hoje;
  return (
    <div className="space-y-4">
      <Card className="rounded-2xl">
        <CardContent className="p-4">
          <FormCertificadoA1 desabilitado={enviando} enviando={enviando} onEnviar={enviar} onErroLocal={setErro} classeBotao="h-12 text-base sm:w-full">
            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              {motivoFaltaCertificado({
                spedy_company_id: a.config?.spedy_company_id ?? null,
                certificado_validade: validade,
                certificado_status: venceu ? "vencido" : status,
              })}
            </p>
          </FormCertificadoA1>
        </CardContent>
      </Card>
      {erro && (
        <Alert variant="destructive" data-testid="ativacao-erro">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("ativacaoFiscal.naoDeuCerto")}</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}
      <RodapePasso onVoltar={onVoltar} desabilitado={enviando} />
    </div>
  );
}
