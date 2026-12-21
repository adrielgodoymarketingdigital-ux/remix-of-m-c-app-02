import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ambienteConfigFiscal } from "@/lib/fiscal/nfse";

export interface AmbienteStatusFiscalProps {
  /** fiscal_config.ambiente da matriz (null = ainda sem config: nasce em homologação). */
  ambiente: string | null | undefined;
  /** fiscal_config.ativo, só exibido (desabilitado): nada liga a emissão por esta tela. */
  ativo?: boolean | null;
}

/**
 * Cartão "Ambiente e status" da tela Fiscal: mostra o ambiente REAL da config,
 * só leitura. Não há como trocar o ambiente nem ativar a emissão por aqui:
 * produção é ligada pelo suporte (SQL) e só para contas autorizadas.
 */
export function AmbienteStatusFiscal({ ambiente, ativo }: AmbienteStatusFiscalProps) {
  const { t } = useTranslation("configuracoes");
  const atual = ambienteConfigFiscal(ambiente);
  const rotulo = t(`fiscalAmbiente.${atual}`);

  return (
    <Card className="rounded-2xl" data-testid="ambiente-status-fiscal" data-ambiente={atual}>
      <CardHeader>
        <CardTitle className="text-lg">{t("fiscalAmbiente.titulo")}</CardTitle>
        <CardDescription>
          {atual === "producao" ? t("fiscalAmbiente.descricaoProducao") : t("fiscalAmbiente.descricaoHomologacao")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="fiscal-ambiente">{t("fiscalAmbiente.ambiente")}</Label>
          <Select value={atual} disabled>
            <SelectTrigger id="fiscal-ambiente" data-testid="fiscal-ambiente" aria-readonly="true"><SelectValue>{rotulo}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value={atual}>{rotulo}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
          <Label htmlFor="fiscal-ativo" className="font-normal">{t("fiscalAmbiente.emissaoAtiva")}</Label>
          <Switch id="fiscal-ativo" checked={ativo === true} disabled aria-readonly="true" />
        </div>
      </CardContent>
    </Card>
  );
}
